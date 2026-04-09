#!/usr/bin/env node
/**
 * wechat-fetch.js — 微信公众号文章获取器
 * 策略：HTTP + 移动端 UA + HTML 解析（公开可访问，无需登录）
 * 降级：Gateway 浏览器（JS 渲染内容）
 * Usage: node wechat-fetch.js <url>
 */

const https = require('https');
const http = require('http');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// 微信移动端 UA，服务器会返回适合移动端的 HTML
const WECHAT_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.43(0x18002B2D) NetType/WIFI Language/zh_CN';

const TIMEOUT_MS = 12000;

function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, {
      headers: { 'User-Agent': WECHAT_UA, ...headers },
      timeout: TIMEOUT_MS,
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const loc = res.headers.location.startsWith('http')
          ? res.headers.location
          : new URL(res.headers.location, url).href;
        return httpGet(loc, headers).then(resolve, reject);
      }
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, data, headers: res.headers }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error(`请求超时 (${TIMEOUT_MS}ms)`)); });
    req.on('error', reject);
  });
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/section>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<img[^>]+alt="([^"]*)"[^>]*>/gi, '[图片: $1]')
    .replace(/<img[^>]*>/gi, '[图片]')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function countImages(html) {
  const matches = html.match(/<img[^>]*>/gi);
  return matches ? matches.length : 0;
}

function extractMetaContent(html, property) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i');
  const m = html.match(re);
  if (m) return decodeHtmlEntities(m[1].trim());
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, 'i');
  const m2 = html.match(re2);
  return m2 ? decodeHtmlEntities(m2[1].trim()) : null;
}

// 检测文章是否已失效
const ERROR_PATTERNS = [
  '该内容已被发布者删除',
  '此内容因违规无法查看',
  '该公众号已被封禁',
  '链接已过期',
  '你的账号存在异常',
  '该内容已不存在',
  'page not found',
  '内容不存在',
];

function detectError(html) {
  const lc = html.toLowerCase();
  for (const p of ERROR_PATTERNS) {
    if (html.includes(p) || lc.includes(p.toLowerCase())) return p;
  }
  return null;
}

async function fetchViaHttp(url) {
  console.error(`[wechat] HTTP 获取: ${url}`);
  const res = await httpGet(url);
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);

  const html = res.data;
  const errMsg = detectError(html);
  if (errMsg) throw new Error(`文章不可用：${errMsg}`);

  // 提取标题
  let title =
    extractMetaContent(html, 'og:title') ||
    extractMetaContent(html, 'twitter:title');
  if (!title) {
    const h1 = html.match(/<h1[^>]*class="[^"]*rich_media_title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
    title = h1 ? stripHtml(h1[1]).trim() : null;
  }
  if (!title) {
    const t = html.match(/<title>([^<]+)<\/title>/i);
    title = t ? decodeHtmlEntities(t[1]).trim() : '无标题';
  }
  title = decodeHtmlEntities(title || '无标题');

  // 提取作者（公众号名称）
  let author =
    extractMetaContent(html, 'author') ||
    extractMetaContent(html, 'og:site_name');
  if (!author) {
    const jsName = html.match(/id="js_name"[^>]*>([\s\S]*?)<\/a>/i);
    author = jsName ? stripHtml(jsName[1]).trim() : null;
  }
  if (!author) {
    const profileName = html.match(/class="[^"]*profile_nickname[^"]*"[^>]*>([\s\S]*?)<\/strong>/i);
    author = profileName ? stripHtml(profileName[1]).trim() : '未知公众号';
  }
  author = decodeHtmlEntities(author || '未知公众号');

  // 提取正文
  const contentMatch = html.match(/id="js_content"[^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*(?:<div|<section)/i) ||
    html.match(/class="[^"]*rich_media_content[^"]*"[^>]*id="js_content"[^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/id="js_content"[^>]*>([\s\S]*?)(?=<div id="js_article_tags"|<div class="qr_code|<\/body)/i);

  let content = '';
  if (contentMatch) {
    const imageCount = countImages(contentMatch[1]);
    content = stripHtml(contentMatch[1]);
    content = decodeHtmlEntities(content);
    if (imageCount > 3) {
      content = `[本文包含 ${imageCount} 张图片]\n\n` + content;
    }
  } else {
    // 宽松匹配：获取 body 内的主要文字
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch) {
      content = stripHtml(bodyMatch[1]);
      content = decodeHtmlEntities(content);
    }
  }

  if (!content || content.length < 20) {
    throw new Error('正文提取失败，内容为空');
  }

  return { title, author, content };
}

// Gateway 浏览器策略（降级）
function getGatewayConfig() {
  // 1. Skill config（独立用户）
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.knowledge-digestion', 'config.json'), 'utf8'));
    if (cfg.browser?.gateway_token) {
      return { url: cfg.browser.gateway_url || 'http://127.0.0.1:28475', token: cfg.browser.gateway_token };
    }
  } catch {}
  // 2. OpenClaw config（向下兼容）
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.openclaw', 'openclaw.json'), 'utf8'));
    return { url: 'http://127.0.0.1:28475', token: cfg.gateway?.auth?.token || '' };
  } catch {}
  return null;
}

async function gatewayRequest(gateway, endpoint, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const options = {
      hostname: '127.0.0.1',
      port: 28475,
      path: endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        Authorization: `Bearer ${gateway.token}`,
      },
    };
    const req = http.request(options, res => {
      let body = '';
      res.on('data', chunk => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode, data: body }));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function fetchViaBrowser(url, gateway) {
  console.error('[wechat] 降级：Gateway 浏览器');
  await gatewayRequest(gateway, '/navigate', { url });
  await new Promise(r => setTimeout(r, 3000));

  // 等待 #js_content 出现
  for (let i = 0; i < 5; i++) {
    const res = await gatewayRequest(gateway, '/act', {
      actions: [{ type: 'evaluate', script: 'document.querySelector("#js_content") ? "ok" : "wait"' }],
    });
    const result = JSON.parse(res.data);
    if (result.result === 'ok') break;
    await new Promise(r => setTimeout(r, 1000));
  }

  const contentRes = await gatewayRequest(gateway, '/act', {
    actions: [
      {
        type: 'evaluate',
        script: `JSON.stringify({
          title: (document.querySelector('h1.rich_media_title') || document.querySelector('meta[property="og:title"]'))?.textContent?.trim() || document.title,
          author: document.querySelector('#js_name')?.textContent?.trim() || document.querySelector('meta[name="author"]')?.content || '',
          content: document.querySelector('#js_content')?.innerText?.trim() || ''
        })`,
      },
    ],
  });

  const raw = JSON.parse(contentRes.data);
  const extracted = JSON.parse(raw.result || '{}');
  if (!extracted.content || extracted.content.length < 20) {
    throw new Error('Gateway 浏览器也未能提取正文');
  }
  return {
    title: extracted.title || '无标题',
    author: extracted.author || '未知公众号',
    content: extracted.content,
  };
}

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node wechat-fetch.js <url>');
    process.exit(1);
  }

  if (!url.includes('mp.weixin.qq.com')) {
    console.error('[wechat] 仅支持 mp.weixin.qq.com 链接');
    process.exit(1);
  }

  let result;

  try {
    result = await fetchViaHttp(url);
  } catch (e) {
    console.error(`[wechat] HTTP 获取失败: ${e.message}`);
    const gateway = getGatewayConfig();
    if (!gateway) {
      console.error('[wechat] Gateway 浏览器不可用（未找到配置），无法降级');
      process.exit(1);
    }
    try {
      result = await fetchViaBrowser(url, gateway);
    } catch (e2) {
      console.error(`[wechat] Gateway 浏览器也失败: ${e2.message}`);
      process.exit(1);
    }
  }

  const { title, author, content } = result;
  console.log(JSON.stringify({
    platform: 'wechat',
    url,
    title,
    content: content.trim(),
    author,
  }));
}

main();

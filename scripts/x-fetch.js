#!/usr/bin/env node
/**
 * x-fetch.js — X (Twitter) 内容获取器
 * 策略：fxtwitter API（第三方 embed 服务，免登录）→ Nitter 实例 → yt-dlp
 * 注意：Twitter/X 官方 API 需要付费认证，本脚本依赖第三方服务
 * Usage: node x-fetch.js <url>
 */

const https = require('https');
const { execSync } = require('child_process');

const UA = 'knowledge-digestion/1.0 (personal content archival)';

// Nitter 实例列表（按可靠性排序，可能随时间失效）
const NITTER_INSTANCES = [
  'nitter.privacydev.net',
  'nitter.poast.org',
  'nitter.nl',
  'nitter.1d4.us',
  'n.l5.ca',
];

const TIMEOUT_MS = 8000;

function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
      timeout: TIMEOUT_MS,
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const loc = res.headers.location.startsWith('http')
          ? res.headers.location
          : `https://${new URL(url).host}${res.headers.location}`;
        return httpGet(loc, headers).then(resolve, reject);
      }
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, data, headers: res.headers }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error(`请求超时 (${TIMEOUT_MS}ms): ${url}`)); });
    req.on('error', reject);
  });
}

function exec(cmd) {
  return execSync(cmd, { encoding: 'utf-8', maxBuffer: 5 * 1024 * 1024, timeout: 30000 }).trim();
}

function parseTweetUrl(url) {
  // 支持 x.com 和 twitter.com
  const u = new URL(url.startsWith('http') ? url : `https://${url}`);
  const parts = u.pathname.split('/').filter(Boolean);
  // 格式：/{username}/status/{tweetId}
  const statusIdx = parts.indexOf('status');
  if (statusIdx === -1 || !parts[statusIdx + 1]) return null;
  return {
    username: parts[statusIdx - 1] || parts[0],
    tweetId: parts[statusIdx + 1].replace(/\D.*$/, ''), // 去掉 tweetId 后的参数
  };
}

function formatTweetContent(tweet) {
  let content = tweet.text || '';

  // 引用推文
  if (tweet.quote) {
    content += `\n\n> [引用 @${tweet.quote.author?.screen_name || 'unknown'}]\n> ${tweet.quote.text || ''}`;
  }

  // 媒体描述
  if (tweet.media) {
    if (tweet.media.photos && tweet.media.photos.length > 0) {
      content += `\n\n[图片 × ${tweet.media.photos.length}]`;
    }
    if (tweet.media.videos && tweet.media.videos.length > 0) {
      content += `\n\n[视频 × ${tweet.media.videos.length}]`;
    }
    if (tweet.media.gifs && tweet.media.gifs.length > 0) {
      content += `\n\n[GIF × ${tweet.media.gifs.length}]`;
    }
  }

  return content.trim();
}

// ──────────────────────────────────────────
// 策略 1：fxtwitter / vxtwitter API
// ──────────────────────────────────────────

async function fetchViaEmbedApi(tweetId) {
  // 依次尝试 fxtwitter 和 vxtwitter
  const apis = [
    `https://api.fxtwitter.com/status/${tweetId}`,
    `https://api.vxtwitter.com/status/${tweetId}`,
  ];
  let lastErr = '';
  for (const apiUrl of apis) {
    console.error(`[x] embed API: ${apiUrl}`);
    try {
      const res = await httpGet(apiUrl);
      if (res.status !== 200) { lastErr = `HTTP ${res.status}`; continue; }
      // 容错：fxtwitter 有时返回非标准 JSON（schema 描述）
      let data;
      try { data = JSON.parse(res.data); } catch { lastErr = '响应非 JSON'; continue; }
      if (!data.tweet || typeof data.tweet !== 'object') { lastErr = '无 tweet 字段或格式异常'; continue; }

      const tweet = data.tweet;
      const author = tweet.author
        ? `@${tweet.author.screen_name}（${tweet.author.name}）`
        : '@unknown';
      const title = `@${tweet.author?.screen_name || 'unknown'}: ${(tweet.text || '').slice(0, 80)}${(tweet.text || '').length > 80 ? '...' : ''}`;
      const content = formatTweetContent(tweet);
      return { title, author, content };
    } catch (e) {
      lastErr = e.message;
    }
  }
  throw new Error(`embed API 均失败: ${lastErr}`);
}

// ──────────────────────────────────────────
// 策略 2：Nitter 实例
// ──────────────────────────────────────────

function stripHtml(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchViaNitter(username, tweetId) {
  for (const instance of NITTER_INSTANCES) {
    const nitterUrl = `https://${instance}/${username}/status/${tweetId}`;
    console.error(`[x] Nitter: ${nitterUrl}`);
    try {
      const res = await httpGet(nitterUrl, { Accept: 'text/html' });
      if (res.status !== 200) continue;

      const html = res.data;
      // 提取推文正文
      const contentMatch = html.match(/class="tweet-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      if (!contentMatch) continue;
      const content = stripHtml(contentMatch[1]);
      if (!content || content.length < 5) continue;

      // 提取作者
      const authorMatch = html.match(/class="fullname"[^>]*>([\s\S]*?)<\/a>/i);
      const author = authorMatch ? `@${username}（${stripHtml(authorMatch[1])}）` : `@${username}`;

      const title = `@${username}: ${content.slice(0, 80)}${content.length > 80 ? '...' : ''}`;
      return { title, author, content };
    } catch (e) {
      console.error(`[x] Nitter ${instance} 失败: ${e.message}`);
    }
  }
  throw new Error('所有 Nitter 实例均不可用');
}

// ──────────────────────────────────────────
// 策略 3：yt-dlp（视频推文）
// ──────────────────────────────────────────

function fetchViaYtDlp(url) {
  console.error(`[x] yt-dlp 尝试: ${url}`);
  const output = exec(`yt-dlp --dump-json --no-download "${url}" 2>/dev/null`);
  const data = JSON.parse(output);
  const content = data.description || data.title || '';
  const author = data.uploader ? `@${data.uploader_id || data.uploader}` : '@unknown';
  const title = `@${data.uploader_id || 'unknown'}: ${content.slice(0, 80)}${content.length > 80 ? '...' : ''}`;
  return { title, author, content };
}

// ──────────────────────────────────────────
// 主逻辑
// ──────────────────────────────────────────

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node x-fetch.js <url>');
    process.exit(1);
  }

  const parsed = parseTweetUrl(url);
  if (!parsed) {
    console.error('[x] 无法解析推文 URL，格式应为 x.com/{user}/status/{id}');
    process.exit(1);
  }

  const { username, tweetId } = parsed;
  console.error(`[x] username=${username} tweetId=${tweetId}`);

  let result;

  // 策略 1：fxtwitter / vxtwitter
  try {
    result = await fetchViaEmbedApi(tweetId);
  } catch (e) {
    console.error(`[x] embed API 失败: ${e.message}`);

    // 策略 2：Nitter
    try {
      result = await fetchViaNitter(username, tweetId);
    } catch (e2) {
      console.error(`[x] Nitter 失败: ${e2.message}`);

      // 策略 3：yt-dlp
      try {
        result = fetchViaYtDlp(url);
      } catch (e3) {
        console.error(`[x] yt-dlp 也失败: ${e3.message}`);
        console.error('[x] 所有策略均失败。X/Twitter 内容获取依赖第三方服务，可能暂时不可用。');
        process.exit(1);
      }
    }
  }

  const { title, author, content } = result;
  const canonicalUrl = `https://x.com/${username}/status/${tweetId}`;

  console.log(JSON.stringify({
    platform: 'x',
    url: canonicalUrl,
    title,
    content: content.trim(),
    author,
  }));
}

main();

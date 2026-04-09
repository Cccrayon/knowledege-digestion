#!/usr/bin/env node
/**
 * reddit-fetch.js — Reddit 内容获取器
 * 策略：URL + .json 后缀（免登录，无需 auth）
 * 降级：old.reddit.com HTML 抓取
 * Usage: node reddit-fetch.js <url>
 */

const https = require('https');
const http = require('http');
const { execSync } = require('child_process');

const UA = 'knowledge-digestion/1.0 (personal content archival; +https://github.com/openclaw)';
const MAX_COMMENTS = 30;
const MAX_DEPTH = 3;

const TIMEOUT_MS = 10000;

function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, {
      headers: { 'User-Agent': UA, ...headers },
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

function normalizeUrl(url) {
  // 处理 redd.it 短链（依靠 httpGet 的重定向跟踪）
  // 统一为 www.reddit.com
  return url.replace('old.reddit.com', 'www.reddit.com');
}

function buildJsonUrl(url) {
  const normalized = normalizeUrl(url);
  const u = new URL(normalized.startsWith('http') ? normalized : `https://${normalized}`);
  // 去掉尾部斜杠再加 .json
  const pathname = u.pathname.replace(/\/$/, '');
  u.pathname = pathname + '.json';
  u.search = ''; // 去除多余 query params
  return u.href;
}

function formatComments(comments, depth = 0, count = { n: 0 }) {
  if (!comments || !Array.isArray(comments)) return '';
  let result = '';
  for (const item of comments) {
    if (count.n >= MAX_COMMENTS) break;
    if (!item || item.kind !== 't1') continue;
    const d = item.data;
    if (!d || d.body === '[deleted]' || d.body === '[removed]') continue;
    const indent = '  '.repeat(depth);
    result += `${indent}**u/${d.author}** (${d.score || 0} 分):\n`;
    result += d.body.trim().split('\n').map(l => `${indent}${l}`).join('\n') + '\n\n';
    count.n++;
    if (depth < MAX_DEPTH && d.replies && d.replies.data && d.replies.data.children) {
      result += formatComments(d.replies.data.children, depth + 1, count);
    }
  }
  return result;
}

async function fetchViaJson(url) {
  const jsonUrl = buildJsonUrl(url);
  console.error(`[reddit] 尝试 .json API: ${jsonUrl}`);
  const res = await httpGet(jsonUrl);
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);

  const data = JSON.parse(res.data);
  if (!Array.isArray(data) || data.length < 1) throw new Error('响应格式异常');

  const post = data[0].data.children[0].data;
  const title = post.title || '无标题';
  const author = `u/${post.author || 'unknown'}`;
  const subreddit = `r/${post.subreddit || ''}`;
  const score = post.score || 0;
  const numComments = post.num_comments || 0;

  let content = `**${subreddit}** | 评分: ${score} | 评论数: ${numComments}\n\n`;

  if (post.selftext && post.selftext.trim() && post.selftext !== '[deleted]' && post.selftext !== '[removed]') {
    content += post.selftext.trim() + '\n\n';
  } else if (post.url && post.url !== url) {
    content += `链接帖子: ${post.url}\n\n`;
  }

  if (data.length > 1 && data[1].data.children.length > 0) {
    const commentCount = { n: 0 };
    const formattedComments = formatComments(data[1].data.children, 0, commentCount);
    if (formattedComments) {
      const showing = Math.min(commentCount.n, numComments);
      content += `---\n\n**热门评论**（展示 ${showing} / ${numComments} 条）\n\n${formattedComments}`;
    }
  }

  return { title, author, content, subreddit };
}

async function fetchViaOldReddit(url) {
  const oldUrl = url.replace('www.reddit.com', 'old.reddit.com').replace('redd.it', 'old.reddit.com');
  console.error(`[reddit] 降级 old.reddit.com: ${oldUrl}`);
  const res = await httpGet(oldUrl);
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);

  const html = res.data;
  // 提取标题
  const titleMatch = html.match(/<title>([^<]+)<\/title>/);
  const title = titleMatch ? titleMatch[1].replace(' : reddit', '').trim() : '无标题';
  // 提取帖子正文
  const bodyMatch = html.match(/<div class="[^"]*usertext-body[^"]*"[^>]*>\s*<div[^>]*>([\s\S]*?)<\/div>/);
  let content = bodyMatch ? bodyMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
  // 提取作者
  const authorMatch = html.match(/class="author[^"]*"[^>]*>([^<]+)</);
  const author = authorMatch ? `u/${authorMatch[1]}` : 'u/unknown';

  return { title, author, content, subreddit: '' };
}

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node reddit-fetch.js <url>');
    process.exit(1);
  }

  let result;

  try {
    result = await fetchViaJson(url);
  } catch (e) {
    console.error(`[reddit] .json 获取失败: ${e.message}`);
    try {
      result = await fetchViaOldReddit(url);
    } catch (e2) {
      console.error(`[reddit] old.reddit.com 也失败: ${e2.message}`);
      process.exit(1);
    }
  }

  const { title, author, content, subreddit } = result;
  const finalUrl = normalizeUrl(url);

  console.log(JSON.stringify({
    platform: 'reddit',
    url: finalUrl,
    title,
    content: content.trim(),
    author,
    subreddit,
  }));
}

main();

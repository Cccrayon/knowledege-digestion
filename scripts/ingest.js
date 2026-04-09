#!/usr/bin/env node
/**
 * ingest.js — L1 Coordinator
 * Detects platform from URL and routes to appropriate fetch script.
 * Usage: node ingest.js <url>
 * Output: JSON to stdout (L1 → L2 data contract)
 */

const { execSync } = require('child_process');
const path = require('path');
const os = require('os');

const PLATFORM_SCRIPTS = {
  'youtube.com': 'youtube-fetch.js',
  'youtu.be': 'youtube-fetch.js',
  'bilibili.com': 'bilibili-fetch.js',
  'b23.tv': 'bilibili-fetch.js',
  'douyin.com': 'douyin-fetch.js',
  'xiaohongshu.com': 'xiaohongshu-fetch.js',
  'xhslink.com': 'xiaohongshu-fetch.js',
  'github.com': 'github-fetch.js',
  'x.com': 'x-fetch.js',
  'twitter.com': 'x-fetch.js',
  'reddit.com': 'reddit-fetch.js',
  'old.reddit.com': 'reddit-fetch.js',
  'redd.it': 'reddit-fetch.js',
  'mp.weixin.qq.com': 'wechat-fetch.js',
};

const PLATFORM_NAMES = {
  'youtube.com': 'youtube',
  'youtu.be': 'youtube',
  'bilibili.com': 'bilibili',
  'b23.tv': 'bilibili',
  'douyin.com': 'douyin',
  'xiaohongshu.com': 'xiaohongshu',
  'xhslink.com': 'xiaohongshu',
  'github.com': 'github',
  'x.com': 'x',
  'twitter.com': 'x',
  'reddit.com': 'reddit',
  'old.reddit.com': 'reddit',
  'redd.it': 'reddit',
  'mp.weixin.qq.com': 'wechat',
};

function detectPlatform(url) {
  let hostname;
  try {
    hostname = new URL(url.startsWith('http') ? url : `https://${url}`).hostname;
  } catch {
    hostname = url;
  }
  for (const [domain, script] of Object.entries(PLATFORM_SCRIPTS)) {
    if (hostname === domain || hostname.endsWith('.' + domain)) {
      return { platform: PLATFORM_NAMES[domain], script };
    }
  }
  return null;
}

function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node ingest.js <url>');
    console.error(JSON.stringify({ error: 'URL is required' }));
    process.exit(1);
  }

  const detected = detectPlatform(url);
  if (!detected) {
    const error = { error: `Unsupported platform for URL: ${url}`, supported: Object.keys(PLATFORM_SCRIPTS) };
    console.error(JSON.stringify(error));
    process.exit(1);
  }

  const skillDir = process.env.KNOWLEDGE_DIGESTION_DIR || path.join(os.homedir(), '.openclaw', 'skills', 'knowledge-digestion-skill');
  const fetcherPath = path.join(skillDir, 'scripts', detected.script);

  try {
    const output = execSync(`node "${fetcherPath}" "${url}"`, { encoding: 'utf-8' });
    const result = JSON.parse(output);

    // Validate output has required fields
    if (!result.platform || !result.url || result.content === undefined) {
      throw new Error(`Fetcher output missing required fields (platform=${!!result.platform}, url=${!!result.url}, content=${typeof result.content})`);
    }

    // Print to stdout for pipe to L2
    console.log(JSON.stringify(result));
  } catch (e) {
    if (e.stderr) {
      console.error(e.stderr);
    }
    const errorResult = { error: `Ingestion failed: ${e.message}`, platform: detected.platform, url };
    console.error(JSON.stringify(errorResult));
    process.exit(1);
  }
}

main();
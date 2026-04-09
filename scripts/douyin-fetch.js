#!/usr/bin/env node
/**
 * douyin-fetch.js — Douyin content fetcher
 * Strategy: yt-dlp for metadata + browser JS for video URL (if available)
 * Usage: node douyin-fetch.js <url>
 * Output: JSON to stdout { platform, url, title, content, duration, author }
 */

const { execSync: exec } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const GW_PORT = 28475;
function _loadGatewayToken() {
  // 1. Skill config（独立用户：local-playwright 或 openclaw-gateway 模式）
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.knowledge-digestion', 'config.json'), 'utf8'));
    if (cfg.browser?.gateway_token) return cfg.browser.gateway_token;
  } catch {}
  // 2. OpenClaw config（向下兼容）
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.openclaw', 'openclaw.json'), 'utf8'));
    return cfg.gateway?.auth?.token || '';
  } catch {}
  return '';
}
const GW_TOKEN = _loadGatewayToken();

function apiReq(method, path, body) {
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: '127.0.0.1', port: GW_PORT, path, method,
      headers: { 'Authorization': `Bearer ${GW_TOKEN}`, 'Content-Type': 'application/json' }
    };
    const req = require('http').request(opts, res => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => {
        try { resolve(JSON.parse(d)); } catch { resolve(d); }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function evaluateJS(expression) {
  try {
    const result = await apiReq('POST', '/act?profile=openclaw', {
      kind: 'evaluate',
      fn: expression
    });
    return result?.result;
  } catch {
    return null;
  }
}

async function tryBrowserVideoExtract() {
  try {
    const s = await apiReq('GET', '/browser/status');
    if (!s || !s.running) return null;

    const url = await evaluateJS(`() => window.location.href`);
    if (!url || !url.includes('douyin')) return null;

    const videoInfo = await evaluateJS(`
      (() => {
        const v = document.querySelector('video');
        const title = document.title || '';
        if (v && (v.src || v.currentSrc) && v.src.startsWith('http')) {
          return JSON.stringify({url: v.src || v.currentSrc, title});
        }
        return null;
      })()
    `);
    return videoInfo ? JSON.parse(videoInfo) : null;
  } catch {
    return null;
  }
}

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node douyin-fetch.js <url>');
    process.exit(1);
  }

  const skillDir = process.env.KNOWLEDGE_DIGESTION_DIR ||
    path.join(os.homedir(), '.openclaw', 'skills', 'knowledge-digestion-skill');
  const wrapperScript = path.join(skillDir, 'scripts', 'douyin-whisper-wrapper.py');

  let title = `Douyin_${Date.now()}`;
  let videoUrl = null;

  // Step 1: Try yt-dlp for metadata (no cookies needed)
  try {
    const meta = exec(`yt-dlp --dump-json --no-download --no-warnings "${url}" 2>/dev/null`, {
      encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe']
    });
    const info = JSON.parse(meta);
    title = info.title || title;
    // yt-dlp can get video URL but needs cookies for Douyin
    if (info.url && !info.url.includes('douyin.com')) {
      videoUrl = info.url;
    }
  } catch (e) {
    // yt-dlp failed, continue
  }

  // Step 2: Try browser extraction (if available)
  const browserInfo = await tryBrowserVideoExtract();
  if (browserInfo && browserInfo.url) {
    videoUrl = browserInfo.url;
    title = browserInfo.title || title;
  }

  // Step 3: If no video URL, try Python script (may fail due to anti-scraping)
  if (!videoUrl) {
    try {
      const pyResult = exec(
        `python3 "${wrapperScript}" "${url}" --json 2>/dev/null`,
        { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
      );
      const parsed = JSON.parse(pyResult);
      if (parsed.url) videoUrl = parsed.url;
      if (parsed.title) title = parsed.title;
    } catch {
      // Python extraction failed
    }
  }

  if (!videoUrl) {
    // Return what we have - title-only result
    console.log(JSON.stringify({
      platform: 'douyin',
      url,
      title,
      content: '[视频内容 - 抖音暂不支持自动转录，请手动复制链接到抖音App观看]',
      duration: '',
      author: ''
    }));
    return;
  }

  // Step 4: Download and transcribe
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'douyin-'));
  const videoPath = path.join(tmpDir, 'video.mp4');
  const audioPath = path.join(tmpDir, 'audio.mp3');

  try {
    console.error(`[douyin] Downloading video...`);
    exec(`curl -L -o "${videoPath}" "${videoUrl}"`, { stdio: ['pipe', 'pipe', 'pipe'] });

    console.error(`[douyin] Extracting audio...`);
    try {
      exec(`ffmpeg -i "${videoPath}" -vn -acodec libmp3lame -ab 128k -y "${audioPath}"`,
        { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch {
      exec(`ffmpeg -i "${videoPath}" -y "${audioPath}"`, { stdio: ['pipe', 'pipe', 'pipe'] });
    }

    console.error(`[douyin] Transcribing...`);
    const content = exec(
      `python3 "${wrapperScript}" --audio "${audioPath}" --model base --language zh --json`,
      { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
    const transcribed = JSON.parse(content).text || '';

    console.log(JSON.stringify({
      platform: 'douyin',
      url,
      title,
      content: transcribed,
      duration: '',
      author: ''
    }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();

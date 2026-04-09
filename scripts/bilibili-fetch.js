#!/usr/bin/env node
/**
 * bilibili-fetch.js — Bilibili content fetcher
 * Usage: node bilibili-fetch.js <url>
 * Output: JSON to stdout { platform, url, title, content, duration, author }
 *
 * Fallback chain: AI subtitles (no cookie) → Cookie subtitles → Whisper transcription
 * Cookie is optional and only used if /tmp/bili_cookies.txt exists.
 */

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

function exec(cmd, options = {}) {
  return execSync(cmd, { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'], ...options });
}

function execNoThrow(cmd) {
  try {
    return exec(cmd, { stdio: ['pipe', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
}

function extractSubtitles(subFile) {
  let content = fs.readFileSync(subFile, 'utf-8');
  // Strip VTT/ASS tags and headers
  content = content.replace(/<[^>]+>/g, '');
  content = content.replace(/WEBVTT\n*/g, '');
  content = content.replace(/NOTE[^\n]*\n/g, '');
  content = content.replace(/Style:\s*\n[^\n]*\n*/g, '');
  return content.trim();
}

function whisperTranscribe(audioPath) {
  const skillDir = process.env.KNOWLEDGE_DIGESTION_DIR || path.join(os.homedir(), '.openclaw', 'skills', 'knowledge-digestion-skill');
  const wrapperScript = path.join(skillDir, 'scripts', 'douyin-whisper-wrapper.py');

  const output = execSync(`python3 "${wrapperScript}" --audio "${audioPath}" --model base --language zh --json`, {
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const result = JSON.parse(output.trim());
  return result.text || '';
}

function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node bilibili-fetch.js <url>');
    process.exit(1);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-'));
  const outputPrefix = path.join(tmpDir, 'video');
  const cookieFile = '/tmp/bili_cookies.txt';
  const audioPath = path.join(tmpDir, 'audio.mp3');

  let subtitle_source = 'none';

  try {
    // Get video metadata
    let metadata = {};
    try {
      const infoCmd = `yt-dlp --dump-json --no-download --no-warnings "${url}"`;
      metadata = JSON.parse(exec(infoCmd));
    } catch (e) {
      throw new Error(`Failed to get video metadata: ${e.message}`);
    }

    const title = metadata.title || 'Untitled';
    const author = metadata.uploader || metadata.channel || 'Unknown';

    let content = '';

    // Try AI subtitles first (no cookie needed)
    // Try zh-Hans first (most reliable for Chinese content)
    let subFiles = [];
    const aiSubsCmd = `yt-dlp --write-auto-sub --sub-lang zh-Hans,zh,ai-zh --skip-download -o "${outputPrefix}" --no-warnings "${url}" 2>/dev/null`;
    execNoThrow(aiSubsCmd);
    subFiles = fs.readdirSync(tmpDir).filter(f => f.endsWith('.vtt') || f.endsWith('.srt'));
    if (subFiles.length > 0) {
      content = extractSubtitles(path.join(tmpDir, subFiles[0]));
      subtitle_source = 'ai';
    }

    // Try with cookie if AI subs failed
    if (!content && fs.existsSync(cookieFile)) {
      fs.readdirSync(tmpDir).forEach(f => {
        if (f.endsWith('.vtt') || f.endsWith('.srt')) fs.unlinkSync(path.join(tmpDir, f));
      });
      try {
        const cookieCmd = `yt-dlp --cookies ${cookieFile} --write-sub --write-auto-sub --sub-lang zh-Hans,zh --skip-download -o "${outputPrefix}" --no-warnings "${url}" 2>/dev/null`;
        execNoThrow(cookieCmd);
        subFiles = fs.readdirSync(tmpDir).filter(f => f.endsWith('.vtt') || f.endsWith('.srt'));
        if (subFiles.length > 0) {
          content = extractSubtitles(path.join(tmpDir, subFiles[0]));
          subtitle_source = 'official';
        }
      } catch (e) {
        // Cookie failed, continue to whisper
      }
    }

    // Whisper fallback
    if (!content) {
      console.error('[bilibili-fetch] No subtitles found, falling back to Whisper...');
      // Download audio for Whisper
      try {
        execNoThrow(`yt-dlp -x --audio-format mp3 --audio-quality 0 -o "${audioPath}" --no-warnings "${url}" 2>/dev/null`);
        if (fs.existsSync(audioPath)) {
          content = whisperTranscribe(audioPath);
          subtitle_source = 'whisper';
        }
      } catch (e) {
        console.error(`[bilibili-fetch] Whisper fallback failed: ${e.message}`);
      }
    }

    let duration = '';
    if (metadata.duration) {
      const m = Math.floor(metadata.duration / 60);
      const s = metadata.duration % 60;
      duration = `${m}:${s.toString().padStart(2, '0')}`;
    }

    const result = {
      platform: 'bilibili',
      url,
      title,
      content,
      duration,
      author,
      subtitle_source
    };

    console.log(JSON.stringify(result));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
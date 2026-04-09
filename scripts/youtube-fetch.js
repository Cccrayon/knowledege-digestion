#!/usr/bin/env node
/**
 * youtube-fetch.js — YouTube content fetcher
 * Usage: node youtube-fetch.js <url>
 * Output: JSON to stdout { platform, url, title, content, duration, author }
 */

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

function exec(cmd) {
  return execSync(cmd, { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] });
}

function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node youtube-fetch.js <url>');
    process.exit(1);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-'));
  const outputPrefix = path.join(tmpDir, 'video');

  try {
    // Get video metadata
    let metadata = {};
    try {
      const infoCmd = `yt-dlp --dump-json --no-download --no-warnings "${url}"`;
      const infoOutput = exec(infoCmd);
      metadata = JSON.parse(infoOutput);
    } catch (e) {
      throw new Error(`Failed to get video metadata: ${e.message}`);
    }

    const title = metadata.title || 'Untitled';
    const author = metadata.uploader || metadata.channel || 'Unknown';

    // Try downloading subtitles
    let content = '';
    try {
      exec(`yt-dlp --write-sub --write-auto-sub --sub-lang en,zh-Hans --skip-download -o "${outputPrefix}" --no-warnings "${url}" 2>/dev/null`);

      // Find the subtitle file
      const subtitleFiles = fs.readdirSync(tmpDir).filter(f => f.endsWith('.vtt') || f.endsWith('.srt'));
      if (subtitleFiles.length > 0) {
        const subFile = path.join(tmpDir, subtitleFiles[0]);
        content = fs.readFileSync(subFile, 'utf-8');
        // Strip VTT tags
        content = content.replace(/<[^>]+>/g, '').replace(/WEBVTT\n*/, '').trim();
      }
    } catch (e) {
      // No subtitles — content stays empty, caller handles fallback
    }

    // Get duration
    let duration = '';
    if (metadata.duration) {
      const m = Math.floor(metadata.duration / 60);
      const s = metadata.duration % 60;
      duration = `${m}:${s.toString().padStart(2, '0')}`;
    }

    const result = {
      platform: 'youtube',
      url,
      title,
      content,
      duration,
      author
    };

    console.log(JSON.stringify(result));
  } finally {
    // Cleanup
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
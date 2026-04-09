#!/usr/bin/env python3
"""
Wrapper for douyin-whisper functionality.
Refactored from content-reader's douyin_whisper.py to expose module interface.

Loads whisper model ONCE per process invocation (not per function call).

Strategy:
1. Try direct HTTP requests (mobile UA, follows redirects)
2. Extract video URL from HTML/RENDER_DATA via regex
3. Fallback: use browser navigation if HTTP fails
"""

import os
import re
import sys
import json
import argparse
import tempfile
import subprocess
from pathlib import Path
from urllib.parse import unquote

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'Referer': 'https://www.douyin.com/',
}

# Module-level model cache — loaded once per process
_whisper_model = None

def get_whisper_model(model_name: str):
    """Load and cache whisper model (one load per process)."""
    global _whisper_model
    if _whisper_model is None:
        import whisper
        print(f"[Whisper] Loading model: {model_name}...", file=sys.stderr)
        _whisper_model = whisper.load_model(model_name)
        print(f"[Whisper] Model loaded.", file=sys.stderr)
    return _whisper_model


def try_parse_video_info(html: str, final_url: str) -> dict:
    """Try multiple regex patterns to extract video info from HTML."""
    video_id = final_url.split("/")[-1].split("?")[0]

    # Pattern 1: RENDER_DATA with playAddr
    patterns = [
        # New pattern: "playAddr":"https://...
        r'"playAddr"\s*[:：]\s*"?([^",\s\\]+)"?',
        # Pattern with url_list
        r'"playAddr"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"[^}]*"url_list"\s*:\s*\["([^"]+)"',
        # Direct video URL in og:video
        r'<meta[^>]+property="og:video"[^>]+content="([^"]+)"',
        # RENDER_DATA blob
        r'"downloadAddr"\s*[:：]\s*"?([^",\s\\]+)"?',
        # Douyin video URL pattern
        r'(https?://[^\s"\\]+\.douyin\.com[^\s"\\]*)',
        r'(https?://[^\s"\\]+/video/[^\s"\\]+)',
    ]

    for i, pattern in enumerate(patterns):
        match = re.search(pattern, html, re.IGNORECASE)
        if match:
            url = match.group(1) if i < 2 else match.group(0)
            url = url.replace('\\u002F', '/').replace('\\/', '/')
            if url.startswith('//'):
                url = 'https:' + url
            if 'playwm' in url:
                url = url.replace('playwm', 'play')
            if url.startswith('https://') or url.startswith('http://'):
                desc_match = re.search(r'"desc"\s*[:：]\s*"([^"]+)"', html)
                desc = desc_match.group(1) if desc_match else f"douyin_{video_id}"
                desc = re.sub(r'[\\/:*?"<>|]', '_', desc)[:100]
                return {"url": url, "title": desc, "video_id": video_id}

    return None


def parse_share_url(share_text: str) -> dict:
    """Parse video info from a Douyin share URL (or direct URL)."""
    import requests

    urls = re.findall(r'http[s]?://(?:[a-zA-Z]|[0-9]|[$-_@.&+]|[!*\(\),]|(?:%[0-9a-fA-F][0-9a-fA-F]))+', share_text)
    if not urls:
        raise ValueError("No valid share URL found")

    share_url = urls[0]
    session = requests.Session()
    session.headers.update(HEADERS)

    # Follow redirects to get final URL
    response = session.get(share_url, allow_redirects=True, timeout=15)
    final_url = response.url

    # Try mobile/desktop HTML
    html = response.text

    # Try parsing the HTML
    info = try_parse_video_info(html, final_url)
    if info:
        return info

    # Try fetching the non-redirected URL with different approach
    # Some videos need the /aweme/v1/ API
    video_id_match = re.search(r'/video/(\d+)', final_url)
    if video_id_match:
        video_id = video_id_match.group(1)
        # Try the aweme detail API
        api_url = f"https://www.iesdouyin.com/aweme/v1/web/aweme/detail/?aweme_id={video_id}"
        try:
            api_resp = session.get(api_url, timeout=15)
            api_json = api_resp.text
            # Look for video URL in API response
            video_url_match = re.search(r'"play_addr"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"', api_json)
            if video_url_match:
                uri = video_url_match.group(1)
                video_url = f"https://www.iesdouyin.com/video/{video_id}"
                desc_match = re.search(r'"desc"\s*:\s*"([^"]+)"', api_json)
                desc = desc_match.group(1)[:100] if desc_match else f"douyin_{video_id}"
                desc = re.sub(r'[\\/:*?"<>|]', '_', desc)
                return {"url": video_url, "title": desc, "video_id": video_id}
        except Exception as e:
            print(f"[douyin] API fallback failed: {e}", file=sys.stderr)

    raise ValueError(f"Cannot parse video info from HTML (URL: {final_url[:50]}...)")


def download_video(url: str, output_path: Path) -> Path:
    import requests
    response = requests.get(url, headers=HEADERS, stream=True, allow_redirects=True, timeout=60)
    response.raise_for_status()
    with open(output_path, 'wb') as f:
        for chunk in response.iter_content(chunk_size=8192):
            if chunk:
                f.write(chunk)
    return output_path


def extract_audio(video_path: Path, audio_path: Path) -> Path:
    cmd = ['ffmpeg', '-i', str(video_path), '-vn', '-acodec', 'libmp3lame', '-ab', '128k', '-y', str(audio_path)]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        cmd = ['ffmpeg', '-i', str(video_path), '-y', str(audio_path)]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode != 0:
            raise RuntimeError(f"Audio extraction failed: {result.stderr[:200]}")
    return audio_path


def transcribe(audio_path: Path, model_name: str = "base", language: str = "zh") -> str:
    """Transcribe using the cached model."""
    model = get_whisper_model(model_name)
    lang = language if language != "auto" else None
    result = model.transcribe(str(audio_path), language=lang, fp16=False)
    return result.get("text", "").strip()


def main():
    parser = argparse.ArgumentParser(description='Whisper transcription (Douyin URL or local audio)')
    parser.add_argument('url', nargs='?', help='Douyin share URL (omit if using --audio)')
    parser.add_argument('--audio', '-a', help='Local audio file path (skip download, transcribe directly)')
    parser.add_argument('--model', '-m', default='base', choices=['tiny', 'base', 'small', 'medium', 'large'])
    parser.add_argument('--language', '-l', default='zh')
    parser.add_argument('--output', '-o', help='Output file path')
    parser.add_argument('--json', action='store_true', help='Output structured JSON to stdout')
    args = parser.parse_args()

    if not args.url and not args.audio:
        parser.error('Either a URL or --audio <path> is required')

    # Mode 1: Direct audio transcription (used by bilibili-fetch.js etc.)
    if args.audio:
        audio_file = Path(args.audio)
        if not audio_file.exists():
            print(json.dumps({"error": f"Audio file not found: {args.audio}"}))
            sys.exit(1)

        print(f"[1] Transcribing audio: {args.audio}...", file=sys.stderr)
        text = transcribe(audio_file, args.model, args.language)
        print(f"[2] Done — {len(text)} chars", file=sys.stderr)

        if args.output:
            output_path = Path(args.output)
            output_path.parent.mkdir(parents=True, exist_ok=True)
            with open(output_path, 'w', encoding='utf-8') as f:
                f.write(text)
            print(f"Saved to: {args.output}", file=sys.stderr)
        if args.json:
            print(json.dumps({"title": "", "text": text, "video_id": ""}))
        elif not args.output:
            print(text)
        return

    # Mode 2: Full Douyin pipeline (download + extract + transcribe)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmppath = Path(tmpdir)
        video_path = tmppath / "video.mp4"
        audio_path = tmppath / "audio.mp3"

        print(f"[1] Parsing share URL...", file=sys.stderr)
        video_info = parse_share_url(args.url)

        print(f"[2] Downloading video...", file=sys.stderr)
        download_video(video_info['url'], video_path)

        print(f"[3] Extracting audio...", file=sys.stderr)
        extract_audio(video_path, audio_path)

        print(f"[4] Transcribing...", file=sys.stderr)
        text = transcribe(audio_path, args.model, args.language)

        print(f"[5] Done — {len(text)} chars", file=sys.stderr)

        if args.output:
            output_path = Path(args.output)
            output_path.parent.mkdir(parents=True, exist_ok=True)
            with open(output_path, 'w', encoding='utf-8') as f:
                f.write(text)
            print(f"Saved to: {args.output}", file=sys.stderr)

        if args.json:
            print(json.dumps({
                "title": video_info.get('title', ''),
                "text": text,
                "video_id": video_info.get('video_id', '')
            }))
        elif not args.output:
            print(text)


if __name__ == "__main__":
    main()

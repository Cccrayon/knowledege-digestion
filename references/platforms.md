# Platform-Specific Notes

## YouTube

- URL patterns: `youtube.com`, `youtu.be`
- 字幕: en → zh-Hans priority
- Fallback: Whisper if no subtitles
- Cookie: Not required

## Bilibili

- URL patterns: `bilibili.com`, `b23.tv`
- Default: AI subtitles (no cookie needed)
- Cookie optional: For official subtitles (higher quality)
- Fallback: Whisper if no AI subtitles
- Cookie path: `/tmp/bili_cookies.txt` (Netscape format)

## Douyin

- URL pattern: `douyin.com`
- Flow: Video download → ffmpeg → Whisper transcription
- No cookie required
- Model: base (default), configurable to tiny/small/medium/large
- Language: zh (default)

## Xiaohongshu

- URL patterns: `xiaohongshu.com`, `xhslink.com`
- Method: HTTP request with mobile UA → HTML parse → JSON extraction
- Content: Title + description text
- Note: Image OCR not included (optional MiniMax API for future)
- Cookie: Not required

## General Fallback Chain

If primary method fails → try fallback → if no fallback available, report error to user and stop L1.
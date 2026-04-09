# Troubleshooting

## 内容获取失败

### YouTube "Unable to extract uploader"

更新 yt-dlp：
```bash
pip install -U yt-dlp
```

### 抖音 "无法解析视频信息"

链接可能已过期，获取新的分享链接重试。

### B站 无字幕

使用 AI 字幕（默认），或配置 Cookie 获取官方字幕。

### 小红书 获取不到内容

页面结构可能已变化，检查链接是否有效。

## Whisper 相关

### ModuleNotFoundError: No module named 'whisper'

```bash
pip install openai-whisper
```

### 转写很慢

使用更小的模型（默认 base 平衡速度与精度）。

## 周报没有内容

- 检查 `~/.knowledge-digestion/config.json` 的 `lookback_days`
- 确认 Obsidian 路径正确
- 确认文件格式为 `.md` 且包含 frontmatter

## 飞书推送失败

- 检查 `target_id` 是否正确
- 确认 bot 有权限向目标发送消息
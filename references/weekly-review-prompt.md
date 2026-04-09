# Weekly Review Prompt Documentation

## Purpose

Documents the weekly digest generation prompt used in L4.

## How It Works

1. `prepare-weekly-digest.js` scans Obsidian for recent files
2. Agent reads `prompts/weekly-digest.md`
3. AI clusters content by topic
4. Outputs formatted weekly digest

## Clustering Logic

- Groups by `tags.domain` similarity
- Each group sorted by date (newest first)
- Groups sorted by item count (most items first)

## Output Format

```
📅 Knowledge Digestion Weekly | {start} - {end}

━━━━━━━━━━━━━━━━━━━━
🤖 {主题名称}（{N}条）
━━━━━━━━━━━━━━━━━━━━
• {标题}
  {洞察摘要}
  {链接}
...
━━━━━━━━━━━━━━━━━━━━
共收录 {X} 条内容，涉及 {Y} 个主题
```
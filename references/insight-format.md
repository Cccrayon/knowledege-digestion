# Insight Format Specification

## IM Output Format (User-Visible)

```
📺 {标题} | {平台} | {时长}

---

💡 核心洞察

> 💡 {洞察1}
> 💡 {洞察2}

---

📌 关键要点

- {要点1}
- {要点2}
```

## Obsidian Storage Format

Stored in `~/Documents/Obsidian/Notes/Archives/openclaw_outputs/{YYYY-MM-DD}/`

Frontmatter fields:
- `title`: Content title
- `source`: Platform name
- `url`: Original URL
- `rating`: null (updated by user feedback)
- `tags`: Four-dimensional tag system
- `date_saved`: Save timestamp

Body sections:
- ## 核心洞察 (with 💡 prefix)
- ## 关键要点 (bullet list)
- ## 完整转写稿 (raw content)
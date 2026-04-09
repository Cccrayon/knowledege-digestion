# Obsidian Storage Format Specification

## File Path

```
{obsidian.base_path}/{YYYY-MM-DD}/{platform}_{slug}.md
```

Default base: `~/Documents/Obsidian/Notes/Archives/openclaw_outputs`

## Frontmatter Schema

```yaml
---
title: string
source: youtube | bilibili | douyin | xiaohongshu
url: string
rating: null | true | false
tags:
  domain: string[]
  form: string[]
  intent: string[]
  depth: string[]
date_saved: YYYY-MM-DD
---
```

## Body Sections

1. `## 核心洞察` — Quoted insight blocks with 💡
2. `## 关键要点` — Bullet points
3. `## 完整转写稿` — Raw transcript/content

## Rating System

- `rating: null` — default (no feedback)
- `rating: true` — user 👍 reaction
- `rating: false` — user 👎 reaction
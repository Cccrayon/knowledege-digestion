---
name: knowledge-digestion
description: >-
  知识萃取系统 — 对链接内容做 AI 分析并存储到 Markdown 文件夹，支持每周定期复盘。
  触发场景：用户发来链接需要分析内容。
  支持平台：YouTube、B站、抖音、小红书、GitHub、X (Twitter)、Reddit、微信公众号。
  功能：内容获取 → AI 分析 → Markdown 存储 + 推送 → 每周复盘。
  支持两种运行模式：OpenClaw 环境（完整功能）或独立 Claude Code（需配置浏览器后端）。
license: MIT
metadata:
  author: OpenClaw User
  version: 1.1.0
  created: 2026-04-06
  last_reviewed: 2026-04-09
  review_interval_days: 90
---

# /knowledge-digestion — 知识萃取

你是一个外来知识管理系统。用户的输入是一个链接，你的输出是结构化提炼结果，
同时将完整内容持久化到 Markdown 文件夹（任何兼容 Obsidian 的 vault 路径均可），
并定期生成周报推送给用户。

## 两种运行模式

本 skill 支持两种部署模式：

| 模式 | 说明 | 小红书/抖音 |
|------|------|------------|
| **OpenClaw** | 在 OpenClaw 多 Agent 系统内运行，使用内置 Gateway 浏览器 | ✅ 完整 |
| **Standalone** | 在任意 Claude Code 环境运行，使用本地 Playwright | ✅ 需配置 |

运行 `install.sh` 后会自动检测环境并应用最佳配置。

## 触发方式

用户发送链接时自动处理（如果 `auto_trigger: true`），或用户显式调用：

```
/knowledge-digestion https://youtube.com/watch?v=xxx
/knowledge-digestion 分析这个链接：https://b23.tv/xxx
```

自然触发：
```
"帮我分析这个视频"
"萃取这个内容"
```

> **首次使用：** 需先运行 `install.sh` 初始化配置（创建 `~/.knowledge-digestion/config.json`）。

## 工作流程

```
用户发送链接
      ↓
L1: ingest.js 获取原始内容
      ↓
L2: AI 分析 → 结构化摘要
      ├── IM 输出（精炼洞察 + 关键要点）
      └── Obsidian 存储（完整洞察 + 要点 + 转写稿）
      ↓
用户收到 IM 输出
      ↓
定期（L4，每周一 09:30）：
扫描最近 N 天 Obsidian 文件 → AI 聚类 → 周报推送飞书
```

## 即时处理流程（用户发送链接时）

### Step 1: L1 — 内容获取

运行 `ingest.js`，它会：
1. 从 URL 检测平台
2. 调用对应平台获取脚本
3. 输出 JSON：

```json
{
  "platform": "youtube",
  "url": "https://youtube.com/watch?v=xxx",
  "title": "视频标题",
  "content": "完整转写稿...",
  "duration": "12:34",
  "author": "作者名"
}
```

**支持平台：**
| 平台 | 无浏览器 | local-playwright | OpenClaw Gateway |
|------|---------|-----------------|-----------------|
| YouTube | ✅ 完整 | ✅ 完整 | ✅ 完整 |
| B站 | ✅ 完整 | ✅ 完整 | ✅ 完整 |
| GitHub | ✅ 完整 | ✅ 完整 | ✅ 完整 |
| X (Twitter) | ✅ 基本 | ✅ 基本 | ✅ 基本 |
| Reddit | ✅ 完整 | ✅ 完整 | ✅ 完整 |
| 小红书 | ❌ 不可用 | ✅ 需登录 | ✅ 完整 |
| 抖音 | ❌ 不可用 | ✅ 基本 | ✅ 完整 |
| 微信公众号 | ⚠️ 受限 | ✅ 基本 | ✅ 完整 |

> **小红书首次使用**（需浏览器后端）：
> ```bash
> node scripts/xiaohongshu-login.js
> ```
> 登录后 session 持久化，后续完全自动化。
> 详见 `docs/browser-setup.md`

如果 L1 失败，告知用户错误原因并停止，不继续 L2。

### Step 2: L2 — AI 分析

使用 `prompts/analyze-content.md` 中的 prompt 对内容进行分析。

**重要：** AI 分析在 agent 端完成（你在对话中），分析结果需要通过 JSON 回传给后续脚本：

1. 参考 `prompts/analyze-content.md` 的格式要求，对 L1 获取的内容进行 AI 分析
2. 将分析结果写入临时文件 `/tmp/kd_analysis_{timestamp}.json`，格式如下：

```json
{
  "title": "视频标题",
  "platform": "youtube",
  "url": "https://youtube.com/watch?v=xxx",
  "duration": "12:34",
  "insights": ["洞察1（≤30字）", "洞察2（≤30字）", "洞察3（≤30字）"],
  "key_points": "关键要点的叙事体正文（150-300字连贯叙述），读者只读这部分即可把握全文逻辑",
  "tags": {
    "domain": ["AI", "产品"],
    "form": ["教程"],
    "intent": ["学习"],
    "depth": ["概述"]
  },
  "filename": "youtube_video-title-slug.md",
  "date_saved": "2026-04-06"
}
```

3. 运行以下单条命令完成 L1 获取 + L2 合并 + L3 存储全流程：

```bash
node skills/knowledge-digestion-skill/scripts/run-pipeline.js "<url>" /tmp/kd_analysis_{timestamp}.json
```

> ⚠️ 关键要点格式说明：`key_points` 字段为叙事体字符串（150-300字），由 AI 直接生成连贯段落，而非碎片化罗列。要求见 `prompts/analyze-content.md`。

> 📌 `run-pipeline.js` 内部用 Node.js spawn 串联三个子进程（ingest → digest → store-to-obsidian），不使用 shell 管道符，可在任何 `exec.security` 级别下正常执行。如需调试单步，仍可手动运行：
> ```bash
> node skills/knowledge-digestion-skill/scripts/ingest.js "<url>"
> node skills/knowledge-digestion-skill/scripts/digest.js /tmp/kd_analysis_{timestamp}.json
> node skills/knowledge-digestion-skill/scripts/store-to-obsidian.js
> ```

**IM 输出格式（用户看到）：**
```
📺 {标题} | {平台} | {时长}

---

💡 核心洞察

> 💡 {洞察1}
> 💡 {洞察2}

---

📌 关键要点

{连贯叙事体，读者只读这部分就能把握全文逻辑主线（150-300字）}
```

### Step 3: L3 — Markdown 存储

L2 的 digest.js 输出合并了 AI 分析结果后，运行 `store-to-obsidian.js`，使用 `assets/obsidian-template.md` 模板生成 .md 文件。

**存储路径：**
```
~/Documents/Notes/knowledge-digestion/{YYYY-MM-DD}/
└── {platform}_{slug}.md
```
（路径可在 `~/.knowledge-digestion/config.json` 的 `storage.base_path` 中修改，Obsidian 用户填 vault 路径即可）

### Step 4: 配置检查

读取 `~/.knowledge-digestion/config.json`，确认 `auto_trigger` 和投递设置。

---

## 定期复盘流程（L4）

### 触发方式

### 执行步骤

1. 读取 `~/.knowledge-digestion/config.json` 获取 `lookback_days`
2. 运行 `prepare-weekly-digest.js` 扫描 Markdown 过去 N 天的文件
3. AI 根据 `prompts/weekly-digest.md` 聚类并生成周报
4. 根据 `delivery.channel` 推送：`file`（本地文件）、`feishu-webhook`（飞书机器人）、`webhook`（通用 HTTP）

**投递方式由 config.json 中的 `delivery.channel` 决定**：
- `file`：保存到 `~/.knowledge-digestion/output/YYYY-MM-DD-weekly.md`（默认）
- `feishu-webhook`：POST Markdown 到飞书机器人 Webhook URL
- `webhook`：POST JSON 到任意 Webhook URL

**周报输入数据结构（L4 脚本输出）：**
```json
{
  "date_range": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" },
  "stats": { "total_items": N, "domains_count": M },
  "items": [{ "title", "platform", "url", "insights", "key_points", "date", "tags" }],
  "domains": { "{domain_name}": [/* items */] },
  "config": { /* ... */ }
}
```

**周报格式（AI 根据上述数据生成）：**
```
📅 Knowledge Digestion Weekly | {start} - {end}

━━━━━━━━━━━━━━━━━━━━
🤖 {主题名称}（{N}条）
━━━━━━━━━━━━━━━━━━━━
• {标题}
  {洞察摘要（≤50字）}
  {链接}
...
━━━━━━━━━━━━━━━━━━━━
共收录 {X} 条内容，涉及 {Y} 个主题
```

---

## 配置系统

**配置文件：** `~/.knowledge-digestion/config.json`

**关键配置项：**

| 配置 | 说明 | 默认值 |
|------|------|--------|
| `auto_trigger` | 收到链接自动处理 | `true` |
| `weekly_review.enabled` | 开启周报 | `true` |
| `weekly_review.day` | 周报发送日 | `monday` |
| `weekly_review.time` | 周报时间 | `09:30` |
| `weekly_review.lookback_days` | 回溯天数 | `7` |
| `output.show_insights` | 洞察显示方式 | `brief` |
| `output.brief_max_chars` | 截断阈值 | `50` |

**通过自然语言修改：**
- "改为手动触发" → `auto_trigger: false`
- "每周五下午6点发周报" → 更新 `day: friday`, `time: 18:00`
- "回顾过去两周的内容" → `lookback_days: 14`

---

## Prompt 覆盖机制

Central prompts: `~/.openclaw/skills/knowledge-digestion-skill/prompts/*.md`
User overrides: `~/.knowledge-digestion/prompts/*.md`

生效逻辑：先查 user dir，有则用，无则用 central。

用户可通过对话调整：
- "让总结更简洁" → 修改 `summarize-insights.md`
- "周报按时间顺序" → 修改 `weekly-digest.md`
- "恢复默认" → 删除 user dir 对应文件

---

## Onboarding

首次运行时引导用户完成：
1. 介绍技能和支持平台
2. 触发方式确认（默认自动）
3. 飞书投递确认
4. 周报时间确认（默认周一 09:30）
5. 生成 Welcome Digest

详见 `docs/onboarding.md`。

---

## 技术细节

**外部依赖：**
- `yt-dlp` — YouTube/B站字幕
- `ffmpeg` — 音频提取
- `openai-whisper` — 语音转写
- `node` — 脚本执行

**脚本入口：**
- `scripts/ingest.js` — L1 协调器
- `scripts/digest.js` — L2 分析
- `scripts/store-to-obsidian.js` — L3 存储
- `scripts/prepare-weekly-digest.js` — L4 周报准备

**平台检测：** URL 域名匹配 `PLATFORM_SCRIPTS` map
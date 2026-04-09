# Configuration Guide

## 配置文件位置

`~/.knowledge-digestion/config.json`

## 配置项说明

### storage

| 字段 | 类型 | 说明 |
|------|------|------|
| `backend` | string | 固定为 `markdown` |
| `base_path` | string | Markdown 存储根目录，可以是任意文件夹或 Obsidian vault 路径 |

### browser

| 字段 | 类型 | 说明 |
|------|------|------|
| `backend` | string | `none` \| `local-playwright` \| `openclaw-gateway` |
| `gateway_url` | string | Gateway 服务器地址（默认 `http://127.0.0.1:28475`） |
| `gateway_token` | string | Gateway 认证 token |
| `local_port` | number | local-playwright 模式端口（默认 28475） |

**后端选择：**
- `none` — 不使用浏览器，小红书/抖音不可用
- `local-playwright` — 使用本地 Playwright（需先运行 `node scripts/local-browser-server.js`）
- `openclaw-gateway` — 使用 OpenClaw 内置 Gateway（仅 OpenClaw 用户）

### delivery

| 字段 | 类型 | 说明 |
|------|------|------|
| `channel` | string | `file` \| `feishu-webhook` \| `webhook` |
| `feishu_webhook_url` | string | 飞书机器人 Webhook URL（channel=feishu-webhook 时必需） |
| `webhook_url` | string | 通用 Webhook URL（channel=webhook 时必需） |
| `output_dir` | string | file 模式下的输出目录（默认 `~/.knowledge-digestion/output`） |

### weekly_review

| 字段 | 类型 | 说明 |
|------|------|------|
| `enabled` | boolean | 是否开启周报 |
| `frequency` | string | `weekly` |
| `day` | string | 星期几 (`monday`, `friday`...) |
| `time` | string | 时间 (`HH:MM`) |
| `timezone` | string | IANA 时区名 |
| `lookback_days` | number | 回溯天数 |

### weekly_review.output

| 字段 | 类型 | 说明 |
|------|------|------|
| `show_insights` | string | `brief` 或 `full` |
| `brief_max_chars` | number | 截断阈值 |
| `show_key_points` | boolean | 是否显示要点 |

## 自然语言修改示例

- "改为手动触发" → 设置 `auto_trigger: false`
- "每周五下午6点发" → 设置 `day: friday, time: 18:00`
- "回顾过去两周" → 设置 `lookback_days: 14`
- "洞察显示完整版" → 设置 `show_insights: full`
- "改用飞书推送" → 设置 `delivery.channel: feishu-webhook` + 配置 webhook URL
- "切换到本地 Playwright" → 设置 `browser.backend: local-playwright`

# Knowledge Digestion

外来知识管理系统。链接进，结构化摘要出，自动沉淀到 Markdown 文件夹，支持本地文件/飞书机器人/通用 Webhook 多种投递方式。

## 支持平台

| 平台 | 无浏览器 | local-playwright | OpenClaw Gateway |
|------|---------|-----------------|-----------------|
| YouTube | ✅ | ✅ | ✅ |
| B站 | ✅ | ✅ | ✅ |
| GitHub | ✅ | ✅ | ✅ |
| Twitter/X | ✅ | ✅ | ✅ |
| Reddit | ✅ | ✅ | ✅ |
| 小红书 | ❌ | ✅ | ✅ |
| 抖音 | ❌ | ✅ | ✅ |
| 微信公众号 | ⚠️ 基本（偶有失败） | ✅ | ✅ |

## 快速开始

### 1. 安装

```bash
git clone <repo-url> ~/.openclaw/skills/knowledge-digestion-skill
cd ~/.openclaw/skills/knowledge-digestion-skill
bash install.sh
```

安装引导会自动检测环境并完成配置。

### 2. 依赖

**核心依赖（必须）：**
```bash
brew install yt-dlp ffmpeg
```

**可选依赖：**
```bash
# 视频转写（抖音/YouTube 无字幕时）
pip install -r requirements.txt

# 小红书/抖音支持（需浏览器）
npm install playwright
npx playwright install chromium
```

### 3. 配置浏览器后端

小红书和抖音需要浏览器支持。有两种方式：

**方式 A：OpenClaw 用户**（自动检测，无需配置）

**方式 B：独立用户** — 启动本地 Playwright 服务器：
```bash
node scripts/local-browser-server.js
```

详细说明见 [docs/browser-setup.md](docs/browser-setup.md)。

### 4. 使用

发送任意支持的链接即可自动处理：

```
/knowledge-digestion https://youtube.com/watch?v=xxx
/knowledge-digestion 分析这个：https://b23.tv/xxx
```

## 投递渠道

通过 `~/.knowledge-digestion/config.json` 中的 `delivery.channel` 配置：

- `file` — 保存到本地文件（默认）
- `feishu-webhook` — 飞书机器人 Webhook
- `webhook` — 通用 HTTP Webhook

## 定时周报

配置 crontab 任务，每周一自动生成并投递周报：

```bash
# 在 install.sh 中可选择自动配置
# 或手动添加：
crontab -e
# 添加：0 9 * * 1 cd ~/.openclaw/skills/knowledge-digestion-skill && node scripts/prepare-weekly-digest.js
```

## 文档

- [快速入门](docs/onboarding.md)
- [配置说明](docs/configuration.md)
- [浏览器安装指南](docs/browser-setup.md)
- [故障排除](docs/troubleshooting.md)

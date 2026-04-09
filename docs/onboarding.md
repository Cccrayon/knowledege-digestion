# Onboarding Guide

## 快速开始

运行安装引导脚本：

```bash
cd ~/.openclaw/skills/knowledge-digestion-skill
bash install.sh
```

安装脚本会引导你完成以下配置。

## 安装步骤说明

### Step 1: 依赖检查

检查 Node.js、yt-dlp、ffmpeg 是否已安装。缺少核心依赖会导致部分功能不可用。

### Step 2: 存储路径配置

指定一个文件夹路径，内容会按日期子目录存储：

```
{your_path}/{YYYY-MM-DD}/
└── {platform}_{slug}.md
```

可以是任意文件夹，Obsidian 用户直接填 vault 路径即可。

### Step 3: 浏览器后端配置

小红书和抖音需要浏览器支持。三个选项：

- **OpenClaw 用户** → 选择 OpenClaw Gateway 浏览器（完整支持）
- **独立用户** → 选择 local-playwright（需安装 Playwright）
- **跳过** → 小红书/抖音功能暂不可用，后续可重新配置

### Step 4: 周报投递渠道

- **本地文件（默认）** → 周报保存到 `~/.knowledge-digestion/output/`
- **飞书机器人** → 需要一个飞书机器人的 Webhook URL
- **通用 Webhook** → 任意支持 HTTP POST 的服务

### Step 5: 定时周报（可选）

可选择将周报任务添加到系统 crontab，自动在每周指定时间生成周报。

## 验证安装

```bash
# 测试 GitHub 获取（无需浏览器）
node scripts/ingest.js https://github.com/anthropics/claude-code

# 测试 YouTube 获取
node scripts/ingest.js https://www.youtube.com/watch?v=dQw4w9WgXcQ
```

## 浏览器登录（小红书/抖音用户）

如果配置了浏览器后端，首次使用小红书需要一次性登录：

```bash
node scripts/xiaohongshu-login.js
```

这会在浏览器中打开小红书登录页，用手机扫码即可。登录状态会持久化保存。

详见 [browser-setup.md](./browser-setup.md)。

## Prompt 自定义

如需自定义 AI 分析行为，可将 prompt 文件复制到用户目录进行覆盖：

```bash
# 分析行为自定义
cp prompts/.examples/analyze-content.md ~/.knowledge-digestion/prompts/

# 周报格式自定义
cp prompts/.examples/weekly-digest.md ~/.knowledge-digestion/prompts/
```

## 配置修改

所有配置都在 `~/.knowledge-digestion/config.json`，支持直接编辑或通过自然语言对话修改。

详细说明见 [configuration.md](./configuration.md)。

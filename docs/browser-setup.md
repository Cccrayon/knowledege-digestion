# Browser Setup Guide

小红书、抖音、微信公众号需要浏览器支持才能获取内容。本指南说明如何配置本地 Playwright 浏览器后端。

## 前提条件

- Node.js >= 18
- npm

## 安装步骤

### 1. 安装 Playwright 和 Chromium

```bash
cd ~/.openclaw/skills/knowledge-digestion-skill
npm install playwright
npx playwright install chromium
```

### 2. 启动本地浏览器服务器

```bash
node scripts/local-browser-server.js
```

服务器会启动在 `http://127.0.0.1:28475`，与 OpenClaw Gateway 使用相同端口，脚本无需修改。

后台运行（Linux/macOS）：
```bash
nohup node scripts/local-browser-server.js > ~/.knowledge-digestion/browser-server.log 2>&1 &
```

停止服务器：
```bash
kill $(lsof -ti:28475)
```

### 3. 配置 skill 使用 local-playwright

编辑 `~/.knowledge-digestion/config.json`：

```json
{
  "browser": {
    "backend": "local-playwright",
    "gateway_url": "http://127.0.0.1:28475",
    "gateway_token": ""
  }
}
```

### 4. 验证安装

```bash
# 检查浏览器是否运行
curl -s http://127.0.0.1:28475/browser/status
# 应返回: {"running":true}

# 测试小红书登录
node scripts/xiaohongshu-login.js
```

## 小红书登录

首次使用小红书需要一次性扫码登录：

```bash
node scripts/xiaohongshu-login.js
```

流程：
1. 脚本自动打开浏览器并导航到小红书登录页
2. 在终端看到二维码，用小红书 App 扫码
3. 在手机上确认登录
4. 登录状态自动保存到 `~/.knowledge-digestion/browser-data/openclaw/`

登录状态持久化，每次运行 `xiaohongshu-fetch.js` 自动使用，无需重复登录。

## 抖音登录

抖音部分功能（如获取视频 URL）需要登录，但大多数内容通过 yt-dlp 直接可获取，无需登录。

如有需要，在浏览器中手动访问 `https://www.douyin.com` 并扫码登录即可。

## 数据目录

浏览器数据保存在 `~/.knowledge-digestion/browser-data/openclaw/`。

如需重置浏览器状态（清除登录等），删除该目录后重新运行 `local-browser-server.js` 即可。

## 故障排除

### 端口被占用

```
[local-browser] Port 28475 is already in use.
```

解决方法：
```bash
# 查找并停止占用进程
lsof -i :28475
kill <PID>

# 或使用其他端口
node scripts/local-browser-server.js --port=28476
# 然后修改 config.json 中的 local_port 为 28476
```

### Chromium 下载失败

```bash
# 使用国内镜像
PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST=https://npmmirror.com/mirrors npx playwright install chromium
```

### 扫码后登录失败

1. 检查时间是否正确（系统时钟偏差过大会导致扫码失败）
2. 清除浏览器数据后重试：`rm -rf ~/.knowledge-digestion/browser-data`
3. 重新运行 `node scripts/xiaohongshu-login.js`

## OpenClaw 用户

OpenClaw 用户无需安装 Playwright，直接使用内置 Gateway 浏览器：

确保 `~/.knowledge-digestion/config.json` 中：

```json
{
  "browser": {
    "backend": "openclaw-gateway"
  }
}
```

Gateway 浏览器由 OpenClaw 系统管理，无需手动启动或配置。

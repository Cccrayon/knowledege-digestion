#!/bin/bash
# install.sh — Knowledge Digestion Skill 独立安装引导
#
# 适用对象：任何 Claude Code 用户，无需 OpenClaw 环境。
# OpenClaw 用户同样适用，已有的 openclaw.json 配置会保留并自动回退。
#
# 用法: ./install.sh

set -e

SKILL_DIR="$(cd "$(dirname "$0")" && pwd)"
USER_DIR="$HOME/.knowledge-digestion"
CONFIG_FILE="$USER_DIR/config.json"

# ─── 颜色输出 ────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'
CYAN='\033[0;36m'; BOLD='\033[1m'; RESET='\033[0m'

info()    { echo -e "${BLUE}[info]${RESET} $1"; }
warn()    { echo -e "${YELLOW}[warn]${RESET} $1"; }
success() { echo -e "${GREEN}[✓]${RESET} $1"; }
error()   { echo -e "${RED}[✗]${RESET} $1"; }
prompt()  { echo -ne "${CYAN}[?]\033[0m $1"; }
section() { echo -e "\n${BOLD}━━━ $1 ━━━${RESET}"; }

# ─── 检测 OpenClaw 环境 ───────────────────────────────────────────────────────
detect_openclaw() {
  [[ -f "$HOME/.openclaw/openclaw.json" ]]
}

# ─── 依赖检查 ────────────────────────────────────────────────────────────────
check_dependencies() {
  section "Step 1: 检查系统依赖"

  local missing=()

  if ! command -v node &>/dev/null; then
    missing+=("Node.js (https://nodejs.org)")
  else
    local node_ver=$(node -v | tr -d 'v')
    local major=$(echo "$node_ver" | cut -d. -f1)
    if [[ "$major" -lt 18 ]]; then
      warn "Node.js 版本过低 ($node_ver)，建议 >= 18"
    else
      success "Node.js $node_ver"
    fi
  fi

  if ! command -v yt-dlp &>/dev/null; then
    missing+=("yt-dlp (brew install yt-dlp / pip install yt-dlp)")
  else
    success "yt-dlp ($(yt-dlp --version | head -1))"
  fi

  if ! command -v ffmpeg &>/dev/null; then
    missing+=("ffmpeg (brew install ffmpeg)")
  else
    success "ffmpeg ($(ffmpeg -version 2>&1 | head -1 | cut -d' ' -f3))"
  fi

  if ! command -v gh &>/dev/null; then
    warn "gh CLI 未安装（GitHub 高速访问需要，暂不影响其他功能）"
  else
    success "gh CLI"
  fi

  if ! command -v python3 &>/dev/null; then
    warn "Python3 未安装（视频转写需要，建议安装）"
  else
    success "Python3"
  fi

  if [[ ${#missing[@]} -gt 0 ]]; then
    echo ""
    warn "以下依赖未安装，功能可能受影响："
    for item in "${missing[@]}"; do
      echo "  • $item"
    done
    echo ""
    prompt "是否继续安装？（回车跳过，Ctrl+C 退出）"
    read -r
  else
    success "所有核心依赖已安装"
  fi
}

# ─── 创建目录结构 ────────────────────────────────────────────────────────────
setup_directories() {
  section "Step 2: 创建配置目录"
  mkdir -p "$USER_DIR/prompts"
  mkdir -p "$USER_DIR/output"
  mkdir -p "$USER_DIR/browser-data"
  success "目录已创建: $USER_DIR/"
  info "配置: $CONFIG_FILE"
  info "输出: $USER_DIR/output/"
}

# ─── 配置存储路径 ─────────────────────────────────────────────────────────────
configure_storage() {
  section "Step 3: 配置存储路径"
  prompt "Markdown 文件夹路径（直接回车使用默认）: "
  printf "${YELLOW}[默认: ~/Documents/Notes/knowledge-digestion]${RESET}: "
  read -r storage_path
  storage_path=${storage_path:-~/Documents/Notes/knowledge-digestion}
  success "存储路径: $storage_path"
  echo "$storage_path"
}

# ─── 配置浏览器后端 ──────────────────────────────────────────────────────────
configure_browser() {
  section "Step 4: 配置浏览器后端"
  echo "小红书、抖音、微信公众号需要浏览器支持。"
  echo ""

  if detect_openclaw; then
    info "检测到 OpenClaw 环境，将使用内置 Gateway 浏览器（完整支持）。"
    echo ""
    echo -e "  ${GREEN}1)${RESET} 使用 OpenClaw Gateway 浏览器（推荐）"
    echo -e "  ${YELLOW}2)${RESET} 使用本地 Playwright（需额外安装）"
    echo -e "  ${YELLOW}3)${RESET} 不安装（小红书/抖音功能不可用）"
  else
    echo -e "  ${GREEN}1)${RESET} 安装本地 Playwright（小红书/抖音可用，推荐）"
    echo -e "  ${YELLOW}2)${RESET} 跳过（小红书/抖音功能不可用，后续可重新配置）"
  fi
  echo ""

  local choice
  prompt "请选择 [1]: "
  read -r choice

  case "$choice" in
    1|"")
      if detect_openclaw; then
        echo "openclaw-gateway"
      else
        echo "local-playwright"
      fi
      ;;
    2) echo "local-playwright" ;;
    3) echo "none" ;;
    *) echo "none" ;;
  esac
}

install_playwright() {
  info "正在安装 Playwright..."
  if command -v npm &>/dev/null; then
    cd "$SKILL_DIR" && npm install playwright --save-dev 2>&1 | tail -3
    npx playwright install chromium 2>&1 | tail -5
    success "Playwright 安装完成"
  else
    warn "npm 不可用，请手动运行: npm install playwright && npx playwright install chromium"
  fi
}

# ─── 配置投递渠道 ────────────────────────────────────────────────────────────
configure_delivery() {
  section "Step 5: 配置周报投递渠道"
  echo -e "  ${GREEN}1)${RESET} 本地文件（默认，适合大多数人）"
  echo -e "  ${YELLOW}2)${RESET} 飞书机器人 Webhook"
  echo -e "  ${YELLOW}3)${RESET} 通用 HTTP Webhook"
  echo ""

  local choice
  prompt "请选择 [1]: "
  read -r choice

  case "$choice" in
    1|"")   echo "file" ;;
    2) echo "feishu-webhook" ;;
    3) echo "webhook" ;;
    *) echo "file" ;;
  esac
}

configure_feishu_webhook() {
  prompt "请输入飞书机器人 Webhook URL: "
  read -r webhook_url
  if [[ -z "$webhook_url" ]]; then
    warn "未输入 URL，回退到本地文件模式"
    echo "file"
  else
    echo "$webhook_url"
  fi
}

configure_generic_webhook() {
  prompt "请输入 Webhook URL: "
  read -r webhook_url
  if [[ -z "$webhook_url" ]]; then
    warn "未输入 URL，回退到本地文件模式"
    echo "file"
  else
    echo "$webhook_url"
  fi
}

# ─── 配置定时周报 ────────────────────────────────────────────────────────────
configure_cron() {
  section "Step 6: 配置定时周报（可选）"
  echo "可将此 skill 的周报任务添加到系统 crontab。"
  echo "如需跳过，直接回车即可。"
  echo ""

  prompt "周报发送时间（回车默认: 每周一 09:30）: "
  read -r cron_time
  cron_time=${cron_time:-"0 9 * * 1"}

  prompt "添加 crontab 任务？[y/N]: "
  read -r add_cron

  if [[ "$add_cron" =~ ^[Yy]$ ]]; then
    local skill_dir_esc=$(echo "$SKILL_DIR" | sed 's/\//\\\//g')
    # Build cron line — runs prepare-weekly-digest.js and outputs to file
    local cron_cmd="cd $SKILL_DIR && node scripts/prepare-weekly-digest.js > /dev/null 2>&1"
    (crontab -l 2>/dev/null | grep -v "knowledge-digestion"; echo "$cron_time $cron_cmd") | crontab -
    success "Crontab 任务已添加: $cron_time"
    info "查看: crontab -l | grep knowledge-digestion"
  else
    info "跳过 crontab 配置"
  fi
}

# ─── 生成配置文件 ────────────────────────────────────────────────────────────
generate_config() {
  section "Step 7: 生成配置文件"

  local storage_path="$1"
  local browser_backend="$2"
  local delivery_channel="$3"
  local feishu_webhook="$4"
  local webhook_url="$5"

  # Read default config
  local default_config="$SKILL_DIR/config/default-config.json"

  # Update with interactive choices using python3 or node
  node -e "
const fs = require('fs');
const path = require('path');
const cfg = JSON.parse(fs.readFileSync('$default_config', 'utf8'));
cfg.storage = cfg.storage || {};
cfg.storage.base_path = '$storage_path';
cfg.browser = cfg.browser || {};
cfg.browser.backend = '$browser_backend';
cfg.delivery = cfg.delivery || {};
cfg.delivery.channel = '$delivery_channel';
if ('$feishu_webhook') cfg.delivery.feishu_webhook_url = '$feishu_webhook';
if ('$webhook_url') cfg.delivery.webhook_url = '$webhook_url';
cfg.onboardingComplete = true;
fs.writeFileSync('$CONFIG_FILE', JSON.stringify(cfg, null, 2));
console.log('Config written');
" 2>&1 || {
    # Fallback: just copy and patch with sed
    cp "$default_config" "$CONFIG_FILE"
    sed -i.bak \
      -e "s|~/Documents/Notes/knowledge-digestion|$storage_path|g" \
      -e "s|\"backend\": \"none\"|\"backend\": \"$browser_backend\"|" \
      -e "s|\"channel\": \"file\"|\"channel\": \"$delivery_channel\"|" \
      "$CONFIG_FILE"
  }

  success "配置文件已生成: $CONFIG_FILE"
}

# ─── 复制 prompt 模板 ────────────────────────────────────────────────────────
copy_prompts() {
  if [[ -d "$SKILL_DIR/prompts" ]]; then
    mkdir -p "$USER_DIR/prompts/.examples"
    for pf in "$SKILL_DIR/prompts"/*.md; do
      [[ -f "$pf" ]] || continue
      bp=$(basename "$pf")
      cp "$pf" "$USER_DIR/prompts/.examples/$bp"
    done
    info "Prompt 模板示例: $USER_DIR/prompts/.examples/"
  fi
}

# ─── 设置权限 ────────────────────────────────────────────────────────────────
setup_permissions() {
  chmod +x "$SKILL_DIR/scripts"/*.js 2>/dev/null || true
  chmod +x "$SKILL_DIR/scripts"/*.py 2>/dev/null || true
  chmod +x "$SKILL_DIR/scripts"/*.sh 2>/dev/null || true
}

# ─── 验证安装 ────────────────────────────────────────────────────────────────
verify_installation() {
  section "验证安装"
  info "运行测试: node $SKILL_DIR/scripts/ingest.js https://github.com/anthropics/claude-code"
  echo ""

  if [[ -f "$CONFIG_FILE" ]]; then
    success "配置文件已就位"
  fi

  setup_permissions
  success "权限已设置"

  echo ""
  echo -e "${BOLD}安装完成！${RESET}"
  echo ""
  echo "下一步："
  echo "  1. 运行测试: node $SKILL_DIR/scripts/ingest.js https://github.com/anthropics/claude-code"
  echo "  2. 配置浏览器（小红书/抖音）: 参考 docs/browser-setup.md"
  echo "  3. 查看文档: docs/onboarding.md"
  echo ""
  echo "配置文件位置: $CONFIG_FILE"
  echo ""
}

# ─── 主流程 ──────────────────────────────────────────────────────────────────

echo ""
echo -e "${BOLD}╔═══════════════════════════════════════════════════╗${RESET}"
echo -e "${BOLD}║   Knowledge Digestion Skill — 安装引导            ║${RESET}"
echo -e "${BOLD}╚═══════════════════════════════════════════════════╝${RESET}"
echo ""

if [[ -f "$CONFIG_FILE" ]]; then
  warn "配置文件已存在: $CONFIG_FILE"
  prompt "是否重新初始化？[y/N]: "
  read -r reuse
  if [[ ! "$reuse" =~ ^[Yy]$ ]]; then
    info "保留现有配置，安装完成"
    exit 0
  fi
fi

check_dependencies
setup_directories

storage_path=$(configure_storage)

browser_backend=$(configure_browser)

if [[ "$browser_backend" == "local-playwright" ]] && ! detect_openclaw; then
  install_playwright
fi

delivery_channel=$(configure_delivery)
feishu_webhook=""
webhook_url=""

if [[ "$delivery_channel" == "feishu-webhook" ]]; then
  feishu_webhook=$(configure_feishu_webhook)
elif [[ "$delivery_channel" == "webhook" ]]; then
  webhook_url=$(configure_generic_webhook)
fi

configure_cron
generate_config "$storage_path" "$browser_backend" "$delivery_channel" "$feishu_webhook" "$webhook_url"
copy_prompts
verify_installation

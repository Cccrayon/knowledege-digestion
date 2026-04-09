#!/usr/bin/env node
/**
 * browser-backend.js — 浏览器后端统一抽象层
 *
 * 支持三种后端：
 *   none           — 不启动浏览器（受限于小红书/抖音/微信）
 *   openclaw-gateway — OpenClaw 内置 Gateway 浏览器
 *   local-playwright — 本地 Playwright HTTP 服务器（需先运行 local-browser-server.js）
 *
 * 所有需要浏览器的脚本引入此模块即可，无需关心具体实现。
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULT_GW_PORT = 28475;

// ─── Config loading ──────────────────────────────────────────────────────────

function loadSkillConfig() {
  try {
    return JSON.parse(fs.readFileSync(
      path.join(os.homedir(), '.knowledge-digestion', 'config.json'), 'utf8'
    ));
  } catch { return null; }
}

function loadOpenClawConfig() {
  try {
    return JSON.parse(fs.readFileSync(
      path.join(os.homedir(), '.openclaw', 'openclaw.json'), 'utf8'
    ));
  } catch { return null; }
}

function detectBackend() {
  const cfg = loadSkillConfig();
  if (cfg?.browser?.backend) return cfg.browser.backend;
  // 尝试检测 OpenClaw Gateway 是否可用
  if (loadOpenClawConfig()) return 'openclaw-gateway';
  return 'none';
}

// ─── Backend resolution ───────────────────────────────────────────────────────

function resolveConfig() {
  const cfg = loadSkillConfig();
  const openclawCfg = loadOpenClawConfig();

  const backend = detectBackend();

  if (backend === 'local-playwright') {
    return {
      backend: 'local-playwright',
      url: cfg.browser.local_port
        ? `http://127.0.0.1:${cfg.browser.local_port}`
        : `http://127.0.0.1:${DEFAULT_GW_PORT}`,
      token: cfg.browser.gateway_token || '',
    };
  }

  if (backend === 'openclaw-gateway') {
    return {
      backend: 'openclaw-gateway',
      url: 'http://127.0.0.1:28475',
      token: openclawCfg?.gateway?.auth?.token || '',
    };
  }

  return { backend: 'none', url: null, token: null };
}

// ─── HTTP client ─────────────────────────────────────────────────────────────

function apiReq(method, gatewayUrl, endpoint, body, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    try {
      const urlObj = new URL(endpoint, gatewayUrl);
      const lib = urlObj.protocol === 'https:' ? https : http;
      const req = lib.request({
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname + urlObj.search,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(gatewayUrl.token ? { 'Authorization': `Bearer ${gatewayUrl.token}` } : {})
        }
      }, res => {
        let d = '';
        res.on('data', c => d += c);
        res.on('end', () => {
          try { resolve(JSON.parse(d)); } catch { resolve(d); }
        });
      });
      req.on('error', reject);
      req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error(`timeout after ${timeoutMs}ms`)); });
      if (body) req.write(JSON.stringify(body));
      req.end();
    } catch (e) { reject(e); }
  });
}

// ─── Main API ────────────────────────────────────────────────────────────────

const gConfig = resolveConfig();

/**
 * 检查浏览器是否可用（running）。返回布尔值。
 */
async function isBrowserAvailable() {
  if (gConfig.backend === 'none') return false;
  try {
    const res = await apiReq('GET', gConfig, '/browser/status', null, 5000);
    return !!(res && res.running);
  } catch { return false; }
}

/**
 * 执行 JavaScript 表达式。
 * @param {string} fn — 要执行的 JS 表达式（不含 function 包装）
 * @param {number} timeoutMs
 * @returns {Promise<any>} result?.result
 */
async function evaluateJS(fn, timeoutMs = 15000) {
  if (gConfig.backend === 'none') return null;
  try {
    const result = await apiReq('POST', gConfig, '/act?profile=openclaw',
      { kind: 'evaluate', fn }, timeoutMs);
    return result?.result ?? null;
  } catch { return null; }
}

/**
 * 等待浏览器启动（若未启动则触发启动）。
 */
async function ensureBrowser() {
  if (gConfig.backend === 'none') return false;
  const running = await isBrowserAvailable();
  if (running) return true;
  try {
    await apiReq('POST', gConfig, '/start?profile=openclaw', {}, 5000);
    await new Promise(r => setTimeout(r, 5000));
    return true;
  } catch { return false; }
}

/**
 * 导航到指定 URL。
 */
async function navigate(url) {
  if (gConfig.backend === 'none') return false;
  try {
    await apiReq('POST', gConfig, '/navigate?profile=openclaw', { url }, 30000);
    return true;
  } catch { return false; }
}

/**
 * 获取 Cookie（用于登录检测）。
 */
async function getCookies() {
  if (gConfig.backend === 'none') return [];
  try {
    const res = await apiReq('GET', gConfig, '/cookies?profile=openclaw', null, 10000);
    return res?.cookies || [];
  } catch { return []; }
}

/**
 * 获取当前浏览器后端类型。
 */
function getBackendType() {
  return gConfig.backend;
}

module.exports = {
  isBrowserAvailable,
  evaluateJS,
  ensureBrowser,
  navigate,
  getCookies,
  getBackendType,
  resolveConfig,
};

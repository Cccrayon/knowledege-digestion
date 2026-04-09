#!/usr/bin/env node
/**
 * xiaohongshu-login.js — 小红书一次性登录（Gateway 浏览器）
 *
 * 用途：首次使用 xiaohongshu-fetch.js 前，运行此脚本完成登录。
 *       登录 Cookie 保存在 Gateway 浏览器 profile 中，后续自动使用。
 *
 * 使用：node scripts/xiaohongshu-login.js
 */

const http = require('http');
const fs = require('fs');

const GW_PORT = 28475;
function _loadGatewayToken() {
  // 1. Skill config（独立用户）
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.knowledge-digestion', 'config.json'), 'utf8'));
    if (cfg.browser?.gateway_token) return cfg.browser.gateway_token;
  } catch {}
  // 2. OpenClaw config（向下兼容）
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.openclaw', 'openclaw.json'), 'utf8'));
    return cfg.gateway?.auth?.token || '';
  } catch {}
  return '';
}
const GW_TOKEN = _loadGatewayToken();

function apiReq(method, path, body, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: '127.0.0.1', port: GW_PORT, path, method,
      headers: { 'Authorization': `Bearer ${GW_TOKEN}`, 'Content-Type': 'application/json' }
    };
    const req = http.request(opts, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve(d); } });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function evaluateJS(fn) {
  const result = await apiReq('POST', '/act?profile=openclaw', { kind: 'evaluate', fn });
  return result?.result ?? null;
}

async function main() {
  console.log('═══════════════════════════════════════════════');
  console.log('  小红书 Gateway 浏览器 — 一次性登录');
  console.log('═══════════════════════════════════════════════\n');

  // 1. 确保浏览器运行
  const status = await apiReq('GET', '/?profile=openclaw');
  if (!status?.running) {
    console.log('启动浏览器...');
    await apiReq('POST', '/start?profile=openclaw', {});
    await new Promise(r => setTimeout(r, 5000));
  }
  console.log('✓ 浏览器已运行\n');

  // 2. 检查是否已登录
  await apiReq('POST', '/navigate?profile=openclaw', { url: 'https://www.xiaohongshu.com' });
  await new Promise(r => setTimeout(r, 4000));

  const loginCheck = await evaluateJS(`
    (() => {
      const state = window.__INITIAL_STATE__;
      const userId = state?.user?.userInfo?.userid || state?.user?.id;
      return JSON.stringify({ isLoggedIn: !!userId, userId: userId || null });
    })()
  `);

  if (loginCheck) {
    const { isLoggedIn, userId } = typeof loginCheck === 'string' ? JSON.parse(loginCheck) : loginCheck;
    if (isLoggedIn) {
      console.log(`✅ 已登录！用户 ID: ${userId}`);
      console.log('\nxiaohongshu-fetch.js 现在可以正常使用。');
      return;
    }
  }

  // 3. 导航到登录页
  console.log('跳转到登录页面...');
  await apiReq('POST', '/navigate?profile=openclaw', {
    url: 'https://www.xiaohongshu.com/login'
  });
  await new Promise(r => setTimeout(r, 3000));

  console.log('\n┌─────────────────────────────────────────────┐');
  console.log('│  请在 Gateway 浏览器中完成以下操作：          │');
  console.log('│                                               │');
  console.log('│  1. 打开 Claude Code 浏览器窗口               │');
  console.log('│     (或 http://127.0.0.1:28475 的控制页面)    │');
  console.log('│  2. 用手机扫描页面上的二维码                   │');
  console.log('│  3. 在手机上确认登录                           │');
  console.log('│                                               │');
  console.log('│  等待中... (最多 3 分钟)                       │');
  console.log('└─────────────────────────────────────────────┘\n');

  // 4. 轮询登录状态
  const maxWait = 180000; // 3 分钟
  const interval = 3000;
  let elapsed = 0;

  while (elapsed < maxWait) {
    await new Promise(r => setTimeout(r, interval));
    elapsed += interval;

    try {
      const check = await evaluateJS(`
        (() => {
          const state = window.__INITIAL_STATE__;
          const userId = state?.user?.userInfo?.userid || state?.user?.id;
          const hasQR = !!document.querySelector('.qrcode-img, .scan-qrcode-wrapper');
          return JSON.stringify({ isLoggedIn: !!userId, userId: userId || null, hasQR });
        })()
      `);

      if (check) {
        const { isLoggedIn, userId, hasQR } = typeof check === 'string' ? JSON.parse(check) : check;

        if (isLoggedIn) {
          console.log(`\n✅ 登录成功！用户 ID: ${userId}`);
          console.log('\n小红书会话已保存到 Gateway 浏览器 profile。');
          console.log('xiaohongshu-fetch.js 现在可以完全自动化运行。');
          return;
        }

        const dots = '.'.repeat((elapsed / interval) % 4);
        process.stdout.write(`\r等待扫码${dots}    `);
      }
    } catch {}
  }

  console.log('\n\n⚠️  等待超时。请重新运行此脚本再次尝试。');
  process.exit(1);
}

main().catch(e => {
  console.error('错误:', e.message);
  process.exit(1);
});

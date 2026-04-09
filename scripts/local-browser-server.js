#!/usr/bin/env node
/**
 * local-browser-server.js — 本地 Playwright HTTP 服务器
 *
 * 模拟 OpenClaw Gateway 的 /act API，使小红书/抖音脚本可以独立运行。
 *
 * 启动: node scripts/local-browser-server.js [--port 28475]
 * 停止: kill $(lsof -ti:28475)
 *
 * API 兼容（与 Gateway 一致）：
 *   GET  /browser/status        → { running: bool }
 *   POST /start?profile=openclaw  → {}
 *   POST /navigate?profile=openclaw → { url }
 *   POST /act?profile=openclaw    → { kind, fn }  → { result }
 *   GET  /cookies?profile=openclaw → { cookies: [] }
 */

const http = require('http');
const { chromium } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');

// ─── CLI args ────────────────────────────────────────────────────────────────

const PORT = parseInt(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || '28475', 10);
const PROFILE = 'openclaw';
const USER_DATA_DIR = path.join(os.homedir(), '.knowledge-digestion', 'browser-data', PROFILE);

// ─── Global browser instance ─────────────────────────────────────────────────

let browser = null;
let context = null;

async function getContext() {
  if (!browser) {
    await fs.promises.mkdir(USER_DATA_DIR, { recursive: true });
    browser = await chromium.launchPersistentContext(USER_DATA_DIR, {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
  }
  if (!context) {
    context = await browser.newContext();
  }
  return context;
}

async function closeBrowser() {
  if (context) { await context.close(); context = null; }
  if (browser) { await browser.close(); browser = null; }
}

// ─── HTTP server ─────────────────────────────────────────────────────────────

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => d += c);
    req.on('end', () => {
      try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;
  const profile = url.searchParams.get('profile');

  // CORS preflight
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }

  res.setHeader('Content-Type', 'application/json');

  try {
    // GET /browser/status
    if (req.method === 'GET' && pathname === '/browser/status') {
      const ctx = await getContext().catch(() => null);
      res.writeHead(200);
      res.end(JSON.stringify({ running: !!ctx }));
      return;
    }

    // POST /start
    if (req.method === 'POST' && pathname === `/start?profile=${PROFILE}`) {
      await getContext();
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // POST /navigate
    if (req.method === 'POST' && pathname === `/navigate?profile=${PROFILE}`) {
      const body = await parseBody(req);
      const ctx = await getContext();
      const page = ctx.pages()[0] || await ctx.newPage();
      await page.goto(body.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // POST /act — 核心 evaluate 接口
    if (req.method === 'POST' && pathname === `/act?profile=${PROFILE}`) {
      const body = await parseBody(req);
      const ctx = await getContext();
      const page = ctx.pages()[0];
      if (!page) throw new Error('no page');

      if (body.kind === 'evaluate') {
        const result = await page.evaluate(`() => { ${body.fn} }`);
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, result }));
        return;
      }

      if (body.kind === 'wait') {
        if (body.loadState) {
          await page.waitForLoadState(body.loadState, { timeout: body.timeoutMs || 20000 });
        }
        if (body.fn) {
          await page.waitForFunction(`() => { ${body.fn} }`, { timeout: body.timeoutMs || 20000 });
        }
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.writeHead(200);
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // GET /cookies
    if (req.method === 'GET' && pathname === `/cookies?profile=${PROFILE}`) {
      const ctx = await getContext();
      const page = ctx.pages()[0];
      const cookies = page ? await page.context().cookies() : [];
      res.writeHead(200);
      res.end(JSON.stringify({ cookies }));
      return;
    }

    // Default
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'not found' }));
  } catch (e) {
    res.writeHead(500);
    res.end(JSON.stringify({ error: e.message }));
  }
}

const server = http.createServer(handleRequest);

async function main() {
  // Check if port is in use
  const { default: net } = require('net');
  const isOccupied = await new Promise(r => {
    const s = net.createServer();
    s.once('error', () => r(true));
    s.once('listening', () => { s.close(); r(false); });
    s.listen(PORT, '127.0.0.1');
  });

  if (isOccupied) {
    console.error(`[local-browser] Port ${PORT} is already in use. Is the server already running?`);
    process.exit(1);
  }

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[local-browser] Playwright server running at http://127.0.0.1:${PORT}`);
    console.log(`[local-browser] Profile data: ${USER_DATA_DIR}`);
    console.log(`[local-browser] Stop with: kill $(lsof -ti:${PORT})`);
  });

  process.on('SIGINT', async () => {
    console.log('\n[local-browser] Shutting down...');
    await closeBrowser();
    server.close();
    process.exit(0);
  });
}

main().catch(e => { console.error(e); process.exit(1); });

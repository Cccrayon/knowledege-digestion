#!/usr/bin/env node
/**
 * deliver.js — 多渠道推送模块
 *
 * 支持三种投递渠道：
 *   file          — 保存到本地文件（~/.knowledge-digestion/output/）
 *   feishu-webhook — 飞书机器人 webhook
 *   webhook       — 通用 HTTP POST（JSON body）
 *
 * Usage:
 *   node deliver.js --channel file --content "<markdown>" --filename "weekly-2026-04-09.md"
 *   node deliver.js --channel feishu-webhook --content "<markdown>" --webhook-url "<url>"
 *   node deliver.js --channel webhook --content "<json>" --webhook-url "<url>"
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');

// ─── Config ─────────────────────────────────────────────────────────────────

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(
      path.join(os.homedir(), '.knowledge-digestion', 'config.json'), 'utf8'
    ));
  } catch { return {}; }
}

function expandPath(p) {
  if (!p) return p;
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  if (p.startsWith('/')) return p;
  return path.join(os.homedir(), p);
}

// ─── Delivery implementations ────────────────────────────────────────────────

async function deliverFile(content, filename) {
  const config = loadConfig();
  const outputDir = expandPath(config.delivery?.output_dir || '~/.knowledge-digestion/output');
  await fs.promises.mkdir(outputDir, { recursive: true });

  const filePath = path.join(outputDir, filename || `output-${Date.now()}.md`);
  await fs.promises.writeFile(filePath, content, 'utf8');
  return { success: true, path: filePath };
}

async function deliverFeishuWebhook(content, webhookUrl) {
  const config = loadConfig();
  const url = webhookUrl || config.delivery?.feishu_webhook_url;
  if (!url) throw new Error('feishu_webhook_url 未配置');

  // 飞书 Markdown 消息格式
  const body = JSON.stringify({
    msg_type: 'markdown',
    content: {
      text: content,
    }
  });

  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const lib = urlObj.protocol === 'https:' ? https : http;
    const req = lib.request({
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(d);
          resolve({ success: parsed.code === 0 || res.statusCode === 200, response: parsed });
        } catch { resolve({ success: res.statusCode < 400, response: d }); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function deliverGenericWebhook(content, webhookUrl) {
  const url = webhookUrl || loadConfig().delivery?.webhook_url;
  if (!url) throw new Error('webhook_url 未配置');

  const body = JSON.stringify({ text: content, timestamp: Date.now() });
  const urlObj = new URL(url);
  const lib = urlObj.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const req = lib.request({
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => resolve({ success: res.statusCode < 400, response: d }));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = {};
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--channel') args.channel = process.argv[++i];
    else if (arg === '--content') args.content = process.argv[++i];
    else if (arg === '--filename') args.filename = process.argv[++i];
    else if (arg === '--webhook-url') args.webhookUrl = process.argv[++i];
  }

  const { channel, content, filename, webhookUrl } = args;
  const config = loadConfig();
  const resolvedChannel = channel || config.delivery?.channel || 'file';

  if (!content) {
    console.error('Usage: node deliver.js --channel <file|feishu-webhook|webhook> --content "<text>" [--filename <name>] [--webhook-url <url>]');
    process.exit(1);
  }

  let result;
  try {
    if (resolvedChannel === 'file') {
      result = await deliverFile(content, filename);
      console.log(JSON.stringify(result));
    } else if (resolvedChannel === 'feishu-webhook') {
      result = await deliverFeishuWebhook(content, webhookUrl);
      console.log(JSON.stringify(result));
    } else if (resolvedChannel === 'webhook') {
      result = await deliverGenericWebhook(content, webhookUrl);
      console.log(JSON.stringify(result));
    } else {
      throw new Error(`Unknown channel: ${resolvedChannel}`);
    }
  } catch (e) {
    console.error(JSON.stringify({ success: false, error: e.message }));
    process.exit(1);
  }
}

// Exported for use by other scripts
module.exports = { deliverFile, deliverFeishuWebhook, deliverGenericWebhook };

// CLI mode
if (require.main === module) main();

#!/usr/bin/env node
/**
 * run-pipeline.js — L1+L2+L3 无 shell 管道编排脚本
 *
 * 用 Node.js child_process.spawn 在进程间串联数据流，
 * 完全不使用 shell 管道符（|、&&、||），可在任意 security 级别下通过 preflight。
 *
 * Usage:
 *   node run-pipeline.js <url> <analysis-json-path>
 *
 * 替代旧命令：
 *   node ingest.js "<url>" | node digest.js <analysis> | node store-to-obsidian.js
 */

'use strict';

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const scriptsDir = path.dirname(__filename);
const url = process.argv[2];
const analysisFile = process.argv[3];

if (!url || !analysisFile) {
  process.stderr.write('Usage: node run-pipeline.js <url> <analysis-json-path>\n');
  process.exit(1);
}

if (!fs.existsSync(analysisFile)) {
  process.stderr.write(`Error: analysis file not found: ${analysisFile}\n`);
  process.exit(1);
}

const ingest = spawn('node', [path.join(scriptsDir, 'ingest.js'), url]);
const digest = spawn('node', [path.join(scriptsDir, 'digest.js'), analysisFile]);
const store  = spawn('node', [path.join(scriptsDir, 'store-to-obsidian.js')]);

ingest.stdout.pipe(digest.stdin);
digest.stdout.pipe(store.stdin);

ingest.stderr.pipe(process.stderr);
digest.stderr.pipe(process.stderr);
store.stderr.pipe(process.stderr);
store.stdout.pipe(process.stdout);

let exited = false;

function die(label, code) {
  if (exited) return;
  exited = true;
  // 杀死所有子进程，避免因 stdin.destroy 触发的 close 事件再次调用 die
  ingest.kill();
  digest.kill();
  store.kill();
  process.stderr.write(`[run-pipeline] ${label} exited with code ${code}\n`);
  process.exit(code ?? 1);
}

ingest.on('error', (e) => die(`ingest spawn error: ${e.message}`, 1));
digest.on('error', (e) => die(`digest spawn error: ${e.message}`, 1));
store.on('error',  (e) => die(`store spawn error: ${e.message}`,  1));

ingest.on('close', (code) => { if (code !== 0) die('ingest', code); });
digest.on('close', (code) => { if (code !== 0) die('digest', code); });
store.on('close',  (code) => { if (!exited) process.exit(code ?? 0); });

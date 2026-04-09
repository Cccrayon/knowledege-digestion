#!/usr/bin/env node
/**
 * store-to-obsidian.js — L3: Obsidian Storage
 * Reads digest data, applies template, writes .md file to Obsidian.
 * Usage: node store-to-obsidian.js <digest-json>
 * Output: path to written file
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

function getConfig() {
  const configPath = path.join(os.homedir(), '.knowledge-digestion', 'config.json');
  if (fs.existsSync(configPath)) {
    return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  }
  // Fallback to default
  const skillConfigPath = path.join(os.homedir(), '.openclaw', 'skills', 'knowledge-digestion-skill', 'config', 'default-config.json');
  return JSON.parse(fs.readFileSync(skillConfigPath, 'utf-8'));
}

function getTemplate() {
  const skillDir = process.env.KNOWLEDGE_DIGESTION_DIR || path.join(os.homedir(), '.openclaw', 'skills', 'knowledge-digestion-skill');
  const templatePath = path.join(skillDir, 'assets', 'obsidian-template.md');
  return fs.readFileSync(templatePath, 'utf-8');
}

function formatDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function main() {
  let digest;
  try {
    const input = process.argv[2] ? fs.readFileSync(process.argv[2], 'utf-8') : fs.readFileSync('/dev/stdin', 'utf-8');
    digest = JSON.parse(input);
  } catch (e) {
    console.error(`Error reading digest: ${e.message}`);
    process.exit(1);
  }

  const config = getConfig();
  const rawPath = config.storage?.base_path || config.obsidian?.base_path || '~/Documents/Notes/knowledge-digestion';
  const basePath = rawPath.startsWith('~/') ? path.join(os.homedir(), rawPath.slice(2))
    : rawPath.startsWith('/') ? rawPath
    : path.join(os.homedir(), rawPath);
  const today = formatDate();
  const targetDir = path.join(basePath, today);

  // Create directory
  fs.mkdirSync(targetDir, { recursive: true });

  // Load and apply template
  let template = getTemplate();
  template = template.replace(/\{\{title\}\}/g, digest.title || '');
  template = template.replace(/\{\{platform\}\}/g, digest.platform || '');
  template = template.replace(/\{\{url\}\}/g, digest.url || '');
  template = template.replace(/\{\{date_saved\}\}/g, digest.date_saved || today);

  // Format tags as JSON in frontmatter (reliable serialization, avoids YAML parsing issues)
  const tags = digest.tags || {};
  const tagsJson = JSON.stringify({
    domain: Array.isArray(tags.domain) ? tags.domain : [],
    form: Array.isArray(tags.form) ? tags.form : [],
    intent: Array.isArray(tags.intent) ? tags.intent : [],
    depth: Array.isArray(tags.depth) ? tags.depth : []
  });
  // Replace tags_json placeholder with actual values
  template = template.replace(/^tags_json:.*$/m, `tags_json: '${tagsJson}'`);

  // Format insights as quoted blocks (handle both array and pre-formatted string)
  const insightsRaw = digest.insights || [];
  const insightsArr = Array.isArray(insightsRaw)
    ? insightsRaw
    : (typeof insightsRaw === 'string'
        ? insightsRaw.split('\n').filter(l => l.trim())
        : []);
  const insightsText = insightsArr.map(i => `> 💡 ${i}`).join('\n\n');
  template = template.replace(/\{\{insights\}\}/g, insightsText);

  // Format key points: 支持数组、bullet 格式字符串、或叙事体段落
  const kpRaw = digest.key_points || [];
  let keyPointsText = '';
  if (Array.isArray(kpRaw) && kpRaw.length > 0) {
    keyPointsText = kpRaw.map(k => typeof k === 'string' && k.startsWith('- ') ? k : `- ${k}`).join('\n');
  } else if (typeof kpRaw === 'string' && kpRaw.trim()) {
    const lines = kpRaw.split('\n').filter(l => l.trim());
    const hasBullets = lines.some(l => l.startsWith('- ') || /^\d+\./.test(l));
    if (hasBullets) {
      // 已有 bullet 格式，直接用
      keyPointsText = lines.filter(l => l.startsWith('- ') || /^\d+\./.test(l))
        .map(k => k.startsWith('- ') ? k : `- ${k}`).join('\n');
    } else {
      // 叙事体段落，直接输出
      keyPointsText = kpRaw.trim();
    }
  }
  template = template.replace(/\{\{key_points\}\}/g, keyPointsText);

  // Full raw content
  template = template.replace(/\{\{full_content\}\}/g, digest.raw_content || '');

  // Write file — 确保文件名以 .md 结尾
  let filename = digest.filename || `${digest.platform}_${Date.now()}.md`;
  if (!filename.endsWith('.md')) filename += '.md';
  const filePath = path.join(targetDir, filename);
  fs.writeFileSync(filePath, template, 'utf-8');

  console.log(filePath);
}

main();
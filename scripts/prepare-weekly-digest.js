#!/usr/bin/env node
/**
 * prepare-weekly-digest.js — L4: Weekly Digest Preparation
 * Scans recent Obsidian files, extracts metadata + insights, outputs JSON for AI remixing.
 * Usage: node prepare-weekly-digest.js
 * Output: JSON to stdout { items: [{title, platform, url, insights, key_points, date}], stats }
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

function getConfig() {
  const configPath = path.join(os.homedir(), '.knowledge-digestion', 'config.json');
  if (fs.existsSync(configPath)) {
    return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  }
  const skillConfigPath = path.join(os.homedir(), '.openclaw', 'skills', 'knowledge-digestion-skill', 'config', 'default-config.json');
  return JSON.parse(fs.readFileSync(skillConfigPath, 'utf-8'));
}

function parseObsidianFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');

  // Extract frontmatter
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
  if (!fmMatch) return null;

  const fm = {};
  const fmLines = fmMatch[1].split('\n');
  let currentKey = null;
  let inArray = false;

  for (const rawLine of fmLines) {
    const line = rawLine.replace(/\s+#.*$/, ''); // Strip comments
    if (!line.trim()) continue;

    if (inArray) {
      // Inside a YAML list block
      const itemMatch = line.match(/^\s+-\s+(.+)\s*$/);
      if (itemMatch) {
        const val = itemMatch[1].trim().replace(/^["']|["']$/g, '');
        if (fm[currentKey]) fm[currentKey].push(val);
      } else {
        // End of array block
        inArray = false;
      }
    }

    if (!inArray) {
      // key: value (or key: for empty)
      const kvMatch = line.match(/^(\s*)([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*(.*)$/);
      if (kvMatch) {
        const key = kvMatch[2];
        let value = kvMatch[3].trim();

        if (!value || value === '[]') {
          fm[key] = [];
          currentKey = key;
          if (!value) {
            inArray = true; // Multi-line array: items follow on subsequent lines
          }
          // value === '[]' means empty array inline, no items to collect
        } else {
          fm[key] = value.replace(/^["']|["']$/g, '');
        }
      }
    }
  }

  // Extract tags from tags_json (JSON-encoded, reliable) or fallback to individual arrays
  let parsedTags = { domain: [], form: [], intent: [], depth: [] };
  if (fm.tags_json) {
    try {
      parsedTags = JSON.parse(fm.tags_json);
    } catch (e) {
      // Fallback to individual arrays if JSON parse fails
      parsedTags = {
        domain: fm.domain || [],
        form: fm.form || [],
        intent: fm.intent || [],
        depth: fm.depth || []
      };
    }
  }

  // Extract title from frontmatter or first H1
  let title = fm.title || '';
  if (!title) {
    const h1Match = content.match(/^#\s+(.+)$/m);
    title = h1Match ? h1Match[1] : path.basename(filePath, '.md');
  }

  // Extract insights section
  const insightsMatch = content.match(/## 核心洞察\n([\s\S]*?)(?=\n## |\n#|$)/);
  const insightsText = insightsMatch ? insightsMatch[1].trim() : '';

  // Extract key points section
  const kpMatch = content.match(/## 关键要点\n([\s\S]*?)(?=\n## 完整|\n#|$)/);
  const keyPointsText = kpMatch ? kpMatch[1].trim() : '';

  return {
    title,
    platform: fm.source || '',
    url: fm.url || '',
    date: fm.date_saved || '',
    insights: insightsText,
    key_points: keyPointsText,
    tags: parsedTags
  };
}

function getRecentFiles(basePath, days) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffStr = cutoff.toISOString().split('T')[0];

  const files = [];
  if (!fs.existsSync(basePath)) return files;

  const entries = fs.readdirSync(basePath, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name < cutoffStr) continue; // skip old dirs

    const dirPath = path.join(basePath, entry.name);
    const dayFiles = fs.readdirSync(dirPath).filter(f => f.endsWith('.md'));
    for (const file of dayFiles) {
      files.push(path.join(dirPath, file));
    }
  }

  return files;
}

function main() {
  const config = getConfig();
  const rawPath = config.storage?.base_path || config.obsidian?.base_path || '~/Documents/Notes/knowledge-digestion';
  const basePath = rawPath.startsWith('~/') ? path.join(os.homedir(), rawPath.slice(2))
    : rawPath.startsWith('/') ? rawPath
    : path.join(os.homedir(), rawPath);
  const lookbackDays = config.weekly_review?.lookback_days || 7;

  const recentFiles = getRecentFiles(basePath, lookbackDays);
  const items = recentFiles.map(f => parseObsidianFile(f)).filter(Boolean);

  // Group by primary (first) domain tag to avoid duplicate items across groups.
  // Final AI clustering happens in SKILL.md L4; this is a pre-grouping hint.
  const domains = {};
  items.forEach(item => {
    const domainTags = item.tags?.domain || [];
    const primaryDomain = domainTags.length > 0 ? domainTags[0] : 'general';
    if (!domains[primaryDomain]) domains[primaryDomain] = [];
    domains[primaryDomain].push(item);
  });

  const result = {
    date_range: {
      start: new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      end: new Date().toISOString().split('T')[0]
    },
    stats: {
      total_items: items.length,
      domains_count: Object.keys(domains).length
    },
    items,
    domains,
    config // Echo back for AI remixing
  };

  console.log(JSON.stringify(result, null, 2));
}

main();
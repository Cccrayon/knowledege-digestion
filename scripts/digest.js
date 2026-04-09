#!/usr/bin/env node
/**
 * digest.js — L2: Data Merger
 * Reads L1 output from stdin, merges with AI analysis results from <analysis-json>,
 * outputs combined structured digest for Obsidian storage.
 *
 * Usage:
 *   echo <l1-json> | node digest.js <analysis-json>
 *   cat <l1-json> | node digest.js <analysis-json>
 *
 * <analysis-json> contains AI analysis fields: insights, key_points, tags, filename
 * (produced by the agent after reading prompts/analyze-content.md)
 *
 * Output: JSON to stdout { title, platform, url, duration, insights, key_points, tags, filename, date_saved, raw_content }
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const SKILL_DIR = process.env.KNOWLEDGE_DIGESTION_DIR || path.join(os.homedir(), '.openclaw', 'skills', 'knowledge-digestion-skill');
const USER_DIR = path.join(os.homedir(), '.knowledge-digestion');

function formatDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function main() {
  // Read L1 output from stdin
  let l1Data;
  try {
    const stdinData = fs.readFileSync('/dev/stdin', 'utf-8').trim();
    l1Data = JSON.parse(stdinData);
  } catch (e) {
    console.error(JSON.stringify({ error: `Failed to read L1 output from stdin: ${e.message}` }));
    process.exit(1);
  }

  if (l1Data.error) {
    console.error(JSON.stringify(l1Data));
    process.exit(1);
  }

  const { platform, url, title, content, duration, author } = l1Data;

  // Read AI analysis results from file argument
  let analysisData = {};
  const analysisPath = process.argv[2];
  if (analysisPath) {
    try {
      const raw = fs.readFileSync(analysisPath, 'utf-8').trim();
      analysisData = JSON.parse(raw);
    } catch (e) {
      console.error(JSON.stringify({ error: `Failed to read analysis JSON: ${e.message}` }));
      process.exit(1);
    }
  }

  // Merge L1 + AI analysis results
  const result = {
    title: analysisData.title || title,
    platform,
    url,
    duration: analysisData.duration || duration || '',
    author: author || '',
    insights: analysisData.insights || [],
    key_points: analysisData.key_points || [],
    tags: {
      domain: analysisData.tags?.domain || [],
      form: analysisData.tags?.form || [],
      intent: analysisData.tags?.intent || [],
      depth: analysisData.tags?.depth || []
    },
    filename: analysisData.filename || `${platform}_${(title || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').substring(0, 30)}.md`,
    date_saved: analysisData.date_saved || formatDate(),
    raw_content: content
  };

  console.log(JSON.stringify(result, null, 2));
}

main();

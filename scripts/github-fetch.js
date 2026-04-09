#!/usr/bin/env node
/**
 * github-fetch.js — GitHub 内容获取器
 * 策略：gh CLI（已认证，5000 req/hr）→ GitHub REST API（免认证，60 req/hr）→ raw.githubusercontent.com
 * 支持：repo README、Issue、PR、文件内容、Discussion
 * Usage: node github-fetch.js <url>
 */

const https = require('https');
const { execSync } = require('child_process');

const UA = 'knowledge-digestion/1.0 (personal content archival)';
const MAX_COMMENTS = 50;

const TIMEOUT_MS = 10000;

function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: { 'User-Agent': UA, Accept: 'application/vnd.github.v3+json', ...headers },
      timeout: TIMEOUT_MS,
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return httpGet(res.headers.location, headers).then(resolve, reject);
      }
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, data, headers: res.headers }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error(`请求超时 (${TIMEOUT_MS}ms)`)); });
    req.on('error', reject);
  });
}

function exec(cmd) {
  return execSync(cmd, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 }).trim();
}

function parseGitHubUrl(url) {
  const u = new URL(url.startsWith('http') ? url : `https://${url}`);
  const parts = u.pathname.replace(/^\//, '').split('/');
  const owner = parts[0];
  const repo = parts[1];
  const type = parts[2]; // issues, pull, blob, discussions, releases, undefined
  const id = parts[3];
  const branch = parts[4];
  const filePath = parts.slice(4).join('/');

  return { owner, repo, type, id, branch, filePath, pathname: u.pathname };
}

// ──────────────────────────────────────────
// gh CLI 策略
// ──────────────────────────────────────────

function ghAvailable() {
  try { exec('gh --version'); return true; } catch { return false; }
}

function fetchRepoViaGh(owner, repo) {
  const json = exec(`gh repo view ${owner}/${repo} --json name,description,defaultBranchRef`);
  const d = JSON.parse(json);
  const title = `${owner}/${repo}${d.description ? ` — ${d.description}` : ''}`;
  // README 需单独获取
  let content = '（无 README）';
  try {
    const readmeJson = exec(`gh api repos/${owner}/${repo}/readme`);
    const readmeData = JSON.parse(readmeJson);
    content = Buffer.from(readmeData.content, 'base64').toString('utf-8');
    if (content.length > 100000) content = content.slice(0, 100000) + '\n\n[内容已截断]';
  } catch (e) {
    console.error(`[github] README 获取失败（忽略）: ${e.message}`);
  }
  return { title, content, author: owner };
}

function fetchIssueViaGh(owner, repo, id) {
  const json = exec(`gh issue view ${id} -R ${owner}/${repo} --json title,body,author,comments,state`);
  const d = JSON.parse(json);
  const title = `[Issue #${id}] ${d.title}`;
  let content = d.body ? d.body.trim() : '（无正文）';
  if (d.comments && d.comments.length > 0) {
    const shown = d.comments.slice(0, MAX_COMMENTS);
    content += '\n\n---\n\n**评论**\n\n';
    for (const c of shown) {
      content += `**@${c.author.login}**:\n${c.body.trim()}\n\n`;
    }
    if (d.comments.length > MAX_COMMENTS) {
      content += `[共 ${d.comments.length} 条评论，仅展示前 ${MAX_COMMENTS} 条]\n`;
    }
  }
  return { title, content, author: d.author ? d.author.login : 'unknown' };
}

function fetchPrViaGh(owner, repo, id) {
  const json = exec(`gh pr view ${id} -R ${owner}/${repo} --json title,body,author,additions,deletions,files,state`);
  const d = JSON.parse(json);
  const title = `[PR #${id}] ${d.title}`;
  let content = d.body ? d.body.trim() : '（无描述）';
  if (d.files && d.files.length > 0) {
    content += `\n\n---\n\n**文件变更**（+${d.additions} -${d.deletions}）\n\n`;
    for (const f of d.files.slice(0, 30)) {
      content += `- ${f.path} (+${f.additions} -${f.deletions})\n`;
    }
    if (d.files.length > 30) content += `[...共 ${d.files.length} 个文件]\n`;
  }
  return { title, content, author: d.author ? d.author.login : 'unknown' };
}

function fetchDiscussionViaGh(owner, repo, id) {
  const json = exec(`gh api /repos/${owner}/${repo}/discussions/${id}`);
  const d = JSON.parse(json);
  const title = `[Discussion #${id}] ${d.title}`;
  const content = d.body ? d.body.trim() : '（无内容）';
  return { title, content, author: d.user ? d.user.login : 'unknown' };
}

function fetchBlobViaRaw(owner, repo, branch, filePath) {
  // 通过 raw.githubusercontent.com 获取文件
  return null; // 标记为需要异步处理，见下方
}

// ──────────────────────────────────────────
// REST API 策略（免认证）
// ──────────────────────────────────────────

async function fetchRepoViaApi(owner, repo) {
  const repoRes = await httpGet(`https://api.github.com/repos/${owner}/${repo}`);
  if (repoRes.status === 403) throw new Error('GitHub API 频率限制，请运行 gh auth login');
  if (repoRes.status !== 200) throw new Error(`仓库信息获取失败 HTTP ${repoRes.status}`);
  const repoData = JSON.parse(repoRes.data);

  const readmeRes = await httpGet(`https://api.github.com/repos/${owner}/${repo}/readme`);
  let content = '（无 README）';
  if (readmeRes.status === 200) {
    const r = JSON.parse(readmeRes.data);
    content = Buffer.from(r.content, 'base64').toString('utf-8');
    if (content.length > 100000) content = content.slice(0, 100000) + '\n\n[内容已截断]';
  }

  const desc = repoData.description ? ` — ${repoData.description}` : '';
  return { title: `${owner}/${repo}${desc}`, content, author: owner };
}

async function fetchIssueViaApi(owner, repo, id) {
  const issueRes = await httpGet(`https://api.github.com/repos/${owner}/${repo}/issues/${id}`);
  if (issueRes.status !== 200) throw new Error(`Issue 获取失败 HTTP ${issueRes.status}`);
  const issue = JSON.parse(issueRes.data);

  let content = issue.body ? issue.body.trim() : '（无正文）';
  const commentsRes = await httpGet(`https://api.github.com/repos/${owner}/${repo}/issues/${id}/comments?per_page=50`);
  if (commentsRes.status === 200) {
    const comments = JSON.parse(commentsRes.data);
    if (comments.length > 0) {
      content += '\n\n---\n\n**评论**\n\n';
      for (const c of comments.slice(0, MAX_COMMENTS)) {
        content += `**@${c.user.login}**:\n${c.body.trim()}\n\n`;
      }
    }
  }
  return { title: `[Issue #${id}] ${issue.title}`, content, author: issue.user ? issue.user.login : 'unknown' };
}

async function fetchPrViaApi(owner, repo, id) {
  const prRes = await httpGet(`https://api.github.com/repos/${owner}/${repo}/pulls/${id}`);
  if (prRes.status !== 200) throw new Error(`PR 获取失败 HTTP ${prRes.status}`);
  const pr = JSON.parse(prRes.data);

  let content = pr.body ? pr.body.trim() : '（无描述）';
  content += `\n\n**变更统计：** +${pr.additions} -${pr.deletions}，${pr.changed_files} 个文件`;

  const filesRes = await httpGet(`https://api.github.com/repos/${owner}/${repo}/pulls/${id}/files?per_page=30`);
  if (filesRes.status === 200) {
    const files = JSON.parse(filesRes.data);
    content += '\n\n**文件变更：**\n';
    for (const f of files) {
      content += `- ${f.filename} (+${f.additions} -${f.deletions})\n`;
    }
  }
  return { title: `[PR #${id}] ${pr.title}`, content, author: pr.user ? pr.user.login : 'unknown' };
}

async function fetchBlobViaRawUrl(owner, repo, branch, filePath) {
  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  console.error(`[github] 获取文件: ${rawUrl}`);
  const res = await httpGet(rawUrl);
  if (res.status !== 200) throw new Error(`文件获取失败 HTTP ${res.status}`);
  let content = res.data;
  if (content.length > 100000) content = content.slice(0, 100000) + '\n\n[内容已截断]';
  return {
    title: filePath.split('/').pop(),
    content,
    author: owner,
  };
}

// ──────────────────────────────────────────
// 主逻辑
// ──────────────────────────────────────────

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: node github-fetch.js <url>');
    process.exit(1);
  }

  const parsed = parseGitHubUrl(url);
  const { owner, repo, type, id, branch, filePath } = parsed;

  if (!owner || !repo) {
    console.error('[github] 无法解析 GitHub URL，需要 github.com/{owner}/{repo} 格式');
    process.exit(1);
  }

  const useGh = ghAvailable();
  console.error(`[github] owner=${owner} repo=${repo} type=${type || 'repo'} id=${id || '-'} gh_available=${useGh}`);

  let result;

  try {
    if (type === 'blob' && branch && filePath) {
      // 文件内容：直接用 raw.githubusercontent.com，最可靠
      result = await fetchBlobViaRawUrl(owner, repo, branch, filePath);
    } else if (type === 'issues' && id) {
      result = useGh ? fetchIssueViaGh(owner, repo, id) : await fetchIssueViaApi(owner, repo, id);
    } else if (type === 'pull' && id) {
      result = useGh ? fetchPrViaGh(owner, repo, id) : await fetchPrViaApi(owner, repo, id);
    } else if (type === 'discussions' && id) {
      if (!useGh) throw new Error('Discussion 获取需要 gh CLI');
      result = fetchDiscussionViaGh(owner, repo, id);
    } else {
      // 默认：repo README
      result = useGh ? fetchRepoViaGh(owner, repo) : await fetchRepoViaApi(owner, repo);
    }
  } catch (e) {
    console.error(`[github] 主策略失败: ${e.message}`);
    // 降级
    try {
      if (type === 'issues' && id && useGh) {
        result = await fetchIssueViaApi(owner, repo, id);
      } else if (type === 'pull' && id && useGh) {
        result = await fetchPrViaApi(owner, repo, id);
      } else if (!type || type === 'tree') {
        result = await fetchRepoViaApi(owner, repo);
      } else {
        throw e;
      }
    } catch (e2) {
      console.error(`[github] 降级也失败: ${e2.message}`);
      process.exit(1);
    }
  }

  const { title, content, author } = result;
  console.log(JSON.stringify({
    platform: 'github',
    url,
    title,
    content: content.trim(),
    author,
  }));
}

main();

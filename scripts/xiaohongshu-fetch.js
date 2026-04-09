#!/usr/bin/env node
/**
 * xiaohongshu-fetch.js — 小红书内容获取
 *
 * 依赖 Gateway 浏览器 (port 28475, profile=openclaw)，使用三层降级策略：
 *   1. API 响应拦截 (response/body)  ← 最可靠
 *   2. __INITIAL_STATE__ 提取        ← 备选
 *   3. DOM 文本提取                  ← 最后手段
 *
 * 首次使用须在 Gateway 浏览器中完成小红书登录：
 *   node scripts/xiaohongshu-login.js
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const { URL } = require('url');

// ─── Short link resolver ─────────────────────────────────────────────────────

function resolveShortLink(shortUrl) {
  return new Promise((resolve, reject) => {
    const lib = shortUrl.startsWith('https') ? https : http;
    lib.get(shortUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        resolve(res.headers.location);
      } else {
        resolve(shortUrl); // 不是重定向，原样返回
      }
      res.destroy();
    }).on('error', reject);
  });
}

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

// ─── Gateway HTTP client ────────────────────────────────────────────────────

function apiReq(method, path, body, timeoutMs = 35000) {
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: '127.0.0.1',
      port: GW_PORT,
      path,
      method,
      headers: {
        'Authorization': `Bearer ${GW_TOKEN}`,
        'Content-Type': 'application/json'
      }
    };
    const req = http.request(opts, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try { resolve(JSON.parse(d)); } catch { resolve(d); }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Gateway request timeout: ${path}`));
    });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

// ─── Gateway actions ────────────────────────────────────────────────────────

async function evaluateJS(fn, timeoutMs = 15000) {
  const result = await apiReq('POST', '/act?profile=openclaw', { kind: 'evaluate', fn }, timeoutMs);
  return result?.result ?? null;
}

async function waitFor(opts, timeoutMs = 30000) {
  return apiReq('POST', '/act?profile=openclaw', { kind: 'wait', ...opts, timeoutMs }, timeoutMs + 5000);
}

// ─── Rate limiting ──────────────────────────────────────────────────────────

const RATE_LIMIT_MS = 20000;
const LOCK_FILE = '/tmp/xhs_fetch.lock';

async function waitForRateLimit() {
  try {
    const stat = fs.statSync(LOCK_FILE);
    const age = Date.now() - stat.mtimeMs;
    if (age < RATE_LIMIT_MS) {
      const wait = RATE_LIMIT_MS - age;
      console.error(`[rate] 等待 ${Math.ceil(wait / 1000)}s...`);
      await new Promise(r => setTimeout(r, wait));
    }
  } catch { /* 无锁文件 */ }
  fs.writeFileSync(LOCK_FILE, String(Date.now()));
}

// ─── Browser lifecycle ──────────────────────────────────────────────────────

async function ensureBrowser() {
  const s = await apiReq('GET', '/?profile=openclaw');
  if (!s?.running) {
    console.error('[browser] 启动中...');
    await apiReq('POST', '/start?profile=openclaw', {});
    await new Promise(r => setTimeout(r, 5000));
  }
}

// ─── Login detection ────────────────────────────────────────────────────────
// 使用 Cookie API 判断登录态（避免 __INITIAL_STATE__ 循环引用导致序列化崩溃）
// XHS 核心登录 cookie: a1 (session) + x-user-id-* (user identity)

async function checkLoginStatus() {
  try {
    const data = await apiReq('GET', '/cookies?profile=openclaw');
    const cookies = data?.cookies || [];
    const xhsCookies = cookies.filter(c =>
      c.domain && (c.domain.includes('xiaohongshu.com') || c.domain.includes('.xiaohongshu.com'))
    );
    const a1 = xhsCookies.find(c => c.name === 'a1');
    const userId = xhsCookies.find(c => c.name === 'x-user-id-creator.xiaohongshu.com' || c.name === 'x-user-id');
    const isLoggedIn = !!(a1?.value && a1.value.length > 10);
    return {
      isLoggedIn,
      userId: userId?.value?.substring(0, 20) || (isLoggedIn ? 'logged-in' : null)
    };
  } catch (e) {
    console.error('[login] Cookie 检测失败:', e.message);
    return { isLoggedIn: false };
  }
}

// ─── URL parsing ─────────────────────────────────────────────────────────────

function parseXhsUrl(rawUrl) {
  const match = rawUrl.match(/xiaohongshu\.com\/(?:explore|discovery\/item)\/([a-zA-Z0-9]+)/);
  if (match) {
    const u = new URL(rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`);
    const xsecToken = u.searchParams.get('xsec_token') || '';
    // 构造规范化 URL，增加 xsec_source
    let canonical = `https://www.xiaohongshu.com/explore/${match[1]}`;
    if (xsecToken) {
      canonical += `?xsec_token=${encodeURIComponent(xsecToken)}&xsec_source=pc_feed`;
    }
    return { feedId: match[1], xsecToken, canonical };
  }
  return null;
}

// ─── Anti-scraping checks ────────────────────────────────────────────────────

const BLOCKED_KEYWORDS = [
  '当前笔记暂时无法浏览', '该内容因违规已被删除', '该笔记已被删除',
  '内容不存在', '笔记不存在', '已失效', '私密笔记', '仅作者可见',
  '因用户设置，你无法查看', '因违规无法查看', "Isn't Available", "isn't available"
];
const SCAN_QR_KEYWORDS = ['扫码查看', '打开小红书App扫码', '请使用小红书App扫码'];

async function checkPageAccessible(url) {
  const errorText = await evaluateJS(`
    (() => {
      const el = document.querySelector('.access-wrapper, .error-wrapper, .not-found-wrapper, .blocked-wrapper');
      return el ? el.textContent.trim() : '';
    })()
  `);
  if (!errorText) return;

  if (SCAN_QR_KEYWORDS.some(kw => errorText.includes(kw))) {
    // 可能是临时性扫码验证，等待后重试
    console.error('[check] 扫码验证，等待 8s 后重试...');
    await new Promise(r => setTimeout(r, 8000));
    await apiReq('POST', '/navigate?profile=openclaw', { url });
    await new Promise(r => setTimeout(r, 5000));
    return; // 继续尝试提取
  }

  for (const kw of BLOCKED_KEYWORDS) {
    if (errorText.includes(kw)) throw new Error(`[反爬] ${kw}`);
  }
}

// ─── Strategy 1: API response interception ──────────────────────────────────
// 在导航前启动监听，捕获小红书内部 API 响应

async function fetchViaAPIResponse(targetUrl) {
  // 同时发起：监听 API 响应 + 页面导航
  // Gateway /response/body 是阻塞调用，需和 navigate 并行执行
  const responsePromise = apiReq('POST', '/response/body?profile=openclaw', {
    url: '**/api/sns/web/v1/feed',
    timeoutMs: 25000,
    maxChars: 200000
  }, 30000);

  // 稍微延迟一下确保监听器先注册
  await new Promise(r => setTimeout(r, 100));
  await apiReq('POST', '/navigate?profile=openclaw', { url: targetUrl });

  try {
    const result = await responsePromise;
    const body = result?.response?.body;
    if (!body) return null;

    const data = JSON.parse(body);
    return parseXHSFeedAPIResponse(data);
  } catch (e) {
    console.error('[api] 响应拦截失败:', e.message);
    return null;
  }
}

function parseXHSFeedAPIResponse(data) {
  // XHS feed API 响应格式: { data: { items: [{ note_card: {...} }] } }
  // 或 { data: { note_card: {...} } }
  try {
    const items = data?.data?.items;
    const noteCard = items?.[0]?.note_card || data?.data?.note_card;
    if (!noteCard) return null;

    const imageList = (noteCard.image_list || [])
      .map(img => img.url_default || img.url || img.url_pre)
      .filter(Boolean);

    const imageSection = imageList.length > 0
      ? `\n\n[图片 ${imageList.length} 张]\n${imageList.map((u, i) => `${i + 1}. ${u}`).join('\n')}`
      : '';

    return {
      title: noteCard.title || noteCard.display_title || '',
      desc: (noteCard.desc || '') + imageSection,
      type: noteCard.type || 'normal',
      user: {
        nickname: noteCard.user?.nickname || noteCard.interact_info?.relation_with_viewer || ''
      },
      imageList: imageList.map(url => ({ urlDefault: url }))
    };
  } catch { return null; }
}

// ─── Strategy 2: __INITIAL_STATE__ extraction (fixed) ───────────────────────

async function navigateAndWaitForState(targetUrl) {
  // 如果 API 拦截已触发导航，这里可能是冗余的——但作为独立策略时需要
  await apiReq('POST', '/navigate?profile=openclaw', { url: targetUrl });

  // 等待页面基础加载
  try {
    await waitFor({ loadState: 'domcontentloaded' }, 20000);
    console.error('[state] DOM ready');
  } catch {
    await new Promise(r => setTimeout(r, 5000));
  }

  // 等待 noteDetailMap 中有实际内容（修复：空 {} 不算）
  try {
    await waitFor({
      fn: `() => {
        const m = window.__INITIAL_STATE__?.note?.noteDetailMap;
        if (!m) return false;
        return Object.values(m).some(v => v?.note?.desc || v?.note?.title);
      }`,
      timeoutMs: 25000
    }, 30000);
    console.error('[state] __INITIAL_STATE__ 已就绪');
    return true;
  } catch {
    console.error('[state] 等待超时，继续尝试提取');
    return false;
  }
}

async function extractNoteFromState(feedId) {
  // 注意：__INITIAL_STATE__ 是 Vue 响应式对象，直接返回会导致循环引用序列化崩溃。
  // 必须在 JS 内部手动提取原始字段，只返回 plain object。
  const js = `
    (() => {
      try {
        const state = window.__INITIAL_STATE__;
        if (!state || !state.note || !state.note.noteDetailMap) return null;
        const map = state.note.noteDetailMap;
        const keys = Object.keys(map);
        if (keys.length === 0) return null;
        const key = keys.find(k => k === '${feedId}' && (map[k] && map[k].note && (map[k].note.title || map[k].note.desc)))
                  || keys.find(k => map[k] && map[k].note && (map[k].note.title || map[k].note.desc));
        if (!key) return null;
        const n = map[key].note;
        if (!n || (!n.title && !n.desc)) return null;
        // 手动提取字段，避免循环引用
        const imgs = (n.imageList || n.image_list || []).map(function(img) {
          return { urlDefault: img.urlDefault || img.url_default || img.urlPre || img.url_pre || '' };
        });
        const vid = n.video;
        return JSON.stringify({
          title: n.title || '',
          desc: n.desc || '',
          type: n.type || 'normal',
          user: { nickname: (n.user && (n.user.nickname || n.user.nickName)) || '' },
          imageList: imgs,
          video: vid ? { capa: { duration: vid.capa && vid.capa.duration } } : null
        });
      } catch(e) { return null; }
    })()
  `;

  for (let i = 0; i < 3; i++) {
    try {
      const raw = await evaluateJS(js);
      if (raw) {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (parsed.title || parsed.desc) return parsed;
      }
    } catch (e) {
      console.error(`[state] 提取尝试 ${i + 1} 失败:`, e.message);
    }
    if (i < 2) await new Promise(r => setTimeout(r, 800));
  }
  return null;
}

// ─── Strategy 3: DOM extraction ─────────────────────────────────────────────

async function extractNoteFromDOM() {
  const js = `
    (() => {
      try {
        const title = document.querySelector('#detail-title, .note-content .title, h1.title, .title')?.textContent?.trim();
        const desc = document.querySelector('.note-text, .desc, .note-content .content, #detail-desc')?.textContent?.trim();
        const author = document.querySelector('.username, .user-nickname, .author .name, .info .name')?.textContent?.trim();
        const imgs = Array.from(document.querySelectorAll(
          '.note-slider-img, .carousel img, .media-container img, .note-content img, video'
        ))
          .map(el => el.src || el.getAttribute('data-src') || el.poster || '')
          .filter(url => url && !url.startsWith('data:'));
        if (!title && !desc) return null;
        return { title: title || '', desc: desc || '', author: author || '', images: imgs };
      } catch { return null; }
    })()
  `;
  try {
    const data = await evaluateJS(js);
    if (data && (data.title || data.desc)) {
      const parsed = typeof data === 'string' ? JSON.parse(data) : data;
      const imageSection = parsed.images?.length > 0
        ? `\n\n[图片 ${parsed.images.length} 张]\n${parsed.images.map((u, i) => `${i + 1}. ${u}`).join('\n')}`
        : '';
      return {
        title: parsed.title,
        desc: parsed.desc + imageSection,
        type: 'normal',
        user: { nickname: parsed.author || '' },
        imageList: (parsed.images || []).map(url => ({ urlDefault: url }))
      };
    }
  } catch (e) {
    console.error('[dom] 提取失败:', e.message);
  }
  return null;
}

// ─── Result builders ─────────────────────────────────────────────────────────

function buildResult(url, note) {
  const images = (note.imageList || [])
    .map(img => img.urlDefault || img.urlPre || img.url_default || '')
    .filter(Boolean);

  let content = note.desc || '';
  if (images.length > 0 && !content.includes('[图片')) {
    content += `\n\n[图片 ${images.length} 张]\n${images.map((u, i) => `${i + 1}. ${u}`).join('\n')}`;
  }

  if (note.type === 'video') {
    const videoUrl = note.video?.consumer?.originVideoKey || '';
    if (videoUrl && !content.includes('[视频')) {
      content += `\n\n[视频地址]\n${videoUrl}`;
    }
  }

  const duration = note.video?.capa?.duration;
  const durationStr = duration
    ? `${Math.floor(duration / 60)}:${(duration % 60).toString().padStart(2, '0')}`
    : '';

  return {
    platform: 'xiaohongshu',
    url,
    title: note.title || 'Xiaohongshu Note',
    content,
    duration: durationStr,
    author: note.user?.nickname || note.user?.nickName || ''
  };
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const rawUrl = process.argv[2];
  if (!rawUrl) {
    console.error('Usage: node xiaohongshu-fetch.js <url>');
    process.exit(1);
  }

  try {
    console.error(`[xhs] 获取: ${rawUrl}`);

    await waitForRateLimit();

    // xhslink.com 短链解析
    let resolvedUrl = rawUrl;
    if (rawUrl.includes('xhslink.com')) {
      console.error('[xhs] 解析短链...');
      resolvedUrl = await resolveShortLink(rawUrl);
      console.error(`[xhs] 解析结果: ${resolvedUrl}`);
    }

    const parsed = parseXhsUrl(resolvedUrl);
    if (!parsed) throw new Error(`无法解析小红书 URL: ${rawUrl}`);
    const { feedId, xsecToken, canonical } = parsed;

    // xsec_token 是 XHS PC Web 的硬性要求，无法绕过
    if (!xsecToken) {
      throw new Error(
        'URL 缺少 xsec_token 参数。\n' +
        '请从小红书 App 或 PC 浏览器复制完整链接，格式为：\n' +
        'https://www.xiaohongshu.com/explore/{noteId}?xsec_token=XXX&xsec_source=pc_feed\n' +
        '（App 内点击分享→复制链接 即可获得完整 URL）'
      );
    }

    await ensureBrowser();

    // ── 登录检测（在主页上检查）──────────────────────────────────────────
    // 先导航到小红书主页（如果还没到），检测登录状态
    const currentUrl = await evaluateJS(`() => window.location.href`) || '';
    if (!currentUrl.includes('xiaohongshu.com')) {
      await apiReq('POST', '/navigate?profile=openclaw', { url: 'https://www.xiaohongshu.com' });
      await new Promise(r => setTimeout(r, 3000));
    }

    const loginStatus = await checkLoginStatus();
    if (!loginStatus.isLoggedIn) {
      console.error(`
╔═══════════════════════════════════════════════════════════╗
║  ⚠️  小红书未登录                                          ║
║                                                           ║
║  请运行以下命令完成一次性登录：                              ║
║    node scripts/xiaohongshu-login.js                      ║
║                                                           ║
║  登录后所有后续请求将完全自动化。                            ║
╚═══════════════════════════════════════════════════════════╝`);
      throw new Error('小红书未登录：请运行 xiaohongshu-login.js 完成初始化');
    }

    console.error(`[xhs] 已登录 (uid: ${loginStatus.userId})`);

    // ── 策略 1：API 响应拦截（并行触发导航）────────────────────────────────
    console.error('[策略1] API 响应拦截...');
    let note = null;

    try {
      note = await fetchViaAPIResponse(canonical);
      if (note) console.error('[策略1] 成功');
    } catch (e) {
      console.error('[策略1] 失败:', e.message);
    }

    // ── 策略 2：__INITIAL_STATE__（修复版）──────────────────────────────────
    if (!note) {
      console.error('[策略2] __INITIAL_STATE__ 提取...');
      // 此时页面已在加载（策略1导航），等待状态就绪
      await navigateAndWaitForState(canonical);
      await checkPageAccessible(canonical);
      note = await extractNoteFromState(feedId);
      if (note) console.error('[策略2] 成功');
    }

    // ── 策略 3：DOM 提取 ──────────────────────────────────────────────────
    if (!note) {
      console.error('[策略3] DOM 文本提取...');
      note = await extractNoteFromDOM();
      if (note) console.error('[策略3] 成功');
    }

    if (!note) {
      throw new Error('三种提取策略均失败，请检查页面是否正常加载');
    }

    console.log(JSON.stringify(buildResult(canonical, note)));

  } catch (e) {
    console.error(JSON.stringify({ error: e.message }));
    process.exit(1);
  }
}

main();

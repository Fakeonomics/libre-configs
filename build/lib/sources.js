// Источники подписок: список живёт в репозитории (sources.json на gh-pages),
// сборщик обновляет в нём счётчики. Используется хендлерами бота.
import { fetch } from 'sdk';

const GH_TOKEN = '__GH_TOKEN__';
const REPO = 'Fakeonomics/libre-configs';
const FILE = 'sources.json';
const GOOD_FILE = 'sources.good.json';
const SNAP_DIR = 'sources';
const REF = 'gh-pages';

// ---------- base64 ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64e(str) {
  const bytes = new TextEncoder().encode(str);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += B64[b0 >> 2];
    out += B64[((b0 & 3) << 4) | ((b1 || 0) >> 4)];
    out += b1 === undefined ? '=' : B64[((b1 & 15) << 2) | ((b2 || 0) >> 6)];
    out += b2 === undefined ? '=' : B64[b2 & 63];
  }
  return out;
}
function b64d(s) {
  const clean = String(s || '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = [];
  let buf = 0, bits = 0;
  for (let i = 0; i < clean.length; i++) {
    buf = (buf << 6) | B64.indexOf(clean[i]);
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff); }
  }
  return new TextDecoder().decode(new Uint8Array(out));
}

// ---------- GitHub Contents API ----------
async function gh(path, ref) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}?ref=${ref || REF}`, {
    headers: { Authorization: 'token ' + GH_TOKEN, Accept: 'application/vnd.github.v3+json' },
  });
  if (!r.ok) return null;
  const j = await r.json();
  if (!j) return null;
  return { sha: j.sha || '', text: j.content ? b64d(j.content) : '' };
}

async function ghList(dir, ref) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${dir}?ref=${ref || REF}`, {
    headers: { Authorization: 'token ' + GH_TOKEN, Accept: 'application/vnd.github.v3+json' },
  });
  if (!r.ok) return [];
  const j = await r.json();
  return Array.isArray(j) ? j.map((x) => x.name) : [];
}

async function ghPut(path, contentB64, message) {
  const cur = await gh(path);
  const body = { message: message || 'update', content: contentB64, branch: REF };
  if (cur && cur.sha) body.sha = cur.sha;
  await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, {
    method: 'PUT',
    headers: { Authorization: 'token ' + GH_TOKEN, Accept: 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// Чтение списка из файла репозитория. null если файла нет/битый/пустой.
async function fetchJsonList(path) {
  const r = await gh(path);
  if (!r || !r.text) return null;
  try {
    const j = JSON.parse(r.text);
    return Array.isArray(j) && j.length ? j : null;
  } catch (e) { return null; }
}

// ---------- валидация схемы ----------
export function validateSources(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, err: 'список пуст' };
  for (const x of list) {
    if (!x.id || !x.name || !x.url || !x.tier) return { ok: false, err: 'источник без id/name/url/tier: ' + JSON.stringify(x).slice(0, 120) };
    if (!/^https?:\/\//.test(x.url)) return { ok: false, err: 'плохая ссылка: ' + x.url };
    if (!['anchor', 'minis', 'both'].includes(x.tier)) return { ok: false, err: 'плохой tier: ' + x.tier };
  }
  return { ok: true };
}

// Нормализация: убрать дубли по ссылке, оставить включённые.
function normalize(list) {
  const seen = new Set();
  const out = [];
  for (const x of list) {
    if (!x || x.enabled === 0) continue;
    const k = String(x.url || '').replace(/[^\x21-\x7e]/g, '').replace(/\s+/g, '').replace(/\/+$/, '').toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ ...x });
  }
  return out;
}

// ---------- загрузка (fail-closed: без DEFAULTS) ----------
export async function loadSources() {
  for (const p of [FILE, GOOD_FILE]) {
    try {
      const r = await gh(p);
      if (r && r.text) {
        const j = JSON.parse(r.text);
        const v = validateSources(j);
        if (v.ok) return normalize(j);
      }
    } catch (e) {}
  }
  // Датированные снимки: sources/YYYY-MM-DD.json — пробуем самые новые сначала.
  try {
    const names = await ghList(SNAP_DIR).filter(Boolean);
    const snaps = names.filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse();
    for (const n of snaps.slice(0, 7)) {
      const r = await gh(SNAP_DIR + '/' + n);
      if (r && r.text) {
        const j = JSON.parse(r.text);
        const v = validateSources(j);
        if (v.ok) return normalize(j);
      }
    }
  } catch (e) {}
  return [];
}

export function tierLabel(t) {
  return t === 'both' ? 'anchor+minis' : (t === 'minis' ? 'minis' : 'anchor');
}
export function parseTier(s) {
  const v = String(s || '').toLowerCase();
  if (v === 'minis' || v === 'mini') return 'minis';
  if (v === 'both' || v === 'all' || v === 'все') return 'both';
  return 'anchor';
}

// ---------- защита от человеческого фактора ----------
export const MAX_SOURCES = 20;

export function validateUrl(u) {
  const s = String(u || '').trim();
  if (!/^https?:\/\//.test(s)) return 'нужна ссылка http(s)://…';
  if (s.length > 400) return 'ссылка слишком длинная';
  return null;
}
export function validateName(n) {
  const s = String(n || '').trim();
  if (!s) return 'пустое имя';
  if (s.length > 40) return 'имя длиннее 40 символов';
  return null;
}

// ---------- запись ----------
export async function saveSources(list, opts) {
  if (!Array.isArray(list) || !list.length) throw new Error('пустой список — запись отменена');
  const force = opts && opts.force === true;
  // Защита от усадки: не даём записать список, который короче текущего более чем на 30%,
  // без явного флага force (легитимное удаление через /src del).
  try {
    const cur = await gh(FILE);
    if (cur && cur.text && !force) {
      const curList = JSON.parse(cur.text);
      if (Array.isArray(curList) && curList.length && list.length < curList.length * 0.3) {
        throw new Error('список сжался (' + list.length + ' < ' + Math.ceil(curList.length * 0.3) + ') — запись отменена (укажите force для подтверждения)');
      }
    }
  } catch (e) {
    if (e.message && e.message.indexOf('список сжался') === 0) throw e;
  }
  try { await logChange(list, (opts && opts.message) || 'update'); } catch (e) {}
  await ghPut(FILE, b64e(JSON.stringify(list, null, 1)), (opts && opts.message) || 'sources: update');
  return true;
}

// "Хороший" список — обновляется только после успешной сборки с нормальным числом конфигов.
export async function saveGoodSources(list) {
  await ghPut(GOOD_FILE, b64e(JSON.stringify(list, null, 1)), 'sources: good snapshot');
}

// Датированный снимок: sources/YYYY-MM-DD.json (idempotent — не перезаписывает за сегодня).
export async function saveSnapshot(list) {
  const iso = new Date().toISOString().slice(0, 10);
  const path = SNAP_DIR + '/' + iso + '.json';
  const cur = await gh(path);
  if (cur && cur.text) return;
  await ghPut(path, b64e(JSON.stringify(list, null, 1)), 'sources: snapshot ' + iso);
}

// Откат к последнему хорошему списку (good.json), иначе к самому свежему снимку.
export async function restorePrev() {
  const good = await fetchJsonList(GOOD_FILE);
  if (good) return { list: normalize(good), from: 'good.json' };
  try {
    const names = await ghList(SNAP_DIR);
    const snaps = names.filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse();
    for (const n of snaps.slice(0, 7)) {
      const j = await fetchJsonList(SNAP_DIR + '/' + n);
      if (j) return { list: normalize(j), from: n };
    }
  } catch (e) {}
  return { error: 'нет buenos' };
}

// Откат к предыдущей версии (совместимость со старым API hендлеров).
export async function restoreGood() {
  return restorePrev();
}

// Журнал изменений списка (последние 30).
async function logChange(list, msg) {
  let arr = [];
  try {
    const r = await gh('sources.log.json');
    if (r && r.text) arr = JSON.parse(b64d(r.text)) || [];
  } catch (e) {}
  arr.unshift({ at: new Date().toISOString(), msg, n: list.length, names: list.map((x) => x.name) });
  arr = arr.slice(0, 30);
  await ghPut('sources.log.json', b64e(JSON.stringify(arr, null, 1)), 'sources: log');
}

// Проверка источника ДО добавления: сколько конфигов он реально даёт.
export async function probeSource(url) {
  const bad = validateUrl(url);
  if (bad) return { error: bad };
  try {
    const r = await fetch(String(url).trim(), { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
    if (!r.ok) return { error: 'источник ответил HTTP ' + r.status };
    let t = (await r.text()).trim();
    if (!t) return { error: 'источник пустой' };
    if (t.indexOf('://') < 0 && t[0] !== '{' && t[0] !== '[' && t[0] !== '#') {
      const clean = t.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
      if (clean.length > 40 && /^[A-Za-z0-9+/=]+$/.test(clean)) {
        try {
          const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
          let out = ''; let bits = 0, acc = 0;
          for (let i = 0; i < clean.length; i++) {
            acc = (acc << 6) | A.indexOf(clean[i]); bits += 6;
            if (bits >= 8) { bits -= 8; out += String.fromCharCode((acc >> bits) & 0xff); }
          }
          if (out.indexOf('://') >= 0) t = out;
        } catch (e) {}
      }
    }
    const PROTO = ['vless://', 'vmess://', 'trojan://', 'ss://', 'socks://', 'hysteria2://', 'hy2://', 'wireguard://', 'tuic://'];
    let count = 0;
    if (t[0] === '[' || t[0] === '{') {
      try {
        const j = JSON.parse(t);
        const arr = Array.isArray(j) ? j : (Array.isArray(j.outbounds) ? [j] : []);
        for (const it of arr) {
          for (const o of (it.outbounds || [])) {
            if (['vless', 'vmess', 'trojan', 'shadowsocks', 'socks', 'hysteria2', 'wireguard', 'tuic'].includes(o.protocol)) count++;
          }
        }
        if (!count) {
          for (const l of t.split('\n')) if (PROTO.some((p) => l.trim().startsWith(p))) count++;
        }
      } catch (e) { return { error: 'не JSON и не список конфигов' }; }
    } else {
      for (const l of t.split(/\r?\n/)) if (PROTO.some((p) => l.trim().startsWith(p))) count++;
    }
    return { count };
  } catch (e) {
    return { error: 'не скачался: ' + (e.message || e) };
  }
}

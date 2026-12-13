// Сборка подписок прямо на Telegram Serverless.
// Скачивает источники -> парсит -> дедуп -> переименовывает -> пушит в GitHub.
import { fetch, api } from 'sdk';
import { loadSources, saveSources, saveGoodSources, saveSnapshot } from '../lib/sources.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const PROTO = ['vless://','vmess://','trojan://','ss://','ssr://','socks://','socks5://','http://','https://',
  'hysteria2://','hy2://','hysteria://','tuic://','wireguard://','wg://','anytls://','juicity://','sn://','ssh://'];
const JPROTO = ['vless','vmess','trojan','shadowsocks','ss','socks','hysteria2','hysteria','tuic','wireguard','anytls','http'];

const HAVEN = 'https://raw.githubusercontent.com/s0ulcoil/HavenVPN/refs/heads/main/Haven';
const MIXER = 'https://raw.githubusercontent.com/PizdukMod/PizdukVPN/refs/heads/main/Mixer';
const GOOSE = 'https://raw.githubusercontent.com/gooseteam-hackers/freevpn-cracks/refs/heads/main/subscription_auto.txt';
const STEKLO = 'https://raw.githubusercontent.com/OceaniaVPN/StekloVPN/refs/heads/main/configs/okeania_auto.txt';

// Список источников живёт в репозитории (sources.json) — его правит бот.

const GH_TOKEN = '__GH_TOKEN__';
const GH_REPO = 'Fakeonomics/libre-configs';

// ---------- base64 (UTF-8) ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64(bytes) {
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
function toB64(str) {
  return b64(new TextEncoder().encode(str));
}

// ---------- download ----------
async function get(url) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(url + ' -> HTTP ' + res.status);
      return await res.text();
    } catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 400 * (attempt + 1))); }
  }
  throw lastErr;
}

// Универсальный декодер: обычный текст, JSON и base64 (в т.ч. url-safe).
function decodeAny(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  if (t.indexOf('://') >= 0 || t[0] === '{' || t[0] === '[' || t[0] === '#') return t;
  const clean = t.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (clean.length > 40 && /^[A-Za-z0-9+/=]+$/.test(clean)) {
    try {
      const d = b64d(clean);
      if (d && d.indexOf('://') >= 0) return d;
    } catch (e) {}
  }
  return t;
}

// ---------- parse goose JSON ----------
function parseJsonSub(text) {
  const out = [];
  let data;
  try { data = JSON.parse(text); } catch (e) { return out; }
  const items = Array.isArray(data) ? data : (data && Array.isArray(data.outbounds) ? [data] : []);
  for (const item of items) {
    const obs = item.outbounds || [];
    const nm = String(item.remarks || item.tag || 'Node').replace(/[\s/]+/g, '_');
    for (const ob of obs) {
      const proto = String(ob.protocol || ob.type || '').toLowerCase();
      const st = ob.streamSettings || {};
      const net = st.network || 'tcp';
      const sec = st.security || 'none';
      const tls = st.tlsSettings || {}, rl = st.realitySettings || {};
      const sni = tls.serverName || rl.serverName || '';
      const tag = ob.tag ? '-' + String(ob.tag).replace(/[\s/]+/g, '_') : '';
      const name = encodeURIComponent(nm + tag);
      if (proto === 'vless') {
        const vnext = ((ob.settings || {}).vnext || [])[0] || {};
        const user = (vnext.users || [])[0] || {};
        if (!vnext.address) continue;
        const p = ['encryption=' + (user.encryption || 'none')];
        if (user.flow) p.push('flow=' + user.flow);
        p.push('security=' + sec);
        if (sni) p.push('sni=' + sni);
        if (rl.publicKey) p.push('pbk=' + rl.publicKey);
        if (rl.shortId) p.push('sid=' + rl.shortId);
        p.push('fp=' + (tls.fingerprint || rl.fingerprint || 'chrome'));
        p.push('type=' + net);
        if (net === 'ws') { const w = st.wsSettings || {}; p.push('path=' + (w.path || '/')); if (w.host) p.push('host=' + w.host); }
        else if (net === 'grpc') { const g = st.grpcSettings || {}; if (g.serviceName) p.push('serviceName=' + g.serviceName); }
        else if (net === 'xhttp') { const x = st.xhttpSettings || {}; p.push('path=' + (x.path || '/')); if (x.host) p.push('host=' + x.host); p.push('mode=' + (x.mode || 'auto')); }
        out.push('vless://' + (user.id || '') + '@' + vnext.address + ':' + (vnext.port || 443) + '?' + p.join('&') + '#' + name);
      } else if (proto === 'trojan') {
        const sv = ((ob.settings || {}).servers || [])[0] || {};
        if (!sv.address) continue;
        const p = ['security=' + sec];
        if (sni) p.push('sni=' + sni);
        p.push('type=' + net);
        if (net === 'ws') { const w = st.wsSettings || {}; p.push('path=' + (w.path || '/')); if (w.host) p.push('host=' + w.host); }
        else if (net === 'grpc') { const g = st.grpcSettings || {}; if (g.serviceName) p.push('serviceName=' + g.serviceName); }
        out.push('trojan://' + (sv.password || '') + '@' + sv.address + ':' + (sv.port || 443) + '?' + p.join('&') + '#' + name);
      } else if (proto === 'shadowsocks') {
        const sv = ((ob.settings || {}).servers || [])[0] || {};
        if (!sv.address) continue;
        out.push('ss://' + b64e((sv.method || '') + ':' + (sv.password || '')) + '@' + sv.address + ':' + (sv.port || 443) + '#' + name);
      }
    }
  }
  return out;
}

// ---------- rename ----------
const FLAG_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/u;

function rename(links) {
  return links.map((l, i) => {
    const hashIdx = l.indexOf('#');
    const base = hashIdx >= 0 ? l.slice(0, hashIdx) : l;
    let old = hashIdx >= 0 ? l.slice(hashIdx + 1) : '';
    try { old = decodeURIComponent(old); } catch (e) {}
    const m = old.match(FLAG_RE);
    const fl = m ? m[0] : '🏳️';
    return base + '#' + fl + ' @IFakeNews';
  });
}

function mskNow() {
  const d = new Date(Date.now() + 3 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getUTCDate()) + '.' + p(d.getUTCMonth() + 1) + '.' + String(d.getUTCFullYear()).slice(2) +
    ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ' МСК';
}


// --- Clash YAML (proxies) → список URI ---
function yamlProxies(text) {
  const out = [];
  const lines = String(text).split(/\r?\n/);
  let cur = null, curIndent = -1;
  const flush = () => { if (cur && cur.type) { const u = proxyToUri(cur); if (u) out.push(u); } cur = null; };
  for (const raw of lines) {
    if (!raw.trim() || raw.trim()[0] === '#') continue;
    const indent = raw.length - raw.replace(/^\s+/, '').length;
    const l = raw.trim();
    if (/^proxies:\s*$/.test(l)) continue;
    if (l[0] === '-' && (l[1] === ' ' || l.length === 1)) {
      flush();
      cur = {};
      curIndent = indent;
      const rest = l.slice(1).trim();
      if (rest) { const m = rest.match(/^([A-Za-z0-9_-]+):\s*(.*)$/); if (m) cur[m[1]] = unq(m[2]); }
      continue;
    }
    if (!cur) continue;
    const m = l.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) continue;
    if (indent <= curIndent) { flush(); cur = {}; curIndent = indent; }
    cur[m[1]] = unq(m[2]);
  }
  flush();
  return out;
}
function unq(v) {
  let s = String(v == null ? '' : v).trim();
  if ((s[0] === '"' && s.endsWith('"')) || (s[0] === "'" && s.endsWith("'"))) s = s.slice(1, -1);
  return s;
}
function proxyToUri(p) {
  const name = p.name || p.ps || '';
  const sni = p.servername || p.sni || p.host || '';
  const net = p.network || p.net || 'tcp';
  const tls = (p.tls === true || p.tls === 'true') ? 'tls' : (p.security || (p.tls ? 'tls' : 'none'));
  const q = [];
  if (p.encryption) q.push('encryption=' + p.encryption);
  if (p.flow) q.push('flow=' + p.flow);
  q.push('security=' + (p.reality ? 'reality' : tls));
  if (sni) q.push('sni=' + sni);
  if (p.pbk) q.push('pbk=' + p.pbk);
  if (p.sid) q.push('sid=' + p.sid);
  if (p.fingerprint) q.push('fp=' + p.fingerprint);
  q.push('type=' + net);
  const ws = p['ws-opts'] || p.wsOpts || {}, grpc = p['grpc-opts'] || p.grpcOpts || {};
  if (net === 'ws') { if (ws.path) q.push('path=' + ws.path); const h = (ws.headers && (ws.headers.Host || ws.headers.host)) || ws.host; if (h) q.push('host=' + h); }
  if (net === 'grpc' && grpc['grpc-service-name']) q.push('serviceName=' + grpc['grpc-service-name']);
  const tag = '#' + encodeURIComponent(name || 'node');
  if (p.type === 'vless') return 'vless://' + (p.uuid || '') + '@' + p.server + ':' + p.port + '?' + q.join('&') + tag;
  if (p.type === 'trojan') return 'trojan://' + (p.password || '') + '@' + p.server + ':' + p.port + '?' + q.join('&') + tag;
  if (p.type === 'vmess') return 'vmess://' + b64(JSON.stringify({ v: '2', ps: name, add: p.server, port: String(p.port), id: p.uuid, aid: String(p.alterId || 0), scy: p.cipher || 'auto', net: net, type: 'none', host: (ws.headers && (ws.headers.Host || ws.headers.host)) || ws.host || '', path: ws.path || '/', tls: tls === 'tls' ? 'tls' : '', sni: sni || '' }));
  if (p.type === 'shadowsocks' || p.type === 'ss') return 'ss://' + b64((p.cipher || 'aes-128-gcm') + ':' + (p.password || '')) + '@' + p.server + ':' + p.port + tag;
  return null;
}

// Перемешиваем список, чтобы серверы не лежали блоками по источникам.
// Seed — номер 30-минутного слота: порядок стабилен внутри сборки и новый в следующей.
function shuffle(arr) {
  let s = Math.floor(Date.now() / 1800000) || 1;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

// ---------- build ----------
async function buildSet(name, sources) {
  // anchor — все активные источники (по логике там должно быть максимум),
  // minis — только те, что помечены both/minis.
  const urls = sources
    .filter((x) => x.enabled !== 0 && (name === 'anchor' || x.tier === 'both' || x.tier === 'minis'))
    .map((x) => ({ name: x.name || x.id, url: x.url }));
  const raw = [];
  const log = [];
  const perSource = {};
  const unknown = {};

  for (const src of urls) {
    try {
      const text = decodeAny(await get(src.url));
      const t = (text || '').trim();
      if (!t) { log.push('empty: ' + src.name); perSource[src.name] = 0; continue; }
      let added = 0;
      if (/^\s*proxies:/m.test(t)) {
        const ys = yamlProxies(t);
        for (const l of ys) { raw.push(l); added++; }
      } else if (t[0] === '[' || t[0] === '{') {
        const js = parseJsonSub(t);
        for (const l of js) { if (PROTO.some((p) => l.startsWith(p))) { raw.push(l); added++; } }
      } else {
        for (const line of t.split(/\r?\n/)) {
          const l = line.trim();
          if (!l || l[0] === '#') continue;
          if (PROTO.some((p) => l.startsWith(p))) { raw.push(l); added++; continue; }
          const m = l.match(/^([a-z][a-z0-9+.-]*):\/\//i);
          if (m && m[1].length <= 12) { unknown[m[1].toLowerCase()] = (unknown[m[1].toLowerCase()] || 0) + 1; }
        }
      }
      perSource[src.name] = (perSource[src.name] || 0) + added;
      log.push(added + ' <- ' + src.name);
    } catch (e) {
      perSource[src.name] = perSource[src.name] || 0;
      log.push('FAIL ' + src.name + ': ' + (e.message || e));
    }
  }

  // дубликаты: по умолчанию режем, но можно оставить (settings.keepDuplicates)
  const st = await loadSettings();
  const keep = st.keepDuplicates;
  const seen = new Set();
  const uniq = [];
  if (keep) {
    for (const l of raw) uniq.push(l);
  } else {
    for (const l of raw) {
      const key = l.indexOf('#') >= 0 ? l.slice(0, l.indexOf('#')) : l;
      if (seen.has(key)) continue;
      seen.add(key);
      uniq.push(l);
    }
  }

  const named = rename(uniq);

  // страны: свой GeoIP (скачанная база), флаг ставим по IP, а не по надписи источника
  const hosts = named.map((l) => { const m = l.match(/@([^:\/?#]+)/); return m ? m[1] : ''; }).filter(Boolean);
  const ccMap = await tagCountries(hosts.map((h) => ({ host: h })));
  const blocked = (await loadSettings()).blockedCountries || [];
  var geoCount = 0, relays = 0;
  const kept = [];
  for (const l of named) {
    const m = l.match(/@([^:\/?#]+)/);
    const cc = m ? (ccMap[m[1]] || '') : '';
    const hash = l.indexOf('#');
    const rest = hash >= 0 ? l.slice(hash + 1) : '';
    if (cc) geoCount++;
    // если GeoIP не определил — берём страну из метки источника (для фильтра)
    let ccFilter = cc;
    if (!ccFilter) {
      const fm = rest.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
      if (fm) ccFilter = String.fromCodePoint(...[...fm[0]].map((ch) => ch.codePointAt(0) - 0x1f1e6 + 65));
    }
    if (ccFilter && blocked.indexOf(ccFilter) >= 0) {
      // Сервер с IP этой страны. Но ретранслятор (RU-адрес, а SNI/хост — зарубежный)
      // пропускаем: он выводит в интернет не через РФ.
      if (ccFilter === 'RU') {
        const sni = (l.match(/sni=([^&]+)/) || [])[1] || '';
        const host = m ? m[1] : '';
        const foreign = !!sni && !/\.(ru|su|rf)$/i.test(sni) && sni.toLowerCase() !== host.toLowerCase();
        const relay = foreign || /workers\.dev|cloudflare|fastly|akamai|cdn/i.test(sni);
        if (relay) { relays++; kept.push(l); continue; }
      }
      continue;   // обычный сервер этой страны — убираем
    }
    if (cc) {
      const clean = rest.replace(/^[\u{1F1E6}-\u{1F1FF}]{2}/u, '').trim();
      kept.push(l.slice(0, hash) + '#' + flagOf(cc) + ' ' + countryName(cc) + ' | @IFakeNews');
    } else kept.push(l);
  }
  const header = [
    '#profile-title: .Libere VPN | @IFakeNews',
    '#support-url: https://t.me/IFakeNews',
    '#profile-update-interval: 1',
    '#keep-top: 50',
    '#announce: последнее обновление : ' + mskNow() + ' | перед подключением проверяйте пинг - 🕒 | не работает? обновите - ↻ | используйте в Hiddify | https://t.me/IFakeNews',
    '#updated: ' + new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    '#count: ' + named.length,
  ];
  const mixed = shuffle(kept.slice());
  const content = header.join('\n') + '\n' + (mixed.join('\n') ? mixed.join('\n') + '\n' : '');
  return {
    content, count: kept.length, raw: raw.length, log, perSource,
    blocked: blocked.length, geo: geoCount, relays, unknown,
    dups: keep ? 0 : Math.max(0, raw.length - uniq.length),
    byCountry: Math.max(0, uniq.length - kept.length),
  };
}


async function ghHeaders() {
  return { Authorization: 'token ' + GH_TOKEN, Accept: 'application/vnd.github.v3+json' };
}


// ---------- settings.json ----------
async function loadSettings() {
  try {
    const r = await fetch('https://api.github.com/repos/' + GH_REPO + '/contents/settings.json?ref=gh-pages', { headers: await ghHeaders() });
    if (r.ok) {
      const j = await r.json();
      if (j.content) {
        const o = JSON.parse(b64d(j.content));
        return { keepDuplicates: !!o.keepDuplicates, blockedCountries: Array.isArray(o.blockedCountries) ? o.blockedCountries : [] };
      }
    }
  } catch (e) {}
  return { keepDuplicates: false, blockedCountries: [] };
}


// ---------- GeoIP (своя база, без API) ----------
// База DB-IP (CC0): start_ip,end_ip,CC, отсортирована по start_ip.
// Читаем ЧАНКАМИ по 1 МБ (Range) — иначе песочница падает по памяти.
const GEO_URL = 'https://cdn.jsdelivr.net/npm/ip-location-db@1.1.0/dist/dbip-ipv4-country.csv';
const WEBNET_URL = 'https://cdn.jsdelivr.net/npm/ip-location-db@1.1.0/dist/webnet77-ipv4-country.csv';
const GEO_MAP_FILE = 'geoip/map.json';
const CHUNK = 1048576;

function ipToNum(ip) {
  const p = String(ip).split('.');
  if (p.length !== 4) return -1;
  let n = 0;
  for (let i = 0; i < 4; i++) { const v = +p[i]; if (!(v >= 0 && v <= 255)) return -1; n = n * 256 + v; }
  return n;
}
function flagOf(cc) {
  if (!cc || String(cc).length !== 2) return '';
  const s2 = String(cc).toUpperCase();
  return String.fromCodePoint(0x1f1e6 + s2.charCodeAt(0) - 65, 0x1f1e6 + s2.charCodeAt(1) - 65);
}

// Страны: код -> название (RU).
const COUNTRY_NAME = {
  RU: 'Россия', US: 'США', DE: 'Германия', NL: 'Нидерланды', FR: 'Франция', GB: 'Великобритания',
  CA: 'Канада', SG: 'Сингапур', JP: 'Япония', HK: 'Гонконг', KR: 'Южная Корея', AU: 'Австралия',
  CH: 'Швейцария', SE: 'Швеция', FI: 'Финляндия', NO: 'Норвегия', DK: 'Дания', AT: 'Австрия',
  BE: 'Бельгия', IE: 'Ирландия', PL: 'Польша', CZ: 'Чехия', RO: 'Румыния', BG: 'Болгария',
  HR: 'Хорватия', RS: 'Сербия', SI: 'Словения', SK: 'Словакия', HU: 'Венгрия', LT: 'Литва',
  LV: 'Латвия', EE: 'Эстония', UA: 'Украина', BY: 'Беларусь', KZ: 'Казахстан', MD: 'Молдова',
  GE: 'Грузия', AM: 'Армения', AZ: 'Азербайджан', TR: 'Турция', IL: 'Израель', AE: 'ОАЭ',
  SA: 'Саудовская Аравия', QA: 'Катар', BH: 'Бахрейн', OM: 'Оман', KW: 'Кувейт', JO: 'Иордания',
  LB: 'Ливан', CY: 'Кипр', MT: 'Мальта', LU: 'Люксембург', IS: 'Исландия', LI: 'Лихтенштейн',
  MC: 'Монако', SM: 'Сан-Марино', VA: 'Ватикан', AD: 'Андорра', IT: 'Италия', ES: 'Испания',
  PT: 'Португалия', GR: 'Греция', BR: 'Бразилия', AR: 'Аргентина', MX: 'Мексика', CL: 'Чили',
  CO: 'Колумбия', PE: 'Перу', VE: 'Венесуэла', EC: 'Эквадор', UY: 'Уругвай', PY: 'Парагвай',
  BO: 'Боливия', CR: 'Коста-Рика', PA: 'Панама', SV: 'Сальвадор', GT: 'Гватемала', HN: 'Гондурас',
  NI: 'Никарагуа', DO: 'Доминикана', CU: 'Куба', PR: 'Пуэрто-Рико', JM: 'Ямайка', TT: 'Тринидад',
  ZA: 'ЮАР', EG: 'Египет', NG: 'Нигерия', KE: 'Кения', MA: 'Марокко', TN: 'Тунис', DZ: 'Алжир',
  GH: 'Гана', ET: 'Эфиопия', TZ: 'Танзания', UG: 'Уганда', ZM: 'Замбия', ZW: 'Зимбабве',
  MW: 'Малави', MZ: 'Мозамбик', BW: 'Ботсвана', NA: 'Намибия', SZ: 'Эсватини', LS: 'Лесото',
  MU: 'Маврикий', SC: 'Сейшелы', KM: 'Коморы', CV: 'Кабо-Верде', ST: 'Сан-Томе', DJ: 'Джибути',
  SO: 'Сомали', ER: 'Эритрея', SS: 'Южный Судан', SD: 'Судан', LY: 'Ливия', TD: 'Чад', CF: 'ЦАР',
  CM: 'Камерун', CG: 'Конго', CD: 'ДР Конго', GA: 'Габон', GQ: 'Экваториальная Гвинея', GN: 'Гвинея',
  GW: 'Гвинея-Бисау', SL: 'Сьерра-Леоне', LR: 'Либерия', MR: 'Мавритания', ML: 'Мали', BF: 'Буркина-Фасо',
  NE: 'Нигер', BJ: 'Бенин', TG: 'Того', SN: 'Сенегал', GM: 'Гамбия', CV: 'Кабо-Верде',
  IN: 'Индия', CN: 'Китай', TW: 'Тайвань', TH: 'Таиланд', VN: 'Вьетнам', MY: 'Малайзия',
  ID: 'Индонезия', PH: 'Филиппины', PK: 'Пакистан', BD: 'Бангладеш', LK: 'Шри-Ланка', NP: 'Непал',
  MM: 'Мьянма', KH: 'Камбоджа', LA: 'Лаос', MN: 'Монголия', KP: 'КНДР', BN: 'Бруней', TL: 'Восточный Тимор',
  MO: 'Макао', AF: 'Афганистан', IR: 'Иран', IQ: 'Ирак', SY: 'Сирия', YE: 'Йемен', PS: 'Палестина',
  NZ: 'Новая Зеландия', FJ: 'Фиджи', PG: 'Папуа-Новая Гвинея', SB: 'Соломоновы Острова', VU: 'Вануату',
  NC: 'Новая Каледония', PF: 'Французская Полинезия', WS: 'Самоа', TO: 'Тонга', TV: 'Тувалу',
  NR: 'Науру', KI: 'Кирибати', MH: 'Маршалловы Острова', FM: 'Микронезия', PW: 'Палау',
};
function countryName(cc) {
  return COUNTRY_NAME[cc?.toUpperCase()] || cc || '';
}
async function ghFileMeta(path) {
  const r = await fetch('https://api.github.com/repos/' + GH_REPO + '/contents/' + path + '?ref=gh-pages', { headers: await ghHeaders() });
  if (!r.ok) return null;
  const j = await r.json();
  return { sha: j.sha || '', text: j.content ? b64d(j.content) : '', size: j.size || 0 };
}
async function ghPut(path, text, message) {
  const cur = await ghFileMeta(path);
  const body = { message: message || 'update ' + path, content: b64e(text), branch: 'gh-pages' };
  if (cur && cur.sha) body.sha = cur.sha;
  const r = await fetch('https://api.github.com/repos/' + GH_REPO + '/contents/' + path, {
    method: 'PUT', headers: { ...(await ghHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('gh put ' + path + ' ' + r.status);
  return true;
}

// DNS: A-запись через DoH, с кешем на время сборки.
const DNS_CACHE = new Map();
async function resolveIp(host) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
  if (DNS_CACHE.has(host)) return DNS_CACHE.get(host);
  try {
    const r = await fetch('https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(host) + '&type=A', {
      headers: { accept: 'application/dns-json', 'User-Agent': 'Mozilla/5.0' },
    });
    const j = await r.json();
    const a = (j.Answer || []).find((x) => x.type === 1);
    if (a && a.data) { DNS_CACHE.set(host, a.data); return a.data; }
  } catch (e) {}
  try {
    const r2 = await fetch('https://dns.google/resolve?name=' + encodeURIComponent(host) + '&type=A', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const j2 = await r2.json();
    const a2 = (j2.Answer || []).find((x) => x.type === 1);
    if (a2 && a2.data) { DNS_CACHE.set(host, a2.data); return a2.data; }
  } catch (e) {}
  DNS_CACHE.set(host, '');
  return '';
}

// Ищем страны для набора IP: читаем CSV чанками и идём двумя указателями.
async function countriesFor(entries, url) {
  // entries: [{host, ip}] — только валидные IP
  const list = entries.filter((e) => e.ip > 0).sort((a, b) => a.ip - b.ip);
  const out = {};
  if (!list.length) return out;

  let size = 0;
  try {
    const h = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0' } });
    size = +(h.headers.get('content-length') || 0);
  } catch (e) {}
  if (!size) size = 16_000_000;

  let ptr = 0, carry = '';
  for (let off = 0; off < size && ptr < list.length; off += CHUNK) {
    const end = Math.min(size - 1, off + CHUNK - 1);
    let text = '';
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=' + off + '-' + end } });
      text = await r.text();
    } catch (e) { break; }
    if (!text) break;
    const lines = (carry + text).split('\n');
    carry = lines.pop() || '';           // строка могла оборваться на границе чанка
    if (off + CHUNK >= size && carry) lines.push(carry);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l || l.length > 40) continue;
      const c1 = l.indexOf(','), c2 = l.indexOf(',', c1 + 1);
      if (c1 < 0 || c2 < 0) continue;
      const s0 = ipToNum(l.slice(0, c1));
      if (s0 < 0) continue;
      while (ptr < list.length && list[ptr].ip < s0) ptr++;
      if (ptr >= list.length) break;
      const e0 = ipToNum(l.slice(c1 + 1, c2));
      if (list[ptr].ip <= (e0 < 0 ? 0xffffffff : e0)) {
        out[list[ptr].host] = l.slice(c2 + 1).trim().toUpperCase();
        ptr++;
      }
    }
    if (off === 0 && size <= CHUNK) break;
  }
  return out;
}

// Карта host -> CC кешируется в репозитории на сутки (GEO_MAP_FILE объявлен выше).
async function loadGeoMap() {
  try {
    const m = await ghFileMeta(GEO_MAP_FILE);
    if (m && m.text) {
      const j = JSON.parse(m.text);
      if (j && j.ts && Date.now() - j.ts < 24 * 3600 * 1000 && j.map) return j.map;
    }
  } catch (e) {}
  return null;
}
async function saveGeoMap(map) {
  try { await ghPut(GEO_MAP_FILE, JSON.stringify({ ts: Date.now(), map }), 'geoip: cache country map'); } catch (e) {}
}

// Проставить флаг по стране; вернуть карту host -> CC.
async function tagCountries(items) {
  const cached = (await loadGeoMap()) || {};
  const hosts = [...new Set(items.map((x) => x.host).filter(Boolean))].filter((h) => !cached[h]);
  if (!hosts.length) return cached;
  const ips = [];
  for (let i = 0; i < hosts.length; i += 8) {
    const chunk = hosts.slice(i, i + 8);
    const got = await Promise.all(chunk.map((h) => resolveIp(h)));
    chunk.forEach((h, k) => { const n = ipToNum(got[k] || ''); if (n > 0) ips.push({ host: h, ip: n }); });
  }
  // Локальный разбор CSV: WebNet77 (whois, как в GeoLite2), резерв — DB-IP.
  let fresh = await countriesFor(ips, WEBNET_URL);
  const rest = ips.filter((e) => !fresh[e.host]);
  if (rest.length) {
    const extra = await countriesFor(rest, GEO_URL);
    for (const k of Object.keys(extra)) if (!fresh[k]) fresh[k] = extra[k];
  }
  const map = Object.assign({}, cached, fresh);
  if (Object.keys(fresh).length) await saveGeoMap(map);
  return map;
}
// ---------- sources.json ----------
function b64d(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = String(s || '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = []; let buf = 0, bits = 0;
  for (let i = 0; i < clean.length; i++) { buf = (buf << 6) | A.indexOf(clean[i]); bits += 6; if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff); } }
  return new TextDecoder().decode(new Uint8Array(out));
}
function b64e(str) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const b = new TextEncoder().encode(str); let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const b0 = b[i], b1 = b[i + 1], b2 = b[i + 2];
    out += A[b0 >> 2]; out += A[((b0 & 3) << 4) | ((b1 || 0) >> 4)];
    out += b1 === undefined ? '=' : A[((b1 & 15) << 2) | ((b2 || 0) >> 6)];
    out += b2 === undefined ? '=' : A[b2 & 63];
  }
  return out;
}
async function ghFile(path) {
  const r = await fetch('https://api.github.com/repos/' + GH_REPO + '/contents/' + path + '?ref=gh-pages', { headers: await ghHeaders() });
  if (!r.ok) return null;
  const j = await r.json();
  return { sha: j.sha || '', text: j.content ? b64d(j.content) : '' };
}

// ---------- push to GitHub ----------
// ---------- base64 (декодирование ответа GitHub) ----------
function fromB64(b64) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = String(b64 || '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = [];
  let buf = 0, bits = 0;
  for (let i = 0; i < clean.length; i++) {
    buf = (buf << 6) | A.indexOf(clean[i]);
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff); }
  }
  return new TextDecoder().decode(new Uint8Array(out));
}

// Полезная нагрузка файла: конфиги + заголовки, КРОМЕ дат (#announce/#updated).
// Если поменялся любой заголовок (например, profile-update-interval) — тоже публикуем.
function configLines(text) {
  return String(text || '').split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#announce:') && !l.startsWith('#updated:'));
}
function sameSet(a, b) {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  for (const x of b) if (!s.has(x)) return false;
  return true;
}

async function pushGithub(name, content, branch) {
  const path = 'special/' + name;
  const api = 'https://api.github.com/repos/' + GH_REPO + '/contents/' + path;
  const h = await ghHeaders();

  let sha = '', oldText = '';
  try {
    const r = await fetch(api + '?ref=' + branch, { headers: h });
    if (r.ok) {
      const j = await r.json();
      sha = j.sha || '';
      if (j.content) oldText = fromB64(j.content);
    }
  } catch (e) {}

  const now = configLines(content);
  const before = configLines(oldText);

  // Ничего не изменилось — коммит не делаем: иначе на каждый прогон
  // появляется «update …», меняющее только дату.
  if (sha && sameSet(now, before)) return { status: 'same', count: now.length };

  const added = now.filter((x) => !new Set(before).has(x)).length;
  const removed = before.filter((x) => !new Set(now).has(x)).length;

  const body = {
    message: name + ': +' + added + '/-' + removed + ' → ' + now.length + ' конфигов',
    content: toB64(content),
    branch: branch,
  };
  if (sha) body.sha = sha;

  const res = await fetch(api, {
    method: 'PUT',
    headers: { ...h, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error('github push ' + branch + ' ' + res.status + ': ' + txt.slice(0, 160));
  return { status: 'pushed', added, removed, count: now.length };
}

// Ветки, куда публикуем: gh-pages (GitHub Pages) и main (старые ссылки клиентов).
const BRANCHES = ['gh-pages', 'main'];
const ADMIN_ID = 1346796505;

function getCountFromAnchor(text) {
  const m = text.match(/^#count:\s*(\d+)/m);
  return m ? +m[1] : null;
}

async function sendAdminAlert(text) {
  try { await api.sendMessage({ chat_id: ADMIN_ID, text: text, parse_mode: 'HTML' }); } catch (e) {}
}

export async function rebuildAll() {
  const report = [];
  const sources = await loadSources();

  // Fail-closed: слишком мало источников — сборка не идёт, шлём алерт.
  if (sources.length < 8) {
    const msg = '⚠️ <b>Libere build: источников меньше 8</b>\n' +
      'Загружено: ' + sources.length + ' (ожидается 11).\n' +
      'Сборка остановлена — подписки не обновлены.';
    await sendAdminAlert(msg);
    report.push(msg.replace(/<[^>]+>/g, ''));
    return report;
  }

  const counts = {};
  const results = {};

  // Сначала считаем конфиги, без пуша — чтобы можно было сравнить с прошлым.
  for (const name of ['anchor', 'minis']) {
    const r = await buildSet(name, sources);
    results[name] = r;
    counts[name] = r.count;
  }

  // Защита выхода: не пушим подписку, если конфигов стало меньше 70% от прошлой.
  for (const name of ['anchor', 'minis']) {
    const prev = await ghFile('special/' + name);
    const prevCount = prev && prev.text ? getCountFromAnchor(prev.text) : null;
    if (prevCount && counts[name] < Math.round(prevCount * 0.7)) {
      results[name].skipped = true;
      results[name].prevCount = prevCount;
    }
  }

  // Пушим только те, что не skipped.
  for (const name of ['anchor', 'minis']) {
    const r = results[name];
    const parts = [];
    if (r.skipped) {
      const msg = '⚠️ <b>Libere build: ' + name + ' пропущен</b>\n' +
        'Конфигов: ' + counts[name] + ' < 70% от ' + r.prevCount + '.\n' +
        'Подписка не обновлена, пользователи остаются на старой версии.';
      await sendAdminAlert(msg);
      report.push(name + ': ' + counts[name] + ' конфигов (пропущен, был ' + r.prevCount + ')');
      continue;
    }
    let changed = false;
    for (const b of BRANCHES) {
      try {
        const res = await pushGithub(name, r.content, b);
        if (res.status === 'same') parts.push(b + ' без изменений');
        else { changed = true; parts.push(b + ' +' + res.added + '/-' + res.removed); }
      } catch (e) { parts.push(b + ' ERR'); }
    }
    report.push(
      name + ': ' + r.count + ' конфигов (' + parts.join(', ') + ')' +
      ' · всего ' + r.raw + ' · дублей -' + r.dups + ' · по странам -' + r.byCountry +
      (r.relays ? ' · релеев ' + r.relays : '') +
      (r.unknown && Object.keys(r.unknown).length ? ' · ❓неизвестные: ' + Object.keys(r.unknown).map((k) => k + ':' + r.unknown[k]).join(', ') : '') +
      (changed ? '' : ' — не менялось')
    );
    counts[name] = r.perSource;
  }

  // После успешной сборки обновляем good.json и датированный снимок.
  try {
    await saveGoodSources(sources);
    await saveSnapshot(sources);
  } catch (e) { report.push('good/snapshot: ' + (e.message || e)); }

  // Сохраняем, сколько дал каждый источник.
  try {
    let touched = false;
    for (const s of sources) {
      const c = (counts.anchor[s.name] || 0) + (s.tier === 'both' ? (counts.minis[s.name] || 0) : 0);
      const prev = s.lastCount;
      const n = s.tier === 'both' ? Math.max(counts.anchor[s.name] || 0, counts.minis[s.name] || 0) : (counts[s.tier] && counts[s.tier][s.name]) || 0;
      if (prev !== n) { s.lastCount = n; s.lastAt = new Date().toISOString(); touched = true; }
    }
    if (touched) await saveSources(sources);
  } catch (e) { report.push('sources.json: ' + (e.message || e)); }

  return report;
}

// Endpoint: пересборка подписок (cron-job.org /manage/run и кнопка в боте).
export default async function () {
  const report = await rebuildAll();
  return { ok: true, report, at: new Date().toISOString() };
}

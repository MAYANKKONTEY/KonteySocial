'use strict';

const IG_HOME = 'https://www.instagram.com/';
const CDN_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;
const LIMITS = { audio: 30 * 1024 * 1024, image: 20 * 1024 * 1024, video: 40 * 1024 * 1024 };

// Toolbar button: open the panel on an Instagram tab (creating one if needed).
chrome.action.onClicked.addListener(async (tab) => {
  if (tab?.id && tab.url?.startsWith(IG_HOME)) {
    await sendToTab(tab.id, { type: 'IGDU_TOGGLE_PANEL' });
    return;
  }
  const [existing] = await chrome.tabs.query({ url: `${IG_HOME}*` });
  if (existing?.id) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    const delivered = await sendToTab(existing.id, { type: 'IGDU_OPEN_PANEL' });
    if (!delivered) await chrome.tabs.reload(existing.id); // tab predates the install
    return;
  }
  await chrome.tabs.create({ url: `${IG_HOME}?igdu=open` });
});

async function sendToTab(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return true;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  let task = null;
  if (msg?.type === 'IGDU_FETCH_BYTES') task = fetchBytes(msg.url, msg.kind);
  else if (msg?.type === 'IGDU_DOWNLOAD') task = download(msg.url, msg.filename);
  else if (msg?.type === 'IGDU_SCHEDULE') task = schedule(msg.id, msg.when);
  else if (msg?.type === 'IGDU_UNSCHEDULE') task = unschedule(msg.id);
  else if (msg?.type === 'IGDU_NOTIFY') task = notify(msg.title, msg.message);
  else if (msg?.type === 'IGDU_FONT') task = loadFont();
  else if (msg?.type === 'IGDU_OPEN_DASHBOARD') task = chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') }).then(() => ({ ok: true }));
  if (!task) return false;
  task.then(sendResponse, (err) => sendResponse({ error: err.message || String(err) }));
  return true; // async response
});

function cdnUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid media URL');
  }
  if (url.protocol !== 'https:' || !CDN_HOSTS.test(url.hostname)) {
    throw new Error(`Refusing to fetch from ${url.hostname}`);
  }
  return url;
}

// Instagram's CDN may not send CORS headers to the page, and cross-origin pixels would
// taint the canvas. The service worker has host permissions, so it fetches the bytes.
async function fetchBytes(rawUrl, kind) {
  const url = cdnUrl(rawUrl);
  const max = LIMITS[kind] || LIMITS.image;
  const res = await fetch(url.href, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  if (Number(res.headers.get('content-length') || 0) > max) throw new Error('File is too large');
  const buf = await res.arrayBuffer();
  if (buf.byteLength > max) throw new Error('File is too large');
  return { base64: toBase64(buf), type: res.headers.get('content-type') || 'application/octet-stream' };
}

/** The panel's heading font, read from the extension package (fixed path; no network). */
let fontCache = null;
function loadFont() {
  fontCache ||= fetch(chrome.runtime.getURL('fonts/amatic-sc-700.woff2'))
    .then((res) => res.arrayBuffer())
    .then((buf) => ({ base64: toBase64(buf) }))
    .catch((err) => { fontCache = null; throw err; });
  return fontCache;
}

function safeFilename(name) {
  const parts = String(name || '')
    .split('/')
    .map((p) => p.replace(/[^\w.\-]+/g, '_').replace(/^\.+/, ''))
    .filter(Boolean);
  if (parts.length < 2 || parts[0] !== 'Instagram') throw new Error('Invalid file name');
  return parts.join('/');
}

async function download(rawUrl, filename) {
  const url = cdnUrl(rawUrl);
  const id = await chrome.downloads.download({
    url: url.href,
    filename: safeFilename(filename),
    conflictAction: 'uniquify',
    saveAs: false,
  });
  return { id };
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

// ------------------------------------------------------------- scheduler
// Posts are stored and published by the content script on instagram.com (it has the session).
// This worker only keeps alarms and wakes an Instagram tab when something is due.
// A copy of {id: when} lives in storage because Chrome may drop alarms on restart.

const ALARM_PREFIX = 'igdu:';
const ID_RE = /^[\w-]{1,64}$/;

// Serialize mirror updates: messages and alarms can arrive at the same time.
let mirrorChain = Promise.resolve();
function withMirror(fn) {
  const run = mirrorChain.then(async () => {
    const mirror = (await chrome.storage.local.get('scheduleMirror')).scheduleMirror || {};
    const changed = await fn(mirror);
    if (changed) await chrome.storage.local.set({ scheduleMirror: mirror });
  });
  mirrorChain = run.catch(() => {});
  return run;
}

async function getMirror() {
  return (await chrome.storage.local.get('scheduleMirror')).scheduleMirror || {};
}

async function schedule(id, when) {
  if (!ID_RE.test(String(id)) || !Number.isFinite(when)) throw new Error('Bad schedule request');
  await withMirror((mirror) => {
    mirror[id] = when;
    return true;
  });
  await chrome.alarms.create(ALARM_PREFIX + id, { when: Math.max(when, Date.now() + 1000) });
  return { ok: true };
}

async function unschedule(id) {
  if (!ID_RE.test(String(id))) throw new Error('Bad schedule request');
  await withMirror((mirror) => (id in mirror ? delete mirror[id] : false));
  await chrome.alarms.clear(ALARM_PREFIX + id);
  return { ok: true };
}

async function notify(title, message) {
  try {
    await chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: String(title || 'KonteySocial').slice(0, 80),
      message: String(message || '').slice(0, 300),
    });
  } catch {
    /* notifications disabled */
  }
  return { ok: true };
}

/** Asks an open Instagram tab to post what is due, or opens one in the background. */
async function wakeInstagram() {
  const tabs = await chrome.tabs.query({ url: `${IG_HOME}*` });
  for (const tab of tabs) {
    if (tab.id && tab.status === 'complete' && (await sendToTab(tab.id, { type: 'IGDU_CHECK_DUE' }))) return;
  }
  if (tabs.some((t) => t.status === 'loading')) return; // it will check on load
  try {
    await chrome.tabs.create({ url: IG_HOME, active: false });
  } catch {
    // No window open (e.g. Chrome still running on Mac with every window closed): open a quiet one.
    await chrome.windows.create({ url: IG_HOME, focused: false, state: 'minimized' });
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith(ALARM_PREFIX)) return;
  const id = alarm.name.slice(ALARM_PREFIX.length);
  await withMirror((mirror) => (id in mirror ? delete mirror[id] : false));
  await wakeInstagram();
});

async function restoreAlarms() {
  const mirror = await getMirror();
  const existing = new Set((await chrome.alarms.getAll()).map((a) => a.name));
  for (const [id, when] of Object.entries(mirror)) {
    if (!existing.has(ALARM_PREFIX + id)) {
      await chrome.alarms.create(ALARM_PREFIX + id, { when: Math.max(when, Date.now() + 5000) });
    }
  }
}

chrome.runtime.onStartup.addListener(restoreAlarms);
chrome.runtime.onInstalled.addListener((details) => {
  restoreAlarms();
  // Fresh install: open Instagram with the panel showing, so the welcome card is the first thing people see.
  if (details?.reason === 'install') chrome.tabs.create({ url: `${IG_HOME}?igdu=open` }).catch(() => {});
});

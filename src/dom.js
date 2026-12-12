/* Small DOM helpers shared by the panel and the editor (no innerHTML: Trusted-Types safe). */
(() => {
  'use strict';

  const IGDU = (globalThis.IGDU = globalThis.IGDU || {});

  function makeH(refs = {}) {
    return function h(tag, props, ...children) {
      const el = document.createElement(tag);
      for (const [key, value] of Object.entries(props || {})) {
        if (value == null || value === false) continue;
        if (key === 'ref') refs[value] = el;
        else if (key === 'class') el.className = value;
        else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value); // CSSOM: CSP-safe
        else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
        else if (['value', 'checked', 'multiple', 'muted', 'disabled'].includes(key)) el[key] = value;
        else el.setAttribute(key, value === true ? '' : String(value));
      }
      for (const child of children.flat()) {
        if (child != null && child !== false) el.append(child instanceof Node ? child : String(child));
      }
      return el;
    };
  }

  const h = makeH();

  const fmtTime = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function userRow(user, onPick) {
    return h(
      'li',
      {},
      h(
        'button',
        {
          type: 'button',
          class: 'user-row',
          onmousedown: (e) => e.preventDefault(), // keep focus in the caption box
          onclick: () => onPick(user),
        },
        user.pic ? h('img', { src: user.pic, alt: '' }) : h('span', { class: 'avatar' }),
        h(
          'span',
          { class: 'u-meta' },
          h('strong', {}, user.username + (user.verified ? ' ✓' : '')),
          h('span', { class: 'small' }, user.fullName || ''),
        ),
      ),
    );
  }

  /** Generic debounced search box: search(q) → results, renderRow(result, pick) → <li>. */
  function searchPicker({ placeholder, search, renderRow, onPick, empty = 'No results.' }) {
    const input = h('input', { type: 'search', placeholder, 'aria-label': placeholder, autocomplete: 'off' });
    const status = h('p', { class: 'small', hidden: true });
    const list = h('ul', { class: 'suggest' });
    let timer = null;
    let seq = 0;
    const clear = () => {
      list.replaceChildren();
      status.hidden = true;
    };
    const pick = (result) => {
      onPick(result);
      input.value = '';
      clear();
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (!q) return clear();
      timer = setTimeout(async () => {
        const mine = ++seq;
        try {
          const results = await search(q);
          if (mine !== seq) return;
          status.hidden = results.length > 0;
          status.textContent = empty;
          list.replaceChildren(...results.map((r) => renderRow(r, pick)));
        } catch (err) {
          if (mine !== seq) return;
          list.replaceChildren();
          status.hidden = false;
          status.textContent = `Search failed: ${err.message}`;
        }
      }, 300);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.preventDefault();
    });
    return h('div', { class: 'picker' }, input, status, list);
  }

  /** Search box that lists Instagram accounts and calls onPick(user). */
  function userPicker({ placeholder = 'Search people', onPick }) {
    return searchPicker({
      placeholder,
      empty: 'No accounts found.',
      search: (q) => IGDU.api.searchUsers(q.replace(/^@/, '')),
      renderRow: (u, pick) => userRow(u, pick),
      onPick,
    });
  }

  /** Downloads bytes from Instagram's CDN through the service worker (avoids CORS/canvas tainting). */
  async function fetchBlob(url, kind) {
    const res = await IGDU.ext.send({ type: 'IGDU_FETCH_BYTES', url, kind });
    if (!res || res.error) throw new Error(res?.error || 'Download failed');
    const binary = atob(res.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: res.type });
  }

  /** A log list + progress bar pair for a footer. */
  function makeLog() {
    const list = h('ol', { class: 'log', 'aria-live': 'polite' });
    const bar = h('div');
    const progressEl = h('div', { class: 'progress', hidden: true }, bar);
    let statusLine = null;
    const api = {
      els: [progressEl, list],
      log(message, kind = '') {
        statusLine = null;
        const li = h('li', { class: kind }, message);
        list.append(li);
        li.scrollIntoView({ block: 'nearest' });
      },
      status(message) {
        if (!statusLine) {
          statusLine = h('li');
          list.append(statusLine);
        }
        statusLine.textContent = message;
      },
      link(prefix, href, text) {
        statusLine = null;
        const li = h('li', { class: 'ok' }, prefix);
        if (href) li.append(h('a', { href, target: '_blank', rel: 'noopener' }, text));
        list.append(li);
        li.scrollIntoView({ block: 'nearest' });
      },
      /** A button inside the log (e.g. "Copy error report"). */
      action(label, onClick) {
        statusLine = null;
        const li = h('li', {}, h('button', { class: 'btn', type: 'button', onclick: onClick }, label));
        list.append(li);
        li.scrollIntoView({ block: 'nearest' });
      },
      text: () => list.innerText,
      progress(fraction) {
        progressEl.hidden = fraction == null;
        if (fraction != null) bar.style.width = `${Math.round(fraction * 100)}%`;
      },
      reset() {
        statusLine = null;
        list.replaceChildren();
        api.progress(null);
      },
    };
    return api;
  }

  function fmtCount(n) {
    if (n == null) return '–';
    const short = (v, digits) => v.toFixed(digits).replace(/\.0$/, '');
    if (n >= 1e6) return `${short(n / 1e6, n >= 1e7 ? 0 : 1)}M`;
    if (n >= 1e3) return `${short(n / 1e3, n >= 1e4 ? 0 : 1)}K`;
    return String(Math.round(n));
  }

  const fmtDateTime = (ms) =>
    new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  /** ms → value for <input type="datetime-local"> in local time. */
  function toLocalInput(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /** Saves text as a file through a temporary link (works from the content script). */
  function saveTextFile(filename, text, type = 'text/csv') {
    const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.documentElement.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function toCsv(rows) {
    const cell = (v) => {
      const t = String(v ?? '');
      return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    return rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }

  IGDU.dom = {
    makeH,
    h,
    fmtTime,
    fmtCount,
    fmtDateTime,
    toLocalInput,
    sleep,
    userRow,
    userPicker,
    searchPicker,
    fetchBlob,
    makeLog,
    saveTextFile,
    toCsv,
  };
})();

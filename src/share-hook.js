/*
 * Adds an "Add to your story" button to Instagram's own share (paper-plane) dialog, so you can
 * reshare a post or reel to your story from desktop the way the app does.
 *
 * Instagram's markup changes often, so this is best-effort: the Reshare tab in the panel
 * always works with a pasted link.
 */
(() => {
  'use strict';

  if (window.top !== window || globalThis.__igduShareHook) return;
  globalThis.__igduShareHook = true;

  const SHARE_LABEL = /^(share|share post|send|send post|share to|teilen|compartir|partager|condividi|compartilhar|साझा करें|शेयर करें)$/i;
  const CODE_IN_PATH = /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/;
  const WINDOW_MS = 5000;
  let last = null; // { code, at }

  function labelOf(el) {
    const own = el.getAttribute('aria-label') || '';
    if (own) return own.trim();
    const svg = el.querySelector('svg[aria-label]');
    return svg ? svg.getAttribute('aria-label').trim() : '';
  }

  function codeNear(el) {
    const scope = el.closest('article') || el.closest('[role="dialog"]') || el.closest('main');
    if (scope) {
      for (const a of scope.querySelectorAll('a[href]')) {
        const m = a.getAttribute('href').match(CODE_IN_PATH);
        if (m) return m[1];
      }
    }
    const m = location.pathname.match(CODE_IN_PATH);
    return m ? m[1] : null;
  }

  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target instanceof Element ? e.target.closest('button, [role="button"], a') : null;
      if (!btn || btn.closest('#igdu-host')) return;
      if (!SHARE_LABEL.test(labelOf(btn))) return;
      const code = codeNear(btn);
      if (code) last = { code, at: Date.now() };
    },
    true,
  );

  function inject(dialog) {
    if (!last || Date.now() - last.at > WINDOW_MS) return;
    if (dialog.querySelector('[data-igdu-share]')) return;
    const { code } = last;
    last = null;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.igduShare = '1';
    btn.textContent = '＋ Add to your story (Desktop Uploader)';
    Object.assign(btn.style, {
      display: 'block',
      width: 'calc(100% - 32px)',
      margin: '12px 16px',
      padding: '10px 12px',
      border: '0',
      borderRadius: '999px',
      background: 'linear-gradient(165deg, #ff7b00 0%, #ffa200 55%, #ffd000 100%)',
      color: '#2b1600',
      font: '600 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      cursor: 'pointer',
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // close Instagram's dialog
      globalThis.IGDU.ui.openReshare(`https://www.instagram.com/p/${code}/`);
    });
    const container = dialog.querySelector('[role="dialog"] > div, div') || dialog;
    container.prepend(btn);
  }

  new MutationObserver((mutations) => {
    if (!last) return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (!(node instanceof Element)) continue;
        const dialog = node.matches('[role="dialog"]') ? node : node.querySelector('[role="dialog"]');
        if (dialog) inject(dialog);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
})();

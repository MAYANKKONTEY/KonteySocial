/*
 * Hides sponsored and "Suggested for you" posts in the home feed (both off by default).
 * Matches the small label text Instagram shows on those posts, in several languages.
 */
(() => {
  'use strict';

  if (window.top !== window || !globalThis.IGDU?.store) return;

  const { store } = globalThis.IGDU;

  const SPONSORED = /^(sponsored|paid partnership|gesponsert|sponsorisé|sponsorizzato|patrocinado|publicidad|patrocinada|реклама|sponsorlu|gesponsord|sponsrad|sponset|sponsoroitu|sponsorowane|प्रायोजित|広告|광고|赞助内容|贊助|مُموَّل|ממומן|bersponsor|được tài trợ)$/i;
  const SUGGESTED = /^(suggested for you|suggested posts|vorgeschlagen für dich|suggestions pour vous|suggeriti per te|sugerencias para ti|sugestões para você|рекомендации для вас|senin için öneriler|आपके लिए सुझाए गए|おすすめ|회원님을 위한 추천|为你推荐|為你推薦)$/i;

  const opts = { hideSponsored: false, hideSuggested: false };
  const HIDDEN_ATTR = 'data-igdu-hidden';

  function labelOf(article) {
    // The label is a short text node in the post header (first ~40 short spans/links).
    const nodes = article.querySelectorAll('header span, header a, span, a');
    let checked = 0;
    for (const n of nodes) {
      if (n.childElementCount) continue;
      const t = n.textContent.trim();
      if (!t || t.length > 40) continue;
      if (SPONSORED.test(t)) return 'sponsored';
      if (SUGGESTED.test(t)) return 'suggested';
      if (++checked > 40) break;
    }
    return null;
  }

  function apply(article) {
    const kind = labelOf(article);
    const hide = (kind === 'sponsored' && opts.hideSponsored) || (kind === 'suggested' && opts.hideSuggested);
    if (hide) {
      article.setAttribute(HIDDEN_ATTR, kind);
      article.style.display = 'none';
    } else if (article.hasAttribute(HIDDEN_ATTR)) {
      article.removeAttribute(HIDDEN_ATTR);
      article.style.display = '';
    }
  }

  const scanAll = () => document.querySelectorAll('main article').forEach(apply);

  let pending = false;
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (opts.hideSponsored || opts.hideSuggested || document.querySelector(`[${HIDDEN_ATTR}]`)) scanAll();
    });
  });

  async function init() {
    opts.hideSponsored = await store.get('hideSponsored');
    opts.hideSuggested = await store.get('hideSuggested');
    observer.observe(document.body, { childList: true, subtree: true });
    scanAll();
  }

  for (const key of ['hideSponsored', 'hideSuggested']) {
    store.onChange(key, (v) => {
      opts[key] = Boolean(v);
      scanAll();
    });
  }

  init().catch((err) => console.warn('[Desktop Uploader] feed cleaner', err));
  globalThis.IGDU.feedCleaner = { _labelOf: labelOf, scanAll };
})();

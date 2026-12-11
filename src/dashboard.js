/* Extension dashboard page: reads the data feed from chrome.storage.local and redraws live. */
(() => {
  'use strict';

  const { growth, dashboard } = globalThis.IGDU;
  const KEY = 'igduFeed';
  const root = document.getElementById('root');
  let current = growth.emptyFeed();

  function actions() {
    const btn = (label, onclick, cls = 'btn') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = label;
      b.addEventListener('click', onclick);
      return b;
    };
    const wrap = document.createElement('div');
    wrap.className = 'actions';
    wrap.append(
      btn('⬇ Export data file', () => {
        const name = `igdu-feed-${current.account?.username || 'me'}-${new Date().toISOString().slice(0, 10)}.json`;
        const url = URL.createObjectURL(new Blob([JSON.stringify({ ...current, exportedAt: Date.now() })], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }),
      btn('Open Instagram', () => window.open('https://www.instagram.com/?igdu=open', '_blank', 'noopener'), 'btn primary'),
    );
    return wrap;
  }

  function draw() {
    dashboard.render(root, current, { source: 'extension', actions: actions() });
  }

  chrome.storage.local.get(KEY).then((data) => {
    if (data[KEY]?.schema === growth.FEED_SCHEMA) current = data[KEY];
    draw();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && KEY in changes) {
      current = changes[KEY].newValue || growth.emptyFeed();
      draw();
    }
  });
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(draw, 150);
  });
})();

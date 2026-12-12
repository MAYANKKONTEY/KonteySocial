/*
 * Online dashboard glue. The person uploads the data file exported by the extension.
 * It is checked (sanitizeFeed), drawn, and, when this page can save, stored in the viewer's
 * own private space (data/users/<their id>/...), which nobody else on the page can read.
 */
{
  const G = IGDU.growth;
  const D = IGDU.dashboard;
  const root = document.getElementById('root');
  const PARTS = ['core', 'posts', 'preds', 'radar', 'analyses'];
  const MAX_FILE = 5 * 1024 * 1024;
  let feed = null;
  let source = 'online';
  let store = null; // {db, uid} once available
  let saved = false;
  let status = '';
  let confirmRemove = false;

  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
    return n;
  };

  function fileButton(label, primary) {
    const input = el('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', id: primary ? 'feed-file' : 'feed-file-2' });
    input.addEventListener('change', () => input.files[0] && readFile(input.files[0]));
    return el('label', { class: `btn${primary ? ' primary' : ''}` }, input, label);
  }

  function statusLine() {
    return el('p', { class: 'sub status', role: 'status' }, status);
  }

  function actions() {
    const wrap = el('div', { class: 'actions' }, fileButton('Upload newer file', false));
    if (source === 'example') wrap.append(el('button', { type: 'button', class: 'btn', onclick: () => { feed = null; draw(); } }, 'Close example'));
    if (saved) {
      wrap.append(
        el('button', { type: 'button', class: 'btn', onclick: removeSaved }, confirmRemove ? 'Click again to remove' : 'Remove from my account'),
      );
    }
    const box = el('div', { class: 'action-col' }, wrap, statusLine());
    return box;
  }

  function empty() {
    root.replaceChildren(
      el(
        'header',
        { class: 'band top' },
        el(
          'div',
          { class: 'wrap' },
          el('h1', {}, 'See your Instagram growth in one place'),
          el('p', { class: 'sub' }, 'Followers over time, view predictions checked against real results, viral outliers in your niche and reel breakdowns — from the free Desktop Uploader extension.'),
          el(
            'ol',
            { class: 'steps' },
            el('li', {}, el('b', {}, 'Export. '), 'In the extension on instagram.com: Grow → Data → Export data file.'),
            el('li', {}, el('b', {}, 'Upload. '), 'Pick that file here. It is checked before anything is shown.'),
            el('li', {}, el('b', {}, 'Come back. '), 'It is kept in your own private space on this page, so it opens on your phone too.'),
          ),
          el('div', { class: 'actions' }, fileButton('Upload data file', true), el('button', { type: 'button', class: 'btn', onclick: showExample }, 'Show an example')),
          statusLine(),
        ),
      ),
      el(
        'main',
        { class: 'wrap content' },
        el(
          'section',
          { class: 'card' },
          el('h2', {}, 'What the file holds'),
          el('p', { class: 'muted' }, 'Your username and follower counts, the public numbers and first caption line of your recent posts, the predictions and how they turned out, and public numbers from accounts you scanned with Radar. No password, cookie or message. Nobody else who opens this page can see your data, and you can remove it at any time.'),
        ),
      ),
    );
  }

  let lastWidth = 0;
  function draw() {
    if (!feed) empty();
    else D.render(root, feed, { source, actions: actions() });
    lastWidth = root.clientWidth;
  }

  function setStatus(t) {
    status = t;
    const n = root.querySelector('.status');
    if (n) n.textContent = t;
  }

  async function readFile(file) {
    if (file.size > MAX_FILE) return setStatus('That file is too big for a data file (over 5 MB).');
    let parsed;
    try {
      parsed = G.sanitizeFeed(JSON.parse(await file.text()));
    } catch (err) {
      return setStatus(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message);
    }
    feed = parsed;
    source = 'online';
    confirmRemove = false;
    status = 'Checking where to keep it…';
    draw();
    await save();
  }

  async function save() {
    if (!store) {
      setStatus('Shown in this tab only. Open this page while signed in to Claude to keep it.');
      return;
    }
    const docs = {
      core: { updatedAt: feed.updatedAt, account: feed.account, followerHistory: feed.followerHistory, model: feed.model },
      posts: { items: feed.posts },
      preds: { items: feed.predictions },
      radar: { radar: feed.radar },
      analyses: { items: feed.analyses },
    };
    try {
      for (const part of PARTS) {
        const body = { schema: G.FEED_SCHEMA, version: G.FEED_VERSION, ...docs[part] };
        if (JSON.stringify(body).length > 250000) throw new Error(`the ${part} part is too large`);
        await store.db.doc(`data/users/${store.uid}/${part}`).set(body);
      }
      saved = true;
      status = `Saved to your private space on ${new Date().toLocaleString()}.`;
    } catch (err) {
      saved = false;
      status = `Shown in this tab only. It couldn't be saved (${err.code || err.message}).`;
    }
    draw();
  }

  async function removeSaved() {
    if (!confirmRemove) {
      confirmRemove = true;
      draw();
      return;
    }
    confirmRemove = false;
    try {
      for (const part of PARTS) await store.db.doc(`data/users/${store.uid}/${part}`).delete();
      saved = false;
      feed = null;
      status = 'Removed. Nothing of yours is stored on this page now.';
    } catch (err) {
      status = `Couldn't remove it (${err.code || err.message}). Try again.`;
    }
    draw();
  }

  async function loadSaved() {
    const snaps = await Promise.all(PARTS.map((p) => store.db.doc(`data/users/${store.uid}/${p}`).get()));
    if (!snaps[0].exists) return false;
    const [core, posts, preds, radar, analyses] = snaps.map((x) => (x.exists ? x.data() : {}));
    feed = G.sanitizeFeed({
      schema: G.FEED_SCHEMA,
      version: G.FEED_VERSION,
      updatedAt: core.updatedAt,
      account: core.account,
      followerHistory: core.followerHistory,
      model: core.model,
      posts: posts.items,
      predictions: preds.items,
      radar: radar.radar,
      analyses: analyses.items,
    });
    saved = true;
    source = 'online';
    status = 'Loaded from your private space.';
    draw();
    return true;
  }

  // ---------------------------------------------------------------- example

  function showExample() {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const DAY = 864e5;
    const now = Date.now();
    const f = G.emptyFeed();
    f.account = { id: '0', username: 'example_creator', followers: 0, following: 310, postCount: 64 };
    let followers = 8200;
    for (let d = 60; d >= 0; d -= 2) {
      followers += Math.round(18 + rnd() * 40 + (d < 20 ? 35 : 0));
      f.followerHistory.push({ t: now - d * DAY, followers });
    }
    f.account.followers = followers;
    const views = (t, lift) => Math.round(Math.expm1(Math.log(4200) + lift + [-0.5, -0.3, 0, 0.25, 0.4, 0.1][Math.floor(new Date(t).getHours() / 4)] + (rnd() - 0.5) * 0.9));
    const hooks = ['3 mistakes that kill your reach', 'I tried posting at 7 pm for a month', 'Nobody tells beginners this', 'How I edit a reel in 10 minutes', 'Stop doing this in your captions'];
    for (let i = 0; i < 40; i++) {
      const t = now - (86 - i * 2) * DAY - Math.floor(rnd() * 12) * 3600e3;
      f.posts.push({ id: `e${i}`, code: '', kind: 'reel', t, plays: views(t, i > 30 ? 0.5 : 0), likes: null, comments: null, dur: 12 + Math.round(rnd() * 30), hashtags: 3, hook: hooks[i % hooks.length] });
    }
    G.maintain(f, now - 20 * DAY);
    // Ten real checks: the account takes off at post 31, the model misses, then retunes.
    for (let i = 30; i < 40; i++) {
      const p = f.posts[i];
      const est = G.predict({ ...f, posts: f.posts.slice(0, i) }, { kind: 'reel', t: p.t, dur: p.dur });
      const pred = { id: `x${i}`, kind: 'reel', fam: 'views', createdAt: p.t, plannedAt: p.t, value: est.value, low: est.low, high: est.high, yhat: est.yhat, sd: est.sd, modelVersion: est.modelVersion, code: '', postedAt: p.t, status: 'waiting' };
      G.resolvePrediction({ ...f, posts: f.posts.slice(0, i + 1), predictions: f.predictions }, pred, p.plays, p.t + 2 * DAY);
      f.predictions.unshift(pred);
    }
    f.posts.reverse();
    f.posts.forEach((p) => { p.likes = Math.round(p.plays / 18); p.comments = Math.round(p.plays / 300); });
    const accts = ['studio.lena', 'mo.cuts', 'reelcoach', 'tinyframes'];
    f.radar = { scannedAt: now - 3 * 3600e3, accounts: accts.map((u) => ({ username: u, followers: 20000, usual: 3000, n: 12 })), items: [] };
    accts.forEach((u, a) => {
      for (let i = 0; i < 12; i++) {
        const plays = Math.round(3000 * (0.6 + rnd() * 0.8) * (i === a ? [9.4, 6.1, 3.8, 2.6][a] : 1));
        f.radar.items.push({ code: '', owner: u, t: now - (i + 1) * DAY, plays, likes: null, comments: null, outlier: plays / 3000, perHour: plays / ((i + 1) * 24), rising: null, dur: 20, hook: '' });
      }
    });
    f.analyses = [{ at: now, code: '', owner: 'studio.lena', plays: 28200, outlier: 9.4, score: 86, durationSec: 19, cuts: 8, avgShotSec: 2.1, hook: 'The one setting that doubled my views' }];
    f.updatedAt = now;
    feed = G.sanitizeFeed(f);
    source = 'example';
    status = 'Example data — upload your own file to see yours.';
    draw();
  }

  // ---------------------------------------------------------------- start

  draw();
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    // Phones fire resize while scrolling (the address bar hides); only a new width needs a redraw.
    resizeTimer = setTimeout(() => { if (feed && root.clientWidth !== lastWidth) draw(); }, 150);
  });

  (async () => {
    if (!window.claude?.use) return;
    const timer = setTimeout(() => { if (!feed) setStatus('Your saved data is taking a while to load. You can still upload a file.'); }, 10000);
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      const uid = user ? await user.id() : null;
      if (db && uid) {
        store = { db, uid };
        if (!feed) await loadSaved();
      }
    } catch (err) {
      setStatus(`Saved data couldn't be loaded (${err.code || err.message}). You can still upload a file.`);
    } finally {
      clearTimeout(timer);
    }
  })();
}

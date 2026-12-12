/*
 * Insights tab: engagement stats for any public account (or your own) from its recent posts.
 * Uses only numbers Instagram shows on posts (likes, comments, views) — no private analytics.
 */
(() => {
  'use strict';

  if (window.top !== window || !globalThis.IGDU?.shell) return;

  const IGDU = globalThis.IGDU;
  const { api, dom, shell } = IGDU;
  const { fmtCount, sleep } = dom;

  const PAGE_DELAY_MS = 1200;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const BUCKETS = ['00–04', '04–08', '08–12', '12–16', '16–20', '20–24'];

  const r = {};
  const h = dom.makeH(r);
  const log = dom.makeLog();
  let running = false;

  const view = h(
    'div',
    { class: 'view' },
    h(
      'section',
      { class: 'body' },
      h('p', { class: 'hint' }, 'See how an account’s recent posts perform and when its audience engages most. Times are in your local time zone.'),
      h(
        'form',
        { class: 'search', ref: 'form' },
        h('input', { type: 'search', ref: 'who', placeholder: '@username (empty = you)', 'aria-label': 'Account to analyse' }),
        h(
          'select',
          { ref: 'count', 'aria-label': 'How many posts', style: { width: 'auto' } },
          h('option', { value: '12' }, '12 posts'),
          h('option', { value: '30', selected: true }, '30 posts'),
          h('option', { value: '60' }, '60 posts'),
        ),
        h('button', { class: 'btn', type: 'submit', ref: 'go' }, 'Analyse'),
      ),
      h('div', { ref: 'out' }),
    ),
    h('footer', { class: 'foot' }, ...log.els),
  );

  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const score = (m) => (m.likes || 0) + (m.comments || 0);

  function bars(rows) {
    const max = Math.max(1, ...rows.map((x) => x.value));
    const best = rows.reduce((b, x) => (x.n && (!b || x.value > b.value) ? x : b), null);
    return h(
      'div',
      { class: 'bars' },
      rows.map((x) =>
        h(
          'div',
          { class: `bar${x === best ? ' best' : ''}` },
          h('span', {}, x.label),
          h('span', { class: 'track-bg' }, h('span', { class: 'fill', style: { display: 'block', width: `${Math.round((x.value / max) * 100)}%` } })),
          h('span', { class: 'v' }, x.n ? fmtCount(x.value) : '–'),
        ),
      ),
    );
  }

  function groupAvg(items, keyOf, labels) {
    return labels.map((label, i) => {
      const group = items.filter((m) => keyOf(m) === i);
      return { label, n: group.length, value: avg(group.map(score)) };
    });
  }

  function stat(value, label) {
    return h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label));
  }

  function report(user, items) {
    const withStats = items.filter((m) => m.likes != null || m.comments != null);
    const likes = avg(withStats.map((m) => m.likes || 0));
    const comments = avg(withStats.map((m) => m.comments || 0));
    const er = user.followers ? ((likes + comments) / user.followers) * 100 : null;
    const dated = items.filter((m) => m.takenAt);
    let perWeek = null;
    if (dated.length > 1) {
      const span = (dated[0].takenAt - dated[dated.length - 1].takenAt) / (7 * 864e5);
      if (span > 0) perWeek = (dated.length - 1) / span;
    }
    const plays = items.filter((m) => m.kind === 'reel' && m.plays != null).map((m) => m.plays);
    const types = ['photo', 'carousel', 'reel', 'video'];
    const typeRows = types
      .map((t) => {
        const g = withStats.filter((m) => m.kind === t);
        return { label: t[0].toUpperCase() + t.slice(1), n: g.length, value: avg(g.map(score)) };
      })
      .filter((x) => x.n);
    const top = withStats.slice().sort((a, b) => score(b) - score(a)).slice(0, 6);
    const hiddenLikes = items.length - withStats.length;

    return [
      h(
        'div',
        { class: 'profile-head' },
        user.pic ? h('img', { src: user.pic, alt: '' }) : h('span', { class: 'avatar' }),
        h('div', { class: 'u-meta' }, h('strong', {}, `@${user.username}`), h('span', { class: 'small' }, `${items.length} recent posts analysed`)),
      ),
      h(
        'div',
        { class: 'stats' },
        stat(fmtCount(user.followers), 'Followers'),
        stat(er == null ? '–' : `${er.toFixed(er < 1 ? 2 : 1)}%`, 'Engagement rate'),
        stat(fmtCount(likes), 'Avg likes'),
        stat(fmtCount(comments), 'Avg comments'),
        stat(perWeek == null ? '–' : perWeek.toFixed(1), 'Posts per week'),
        stat(plays.length ? fmtCount(avg(plays)) : '–', 'Avg reel views'),
      ),
      hiddenLikes ? h('p', { class: 'small' }, `${hiddenLikes} post(s) hide their like count and are left out of averages.`) : null,
      h('strong', {}, 'Best day to post'),
      bars(groupAvg(withStats.filter((m) => m.takenAt), (m) => m.takenAt.getDay(), DAYS)),
      h('strong', {}, 'Best time to post'),
      bars(groupAvg(withStats.filter((m) => m.takenAt), (m) => Math.floor(m.takenAt.getHours() / 4), BUCKETS)),
      h('p', { class: 'small' }, 'Bars show average likes + comments for posts published at that time. Green is the best. Few posts per bar = weak signal.'),
      typeRows.length > 1 ? [h('strong', {}, 'By post type'), bars(typeRows)] : null,
      top.length
        ? [
            h('strong', {}, 'Top posts'),
            h(
              'ul',
              { class: 'grid' },
              top.map((m) =>
                h(
                  'li',
                  { class: 'tile selected' },
                  m.thumb ? h('img', { src: m.thumb, alt: '' }) : null,
                  h('span', { class: 'badge' }, `♥ ${fmtCount(m.likes)} · 💬 ${fmtCount(m.comments)}`),
                  h('a', { class: 'sel', href: `https://www.instagram.com/${m.kind === 'reel' ? 'reel' : 'p'}/${m.code}/`, target: '_blank', rel: 'noopener', 'aria-label': 'Open post' }),
                ),
              ),
            ),
          ]
        : null,
    ];
  }

  async function analyse() {
    if (running || shell.isBusy()) return;
    running = true;
    r.go.disabled = true;
    log.reset();
    r.out.replaceChildren();
    try {
      const raw = r.who.value.trim().replace(/^@/, '');
      let username = raw;
      if (!username) username = (await api.currentUser()).username;
      if (!/^[A-Za-z0-9._]{1,30}$/.test(username)) throw new Error('Enter a username like @instagram.');
      log.status('Loading profile…');
      const user = await api.getUser(username);
      if (user.isPrivate && !user.followedByViewer && raw) throw new Error('This account is private. You can only analyse private accounts you follow.');
      const want = Number(r.count.value);
      const items = [];
      let next = null;
      while (items.length < want) {
        const page = await api.userFeedPage(user.id, next);
        for (const m of page.items) if (!m.pinned && items.length < want && !items.some((x) => x.id === m.id)) items.push(m);
        log.status(`Reading posts… ${items.length} of ${want}`);
        if (!page.next) break;
        next = page.next;
        await sleep(PAGE_DELAY_MS);
      }
      if (!items.length) throw new Error('No posts to analyse.');
      items.sort((a, b) => (b.takenAt || 0) - (a.takenAt || 0));
      log.reset();
      r.out.replaceChildren(...[report(user, items)].flat(3).filter(Boolean));
    } catch (err) {
      log.log(shell.explain(err), 'error');
    } finally {
      running = false;
      r.go.disabled = false;
    }
  }

  r.form.addEventListener('submit', (e) => {
    e.preventDefault();
    analyse();
  });

  shell.addView('insights', 'Insights', view, {
    onShow: () => {
      const parts = location.pathname.split('/').filter(Boolean);
      if (!r.who.value && parts.length === 1 && /^[A-Za-z0-9._]{1,30}$/.test(parts[0]) && !['explore', 'reels', 'direct'].includes(parts[0])) {
        r.who.value = `@${parts[0]}`;
      }
    },
  });

  IGDU.insights = { _report: report };
})();

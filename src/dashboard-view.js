/*
 * Dashboard renderer, shared by the extension page (dashboard.html) and the online dashboard.
 * Pure DOM + SVG, no libraries, no innerHTML: every value from the feed is set as text.
 * IGDU.dashboard.render(root, feed, {source}) draws everything; call it again to refresh.
 */
(() => {
  'use strict';

  const IGDU = (globalThis.IGDU = globalThis.IGDU || {});
  const G = () => IGDU.growth;
  const NS = 'http://www.w3.org/2000/svg';

  // ------------------------------------------------------------ tiny DOM helpers

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat(4)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  function s(tag, attrs, ...children) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, String(v));
    for (const c of children.flat(4)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }

  function fmt(n) {
    if (n == null || !Number.isFinite(n)) return '–';
    const short = (v, d) => v.toFixed(d).replace(/\.0$/, '');
    const a = Math.abs(n);
    if (a >= 1e6) return `${short(n / 1e6, a >= 1e7 ? 0 : 1)}M`;
    if (a >= 1e3) return `${short(n / 1e3, a >= 1e4 ? 0 : 1)}K`;
    return String(Math.round(n));
  }
  const fmtDate = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const fmtDateTime = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const postUrl = (code, kind) => `https://www.instagram.com/${kind === 'reel' || kind === 'video' ? 'reel' : 'p'}/${encodeURIComponent(code)}/`;
  const link = (code, kind, text) => (code ? h('a', { href: postUrl(code, kind), target: '_blank', rel: 'noopener noreferrer' }, text) : text);

  function niceTicks(min, max, count = 4) {
    if (min === max) return [min];
    const span = max - min;
    const step0 = span / count;
    const mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => span / x <= count) || mag * 10;
    const out = [];
    for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }

  // ------------------------------------------------------------ charts

  /** Hover tooltip shared by a chart. */
  function tooltip(wrap) {
    const tip = h('div', { class: 'tip', role: 'status', hidden: true });
    wrap.append(tip);
    return {
      show(x, y, lines) {
        tip.replaceChildren(...lines.map((l, i) => (i === 0 ? h('b', {}, l) : h('div', {}, l))));
        tip.hidden = false;
        const W = wrap.clientWidth;
        tip.style.left = `${Math.min(Math.max(0, x + 12), Math.max(0, W - tip.offsetWidth))}px`;
        tip.style.top = `${Math.max(0, y - tip.offsetHeight - 8)}px`;
      },
      hide() {
        tip.hidden = true;
      },
    };
  }

  /** One-series line over time with crosshair + tooltip. points: [{t, v}] oldest first. */
  function lineChart(points, { width, height = 200, label = '' }) {
    const wrap = h('div', { class: 'chart' });
    if (points.length < 2) {
      wrap.append(h('p', { class: 'muted' }, 'Needs at least two syncs on different days.'));
      return wrap;
    }
    const m = { l: 56, r: 12, t: 12, b: 26 };
    const W = Math.max(280, width);
    const t0 = points[0].t;
    const t1 = points[points.length - 1].t;
    const vs = points.map((p) => p.v);
    let lo = Math.min(...vs);
    let hi = Math.max(...vs);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.1;
    const ticks = niceTicks(lo - pad, hi + pad);
    const y0 = Math.min(ticks[0], lo);
    const y1 = Math.max(ticks[ticks.length - 1], hi);
    const X = (t) => m.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - m.l - m.r);
    // Short labels unless they would repeat (e.g. 2,050 and 2,100 both read "2.1K").
    const tickLabel = new Set(ticks.map(fmt)).size === ticks.length ? fmt : (v) => Math.round(v).toLocaleString();
    const dateLabel = t1 - t0 < 2 * 864e5 ? fmtDateTime : fmtDate;
    const Y = (v) => m.t + (1 - (v - y0) / Math.max(1e-9, y1 - y0)) * (height - m.t - m.b);
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
    const cross = s('line', { class: 'crosshair', y1: m.t, y2: height - m.b, visibility: 'hidden' });
    const dot = s('circle', { class: 'hover-dot s1', r: 5, visibility: 'hidden' });
    const svg = s(
      'svg',
      { width: W, height, viewBox: `0 0 ${W} ${height}`, role: 'img', 'aria-label': label },
      ticks.map((v) => [s('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), s('text', { class: 'axis', x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, tickLabel(v))]),
      s('text', { class: 'axis', x: m.l, y: height - 6 }, dateLabel(t0)),
      s('text', { class: 'axis', x: W - m.r, y: height - 6, 'text-anchor': 'end' }, dateLabel(t1)),
      s('path', { class: 'line s1', d }),
      cross,
      dot,
      s('rect', { class: 'hit', x: m.l, y: m.t, width: W - m.l - m.r, height: height - m.t - m.b }),
    );
    wrap.append(svg);
    const tip = tooltip(wrap);
    svg.addEventListener('pointermove', (e) => {
      const box = svg.getBoundingClientRect();
      const x = e.clientX - box.left;
      let best = points[0];
      for (const p of points) if (Math.abs(X(p.t) - x) < Math.abs(X(best.t) - x)) best = p;
      cross.setAttribute('x1', X(best.t));
      cross.setAttribute('x2', X(best.t));
      cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', X(best.t));
      dot.setAttribute('cy', Y(best.v));
      dot.setAttribute('visibility', 'visible');
      tip.show(X(best.t), Y(best.v), [Math.round(best.v).toLocaleString(), fmtDateTime(best.t)]);
    });
    svg.addEventListener('pointerleave', () => {
      cross.setAttribute('visibility', 'hidden');
      dot.setAttribute('visibility', 'hidden');
      tip.hide();
    });
    return wrap;
  }

  /** Predicted range (bar) + predicted point vs real point, log scale. preds oldest first. */
  function predictionChart(preds, { width, height = 230 }) {
    const wrap = h('div', { class: 'chart' });
    if (!preds.length) {
      wrap.append(h('p', { class: 'muted' }, 'No checked predictions yet. A prediction is checked 48 hours after the post goes live.'));
      return wrap;
    }
    const m = { l: 48, r: 12, t: 12, b: 26 };
    const W = Math.max(280, width);
    const L = (v) => Math.log10(Math.max(1, v));
    const all = preds.flatMap((p) => [p.low, p.high, p.actual, p.value]).filter((v) => v != null);
    const lo = Math.floor(L(Math.min(...all)));
    const hi = Math.ceil(L(Math.max(...all)) + 1e-9);
    const top = hi === lo ? hi + 1 : hi;
    const Y = (v) => m.t + (1 - (L(v) - lo) / (top - lo)) * (height - m.t - m.b);
    const slot = (W - m.l - m.r) / preds.length;
    const X = (i) => m.l + slot * (i + 0.5);
    const ticks = [];
    for (let e = lo; e <= top; e++) ticks.push(10 ** e);
    const marks = preds.map((p, i) =>
      s(
        'g',
        { class: 'pmark', 'data-i': i },
        s('line', { class: 'range s1', x1: X(i), x2: X(i), y1: Y(p.low), y2: Y(p.high) }),
        s('circle', { class: 'pred s1', cx: X(i), cy: Y(p.value), r: 4 }),
        s('circle', { class: `real s2${p.inside ? '' : ' miss'}`, cx: X(i), cy: Y(p.actual), r: 5 }),
      ),
    );
    const svg = s(
      'svg',
      { width: W, height, viewBox: `0 0 ${W} ${height}`, role: 'img', 'aria-label': 'Predicted range and real result for each checked post' },
      ticks.map((v) => [s('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), s('text', { class: 'axis', x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v))]),
      s('text', { class: 'axis', x: m.l, y: height - 6 }, fmtDate(preds[0].postedAt || preds[0].createdAt)),
      s('text', { class: 'axis', x: W - m.r, y: height - 6, 'text-anchor': 'end' }, fmtDate(preds[preds.length - 1].postedAt || preds[preds.length - 1].createdAt)),
      marks,
      s('rect', { class: 'hit', x: m.l, y: m.t, width: W - m.l - m.r, height: height - m.t - m.b }),
    );
    wrap.append(svg);
    const tip = tooltip(wrap);
    svg.addEventListener('pointermove', (e) => {
      const box = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(preds.length - 1, Math.floor((e.clientX - box.left - m.l) / slot)));
      const p = preds[i];
      marks.forEach((g, j) => g.classList.toggle('dim', j !== i));
      tip.show(X(i), Y(Math.max(p.high, p.actual)), [
        `${p.kind} · ${fmtDate(p.postedAt || p.createdAt)}`,
        `Guessed ${fmt(p.value)} ${p.fam} (${fmt(p.low)}–${fmt(p.high)})`,
        `Real ${fmt(p.actual)} · ${p.inside ? 'inside range' : 'missed'}`,
      ]);
    });
    svg.addEventListener('pointerleave', () => {
      marks.forEach((g) => g.classList.remove('dim'));
      tip.hide();
    });
    wrap.append(
      h(
        'div',
        { class: 'legend' },
        h('span', {}, h('i', { class: 'key range-key' }), 'Predicted range + guess'),
        h('span', {}, h('i', { class: 'key real-key' }), 'Real result'),
        h('span', { class: 'muted' }, 'Log scale. Ringed dots missed the range.'),
      ),
    );
    return wrap;
  }

  // ------------------------------------------------------------ sections

  const tile = (value, label, note) => h('div', { class: 'tile' }, h('span', { class: 'tile-label' }, label), h('b', { class: 'tile-value' }, value), note ? h('span', { class: 'muted' }, note) : null);

  function table(head, rows) {
    return h(
      'div',
      { class: 'table-wrap' },
      h('table', {}, h('thead', {}, h('tr', {}, head.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))),
    );
  }

  function section(title, sub, ...body) {
    return h('section', { class: 'card' }, h('h2', {}, title), sub ? h('p', { class: 'muted' }, sub) : null, ...body);
  }

  function render(root, feed, { source = 'extension', actions = null } = {}) {
    const g = G();
    const vw = root.clientWidth || window.innerWidth || 720;
    const gutter = Math.max(vw * 0.05, 16);
    const width = Math.min(vw - 2 * gutter, 1100) - 34;
    const acc = feed.account;
    const hist = (feed.followerHistory || []).filter((x) => x.t && x.followers != null).sort((a, b) => a.t - b.t);
    const monthAgo = hist.filter((x) => x.t <= Date.now() - 30 * 864e5).pop() || hist[0];
    const growthN = acc?.followers != null && monthAgo ? acc.followers - monthAgo.followers : null;
    const reels = (feed.posts || []).filter((p) => (p.kind === 'reel' || p.kind === 'video') && p.plays != null).sort((a, b) => b.t - a.t);
    const recentViews = g.median(reels.slice(0, 10).map((p) => p.plays));
    const resolved = (feed.predictions || []).filter((p) => p.status === 'resolved' && p.actual != null).sort((a, b) => (a.postedAt || 0) - (b.postedAt || 0));
    const inRange = resolved.length ? resolved.filter((p) => p.inside).length / resolved.length : null;
    const av = g.accuracy(feed, 'views');
    const al = g.accuracy(feed, 'likes');

    const topOutlier = (feed.radar?.items || []).filter((x) => x.outlier != null).sort((a, b) => b.outlier - a.outlier)[0];
    let finding = 'Your Instagram growth';
    if (resolved.length >= 3) finding = `Predictions landed in range ${Math.round(inRange * 100)}% of the time`;
    else if (growthN != null && hist.length > 1) finding = `${growthN >= 0 ? '+' : ''}${fmt(growthN)} followers since ${fmtDate(monthAgo.t)}`;
    else if (topOutlier?.outlier >= 2) finding = `@${topOutlier.owner} has a reel at ${topOutlier.outlier.toFixed(1)}× its usual views`;

    const kids = [];
    kids.push(
      h(
        'header',
        { class: 'band top' },
        h(
          'div',
          { class: 'wrap' },
          h(
            'div',
            { class: 'top-row' },
            h(
              'div',
              { class: 'title' },
              h('h1', {}, finding),
              h('p', { class: 'sub' }, `${acc?.username ? `@${acc.username} · ` : ''}${feed.updatedAt ? `data from ${fmtDateTime(feed.updatedAt)} · ${source === 'online' ? 'uploaded file' : source === 'example' ? 'example data' : 'live from the extension'}` : 'no data yet'}`),
            ),
            actions,
          ),
          h(
            'div',
            { class: 'tiles' },
            tile(fmt(acc?.followers), 'Followers', growthN != null && hist.length > 1 ? `${growthN >= 0 ? '+' : ''}${fmt(growthN)} since ${fmtDate(monthAgo.t)}` : null),
            tile(fmt(recentViews), 'Usual reel views', reels.length ? `median of last ${Math.min(10, reels.length)} reels` : 'no reels yet'),
            tile(inRange == null ? '–' : `${Math.round(inRange * 100)}%`, 'Predictions in range', `${resolved.length} checked`),
            tile(av.testedTimes ? `×${av.testedTimes.toFixed(1)}` : '–', 'Typical miss on reels', av.tested ? `tested on ${av.tested} posts` : 'needs 7+ reels'),
            tile(`v${feed.model?.version || 1}`, 'Model version', `${feed.model?.changelog?.length || 0} improvements`),
          ),
        ),
      ),
    );
    const main = [];
    main.push(section('Followers', null, lineChart(hist.map((x) => ({ t: x.t, v: x.followers })), { width, label: 'Followers over time' })));

    main.push(
      section(
        'Predictions vs real',
        'Each column is one post: the bar is the range predicted before posting, the dot above it is the real number 48 hours later.',
        predictionChart(resolved.slice(-40), { width }),
        h(
          'details',
          {},
          h('summary', {}, 'Show as a table'),
          table(
            ['Post', 'Type', 'Predicted', 'Range', 'Real', 'Result'],
            (feed.predictions || []).slice(0, 60).map((p) => [
              link(p.code, p.kind, fmtDate(p.postedAt || p.plannedAt || p.createdAt)),
              p.kind,
              `${fmt(p.value)} ${p.fam}`,
              `${fmt(p.low)}–${fmt(p.high)}`,
              p.actual != null ? fmt(p.actual) : '–',
              { scheduled: 'scheduled', waiting: 'checking', resolved: p.inside ? 'in range' : 'missed', failed: 'no result' }[p.status] || p.status,
            ]),
          ),
        ),
      ),
    );

    const changes = feed.model?.changelog || [];
    main.push(
      section(
        'How the predictor improves',
        'When 2 of the last 5 checks miss their range, it retests every setting on your posts and keeps the one that would have guessed best.',
        h(
          'div',
          { class: 'tiles' },
          tile(av.params ? g.describeParams(av.params) : '–', 'Reel settings'),
          tile(al.params ? g.describeParams(al.params) : '–', 'Photo settings'),
        ),
        changes.length
          ? table(
              ['When', 'Version', 'For', 'Why', 'Typical miss after'],
              changes.slice(0, 20).map((e) => [
                fmtDate(e.at),
                `v${e.version}`,
                e.fam,
                `${{ first: 'First training', routine: 'New posts', misses: 'Missed predictions', manual: 'Retrained by you' }[e.reason] || e.reason}${e.detail ? ` — ${e.detail}` : ''}`,
                e.maeAfter != null ? `×${Math.exp(e.maeAfter).toFixed(1)}` : '–',
              ]),
            )
          : h('p', { class: 'muted' }, 'No training yet. Sync at least 7 posts of one type.'),
      ),
    );

    const radar = feed.radar;
    const top = (radar?.items || []).filter((x) => x.outlier != null && x.outlier >= 1.5).sort((a, b) => b.outlier - a.outlier).slice(0, 12);
    const maxO = Math.max(1, ...top.map((x) => x.outlier));
    main.push(
      section(
        'Viral Radar — top outliers',
        radar?.scannedAt ? `Scanned ${fmtDateTime(radar.scannedAt)} · ${radar.accounts?.length || 0} accounts. 5× = five times that account’s usual views.` : 'Run a scan in the extension: Grow → Radar.',
        top.length
          ? h(
              'ol',
              { class: 'hbars' },
              top.map((x) =>
                h(
                  'li',
                  {},
                  h('span', { class: 'hb-label' }, link(x.code, 'reel', `@${x.owner}`), h('span', { class: 'muted' }, ` ${fmt(x.plays)} views · ${fmtDate(x.t)}`)),
                  h('span', { class: 'hb-track' }, h('span', { class: 'hb-fill', style: `width:${Math.max(2, (x.outlier / maxO) * 100).toFixed(1)}%` })),
                  h('b', { class: 'hb-value' }, `${x.outlier.toFixed(1)}×`),
                ),
              ),
            )
          : radar?.scannedAt
            ? h('p', { class: 'muted' }, 'No reel is beating its account’s usual views by 1.5× or more right now.')
            : null,
      ),
    );

    const an = feed.analyses || [];
    if (an.length) {
      main.push(
        section(
          'Reel analyses',
          null,
          table(
            ['Reel', 'Views', 'Outlier', 'Story score', 'Length', 'Avg shot', 'Hook'],
            an.map((a) => [
              link(a.code, 'reel', `@${a.owner}`),
              fmt(a.plays),
              a.outlier != null ? `${a.outlier.toFixed(1)}×` : '–',
              a.score != null ? `${a.score}/100` : '–',
              a.durationSec != null ? `${Math.round(a.durationSec)} s` : '–',
              a.avgShotSec != null ? `${a.avgShotSec.toFixed(1)} s` : '–',
              a.hook || '',
            ]),
          ),
        ),
      );
    }

    const posts = (feed.posts || []).slice().sort((a, b) => b.t - a.t).slice(0, 30);
    main.push(
      section(
        'Your recent posts',
        null,
        posts.length
          ? table(
              ['Date', 'Type', 'Views', 'Likes', 'Comments', 'First line'],
              posts.map((p) => [link(p.code, p.kind, fmtDate(p.t)), p.kind, fmt(p.plays), fmt(p.likes), fmt(p.comments), p.hook || '']),
            )
          : h('p', { class: 'muted' }, 'No posts synced yet. In the extension: Grow → Predict → Sync my posts.'),
      ),
    );

    main.push(h('p', { class: 'muted foot-note' }, 'Numbers are what Instagram shows publicly on posts. Predictions are estimates: luck and Instagram’s choices move views a lot. Not affiliated with Instagram or Meta.'));
    kids.push(h('main', { class: 'wrap content' }, main));
    root.replaceChildren(...kids);
  }

  IGDU.dashboard = { render, _fmt: fmt };
})();

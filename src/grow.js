/*
 * Grow tab: Predict (view predictor + its accuracy and self-improvement log), Radar
 * (vidIQ-style outliers from accounts you choose), Analyze (break down any reel and get a
 * remake plan), Data (dashboard, export). Read-only: nothing here likes, follows or comments.
 */
(() => {
  'use strict';

  if (window.top !== window || !globalThis.IGDU?.shell || !globalThis.IGDU?.feed) return;

  const IGDU = globalThis.IGDU;
  const { api, dom, shell, feed, growth } = IGDU;
  const { fmtCount, sleep } = dom;

  const RADAR_MAX_ACCOUNTS = 30;
  const RADAR_DELAY_MS = 2000;
  const ANALYZE_SECONDS = 90;
  const ONLINE_DASHBOARD_URL = 'https://claude.ai/artifact/1a7TkPRLGTQgieJt2is9tM'; // set at release; see README "Online dashboard"

  const r = {};
  const h = dom.makeH(r);
  const log = dom.makeLog();
  let sub = 'predict';
  let running = false;

  const ago = (t) => {
    const s = (Date.now() - t) / 1000;
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  };
  const times = (x) => (x == null ? '–' : `×${x.toFixed(1)}`);
  const postUrl = (code, kind) => `https://www.instagram.com/${kind === 'reel' || kind === 'video' ? 'reel' : 'p'}/${code}/`;
  const stat = (value, label) => h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label));

  const view = h(
    'div',
    { class: 'view' },
    h(
      'div',
      { class: 'seg grow-seg', ref: 'seg', style: { margin: '0 16px' } },
      ['predict', 'radar', 'analyze', 'data'].map((k) =>
        h('button', { type: 'button', 'data-sub': k, onclick: () => setSub(k) }, { predict: '📈 Predict', radar: '📡 Radar', analyze: '🔬 Analyze', data: '📊 Data' }[k]),
      ),
    ),
    h('section', { class: 'body', ref: 'body' }),
    h('footer', { class: 'foot' }, ...log.els),
  );

  function setSub(k) {
    if (running) return;
    sub = k;
    r.seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sub === k)));
    log.reset();
    Promise.resolve()
      .then(() => ({ predict: renderPredict, radar: renderRadar, analyze: renderAnalyze, data: renderData })[k]())
      .catch((err) => {
        IGDU.debug.note(`grow ${k}`, err);
        log.log(shell.explain(err), 'error');
      });
  }

  async function busy(fn) {
    if (running || shell.isBusy()) return;
    running = true;
    r.seg.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      await fn();
    } catch (err) {
      IGDU.debug.note('grow', err);
      log.log(shell.explain(err), 'error');
    } finally {
      running = false;
      r.seg.querySelectorAll('button').forEach((b) => (b.disabled = false));
    }
  }

  // =================================================================== PREDICT

  async function renderPredict() {
    const f = await feed.load();
    const out = [];
    out.push(
      h('p', { class: 'hint' }, 'Before you share, Create shows the views (reels) or likes (photos) to expect. 48 hours after posting it checks the real number. When it misses, it retunes itself on your newest posts.'),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => busy(syncNow) }, '🔄 Sync my posts'),
        h('button', { class: 'btn', type: 'button', onclick: () => busy(retrainNow) }, 'Retrain now'),
      ),
      h('p', { class: 'small' }, f.updatedAt ? `Last sync ${ago(f.updatedAt)}${f.account ? ` · @${f.account.username} · ${fmtCount(f.account.followers)} followers` : ''}.` : 'Not synced yet. Sync reads your last 60 posts (read-only).'),
    );
    for (const fam of ['views', 'likes']) {
      const a = growth.accuracy(f, fam);
      const n = growth.rowsOf(f.posts, fam).length;
      out.push(
        h('strong', {}, fam === 'views' ? 'Reels → views' : 'Photos & carousels → likes'),
        h(
          'div',
          { class: 'stats' },
          stat(String(n), 'posts it learns from'),
          stat(a.testedTimes ? `within ${times(a.testedTimes)}` : '–', `typical miss in testing (${a.tested} posts)`),
          stat(a.live ? `${Math.round(a.inRange * 100)}%` : '–', `real checks inside range (${a.live})`),
          stat(a.liveTimes ? `within ${times(a.liveTimes)}` : '–', 'typical miss on real posts'),
        ),
        a.params ? h('p', { class: 'small' }, `Settings: ${growth.describeParams(a.params)}${a.bias ? ` · correction ${a.bias > 0 ? '+' : ''}${Math.round((Math.exp(a.bias) - 1) * 100)}%` : ''}.`) : null,
      );
    }
    const preds = f.predictions.slice(0, 12);
    out.push(h('strong', {}, 'Recent predictions'));
    out.push(
      preds.length
        ? h(
            'ul',
            { class: 'plist' },
            preds.map((p) =>
              h(
                'li',
                { class: 'pred-row' },
                h('span', { class: `status s-${p.status}` }, { scheduled: 'Scheduled', waiting: 'Checking', resolved: p.inside ? 'In range' : 'Missed', failed: 'No result' }[p.status]),
                h(
                  'span',
                  {},
                  `${p.kind} · guessed ${fmtCount(p.value)} ${p.fam} (${fmtCount(p.low)}–${fmtCount(p.high)})`,
                  p.status === 'resolved' ? h('b', {}, ` → real ${fmtCount(p.actual)}`) : null,
                  p.status === 'waiting' ? h('span', { class: 'small' }, ` · real number checked after ${dom.fmtDateTime(p.postedAt + 48 * 3600e3)}`) : null,
                  p.status === 'scheduled' ? h('span', { class: 'small' }, ` · posts ${dom.fmtDateTime(p.plannedAt)}`) : null,
                ),
                p.code ? h('a', { href: postUrl(p.code, p.kind), target: '_blank', rel: 'noopener', class: 'small' }, 'Open') : h('span'),
              ),
            ),
          )
        : h('p', { class: 'small' }, 'None yet. Share or schedule a post from Create.'),
    );
    const changes = f.model?.changelog?.slice(0, 6) || [];
    if (changes.length) {
      out.push(
        h('strong', {}, 'How the model improved'),
        h(
          'ul',
          { class: 'plist' },
          changes.map((e) =>
            h(
              'li',
              { class: 'small' },
              `v${e.version} · ${new Date(e.at).toLocaleDateString()} · ${e.fam}: `,
              { first: 'first training', routine: 'refreshed with new posts', misses: 'fixed after misses', manual: 'retrained by you' }[e.reason],
              e.detail ? ` (${e.detail})` : '',
              e.maeAfter != null ? ` → typical miss ${times(Math.exp(e.maeAfter))}` : '',
            ),
          ),
        ),
      );
    }
    out.push(h('p', { class: 'small' }, 'Honest limits: views depend a lot on luck and on what Instagram decides to show. The range covers about 8 in 10 posts once the model has enough posts. Stories have no public view count on the web, so they get no estimate.'));
    r.body.replaceChildren(...out.filter(Boolean));
  }

  async function syncNow() {
    log.reset();
    const res = await feed.sync((t) => log.status(t));
    log.reset();
    log.log(`Synced ${res.posts} posts. ${res.resolved ? `Checked ${res.resolved} prediction(s). ` : ''}${res.retuned ? 'The model was updated.' : ''}`);
    await renderPredict();
  }

  async function retrainNow() {
    const out = await feed.retrain();
    log.log(out.length ? `Retrained: ${out.map((e) => `${e.fam} → ${e.to}`).join('; ')}.` : 'Not enough posts yet. Sync first (needs 7+ posts of a type).');
    await renderPredict();
  }

  // =================================================================== RADAR

  async function getWatch() {
    return (await IGDU.store.get('radarWatch')) || [];
  }

  async function renderRadar() {
    const watch = await getWatch();
    const f = await feed.load();
    const chips = h(
      'div',
      { class: 'chips' },
      watch.map((u) =>
        h('span', { class: 'chip' }, `@${u}`, h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove @${u}`, onclick: async () => { await IGDU.store.set('radarWatch', watch.filter((x) => x !== u)); renderRadar(); } }, '×')),
      ),
    );
    const add = h(
      'form',
      { class: 'search' },
      h('input', { type: 'search', ref: 'radarAdd', placeholder: '@username in your niche', 'aria-label': 'Add an account to Radar' }),
      h('button', { class: 'btn', type: 'submit' }, 'Add'),
    );
    add.addEventListener('submit', async (e) => {
      e.preventDefault();
      await addWatch(r.radarAdd.value);
    });
    const here = location.pathname.split('/').filter(Boolean);
    const onProfile = here.length === 1 && /^[A-Za-z0-9._]{1,30}$/.test(here[0]) && !['explore', 'reels', 'direct'].includes(here[0]);
    r.body.replaceChildren(
      h('p', { class: 'hint' }, 'Radar finds reels that beat their account’s usual views — the ideas that are working right now in your niche. 5× means five times that account’s usual (median) views.'),
      add,
      onProfile && !watch.includes(here[0]) ? h('button', { class: 'btn', type: 'button', onclick: () => addWatch(here[0]) }, `+ Add @${here[0]} (this profile)`) : null,
      watch.length ? chips : h('p', { class: 'small' }, 'Add 5–30 accounts that make content like yours.'),
      h(
        'div',
        { class: 'row' },
        h(
          'select',
          { ref: 'radarAge', 'aria-label': 'How recent', style: { width: 'auto' } },
          h('option', { value: '7' }, 'Last 7 days'),
          h('option', { value: '30', selected: true }, 'Last 30 days'),
          h('option', { value: '90' }, 'Last 90 days'),
        ),
        h('button', { class: 'btn primary', type: 'button', disabled: !watch.length, onclick: () => busy(scan) }, `Scan ${watch.length} account${watch.length === 1 ? '' : 's'}`),
      ),
      h('div', { ref: 'radarOut' }),
    );
    r.radarAge.addEventListener('change', () => showRadar(f.radar));
    showRadar(f.radar);
  }

  async function addWatch(raw) {
    const name = String(raw || '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/.*$/, '');
    if (!/^[A-Za-z0-9._]{1,30}$/.test(name)) {
      log.log('Enter a username like @creator.', 'error');
      return;
    }
    const watch = await getWatch();
    if (watch.length >= RADAR_MAX_ACCOUNTS) {
      log.log(`Radar watches up to ${RADAR_MAX_ACCOUNTS} accounts, to stay gentle with Instagram.`, 'error');
      return;
    }
    if (!watch.includes(name)) await IGDU.store.set('radarWatch', [...watch, name]);
    renderRadar();
  }

  async function scan() {
    const watch = await getWatch();
    const prev = (await feed.load()).radar;
    const prevByCode = new Map((prev?.items || []).map((x) => [x.code, x]));
    const accounts = [];
    const items = [];
    const now = Date.now();
    for (const [i, username] of watch.entries()) {
      log.status(`Scanning @${username} (${i + 1} of ${watch.length})…`);
      try {
        const user = await api.getUser(username);
        if (user.isPrivate && !user.followedByViewer) throw new Error('private');
        const page = await api.userClipsPage(user.id);
        const reels = page.items
          .filter((m) => !m.pinned && m.takenAt)
          .map((m) => ({ code: m.code, owner: user.username, t: m.takenAt.getTime(), plays: m.plays, likes: m.likes, comments: m.comments, dur: m.durationSec, hook: growth.captionStats(m.caption).hook }));
        const o = growth.outliers(reels, now);
        accounts.push({ username: user.username, followers: user.followers, usual: o.usual, n: reels.length });
        for (const x of o.items) {
          const before = prevByCode.get(x.code);
          const rising = before?.plays != null && x.plays != null && prev?.scannedAt ? (x.plays - before.plays) / Math.max(1, (now - prev.scannedAt) / 3600e3) : null;
          items.push({ ...x, rising });
        }
      } catch (err) {
        if (err.isAuth || err.isRateLimited) throw err;
        log.log(`@${username}: skipped (${err.message === 'private' ? 'private account' : err.message}).`, 'error');
      }
      if (i < watch.length - 1) await sleep(RADAR_DELAY_MS);
    }
    const radar = { scannedAt: now, accounts, items };
    await feed.saveRadar(radar);
    log.reset();
    log.log(`Scanned ${accounts.length} accounts, ${items.length} reels.`);
    showRadar(radar);
  }

  function showRadar(radar) {
    if (!r.radarOut) return;
    if (!radar?.items?.length) {
      r.radarOut.replaceChildren(h('p', { class: 'small' }, 'No scan yet.'));
      return;
    }
    const days = Number(r.radarAge?.value || 30);
    const list = radar.items
      .filter((x) => x.outlier != null && Date.now() - x.t <= days * 864e5)
      .sort((a, b) => b.outlier - a.outlier)
      .slice(0, 25);
    r.radarOut.replaceChildren(
      h('p', { class: 'small' }, `Scanned ${ago(radar.scannedAt)}. Sorted by outlier score.`),
      list.length
        ? h(
            'ul',
            { class: 'plist' },
            list.map((x) =>
              h(
                'li',
                { class: 'radar-row' },
                h('span', { class: `score-pill${x.outlier >= 5 ? ' hot' : x.outlier >= 2 ? ' warm' : ''}` }, `${x.outlier.toFixed(1)}×`),
                h(
                  'span',
                  { class: 'u-meta' },
                  h('strong', {}, `@${x.owner} · ${fmtCount(x.plays)} views`),
                  h('span', { class: 'small' }, `${ago(x.t)} · ${fmtCount(x.perHour)}/h${x.rising != null ? ` · now +${fmtCount(Math.max(0, x.rising))}/h` : ''}${x.dur ? ` · ${Math.round(x.dur)} s` : ''}`),
                  x.hook ? h('span', { class: 'small' }, `“${x.hook.slice(0, 80)}”`) : null,
                ),
                h(
                  'span',
                  { class: 'row' },
                  h('a', { class: 'btn', href: postUrl(x.code, 'reel'), target: '_blank', rel: 'noopener' }, 'Open'),
                  h('button', { class: 'btn', type: 'button', onclick: () => { setSub('analyze'); r.anLink.value = postUrl(x.code, 'reel'); busy(analyze); } }, 'Analyze'),
                ),
              ),
            ),
          )
        : h('p', { class: 'small' }, 'No reels in this time range.'),
    );
  }

  // =================================================================== ANALYZE

  function renderAnalyze() {
    const form = h(
      'form',
      { class: 'search' },
      h('input', { type: 'search', ref: 'anLink', placeholder: 'https://www.instagram.com/reel/…', 'aria-label': 'Reel link to analyze' }),
      h('button', { class: 'btn primary', type: 'submit' }, 'Analyze'),
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(analyze);
    });
    const code = (location.pathname.match(/\/(?:p|reel|reels)\/([A-Za-z0-9_-]{5,})/) || [])[1];
    r.body.replaceChildren(
      h('p', { class: 'hint' }, 'Break down any public reel: hook speed, cuts, length, sound, caption, and how far it beat the account’s usual views. Then get a remake plan — the structure, with your own content.'),
      form,
      h('div', { ref: 'anOut' }),
    );
    if (code) r.anLink.value = postUrl(code, 'reel');
  }

  /** Samples frames to find cuts and the first visual change; decodes audio to find silence. */
  async function analyzeVideo(blob) {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    try {
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = () => reject(new Error("Chrome can't decode this video."));
        setTimeout(() => reject(new Error('The video took too long to load.')), 20000);
      });
      const duration = video.duration;
      const limit = Math.min(duration, ANALYZE_SECONDS);
      const W = 24;
      const H = Math.max(8, Math.round((W * video.videoHeight) / Math.max(1, video.videoWidth)));
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const STEP = 0.2;
      const frames = [];
      for (let t = 0; t < limit; t += STEP) {
        video.currentTime = t;
        await new Promise((resolve) => {
          const done = () => resolve();
          video.addEventListener('seeked', done, { once: true });
          setTimeout(done, 1500);
        });
        ctx.drawImage(video, 0, 0, W, H);
        const px = ctx.getImageData(0, 0, W, H).data;
        const g = new Float32Array(W * H);
        for (let i = 0; i < g.length; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
        frames.push({ t, g });
        if (frames.length % 25 === 0) log.status(`Watching the video… ${Math.round(t)} of ${Math.round(limit)} s`);
      }
      const diff = (a, b) => {
        let s = 0;
        for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
        return s / a.length / 255;
      };
      const d = frames.slice(1).map((f, i) => ({ t: f.t, d: diff(f.g, frames[i].g), d0: diff(f.g, frames[0].g) }));
      const typical = growth.median(d.map((x) => x.d)) || 0;
      const threshold = Math.max(0.12, typical * 4);
      const cutTimes = [];
      for (const x of d) if (x.d > threshold && (!cutTimes.length || x.t - cutTimes[cutTimes.length - 1] >= 0.4)) cutTimes.push(x.t);
      const firstChange = d.find((x) => x.d0 > 0.15 || x.d > threshold);
      const audio = await analyzeAudio(blob, limit);
      return {
        durationSec: duration,
        analysedSec: limit,
        cuts: cutTimes.length,
        cutTimes: cutTimes.map((t) => Math.round(t * 10) / 10),
        firstCutSec: cutTimes[0] ?? null,
        firstChangeSec: firstChange ? firstChange.t : null,
        avgShotSec: limit / (cutTimes.length + 1),
        ...audio,
      };
    } finally {
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
    }
  }

  async function analyzeAudio(blob, limit) {
    try {
      const ctx = new OfflineAudioContext(1, 1, 44100);
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      const data = buf.getChannelData(0);
      const win = Math.round(buf.sampleRate * 0.05);
      const end = Math.min(data.length, Math.round(limit * buf.sampleRate));
      let soundStart = null;
      let silent = 0;
      let total = 0;
      for (let i = 0; i + win <= end; i += win) {
        let s = 0;
        for (let j = i; j < i + win; j++) s += data[j] * data[j];
        const db = 10 * Math.log10(s / win + 1e-12);
        total++;
        if (db < -45) silent++;
        else if (soundStart == null) soundStart = i / buf.sampleRate;
      }
      return { soundStartSec: soundStart, silentPct: total ? Math.round((silent / total) * 100) : null };
    } catch {
      return { soundStartSec: null, silentPct: null, noAudio: true };
    }
  }

  async function analyze() {
    const code = (r.anLink.value.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/) || [])[1];
    if (!code) throw new Error('Paste a reel link like https://www.instagram.com/reel/ABC123/');
    log.reset();
    r.anOut.replaceChildren();
    log.status('Loading the reel…');
    const m = await api.getMedia(code);
    if (m.kind !== 'reel' && m.kind !== 'video') throw new Error('That is not a video. Analyze works on reels.');
    let followers = null;
    let usual = null;
    try {
      log.status(`Loading @${m.owner.username}’s usual views…`);
      const owner = await api.getUser(m.owner.username);
      followers = owner.followers;
      const page = await api.userClipsPage(owner.id);
      usual = growth.median(page.items.filter((x) => !x.pinned).map((x) => x.plays));
    } catch (err) {
      if (err.isAuth || err.isRateLimited) throw err;
    }
    const outlier = usual && m.plays != null ? m.plays / usual : null;
    let v = null;
    const res = m.resources.find((x) => x.kind === 'video');
    if (res) {
      try {
        log.status('Downloading the video to analyse it on this computer…');
        v = await analyzeVideo(await dom.fetchBlob(res.url, 'video'));
      } catch (err) {
        log.log(`Video not analysed: ${err.message}. Caption and numbers are still shown.`, 'error');
      }
    }
    const cap = growth.captionStats(m.caption);
    const story = growth.storyScore(v, cap, outlier);
    const plan = growth.remakePlan(v, cap);
    await feed.saveAnalysis({ at: Date.now(), code, owner: m.owner.username, plays: m.plays, outlier, score: story.score, durationSec: v?.durationSec ?? m.durationSec, cuts: v?.cuts ?? null, avgShotSec: v?.avgShotSec ?? null, hook: cap.hook });
    log.reset();
    showAnalysis({ m, followers, usual, outlier, v, cap, story, plan });
  }

  function showAnalysis({ m, followers, usual, outlier, v, cap, story, plan }) {
    const er = followers && m.likes != null ? (((m.likes || 0) + (m.comments || 0)) / followers) * 100 : null;
    const planText = [
      `Remake plan (${plan.lengthSec} s) — structure from @${m.owner.username}'s reel, your own content:`,
      ...plan.beats.map((b) => `${b.from}–${b.to} s · ${b.beat}: ${b.tip}`),
      `Caption: ${plan.caption}`,
    ].join('\n');
    r.anOut.replaceChildren(
      h('strong', {}, `@${m.owner.username} · ${m.takenAt ? m.takenAt.toLocaleDateString() : ''}`),
      h(
        'div',
        { class: 'stats' },
        stat(fmtCount(m.plays), 'views'),
        stat(outlier ? `${outlier.toFixed(1)}×` : '–', `vs usual ${usual ? fmtCount(usual) : '–'}`),
        stat(`${fmtCount(m.likes)} · ${fmtCount(m.comments)}`, 'likes · comments'),
        stat(er == null ? '–' : `${er.toFixed(er < 1 ? 2 : 1)}%`, `engagement (${fmtCount(followers)} followers)`),
      ),
      h('strong', {}, `Storytelling score: ${story.score ?? '–'}/100`),
      h('p', { class: 'small' }, `Measured ${story.measured} of ${story.of} checks. Spoken words are not analysed (no transcript), so judge the script yourself.`),
      h(
        'ul',
        { class: 'checks' },
        story.checks.map((c) => h('li', { class: c.pass === true ? 'ok' : c.pass === false ? 'fail' : 'warn' }, h('b', {}, `${c.pass === true ? '✓' : c.pass === false ? '✗' : '?'} ${c.label}`), h('span', { class: 'small' }, ` ${c.why}`))),
      ),
      v
        ? h(
            'p',
            { class: 'small' },
            `Video: ${Math.round(v.durationSec)} s · ${v.cuts} cuts${v.cutTimes.length ? ` at ${v.cutTimes.slice(0, 12).join(', ')}${v.cutTimes.length > 12 ? '…' : ''} s` : ''} · first change ${v.firstChangeSec != null ? `${v.firstChangeSec.toFixed(1)} s` : '–'}${v.silentPct != null ? ` · ${v.silentPct}% silent` : v.noAudio ? ' · no audio track' : ''}${v.analysedSec < v.durationSec ? ` (first ${v.analysedSec} s checked)` : ''}.`,
          )
        : null,
      h('p', { class: 'small' }, `Caption: ${cap.words} words · ${cap.hashtags} hashtags · ${cap.emojis} emoji · ${cap.cta ? 'has a call to action' : 'no call to action'}${m.hasSong ? ' · uses an Instagram song' : ''}.`),
      h('strong', {}, 'Remake plan'),
      h('ol', { class: 'plan' }, plan.beats.map((b) => h('li', {}, h('b', {}, `${b.from}–${b.to} s · ${b.beat}: `), b.tip))),
      h('p', { class: 'small' }, plan.caption),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: async () => { await navigator.clipboard.writeText(planText); log.log('Plan copied.'); } }, '📋 Copy plan'),
        h('a', { class: 'btn', href: postUrl(m.code, 'reel'), target: '_blank', rel: 'noopener' }, 'Open reel'),
      ),
      h('p', { class: 'small' }, 'Copy the mechanism, not the video: reusing someone’s footage, script or exact caption can break copyright and Instagram’s rules.'),
    );
  }

  // =================================================================== DATA

  async function renderData() {
    const f = await feed.load();
    r.body.replaceChildren(
      h('p', { class: 'hint' }, 'Everything Grow collects lives in one data feed in this browser: followers over time, your post numbers, predictions vs real results, Radar scans and analyses.'),
      h(
        'div',
        { class: 'stats' },
        stat(String(f.posts.length), 'posts'),
        stat(String(f.predictions.length), 'predictions'),
        stat(String(f.followerHistory.length), 'follower snapshots'),
        stat(String(f.analyses.length), 'analyses'),
      ),
      h('button', { class: 'btn primary', type: 'button', onclick: () => IGDU.ext.send({ type: 'IGDU_OPEN_DASHBOARD' }).catch((err) => log.log(shell.explain(err), 'error')) }, '📊 Open dashboard (this computer)'),
      h('strong', {}, 'Online dashboard'),
      h('p', { class: 'small' }, '1. Export the data file. 2. Open the online dashboard. 3. Upload the file there. It is saved to your Claude account (private to you), so you can see it on your phone too.'),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: async () => log.log(`Saved ${await feed.exportFile()} to Downloads.`) }, '⬇ Export data file'),
        h('a', { class: 'btn', href: ONLINE_DASHBOARD_URL, target: '_blank', rel: 'noopener' }, '🌐 Online dashboard'),
      ),
      h('p', { class: 'small' }, 'The file holds your username, follower counts, post numbers and first caption lines, plus public numbers of Radar accounts. No password, cookie or private message.'),
      h(
        'button',
        {
          class: 'btn',
          type: 'button',
          onclick: async () => {
            if (!confirm('Delete all Grow data (predictions, history, scans)? This cannot be undone.')) return;
            await feed.clear();
            log.log('Grow data deleted.');
            renderData();
          },
        },
        'Delete Grow data',
      ),
    );
  }

  feed.onChange(() => {
    if (!view.hidden && !running && sub === 'predict') renderPredict();
  });

  shell.addView('grow', 'Grow', view, { onShow: () => setSub(sub) });

  IGDU.grow = { analyzeVideo, _showAnalysis: showAnalysis };
})();

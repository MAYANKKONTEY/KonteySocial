/*
 * Growth core: pure functions shared by the panel (content script), the extension dashboard
 * and the online dashboard. No DOM, no network, no chrome.* calls.
 *
 * - View predictor: a small, explainable model trained on YOUR past posts, with a backtest,
 *   automatic tuning, and a feedback loop that retunes itself when predictions miss.
 * - Outlier score (vidIQ-style): views divided by the account's usual (median) views.
 * - Caption + storytelling checks for the Reel Analyzer.
 */
(() => {
  'use strict';

  const IGDU = (globalThis.IGDU = globalThis.IGDU || {});

  const DAY = 864e5;
  const Z80 = 1.2816; // 80% interval
  const MIN_POSTS = 5;
  const MAX_BIAS = 1.5;
  const FEED_SCHEMA = 'igdu-feed';
  const FEED_VERSION = 1;

  /** Which number we predict. Instagram only shows view counts for reels/videos on the web. */
  const FAMILY = { reel: 'views', video: 'views', photo: 'likes', carousel: 'likes' };
  const FAMILY_LABEL = { views: 'views', likes: 'likes' };

  const GRID = {
    halfLife: [14, 30, 60, 120, 365],
    k: [2, 5, 10],
    effects: [[], ['hour', 'day'], ['hour', 'day', 'len']],
  };
  const DEFAULT_PARAMS = { halfLife: 60, k: 5, effects: ['hour', 'day'] };

  // ------------------------------------------------------------ helpers

  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  function median(xs) {
    const s = xs.filter(isNum).sort((a, b) => a - b);
    if (!s.length) return null;
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function sd(xs) {
    if (xs.length < 2) return null;
    const m = mean(xs);
    return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
  }

  /** The number a post is judged by: views for reels/videos, likes for photos/carousels. */
  function metricOf(post) {
    const fam = FAMILY[post.kind];
    if (fam === 'views') return isNum(post.plays) ? post.plays : null;
    if (fam === 'likes') return isNum(post.likes) ? post.likes : null;
    return null;
  }

  function lenBucket(sec) {
    if (!isNum(sec) || sec <= 0) return 'na';
    if (sec <= 15) return 's15';
    if (sec <= 30) return 's30';
    if (sec <= 60) return 's60';
    return 'long';
  }

  /** Feature keys for one post (or a planned post). */
  function keysOf(x) {
    const d = new Date(x.t);
    return {
      hour: String(Math.floor(d.getHours() / 4)),
      day: String(d.getDay()),
      len: lenBucket(x.dur),
      type: x.kind,
    };
  }

  // ------------------------------------------------------------ model

  /** Training rows of one family, oldest first. */
  function rowsOf(posts, fam) {
    return (posts || [])
      .filter((p) => FAMILY[p.kind] === fam && isNum(p.t) && metricOf(p) != null)
      .map((p) => ({ t: p.t, kind: p.kind, dur: p.dur, y: Math.log1p(metricOf(p)) }))
      .sort((a, b) => a.t - b.t);
  }

  /**
   * Fits: time-decayed baseline + shrunken effects (hour block, weekday, length, type).
   * Shrinkage k pulls small groups toward 0 so one lucky Tuesday doesn't become a rule.
   */
  function fit(rows, params, now) {
    const w = rows.map((r) => 0.5 ** (Math.max(0, now - r.t) / (params.halfLife * DAY)));
    const sw = w.reduce((a, b) => a + b, 0);
    if (!rows.length || sw <= 0) return null;
    const base = rows.reduce((a, r, i) => a + w[i] * r.y, 0) / sw;
    const effects = {};
    const resid = rows.map((r) => r.y - base);
    const names = [...params.effects, ...(rows.some((r) => r.kind !== rows[0].kind) ? ['type'] : [])];
    for (const name of names) {
      const acc = {};
      rows.forEach((r, i) => {
        const key = keysOf(r)[name];
        acc[key] = acc[key] || { s: 0, w: 0 };
        acc[key].s += w[i] * resid[i];
        acc[key].w += w[i];
      });
      const eff = {};
      for (const [key, a] of Object.entries(acc)) eff[key] = a.s / (a.w + params.k);
      effects[name] = eff;
      rows.forEach((r, i) => (resid[i] -= eff[keysOf(r)[name]] || 0));
    }
    return { base, effects, n: rows.length };
  }

  function predictLog(model, x) {
    const keys = keysOf(x);
    let y = model.base;
    for (const [name, eff] of Object.entries(model.effects)) y += eff[keys[name]] || 0;
    return y;
  }

  /**
   * Rolling-origin backtest: predict each post using only the posts before it.
   * Recent errors count more (60-day half-life), so a change in what works now wins.
   */
  function backtest(rows, params) {
    const errs = [];
    for (let i = MIN_POSTS; i < rows.length; i++) {
      const m = fit(rows.slice(0, i), params, rows[i].t);
      if (m) errs.push({ e: rows[i].y - predictLog(m, rows[i]), t: rows[i].t });
    }
    if (!errs.length) return { n: 0, mae: null, bias: null, sd: null };
    const last = errs[errs.length - 1].t;
    const w = errs.map((x) => 0.5 ** ((last - x.t) / (60 * DAY)));
    const sw = w.reduce((a, b) => a + b, 0);
    const wmean = (f) => errs.reduce((a, x, i) => a + w[i] * f(x.e), 0) / sw;
    const bias = wmean((e) => e);
    const spread = errs.length > 1 ? Math.sqrt(wmean((e) => (e - bias) ** 2) * (errs.length / (errs.length - 1))) : Math.abs(errs[0].e);
    return { n: errs.length, mae: wmean(Math.abs), bias, sd: spread };
  }

  /** Grid search over half-life, shrinkage and which effects to use. Simpler wins ties. */
  function tune(rows) {
    let best = null;
    for (const effects of GRID.effects) {
      for (const halfLife of GRID.halfLife) {
        for (const k of GRID.k) {
          const params = { halfLife, k, effects };
          const bt = backtest(rows, params);
          if (bt.mae == null) continue;
          const score = bt.mae + 0.01 * effects.length; // tiny penalty for complexity
          if (!best || score < best.score - 1e-9) best = { params, bt, score };
        }
      }
    }
    return best || { params: { ...DEFAULT_PARAMS }, bt: backtest(rows, DEFAULT_PARAMS), score: null };
  }

  function emptyModel() {
    return { version: 1, fams: {}, changelog: [] };
  }

  function famState(model, fam) {
    model.fams[fam] = model.fams[fam] || {
      params: { ...DEFAULT_PARAMS },
      backtest: { n: 0, mae: null, bias: null, sd: null },
      bias: 0,
      live: [],
      window: [],
      tunedAt: null,
      tunedOnN: 0,
    };
    return model.fams[fam];
  }

  function describeParams(p) {
    const eff = p.effects.length ? p.effects.map((e) => ({ hour: 'time of day', day: 'weekday', len: 'video length' })[e]).join(', ') : 'no timing effects';
    return `memory ${p.halfLife} days, ${eff}, caution ${p.k}`;
  }

  /**
   * Retunes one family and writes a changelog entry. reason: 'first' | 'routine' | 'misses'.
   * Returns the entry (or null when there isn't enough data).
   */
  function retune(model, posts, fam, reason, now = Date.now(), detail = '') {
    const rows = rowsOf(posts, fam);
    if (rows.length < MIN_POSTS + 2) return null;
    const st = famState(model, fam);
    const before = { params: st.params, mae: st.backtest.mae };
    const best = tune(rows);
    st.params = best.params;
    st.backtest = best.bt;
    st.tunedAt = now;
    st.tunedOnN = rows.length;
    st.window = []; // judge the new settings only on predictions made after this point
    if (reason === 'misses') st.bias = 0; // the new fit already includes the posts that missed
    model.version += 1;
    const entry = {
      at: now,
      version: model.version,
      fam,
      reason,
      detail,
      from: before.params ? describeParams(before.params) : null,
      to: describeParams(best.params),
      maeBefore: before.mae,
      maeAfter: best.bt.mae,
      n: rows.length,
    };
    model.changelog.unshift(entry);
    model.changelog.length = Math.min(model.changelog.length, 50);
    return entry;
  }

  /**
   * Predicts the main number for a planned post.
   * input: {kind, t (ms), dur (s)?}. Returns {ok, fam, value, low, high, ...} or {ok:false, reason}.
   */
  function predict(feed, input) {
    const fam = FAMILY[input.kind];
    if (!fam) return { ok: false, reason: 'Stories have no public view count on the web, so there is nothing to predict.' };
    const rows = rowsOf(feed?.posts, fam);
    if (rows.length < MIN_POSTS) {
      return { ok: false, fam, reason: `Needs at least ${MIN_POSTS} of your past ${fam === 'views' ? 'reels' : 'photo posts'} with visible counts (has ${rows.length}). Sync in Grow → Predict.` };
    }
    const model = feed.model || emptyModel();
    const st = model.fams[fam] || { params: DEFAULT_PARAMS, backtest: {}, bias: 0 };
    const now = isNum(input.t) ? input.t : Date.now();
    const m = fit(rows, st.params, now);
    const yhat = predictLog(m, { t: now, kind: input.kind, dur: input.dur }) + (st.bias || 0);
    const spread = Math.max(0.25, st.backtest?.sd ?? 0.9);
    const toCount = (y) => Math.max(0, Math.round(Math.expm1(y)));
    const confidence = rows.length >= 20 && spread < 0.6 ? 'good' : rows.length >= 10 && spread < 1 ? 'fair' : 'low';
    return {
      ok: true,
      fam,
      label: FAMILY_LABEL[fam],
      yhat,
      sd: spread,
      value: toCount(yhat),
      low: toCount(yhat - Z80 * spread),
      high: toCount(yhat + Z80 * spread),
      n: rows.length,
      confidence,
      modelVersion: model.version,
    };
  }

  /**
   * Feedback loop. Called when a predicted post has its real number (48 h after posting).
   * 1. Logs the error.  2. Nudges a bias correction.  3. If 2 of the last 5 predictions fell
   * outside their range, or the live error is far worse than the backtest, retunes the model.
   * Returns {pred, retuned: entry|null}.
   */
  function resolvePrediction(feed, pred, actual, now = Date.now()) {
    feed.model = feed.model || emptyModel();
    const st = famState(feed.model, pred.fam);
    const err = Math.log1p(actual) - pred.yhat;
    const inside = actual >= pred.low && actual <= pred.high;
    Object.assign(pred, { status: 'resolved', actual, err, inside, resolvedAt: now });
    st.live.unshift({ at: now, err, inside });
    st.live.length = Math.min(st.live.length, 20);
    st.window = [{ err, inside }, ...(st.window || [])].slice(0, 5);
    st.bias = Math.max(-MAX_BIAS, Math.min(MAX_BIAS, (st.bias || 0) + 0.3 * err));

    const recent = st.window;
    const misses = recent.filter((x) => !x.inside).length;
    const liveMae = mean(recent.map((x) => Math.abs(x.err)));
    const btMae = st.backtest?.mae;
    let retuned = null;
    if (recent.length >= 3 && (misses >= 2 || (btMae && liveMae > 1.5 * btMae))) {
      const why = misses >= 2 ? `${misses} of the last ${recent.length} predictions were outside their range` : `recent misses (×${Math.exp(liveMae).toFixed(1)}) were much bigger than in testing (×${Math.exp(btMae).toFixed(1)})`;
      retuned = retune(feed.model, feed.posts, pred.fam, 'misses', now, why);
    }
    return { pred, retuned };
  }

  /** Routine upkeep after a sync: first fit, or refit when 5+ new posts arrived. */
  function maintain(feed, now = Date.now()) {
    feed.model = feed.model || emptyModel();
    const out = [];
    for (const fam of ['views', 'likes']) {
      const n = rowsOf(feed.posts, fam).length;
      const st = feed.model.fams[fam];
      if (!st?.tunedAt && n >= MIN_POSTS + 2) {
        const e = retune(feed.model, feed.posts, fam, 'first', now, `${n} posts`);
        if (e) out.push(e);
      } else if (st?.tunedAt && n - st.tunedOnN >= 5) {
        const e = retune(feed.model, feed.posts, fam, 'routine', now, `${n - st.tunedOnN} new posts`);
        if (e) out.push(e);
      }
    }
    return out;
  }

  /** "Usually within 1.8× of the real number" from a log-error. */
  const timesFromLogErr = (e) => (isNum(e) ? Math.exp(Math.abs(e)) : null);

  function accuracy(feed, fam) {
    const st = feed?.model?.fams?.[fam];
    const resolved = (feed?.predictions || []).filter((p) => p.fam === fam && p.status === 'resolved');
    return {
      tested: st?.backtest?.n || 0,
      testedTimes: timesFromLogErr(st?.backtest?.mae),
      live: resolved.length,
      liveTimes: resolved.length ? timesFromLogErr(mean(resolved.map((p) => Math.abs(p.err)))) : null,
      inRange: resolved.length ? resolved.filter((p) => p.inside).length / resolved.length : null,
      params: st?.params || null,
      bias: st?.bias || 0,
    };
  }

  // ------------------------------------------------------------ outliers

  /**
   * vidIQ-style outlier score: views ÷ the account's usual (median) views, plus views/hour.
   * items: [{plays, t, ...}] from ONE account.
   */
  function outliers(items, now = Date.now()) {
    const usual = median(items.map((m) => m.plays));
    return {
      usual,
      items: items.map((m) => ({
        ...m,
        outlier: usual && isNum(m.plays) ? m.plays / usual : null,
        perHour: isNum(m.plays) && isNum(m.t) ? m.plays / Math.max(1, (now - m.t) / 3600e3) : null,
      })),
    };
  }

  // ------------------------------------------------------------ captions & story

  const CTA_RE = /\b(comment|save|share|follow|link in bio|dm me|tag (a|your)|send this|subscribe)\b/i;
  const CURIOSITY_RE = /\b(how|why|what|secret|mistake|nobody|stop|never|before|after|truth|actually|wait|this is)\b|\?|\d/i;

  function captionStats(caption) {
    const text = String(caption || '');
    const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const hook = lines[0] || '';
    const hashtags = (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length;
    const mentions = (text.match(/(^|\s)@[\w.]+/g) || []).length;
    const words = text.replace(/[#@][\p{L}\p{N}_.]+/gu, '').split(/\s+/).filter(Boolean).length;
    const emojis = (text.match(/\p{Extended_Pictographic}/gu) || []).length;
    return {
      hook: hook.slice(0, 140),
      hookWords: hook.split(/\s+/).filter(Boolean).length,
      hookQuestion: /\?/.test(hook),
      hookNumber: /\d/.test(hook),
      hookCuriosity: CURIOSITY_RE.test(hook),
      cta: CTA_RE.test(text),
      hashtags,
      mentions,
      words,
      emojis,
      length: text.length,
    };
  }

  /**
   * Storytelling checklist, after "The psychology behind addictive storytelling": hook fast,
   * open a loop, keep rhythm (peaks and dips), stay short enough to finish, pay off with a CTA.
   * v = video metrics from the Analyzer (may be partial). Returns {score, checks}.
   */
  function storyScore(v, cap, outlier) {
    const checks = [];
    const add = (id, label, pass, why, weight, known = true) => checks.push({ id, label, pass: known ? pass : null, why, weight });
    const firstChange = v?.firstChangeSec ?? v?.firstCutSec;
    add('hook', 'Hook in the first 1.5 s', isNum(firstChange) && firstChange <= 1.5,
      isNum(firstChange) ? `First visual change at ${firstChange.toFixed(1)} s.` : 'Video not analysed.', 25, isNum(firstChange));
    add('sound', 'Sound starts right away', isNum(v?.soundStartSec) && v.soundStartSec <= 0.5,
      isNum(v?.soundStartSec) ? `Sound starts at ${v.soundStartSec.toFixed(1)} s.` : 'No audio track or not analysed.', 10, isNum(v?.soundStartSec));
    add('loop', 'Opens a curiosity loop (caption hook)', cap.hookCuriosity || cap.hookQuestion,
      cap.hook ? `First line: “${cap.hook.slice(0, 60)}${cap.hook.length > 60 ? '…' : ''}”` : 'No caption.', 15, Boolean(cap.hook));
    const shot = v?.avgShotSec;
    add('rhythm', 'Rhythm: a new shot every 1.5–4 s', isNum(shot) && shot >= 1.5 && shot <= 4,
      isNum(shot) ? `Average shot ${shot.toFixed(1)} s (${v.cuts} cuts).` : 'Video not analysed.', 20, isNum(shot));
    add('length', 'Short enough to finish (≤ 30 s)', isNum(v?.durationSec) && v.durationSec <= 30,
      isNum(v?.durationSec) ? `${Math.round(v.durationSec)} s long.` : 'Length unknown.', 10, isNum(v?.durationSec));
    add('payoff', 'Payoff + call to action', cap.cta, cap.cta ? 'Caption asks viewers to act.' : 'No comment/save/share/follow ask in the caption.', 10);
    add('proof', 'Beat the account’s usual views (≥ 2×)', isNum(outlier) && outlier >= 2,
      isNum(outlier) ? `${outlier.toFixed(1)}× the account’s usual.` : 'Account baseline unknown.', 10, isNum(outlier));
    const known = checks.filter((c) => c.pass !== null);
    const total = known.reduce((a, c) => a + c.weight, 0);
    const got = known.filter((c) => c.pass).reduce((a, c) => a + c.weight, 0);
    return { score: total ? Math.round((got / total) * 100) : null, checks, measured: known.length, of: checks.length };
  }

  /** A remake plan: their structure, your content. Never their words. */
  function remakePlan(v, cap) {
    const dur = isNum(v?.durationSec) ? v.durationSec : 15;
    const first = v?.firstChangeSec ?? v?.firstCutSec;
    const hookEnd = Math.min(isNum(first) ? Math.max(1, first) : 1.5, 3);
    const shot = isNum(v?.avgShotSec) ? v.avgShotSec : 2.5;
    const payoffAt = Math.max(hookEnd + 1, dur * 0.8);
    const beats = [
      { from: 0, to: hookEnd, beat: 'Hook', tip: cap.hookQuestion ? 'Ask your audience’s biggest question out loud and on screen.' : 'Show the end result or say the boldest line first.' },
      { from: hookEnd, to: Math.min(payoffAt, hookEnd + dur * 0.35), beat: 'Build', tip: `Raise the stakes. Change the shot about every ${shot.toFixed(1)} s.` },
      { from: Math.min(payoffAt, hookEnd + dur * 0.35), to: payoffAt, beat: 'Mini-payoffs', tip: 'Give one small win, then tease the bigger one (the peaks and dips).' },
      { from: payoffAt, to: dur, beat: 'Payoff + CTA', tip: cap.cta ? 'Deliver the promise, then ask for one action (save, comment or follow).' : 'Deliver the promise and add one clear ask — the original has none.' },
    ];
    return {
      lengthSec: Math.round(dur),
      beats: beats.map((b) => ({ ...b, from: Math.round(b.from * 10) / 10, to: Math.round(b.to * 10) / 10 })),
      caption: `Line 1: ${cap.hookNumber ? 'a number + ' : ''}${cap.hookQuestion ? 'a question' : 'a bold claim'} (${Math.max(4, Math.min(cap.hookWords || 8, 12))} words or fewer). Then 2–3 short lines. End with one ask. ${cap.hashtags ? `About ${Math.min(cap.hashtags, 5)} niche hashtags.` : 'Few or no hashtags is fine.'}`,
    };
  }

  // ------------------------------------------------------------ feed format

  function emptyFeed() {
    return {
      schema: FEED_SCHEMA,
      version: FEED_VERSION,
      updatedAt: null,
      account: null,
      followerHistory: [],
      posts: [],
      predictions: [],
      model: emptyModel(),
      radar: null,
      analyses: [],
    };
  }

  /**
   * Validates and cleans a feed from an untrusted source (an uploaded file). Keeps only known
   * fields with the right types, so nothing unexpected reaches storage or the page.
   */
  function sanitizeFeed(raw) {
    if (!raw || typeof raw !== 'object' || raw.schema !== FEED_SCHEMA) throw new Error('This is not a Desktop Uploader data file.');
    if (raw.version > FEED_VERSION) throw new Error('This file is from a newer version. Update the dashboard.');
    const str = (x, max = 300) => (typeof x === 'string' ? x.slice(0, max) : '');
    const num = (x) => (isNum(x) ? x : null);
    const code = (x) => (typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x) ? x : '');
    const user = (x) => (typeof x === 'string' && /^[A-Za-z0-9._]{1,30}$/.test(x) ? x : '');
    const kind = (x) => (['reel', 'video', 'photo', 'carousel', 'story'].includes(x) ? x : 'photo');
    const arr = (x, max) => (Array.isArray(x) ? x.slice(0, max) : []);
    const a = raw.account || {};
    const out = emptyFeed();
    out.updatedAt = num(raw.updatedAt);
    out.account = raw.account ? { id: str(a.id, 40), username: user(a.username), followers: num(a.followers), following: num(a.following), postCount: num(a.postCount) } : null;
    out.followerHistory = arr(raw.followerHistory, 400).map((x) => ({ t: num(x?.t), followers: num(x?.followers) })).filter((x) => x.t && x.followers != null);
    out.posts = arr(raw.posts, 300).map((p) => ({
      id: str(p?.id, 40), code: code(p?.code), kind: kind(p?.kind), t: num(p?.t), likes: num(p?.likes), comments: num(p?.comments),
      plays: num(p?.plays), dur: num(p?.dur), hashtags: num(p?.hashtags), hook: str(p?.hook, 140),
    })).filter((p) => p.t);
    out.predictions = arr(raw.predictions, 300).map((p) => ({
      id: str(p?.id, 64), kind: kind(p?.kind), fam: p?.fam === 'likes' ? 'likes' : 'views', createdAt: num(p?.createdAt), plannedAt: num(p?.plannedAt),
      value: num(p?.value), low: num(p?.low), high: num(p?.high), yhat: num(p?.yhat), sd: num(p?.sd), modelVersion: num(p?.modelVersion),
      code: code(p?.code), postedAt: num(p?.postedAt), status: ['scheduled', 'waiting', 'resolved', 'failed'].includes(p?.status) ? p.status : 'failed',
      actual: num(p?.actual), err: num(p?.err), inside: typeof p?.inside === 'boolean' ? p.inside : null,
    }));
    const m = raw.model || {};
    out.model = { version: num(m.version) || 1, fams: {}, changelog: [] };
    for (const fam of ['views', 'likes']) {
      const f = m.fams?.[fam];
      if (!f) continue;
      const eff = arr(f.params?.effects, 3).filter((e) => ['hour', 'day', 'len'].includes(e));
      out.model.fams[fam] = {
        params: { halfLife: num(f.params?.halfLife) || 60, k: num(f.params?.k) || 5, effects: eff },
        backtest: { n: num(f.backtest?.n) || 0, mae: num(f.backtest?.mae), bias: num(f.backtest?.bias), sd: num(f.backtest?.sd) },
        bias: num(f.bias) || 0,
        live: arr(f.live, 20).map((x) => ({ at: num(x?.at), err: num(x?.err), inside: Boolean(x?.inside) })),
        window: arr(f.window, 5).map((x) => ({ err: num(x?.err), inside: Boolean(x?.inside) })),
        tunedAt: num(f.tunedAt),
        tunedOnN: num(f.tunedOnN) || 0,
      };
    }
    out.model.changelog = arr(m.changelog, 50).map((e) => ({
      at: num(e?.at), version: num(e?.version), fam: e?.fam === 'likes' ? 'likes' : 'views', reason: ['first', 'routine', 'misses', 'manual'].includes(e?.reason) ? e.reason : 'routine',
      detail: str(e?.detail, 200), from: str(e?.from, 200), to: str(e?.to, 200), maeBefore: num(e?.maeBefore), maeAfter: num(e?.maeAfter), n: num(e?.n),
    }));
    if (raw.radar) {
      out.radar = {
        scannedAt: num(raw.radar.scannedAt),
        accounts: arr(raw.radar.accounts, 50).map((x) => ({ username: user(x?.username), followers: num(x?.followers), usual: num(x?.usual), n: num(x?.n) })),
        items: arr(raw.radar.items, 400).map((x) => ({
          code: code(x?.code), owner: user(x?.owner), t: num(x?.t), plays: num(x?.plays), likes: num(x?.likes), comments: num(x?.comments),
          outlier: num(x?.outlier), perHour: num(x?.perHour), rising: num(x?.rising), dur: num(x?.dur), hook: str(x?.hook, 140),
        })),
      };
    }
    out.analyses = arr(raw.analyses, 50).map((x) => ({
      at: num(x?.at), code: code(x?.code), owner: user(x?.owner), plays: num(x?.plays), outlier: num(x?.outlier), score: num(x?.score),
      durationSec: num(x?.durationSec), cuts: num(x?.cuts), avgShotSec: num(x?.avgShotSec), hook: str(x?.hook, 140),
    }));
    return out;
  }

  IGDU.growth = {
    FAMILY,
    MIN_POSTS,
    FEED_SCHEMA,
    FEED_VERSION,
    metricOf,
    median,
    rowsOf,
    fit,
    predictLog,
    backtest,
    tune,
    retune,
    predict,
    resolvePrediction,
    maintain,
    accuracy,
    outliers,
    captionStats,
    storyScore,
    remakePlan,
    emptyFeed,
    sanitizeFeed,
    describeParams,
  };
})();

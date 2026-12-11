/*
 * Data feed: keeps one JSON record of your account in chrome.storage.local ("igduFeed") —
 * follower history, recent post numbers, view predictions and their results, Radar scans
 * and Reel analyses. The extension dashboard reads it live; "Export" saves it as a file
 * for the online dashboard. Nothing is sent anywhere by this module.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const IGDU = globalThis.IGDU;
  const { api, growth } = IGDU;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const KEY = 'igduFeed';
  const RESOLVE_AFTER_MS = 48 * 3600e3; // judge a prediction 48 h after posting
  const AUTO_SYNC_MS = 6 * 3600e3;
  const PAGES = 5; // up to 60 recent posts
  const PAGE_DELAY_MS = 1200;
  const MAX = { posts: 120, predictions: 200, history: 400, analyses: 30 };

  // ------------------------------------------------------------ storage

  async function load() {
    const data = await chrome.storage.local.get(KEY);
    const feed = data[KEY];
    return feed && feed.schema === growth.FEED_SCHEMA ? feed : growth.emptyFeed();
  }

  /** Read-modify-write under a cross-tab lock. fn may be async and returns nothing. */
  function update(fn) {
    const run = async () => {
      const feed = await load();
      const out = await fn(feed);
      feed.updatedAt = Date.now();
      feed.posts = feed.posts.slice(0, MAX.posts);
      feed.predictions = feed.predictions.slice(0, MAX.predictions);
      feed.followerHistory = feed.followerHistory.slice(-MAX.history);
      feed.analyses = feed.analyses.slice(0, MAX.analyses);
      await chrome.storage.local.set({ [KEY]: feed });
      return out;
    };
    return navigator.locks ? navigator.locks.request('igdu-feed', run) : run();
  }

  // ------------------------------------------------------------ posts

  function slimPost(m) {
    const cap = growth.captionStats(m.caption);
    return {
      id: m.id,
      code: m.code,
      kind: m.kind,
      t: m.takenAt ? m.takenAt.getTime() : null,
      likes: m.likes,
      comments: m.comments,
      plays: m.plays,
      dur: m.durationSec,
      hashtags: cap.hashtags,
      hook: cap.hook,
    };
  }

  let syncing = null;

  /**
   * Reads your profile and recent posts, records follower history, judges due predictions,
   * and lets the model retune. log(text) gets progress lines.
   */
  function sync(log = () => {}) {
    if (syncing) return syncing;
    syncing = (async () => {
      const me = await api.currentUser();
      log('Reading your profile…');
      const user = await api.getUser(me.username);
      const items = [];
      let next = null;
      for (let page = 0; page < PAGES; page++) {
        const res = await api.userFeedPage(user.id, next);
        for (const m of res.items) if (!items.some((x) => x.id === m.id)) items.push(m);
        log(`Reading your posts… ${items.length}`);
        if (!res.next) break;
        next = res.next;
        await sleep(PAGE_DELAY_MS);
      }
      const fresh = items.map(slimPost).filter((p) => p.t);

      const pending = await update(async (feed) => {
        feed.account = { id: user.id, username: user.username, followers: user.followers, following: user.following, postCount: user.postCount };
        const last = feed.followerHistory[feed.followerHistory.length - 1];
        const now = Date.now();
        if (user.followers != null && (!last || now - last.t > 12 * 3600e3 || last.followers !== user.followers)) {
          feed.followerHistory.push({ t: now, followers: user.followers });
        }
        const byId = new Map(feed.posts.map((p) => [p.id, p]));
        for (const p of fresh) byId.set(p.id, { ...byId.get(p.id), ...p });
        feed.posts = [...byId.values()].sort((a, b) => b.t - a.t);
        // Scheduled posts that never went out (deleted or failed) stop waiting after a week.
        for (const p of feed.predictions) {
          if (p.status === 'scheduled' && p.plannedAt && now - p.plannedAt > 7 * 864e5) p.status = 'failed';
        }
        return feed.predictions.filter((p) => p.status === 'waiting' && p.code && p.postedAt && now - p.postedAt >= RESOLVE_AFTER_MS).map((p) => p.id);
      });

      // Judge due predictions. Prefer the numbers we just read; else ask for the post itself.
      const results = [];
      for (const id of pending) {
        const feed = await load();
        const pred = feed.predictions.find((p) => p.id === id);
        if (!pred) continue;
        let post = feed.posts.find((p) => p.code === pred.code);
        if (!post || growth.metricOf(post) == null) {
          try {
            post = slimPost(await api.getMedia(pred.code));
            await sleep(PAGE_DELAY_MS);
          } catch (err) {
            if (err.isAuth || err.isRateLimited) throw err;
            post = null;
          }
        }
        const actual = post ? growth.metricOf(post) : null;
        const out = await update((f) => {
          const p = f.predictions.find((x) => x.id === id);
          if (!p || p.status !== 'waiting') return null;
          if (actual == null) {
            p.status = 'failed'; // deleted, or counts hidden
            return null;
          }
          return growth.resolvePrediction(f, p, actual);
        });
        if (out) results.push(out);
      }

      const tuned = await update((feed) => growth.maintain(feed));
      for (const r of results) {
        const p = r.pred;
        log(`Prediction check: guessed ${fmt(p.value)} ${p.fam}, got ${fmt(p.actual)} (${p.inside ? 'inside' : 'outside'} the range).`);
        if (r.retuned) log(`Model improved (v${r.retuned.version}): ${r.retuned.detail}. Now using ${r.retuned.to}.`);
      }
      for (const e of tuned) log(`Model ${e.reason === 'first' ? 'trained' : 'refreshed'} on ${e.n} posts (v${e.version}).`);
      return { posts: fresh.length, resolved: results.length, retuned: results.filter((r) => r.retuned).length + tuned.length };
    })().finally(() => {
      syncing = null;
    });
    return syncing;
  }

  const fmt = (n) => (IGDU.dom?.fmtCount ? IGDU.dom.fmtCount(n) : String(n));

  // ------------------------------------------------------------ predictions

  /** Prediction for a planned post (no storage write). */
  async function predictFor(input) {
    return growth.predict(await load(), input);
  }

  /**
   * Stores a prediction made before posting. ref = planner record id (scheduled) or a new id.
   * status 'scheduled' waits for linkResult; 'waiting' already has the post code.
   */
  function logPrediction(ref, input, pred, { code = '', postedAt = null } = {}) {
    if (!pred?.ok) return Promise.resolve();
    return update((feed) => {
      feed.predictions = feed.predictions.filter((p) => p.id !== ref);
      feed.predictions.unshift({
        id: ref,
        kind: input.kind,
        fam: pred.fam,
        createdAt: Date.now(),
        plannedAt: input.t,
        value: pred.value,
        low: pred.low,
        high: pred.high,
        yhat: pred.yhat,
        sd: pred.sd,
        modelVersion: pred.modelVersion,
        code,
        postedAt,
        status: code ? 'waiting' : 'scheduled',
      });
    });
  }

  /** Connects a scheduled prediction to the post once the planner publishes it. */
  function linkResult(ref, result) {
    return update((feed) => {
      const p = feed.predictions.find((x) => x.id === ref);
      if (!p || p.status !== 'scheduled') return;
      if (result?.code) Object.assign(p, { code: result.code, postedAt: Date.now(), status: 'waiting' });
      else p.status = 'failed';
    });
  }

  function cancelPrediction(ref) {
    return update((feed) => {
      const p = feed.predictions.find((x) => x.id === ref);
      if (p && p.status === 'scheduled') p.status = 'failed';
    });
  }

  /** Manual "Retrain now" from the Predict tab. */
  function retrain() {
    return update((feed) => {
      const out = [];
      for (const fam of ['views', 'likes']) {
        const e = growth.retune(feed.model || (feed.model = growth.emptyFeed().model), feed.posts, fam, 'manual', Date.now(), 'you asked');
        if (e) out.push(e);
      }
      return out;
    });
  }

  // ------------------------------------------------------------ radar, analyses, export

  function saveRadar(radar) {
    return update((feed) => {
      feed.radar = radar;
    });
  }

  function saveAnalysis(a) {
    return update((feed) => {
      feed.analyses = [a, ...feed.analyses.filter((x) => x.code !== a.code)];
    });
  }

  async function exportFile() {
    const feed = await load();
    const name = `igdu-feed-${feed.account?.username || 'me'}-${new Date().toISOString().slice(0, 10)}.json`;
    IGDU.dom.saveTextFile(name, JSON.stringify({ ...feed, exportedAt: Date.now() }), 'application/json');
    return name;
  }

  async function clear() {
    await chrome.storage.local.remove(KEY);
  }

  function onChange(fn) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && KEY in changes) fn(changes[KEY].newValue || growth.emptyFeed());
    });
  }

  // Quiet background sync while you browse Instagram (at most every 6 hours).
  setTimeout(async () => {
    try {
      const feed = await load();
      if (document.visibilityState === 'visible' && (!feed.updatedAt || Date.now() - feed.updatedAt > AUTO_SYNC_MS) && /(^|; )ds_user_id=/.test(document.cookie)) {
        await sync();
      }
    } catch (err) {
      console.debug('[Desktop Uploader] background sync skipped:', err.message);
    }
  }, 20000);

  IGDU.feed = { KEY, load, update, sync, predictFor, logPrediction, linkResult, cancelPrediction, retrain, saveRadar, saveAnalysis, exportFile, clear, onChange };
})();

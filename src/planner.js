/*
 * Planner tab: calendar, scheduled posts, drafts, history and time slots.
 * Also runs scheduled posts when they are due (woken by the background worker's alarms).
 *
 * Scheduled posts are fully rendered when scheduled, so posting needs no visible tab.
 */
(() => {
  'use strict';

  if (window.top !== window || !globalThis.IGDU?.shell) return;

  const IGDU = globalThis.IGDU;
  const { api, dom, store, shell } = IGDU;

  const LATE_LIMIT_MS = 12 * 3600e3; // older than this → "missed" instead of posting late
  const STALE_POSTING_MS = 30 * 60e3;
  const SLOT_GAP_MS = 30 * 60e3;
  const KIND_LABEL = { post: 'Post', photo: 'Post', carousel: 'Carousel', reel: 'Reel', story: 'Story' };

  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

  // ------------------------------------------------------------ scheduling

  async function syncAlarm(rec) {
    if (rec.status === 'scheduled' && rec.when) await send({ type: 'IGDU_SCHEDULE', id: rec.id, when: rec.when });
    else await send({ type: 'IGDU_UNSCHEDULE', id: rec.id });
  }

  const unschedule = (id) => send({ type: 'IGDU_UNSCHEDULE', id });

  function parseSlot(slot, day) {
    const [hh, mm] = slot.split(':').map(Number);
    const d = new Date(day);
    d.setHours(hh, mm, 0, 0);
    return d.getTime();
  }

  /** Earliest time-slot from now that has no scheduled post within 30 minutes. */
  async function nextFreeSlot() {
    const slots = (await store.get('slots')).slice().sort();
    if (!slots.length) return Date.now() + 3600e3;
    const taken = (await store.posts.all()).filter((r) => r.status === 'scheduled').map((r) => r.when);
    const start = new Date();
    for (let d = 0; d < 60; d++) {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d);
      for (const slot of slots) {
        const t = parseSlot(slot, day);
        if (t < Date.now() + 5 * 60e3) continue;
        if (taken.some((w) => Math.abs(w - t) < SLOT_GAP_MS)) continue;
        return t;
      }
    }
    return Date.now() + 3600e3;
  }

  /** Claims a record for posting atomically, so two tabs never post the same thing. */
  const claim = (id, from) =>
    store.posts.update(id, (r) => (from.includes(r.status) && r.job ? { ...r, status: 'posting', error: null } : null));

  async function publishRecord(rec, log = () => {}) {
    try {
      const result = await api.publishJob(rec.job, log);
      await store.posts.update(rec.id, (r) => ({ ...r, status: 'posted', postedAt: Date.now(), result, job: null, draft: null }));
      await unschedule(rec.id);
      await IGDU.feed?.linkResult(rec.id, result).catch(() => {});
      send({ type: 'IGDU_NOTIFY', title: 'Posted to Instagram', message: `Your ${(KIND_LABEL[rec.kind] || 'post').toLowerCase()} was published.` });
      return result;
    } catch (err) {
      const message = shell.explain(err);
      await store.posts.update(rec.id, (r) => ({ ...r, status: 'failed', error: message }));
      send({ type: 'IGDU_NOTIFY', title: 'Scheduled post failed', message });
      throw err;
    }
  }

  let running = false;

  /** Posts everything that is due. Safe to call often and from many tabs. */
  async function runDue() {
    if (running || !navigator.onLine) return;
    running = true;
    try {
      await navigator.locks.request('igdu-scheduler', { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        const now = Date.now();
        for (const rec of await store.posts.all()) {
          if (rec.status === 'posting' && now - rec.updatedAt > STALE_POSTING_MS) {
            await store.posts.update(rec.id, (r) =>
              r.status === 'posting'
                ? { ...r, status: 'failed', error: 'Posting was interrupted. Check your profile before retrying: it may already be posted.' }
                : null,
            );
            continue;
          }
          if (rec.status !== 'scheduled' || rec.when > now) continue;
          if (now - rec.when > LATE_LIMIT_MS) {
            await store.posts.update(rec.id, (r) => (r.status === 'scheduled' ? { ...r, status: 'missed', error: 'Chrome was closed at the scheduled time.' } : null));
            send({ type: 'IGDU_NOTIFY', title: 'Scheduled post missed', message: 'Chrome was closed at the scheduled time. Open Planner to post it now or pick a new time.' });
            continue;
          }
          if (shell.isBusy()) continue; // a manual upload is running; the next check picks this up
          const claimed = await claim(rec.id, ['scheduled']);
          if (!claimed) continue;
          try {
            await publishRecord(claimed);
          } catch (err) {
            console.error('[Desktop Uploader] scheduled post failed', err);
          }
        }
      });
    } finally {
      running = false;
      if (!view.hidden) render();
    }
  }

  async function recordPublished({ job, result, draftId, thumb }) {
    try {
      if (draftId) await unschedule(draftId);
      await store.posts.put({
        id: draftId || store.newId(),
        createdAt: Date.now(),
        status: 'posted',
        kind: job.type,
        caption: job.options?.caption || '',
        thumb,
        postedAt: Date.now(),
        result,
        job: null,
        draft: null,
      });
    } catch (err) {
      console.warn('[Desktop Uploader] could not save history', err);
    }
  }

  // ------------------------------------------------------------------ view

  const r = {};
  const h = dom.makeH(r);
  const log = dom.makeLog();
  const ui = { tab: 'calendar', month: new Date(new Date().getFullYear(), new Date().getMonth(), 1), day: null, urls: [] };

  const TABS = [
    ['calendar', 'Calendar'],
    ['scheduled', 'Scheduled'],
    ['drafts', 'Drafts'],
    ['history', 'History'],
  ];

  const view = h(
    'div',
    { class: 'view' },
    h(
      'section',
      { class: 'body' },
      h('p', { class: 'hint' }, 'Plan posts ahead. Scheduled posts go out while Chrome is running, even if Instagram isn’t open.'),
      h(
        'div',
        { class: 'seg', role: 'tablist', ref: 'seg' },
        TABS.map(([key, label]) => h('button', { type: 'button', 'data-tab': key, onclick: () => ((ui.tab = key), render()) }, label)),
      ),
      h('div', { ref: 'content' }),
      h(
        'details',
        { class: 'subpanel', ref: 'slotsPanel' },
        h('summary', {}, '⏰ Posting time slots'),
        h('p', { class: 'small' }, '“Next free slot” picks the first of these times that is still free.'),
        h('div', { class: 'slots', ref: 'slots' }),
        h(
          'div',
          { class: 'row' },
          h('input', { type: 'time', ref: 'slotInput', value: '12:00', 'aria-label': 'New time slot' }),
          h('button', { type: 'button', class: 'btn', ref: 'slotAdd' }, 'Add slot'),
        ),
      ),
    ),
    h('footer', { class: 'foot' }, ...log.els, h('button', { type: 'button', class: 'publish', onclick: () => shell.setMode('create') }, '＋ Create a post')),
  );

  function releaseUrls() {
    ui.urls.forEach((u) => URL.revokeObjectURL(u));
    ui.urls = [];
  }

  function thumbEl(rec) {
    if (!(rec.thumb instanceof Blob)) return h('span', { class: 'ph' });
    const url = URL.createObjectURL(rec.thumb);
    ui.urls.push(url);
    return h('img', { src: url, alt: '' });
  }

  const recTime = (rec) => (rec.status === 'posted' ? rec.postedAt : rec.when) || rec.updatedAt;

  function confirmButton(label, onConfirm) {
    const btn = h('button', { type: 'button', class: 'btn' }, label);
    let armed = false;
    btn.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        btn.textContent = 'Sure?';
        setTimeout(() => {
          armed = false;
          btn.textContent = label;
        }, 3000);
        return;
      }
      onConfirm();
    });
    return btn;
  }

  async function remove(rec) {
    await unschedule(rec.id);
    await IGDU.feed?.cancelPrediction(rec.id).catch(() => {});
    await store.posts.remove(rec.id);
    render();
  }

  async function postNow(rec) {
    if (shell.isBusy()) {
      log.log('Another upload is running. Try again when it finishes.', 'error');
      return;
    }
    log.reset();
    const claimed = await claim(rec.id, ['scheduled', 'failed', 'missed']);
    if (!claimed) {
      log.log('This post is already being published or has no prepared media. Open it to prepare it again.', 'error');
      render();
      return;
    }
    shell.setBusy(true);
    render();
    try {
      const result = await publishRecord(claimed, log.log);
      log.link('Shared! ', result.url, 'Open it on Instagram');
    } catch (err) {
      log.log(shell.explain(err), 'error');
    } finally {
      shell.setBusy(false);
      render();
    }
  }

  function rescheduleRow(rec) {
    const input = h('input', { type: 'datetime-local', value: dom.toLocalInput(rec.when && rec.when > Date.now() ? rec.when : Date.now() + 3600e3), 'aria-label': 'New time' });
    const box = h(
      'div',
      { class: 'row' },
      input,
      h(
        'button',
        {
          type: 'button',
          class: 'btn primary',
          onclick: async () => {
            const when = new Date(input.value).getTime();
            if (!Number.isFinite(when) || when < Date.now() + 60e3) {
              log.log('Pick a time at least a minute from now.', 'error');
              return;
            }
            const next = await store.posts.update(rec.id, (x) => (x.job && x.status !== 'posting' ? { ...x, status: 'scheduled', when, error: null } : null));
            if (next) await syncAlarm(next);
            render();
          },
        },
        'Save',
      ),
    );
    return box;
  }

  function row(rec) {
    const statusText = rec.status === 'scheduled' ? `Scheduled · ${dom.fmtDateTime(rec.when)}` : rec.status === 'posted' ? `Posted · ${dom.fmtDateTime(rec.postedAt)}` : rec.status;
    const actions = h('div', { class: 'row' });
    const extra = h('div', {});
    const busy = shell.isBusy();
    const open = h('button', { type: 'button', class: 'btn', disabled: busy || !rec.draft, title: rec.draft ? '' : 'Media for this post is no longer stored', onclick: () => IGDU.ui.loadDraft(rec) }, 'Edit');

    if (rec.status === 'scheduled') {
      actions.append(
        h('button', { type: 'button', class: 'btn primary', disabled: busy, onclick: () => postNow(rec) }, 'Post now'),
        h('button', { type: 'button', class: 'btn', onclick: () => extra.replaceChildren(rescheduleRow(rec)) }, 'Reschedule'),
        open,
        confirmButton('Delete', () => remove(rec)),
      );
    } else if (rec.status === 'failed' || rec.status === 'missed') {
      if (rec.job) actions.append(h('button', { type: 'button', class: 'btn primary', disabled: busy, onclick: () => postNow(rec) }, 'Post now'));
      if (rec.job) actions.append(h('button', { type: 'button', class: 'btn', onclick: () => extra.replaceChildren(rescheduleRow(rec)) }, 'Reschedule'));
      actions.append(open, confirmButton('Delete', () => remove(rec)));
    } else if (rec.status === 'draft') {
      open.textContent = 'Open';
      actions.append(open, confirmButton('Delete', () => remove(rec)));
    } else if (rec.status === 'posted') {
      if (rec.result?.url) actions.append(h('a', { href: rec.result.url, class: 'btn', target: '_blank', rel: 'noopener' }, 'View'));
      actions.append(confirmButton('Remove', () => remove(rec)));
    }

    return h(
      'li',
      { class: 'prow' },
      thumbEl(rec),
      h(
        'div',
        { class: 'pmeta' },
        h('span', {}, h('span', { class: `status ${rec.status}` }, statusText), ' · ', KIND_LABEL[rec.kind] || ''),
        h('span', { class: 'pcap' }, rec.caption || h('span', { class: 'small' }, 'No caption')),
        rec.error ? h('span', { class: 'small error-text' }, rec.error) : null,
        actions,
        extra,
      ),
    );
  }

  function list(recs, empty) {
    if (!recs.length) return h('p', { class: 'small' }, empty);
    return h('ul', { class: 'plist' }, recs.map(row));
  }

  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  function calendar(recs) {
    const m = ui.month;
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7)); // weeks start on Monday
    const today = new Date();
    const dated = recs.filter((x) => x.status !== 'draft' && recTime(x));
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const items = dated.filter((x) => sameDay(new Date(recTime(x)), d));
      const selected = ui.day && sameDay(ui.day, d);
      cells.push(
        h(
          'button',
          {
            type: 'button',
            class: `day${d.getMonth() !== m.getMonth() ? ' other' : ''}${sameDay(d, today) ? ' today' : ''}`,
            'aria-pressed': String(Boolean(selected)),
            'aria-label': `${d.toDateString()}: ${items.length} post${items.length === 1 ? '' : 's'}`,
            onclick: () => {
              ui.day = d;
              render();
            },
          },
          String(d.getDate()),
          h('span', { class: 'dots' }, items.slice(0, 6).map((x) => h('span', { class: `dot ${x.status}` }))),
        ),
      );
    }
    const shift = (n) => {
      ui.month = new Date(m.getFullYear(), m.getMonth() + n, 1);
      render();
    };
    const dayRecs = ui.day ? dated.filter((x) => sameDay(new Date(recTime(x)), ui.day)).sort((a, b) => recTime(a) - recTime(b)) : [];
    return [
      h(
        'div',
        { class: 'cal-head' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => shift(-1) }, '‹'),
        h('strong', {}, m.toLocaleDateString([], { month: 'long', year: 'numeric' })),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next month', onclick: () => shift(1) }, '›'),
      ),
      h(
        'div',
        { class: 'cal' },
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('span', { class: 'dow' }, d)),
        cells,
      ),
      ui.day ? h('strong', {}, ui.day.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })) : h('p', { class: 'small' }, 'Pick a day to see its posts. Blue = scheduled, green = posted, red = failed.'),
      ui.day ? list(dayRecs, 'Nothing on this day.') : null,
    ];
  }

  let renderSeq = 0;
  async function render() {
    const mine = ++renderSeq;
    let recs;
    try {
      recs = await store.posts.all();
    } catch (err) {
      r.content.replaceChildren(h('p', { class: 'small error-text' }, `Can't read saved posts: ${err.message}`));
      return;
    }
    if (mine !== renderSeq) return;
    releaseUrls();
    r.seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === ui.tab)));
    let content;
    if (ui.tab === 'calendar') content = calendar(recs);
    else if (ui.tab === 'scheduled')
      content = list(
        recs.filter((x) => ['scheduled', 'posting', 'failed', 'missed'].includes(x.status)).sort((a, b) => (a.when || 0) - (b.when || 0)),
        'Nothing scheduled. In Create, use 🗓 Schedule.',
      );
    else if (ui.tab === 'drafts') content = list(recs.filter((x) => x.status === 'draft').sort((a, b) => b.updatedAt - a.updatedAt), 'No drafts. In Create, use Save draft.');
    else content = list(recs.filter((x) => x.status === 'posted').sort((a, b) => b.postedAt - a.postedAt).slice(0, 100), 'Nothing posted with Desktop Uploader yet.');
    r.content.replaceChildren(...[content].flat().filter(Boolean));
  }

  async function renderSlots() {
    const slots = (await store.get('slots')).slice().sort();
    r.slots.replaceChildren(
      ...(slots.length
        ? slots.map((s) =>
            h(
              'span',
              { class: 'chip' },
              s,
              h('button', { type: 'button', 'aria-label': `Remove ${s}`, onclick: async () => (await store.set('slots', slots.filter((x) => x !== s)), renderSlots()) }, '×'),
            ),
          )
        : [h('span', { class: 'small' }, 'No slots. Add one below.')]),
    );
  }

  r.slotAdd.addEventListener('click', async () => {
    const v = r.slotInput.value;
    if (!/^\d{2}:\d{2}$/.test(v)) return;
    const slots = await store.get('slots');
    if (!slots.includes(v)) await store.set('slots', [...slots, v].sort());
    renderSlots();
  });
  r.slotsPanel.addEventListener('toggle', () => r.slotsPanel.open && renderSlots());

  shell.addView('planner', 'Planner', view, { onShow: render });

  // ---------------------------------------------------------------- wiring

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'IGDU_CHECK_DUE') {
      runDue();
      sendResponse({ ok: true });
    }
  });

  IGDU.planner = { syncAlarm, unschedule, nextFreeSlot, recordPublished, runDue };

  setTimeout(runDue, 3000);
  setInterval(runDue, 60e3);
})();

/*
 * Tools tab:
 *  - "Check what works": read-only live checks (login, video recording, music search, song from
 *    a reel, song download/decoding) with a copyable report for troubleshooting.
 *  - Followers check for YOUR account: who doesn't follow back, who unfollowed since last check,
 *    new followers, CSV export. Read-only: it never follows/unfollows anyone.
 *  - Text templates for captions and DMs (insert into the chat box you last clicked).
 *  - Feed cleaner switches (hide sponsored / suggested posts).
 */
(() => {
  'use strict';

  if (window.top !== window || !globalThis.IGDU?.shell) return;

  const IGDU = globalThis.IGDU;
  const { api, dom, media, store, shell } = IGDU;
  const { sleep } = dom;

  const PAGE_DELAY_MS = 1500;
  const SCAN_CAP = 10000; // per list; bigger accounts would need too many requests

  const r = {};
  const h = dom.makeH(r);
  const log = dom.makeLog();

  const view = h(
    'div',
    { class: 'view' },
    h(
      'section',
      { class: 'body' },
      h(
        'details',
        { class: 'subpanel', ref: 'dPanel', open: true },
        h('summary', {}, '🩺 Check what works'),
        h('p', { class: 'small' }, 'Tests each part on your real account without posting anything. For the music test, paste a link to a reel that shows a song name.'),
        h('input', { type: 'url', ref: 'dReel', placeholder: 'Reel link with a song (optional)', 'aria-label': 'Reel link for the music test' }),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', ref: 'dRun' }, 'Run check'), h('button', { type: 'button', class: 'btn', ref: 'dCopy', hidden: true }, '📋 Copy report')),
        h('ul', { class: 'checks', ref: 'dOut' }),
      ),
      h(
        'details',
        { class: 'subpanel', ref: 'fPanel' },
        h('summary', {}, '👥 Followers check'),
        h('p', { class: 'small' }, 'Scans your own followers and following, slowly, so Instagram doesn’t flag it. It only reads: nothing is unfollowed for you.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', ref: 'scan' }, 'Scan now'), h('span', { class: 'small', ref: 'lastScan' })),
        h('div', { ref: 'fOut' }),
      ),
      h(
        'details',
        { class: 'subpanel', ref: 'tPanel' },
        h('summary', {}, '💬 Text templates'),
        h('p', { class: 'small' }, 'Reusable replies and captions. Click into a chat box on Instagram first, then “Insert in chat”.'),
        h('div', { ref: 'tList', class: 'plist' }),
        h('button', { type: 'button', class: 'btn', ref: 'tAdd' }, '＋ New template'),
      ),
      h(
        'details',
        { class: 'subpanel', ref: 'cPanel' },
        h('summary', {}, '🧹 Clean feed'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', ref: 'hideSponsored' }), 'Hide sponsored posts (ads)'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', ref: 'hideSuggested' }), 'Hide “Suggested for you” posts'),
        h('p', { class: 'small' }, 'Works on the home feed. Instagram changes its page often, so some may slip through.'),
      ),
    ),
    h('footer', { class: 'foot' }, ...log.els),
  );

  // ---------------------------------------------------------- diagnostics

  let report = '';

  async function runChecks() {
    if (shell.isBusy()) return;
    // Created inside the click so Chrome allows audio decoding.
    const audioCtx = new AudioContext();
    r.dRun.disabled = true;
    r.dCopy.hidden = true;
    r.dOut.replaceChildren();
    const lines = [`KonteySocial ${chrome.runtime.getManifest().version} · ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || 'Chrome ?'} · ${navigator.platform}`];
    const add = (level, title, detail = '') => {
      const icon = { ok: '✅', warn: '⚠️', fail: '❌' }[level];
      r.dOut.append(h('li', { class: level }, h('strong', {}, `${icon} ${title}`), detail ? h('span', { class: 'small' }, detail) : null));
      lines.push(`${icon} ${title}${detail ? ` — ${detail}` : ''}`);
    };
    // Carousel with music, steps 1–2 for real: render 2 photo slides with the song, check the
    // sound is in them, and upload them to Instagram like a carousel would. Nothing is posted.
    const carouselMusicTest = async (song) => {
      const slides = [];
      for (let i = 0; i < 2; i++) {
        const ok = await tryStep(`Carousel slide ${i + 1}: render with the song`, async () => {
          const canvas = new OffscreenCanvas(1080, 1350);
          const g = canvas.getContext('2d');
          g.fillStyle = i ? '#583101' : '#ff7b00';
          g.fillRect(0, 0, 1080, 1350);
          const bitmap = await createImageBitmap(canvas);
          const startSec = Math.min(i * 3, Math.max(0, song.duration - 3));
          let out;
          try {
            out = await media.renderVideo({ source: { type: 'image', bitmap }, music: { buffer: song, startSec, volume: 1 }, width: 1080, height: 1350, durationSec: 3, originalVolume: 0, audioCtx });
          } finally {
            bitmap.close();
          }
          const back = await audioCtx.decodeAudioData(await out.blob.arrayBuffer()).catch(() => null);
          let db = -Infinity;
          if (back) {
            const d = back.getChannelData(0);
            let sum = 0;
            for (let k = 0; k < d.length; k += 16) sum += d[k] * d[k];
            db = 10 * Math.log10(sum / Math.ceil(d.length / 16) || 1e-12);
          }
          slides.push(out);
          const sound = back ? (db > -60 ? `sound ${db.toFixed(0)} dB` : 'SILENT') : 'sound could not be read back';
          const level = !back || db <= -60 ? 'fail' : 'ok';
          return [level, `${(out.durationMs / 1000).toFixed(1)} s, ${Math.ceil(out.blob.size / 1024)} KB, ${out.mimeType}, ${sound}`];
        });
        if (!ok) return;
      }
      for (const [i, slide] of slides.entries()) {
        const ok = await tryStep(`Carousel slide ${i + 1}: upload to Instagram (not posted)`, async () => {
          const uploadId = await api.testSidecarVideoUpload(slide);
          return ['ok', `Instagram accepted the video and cover (upload ${uploadId}). Unpublished uploads aren’t shown anywhere.`];
        });
        if (!ok) return;
      }
    };
    const tryStep = async (title, fn) => {
      try {
        const [level, detail] = await fn();
        add(level, title, detail);
        return level !== 'fail';
      } catch (err) {
        add('fail', title, `${shell.explain(err)} ${shell.errorDetails(err)}`.trim());
        return false;
      }
    };
    try {
      let me = null;
      const loggedIn = await tryStep('Logged in to Instagram', async () => {
        me = await api.currentUser();
        return ['ok', `@${me.username}`];
      });
      await tryStep('Video recording (needed for music)', async () => {
        const mime = media.pickRecorderMime();
        if (!mime) return ['fail', 'This Chrome can’t record MP4. Update Chrome.'];
        if (/opus/.test(mime)) return ['warn', `${mime}: no AAC audio on this system; Instagram may reject the sound`];
        return ['ok', mime];
      });
      if (!loggedIn) return;

      // Every feature that only reads, tested on this account. Nothing is posted, followed or deleted.
      const short = (n) => (n == null ? '?' : dom.fmtCount(n));
      let profile = null;
      await tryStep('Profiles (Insights, Download, Followers)', async () => {
        profile = await api.getUser(me.username);
        return ['ok', `@${profile.username}: ${short(profile.followers)} followers, ${short(profile.postCount)} posts`];
      });
      let firstPost = null;
      await tryStep('Your posts (Insights, Grow sync, Download)', async () => {
        const page = await api.userFeedPage(profile?.id || me.id);
        firstPost = page.items[0] || null;
        return [page.items.length ? 'ok' : 'warn', page.items.length ? `${page.items.length} posts read` : 'No posts found on this account'];
      });
      await tryStep('Your reels (Grow, Radar)', async () => {
        const page = await api.userClipsPage(profile?.id || me.id);
        return ['ok', `${page.items.length} reels read`];
      });
      if (firstPost?.code) {
        await tryStep('One post’s details (Analyze, Reshare, Download)', async () => {
          const m = await api.getMedia(firstPost.code);
          return ['ok', `${m.kind}, ${m.resources.length} file(s)`];
        });
        const firstFile = firstPost.resources?.[0]?.url || firstPost.thumb;
        if (firstFile) {
          await tryStep('Download a file from Instagram (Download, Analyze, Reshare)', async () => {
            const blob = await dom.fetchBlob(firstFile, firstPost.resources?.[0]?.kind === 'video' ? 'video' : 'image');
            return ['ok', `${Math.ceil(blob.size / 1024)} KB`];
          });
        }
      }
      await tryStep('Followers list (Tools → Followers check)', async () => {
        const page = await api.friendshipsPage(profile?.id || me.id, 'followers');
        return ['ok', `${page.users.length} read from the first page`];
      });
      await tryStep('Story highlights (Download)', async () => {
        const list = await api.highlights(profile?.id || me.id);
        return ['ok', `${list.length} highlights`];
      });
      await tryStep('Search people (@ mentions, tags)', async () => {
        const users = await api.searchUsers('instagram');
        return [users.length ? 'ok' : 'warn', `${users.length} results`];
      });
      await tryStep('Search hashtags', async () => {
        const tags = await api.searchHashtags('travel');
        return [tags.length ? 'ok' : 'warn', `${tags.length} results`];
      });
      await tryStep('Search places (location)', async () => {
        const places = await api.searchPlaces('Mumbai');
        return [places.length ? 'ok' : 'warn', `${places.length} results`];
      });

      let track = null;
      await tryStep('Music search', async () => {
        const results = await api.diagnoseMusicSearch('love');
        const good = results.find((x) => x.ok);
        const detail = results.map((x) => `${x.name}: ${x.ok ? x.message : (/^HTTP /.test(x.message) ? x.message : `HTTP ${x.status} ${x.message}`)}`).join(' | ');
        if (good) {
          track = good.tracks[0];
          return ['ok', detail];
        }
        return ['warn', `Blocked on the web (song names are found through reels instead). ${detail}`];
      });

      await tryStep('Find song by name (through reels)', async () => {
        const found = await api.findSongsByName('Kesariya Arijit Singh');
        if (!track) track = found[0];
        const best = found[0];
        return [best.match >= 0.5 ? 'ok' : 'warn', `${found.length} songs; best: “${best.title}” by ${best.artist || '?'}${best.fromUser ? ` (reel by @${best.fromUser})` : ''}`];
      });

      const link = r.dReel.value.trim();
      const code = (link.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]{5,})/) || [])[1];
      if (code) {
        await tryStep('Song from reel', async () => {
          track = await api.getReelSong(code);
          return ['ok', `“${track.title}” by ${track.artist || '?'} (id ${track.id}, cluster ${track.clusterId || 'none'})`];
        });
      } else if (!track) add('warn', 'Song from reel', 'Skipped: paste a reel link above to test it.');

      if (track) {
        let blob = null;
        await tryStep('Download the song', async () => {
          blob = await dom.fetchBlob(track.audioUrl, 'audio');
          return ['ok', `${Math.round(blob.size / 1024)} KB, ${blob.type || 'unknown type'}`];
        });
        let song = null;
        if (blob) {
          await tryStep('Decode the song', async () => {
            song = await audioCtx.decodeAudioData(await blob.arrayBuffer());
            return ['ok', `${song.duration.toFixed(1)} s, ${song.numberOfChannels} channel(s)`];
          });
        }
        if (song) await carouselMusicTest(song);
      }
      add('warn', 'Not tested here', 'The last step, publishing (that would post on your account). If posting fails, the red “Details” line in Create shows Instagram’s answer, and “📋 Copy error report” copies everything.');
    } finally {
      audioCtx.close();
      const problems = IGDU.debug?.recent() || [];
      lines.push('', problems.length ? 'Recent problems (newest last):' : 'Recent problems: none');
      for (const p of problems) lines.push(`- ${p.at} ${p.where}${p.status ? ` (HTTP ${p.status})` : ''}: ${p.message}`);
      report = lines.join('\n');
      r.dCopy.hidden = false;
      r.dRun.disabled = false;
    }
  }

  r.dRun.addEventListener('click', runChecks);
  r.dCopy.addEventListener('click', () =>
    navigator.clipboard.writeText(report).then(
      () => log.log('Report copied. Paste it in your message.'),
      () => log.log('Couldn’t copy. Select the results and copy them by hand.', 'error'),
    ),
  );

  // ------------------------------------------------------------ followers

  const slim = (u) => ({ id: u.id, username: u.username, fullName: u.fullName });
  let scanning = false;
  let lastResult = null;

  async function fetchAll(userId, kind, expected) {
    const out = new Map();
    let next = null;
    do {
      const page = await api.friendshipsPage(userId, kind, next);
      page.users.forEach((u) => out.set(u.id, slim(u)));
      log.status(`Reading ${kind}… ${out.size}${expected ? ` of ${expected}` : ''}`);
      if (expected) log.progress(Math.min(1, out.size / expected));
      next = page.next;
      if (next) await sleep(PAGE_DELAY_MS);
    } while (next && out.size < SCAN_CAP);
    log.progress(null);
    return [...out.values()];
  }

  function userList(title, users, empty) {
    return [
      h('strong', {}, `${title} (${users.length})`),
      users.length
        ? h(
            'ul',
            { class: 'ulist' },
            users.map((u) =>
              h(
                'li',
                {},
                h('a', { href: `https://www.instagram.com/${encodeURIComponent(u.username)}/`, target: '_blank', rel: 'noopener' }, `@${u.username}`),
                h('span', { class: 'small' }, u.fullName || ''),
              ),
            ),
          )
        : h('p', { class: 'small' }, empty),
    ];
  }

  function renderResult(res) {
    lastResult = res;
    const exportBtn = h('button', { type: 'button', class: 'btn', onclick: exportCsv }, '⬇ Export CSV');
    r.fOut.replaceChildren(
      ...[
        h('div', { class: 'stats' }, h('div', { class: 'stat' }, h('b', {}, String(res.followers.length)), h('span', {}, 'Followers')), h('div', { class: 'stat' }, h('b', {}, String(res.following.length)), h('span', {}, 'Following'))),
        res.truncated ? h('p', { class: 'small error-text' }, `Only the first ${SCAN_CAP} of each list were read.`) : null,
        userList('Don’t follow you back', res.notBack, 'Everyone you follow follows you back.'),
        res.prevAt ? userList(`Unfollowed you since ${dom.fmtDateTime(res.prevAt)}`, res.lost, 'Nobody.') : h('p', { class: 'small' }, 'Scan again later to see who unfollowed you.'),
        res.prevAt ? userList('New followers', res.gained, 'None.') : null,
        userList('Fans (you don’t follow back)', res.fans, 'None.'),
        exportBtn,
      ]
        .flat()
        .filter(Boolean),
    );
  }

  function diff(a, b) {
    const ids = new Set(b.map((u) => u.id));
    return a.filter((u) => !ids.has(u.id));
  }

  async function scan() {
    if (scanning || shell.isBusy()) return;
    scanning = true;
    r.scan.disabled = true;
    log.reset();
    try {
      const me = await api.currentUser();
      const profile = await api.getUser(me.username).catch(() => ({}));
      const followers = await fetchAll(me.id, 'followers', profile.followers);
      await sleep(PAGE_DELAY_MS);
      const following = await fetchAll(me.id, 'following', profile.following);
      const prev = await store.get('followerSnapshot');
      const samePerson = prev && prev.userId === me.id;
      const res = {
        followers,
        following,
        notBack: diff(following, followers),
        fans: diff(followers, following),
        lost: samePerson ? diff(prev.followers, followers) : [],
        gained: samePerson ? diff(followers, prev.followers) : [],
        prevAt: samePerson ? prev.at : null,
        truncated: followers.length >= SCAN_CAP || following.length >= SCAN_CAP,
      };
      await store.set('followerSnapshot', { userId: me.id, username: me.username, at: Date.now(), followers, following });
      renderResult(res);
      r.lastScan.textContent = `Last scan: just now (@${me.username})`;
      log.reset();
    } catch (err) {
      log.log(shell.explain(err), 'error');
    } finally {
      scanning = false;
      r.scan.disabled = false;
    }
  }

  function exportCsv() {
    if (!lastResult) return;
    const followerIds = new Set(lastResult.followers.map((u) => u.id));
    const followingIds = new Set(lastResult.following.map((u) => u.id));
    const all = new Map([...lastResult.followers, ...lastResult.following].map((u) => [u.id, u]));
    const rows = [['username', 'full_name', 'follows_you', 'you_follow', 'profile']];
    for (const u of all.values()) {
      rows.push([u.username, u.fullName, followerIds.has(u.id) ? 'yes' : 'no', followingIds.has(u.id) ? 'yes' : 'no', `https://www.instagram.com/${u.username}/`]);
    }
    dom.saveTextFile(`instagram-followers-${new Date().toISOString().slice(0, 10)}.csv`, `﻿${dom.toCsv(rows)}`);
  }

  r.scan.addEventListener('click', scan);

  async function showLastScan() {
    const prev = await store.get('followerSnapshot');
    r.lastScan.textContent = prev ? `Last scan: ${dom.fmtDateTime(prev.at)} (@${prev.username})` : 'Never scanned.';
  }

  // ------------------------------------------------------------ templates

  let lastEditable = null;
  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || el.id === 'igdu-host' || el.closest?.('#igdu-host')) return;
      if (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search)$/.test(el.type))) lastEditable = el;
    },
    true,
  );

  function insertInChat(text) {
    const el = lastEditable;
    if (!el || !el.isConnected) {
      log.log('Click into a message box on Instagram first, then press Insert again.', 'error');
      return;
    }
    el.focus();
    // execCommand keeps Instagram's editor state in sync (setting .value would not).
    const ok = document.execCommand('insertText', false, text);
    if (!ok) {
      navigator.clipboard.writeText(text).catch(() => {});
      log.log('Couldn’t type into that box; the text is copied, press Ctrl+V.', 'error');
    } else log.reset();
  }

  async function saveTemplates(list) {
    await store.set('templates', list);
  }

  async function renderTemplates() {
    const list = await store.get('templates');
    r.tList.replaceChildren(
      ...(list.length
        ? list.map((t) => {
            const name = h('input', { type: 'text', value: t.name, 'aria-label': 'Template name', maxlength: '40' });
            const text = h('textarea', { value: t.text, 'aria-label': 'Template text', maxlength: '2200' });
            const persist = async () => {
              const all = await store.get('templates');
              const i = all.findIndex((x) => x.id === t.id);
              if (i >= 0) {
                all[i] = { ...all[i], name: name.value.trim() || 'Untitled', text: text.value };
                await saveTemplates(all);
              }
            };
            name.addEventListener('change', persist);
            text.addEventListener('change', persist);
            return h(
              'div',
              { class: 'tpl' },
              name,
              text,
              h(
                'div',
                { class: 'row wrap' },
                h('button', { type: 'button', class: 'btn primary', onmousedown: (e) => e.preventDefault(), onclick: () => insertInChat(text.value) }, 'Insert in chat'),
                h('button', { type: 'button', class: 'btn', onclick: () => navigator.clipboard.writeText(text.value).then(() => log.log('Copied.')) }, 'Copy'),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn',
                    onclick: async () => {
                      await saveTemplates((await store.get('templates')).filter((x) => x.id !== t.id));
                      renderTemplates();
                    },
                  },
                  'Delete',
                ),
              ),
            );
          })
        : [h('p', { class: 'small' }, 'No templates yet.')]),
    );
  }

  r.tAdd.addEventListener('click', async () => {
    const list = await store.get('templates');
    list.push({ id: store.newId(), name: `Template ${list.length + 1}`, text: '' });
    await saveTemplates(list);
    renderTemplates();
  });
  r.tPanel.addEventListener('toggle', () => r.tPanel.open && renderTemplates());

  // ---------------------------------------------------------- feed cleaner

  for (const key of ['hideSponsored', 'hideSuggested']) {
    r[key].addEventListener('change', () => store.set(key, r[key].checked));
  }
  async function showToggles() {
    r.hideSponsored.checked = await store.get('hideSponsored');
    r.hideSuggested.checked = await store.get('hideSuggested');
  }

  shell.addView('tools', 'Tools', view, {
    onShow: () => {
      showLastScan();
      showToggles();
      if (r.tPanel.open) renderTemplates();
    },
  });

  IGDU.tools = { insertInChat };
})();

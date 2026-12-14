/*
 * Instagram web API client.
 *
 * Runs as a content script on www.instagram.com, so every request is same-origin and
 * carries the user's own session cookies, exactly like instagram.com's own uploader.
 * These endpoints are undocumented and can change without notice.
 */
(() => {
  'use strict';

  const IGDU = (globalThis.IGDU = globalThis.IGDU || {});

  // Problems the panel already showed to the user (a failed post, a refused search…).
  // Kept for "Tools → Copy report" and logged at debug level: console.warn/error would make
  // Chrome list them on the extension's Errors page as if the extension had crashed.
  const recentProblems = [];
  IGDU.debug = {
    note(where, err) {
      const message = String(err?.message || err || 'unknown').replace(/\s+/g, ' ').slice(0, 300);
      recentProblems.push({ at: new Date().toTimeString().slice(0, 8), where, status: err?.status || 0, message });
      if (recentProblems.length > 20) recentProblems.shift();
      console.debug(`[KonteySocial] ${where}:`, err);
    },
    recent: () => recentProblems.slice(),
  };

  // When KonteySocial is reloaded or updated, Chrome cuts off the copy already running in open
  // tabs: every chrome.* call then fails with "Extension context invalidated". Only reloading
  // the tab fixes it, so turn that into one clear message and tell the panel to offer a reload.
  const STALE_MESSAGE = 'KonteySocial was updated or reloaded, so this tab lost its connection. Reload this Instagram tab (F5) and try again — your photos and videos are still on your computer.';
  const goneListeners = [];
  let gone = false;
  const ext = {
    alive() {
      try {
        return Boolean(chrome.runtime?.id);
      } catch {
        return false;
      }
    },
    isGone: (err) => /extension context invalidated/i.test(String(err?.message || err || '')),
    staleError() {
      const err = new Error(STALE_MESSAGE);
      err.extensionGone = true;
      return err;
    },
    markGone() {
      if (gone) return;
      gone = true;
      for (const fn of goneListeners) {
        try {
          fn();
        } catch {
          /* ignore */
        }
      }
    },
    onGone(fn) {
      goneListeners.push(fn);
      if (gone) fn();
    },
    /** chrome.runtime.sendMessage that fails with the clear message above instead of Chrome's. */
    async send(msg) {
      if (!ext.alive()) {
        ext.markGone();
        throw ext.staleError();
      }
      try {
        return await chrome.runtime.sendMessage(msg);
      } catch (err) {
        if (ext.isGone(err) || !ext.alive()) {
          ext.markGone();
          throw ext.staleError();
        }
        throw err;
      }
    },
    STALE_MESSAGE,
  };
  IGDU.ext = ext;
  // Safety net: any chrome.* call that still fails this way anywhere shows the reload bar
  // instead of an uncaught error (which Chrome would list on the extension's Errors page).
  window.addEventListener('unhandledrejection', (e) => {
    if (ext.isGone(e.reason)) {
      e.preventDefault();
      ext.markGone();
    }
  });
  window.addEventListener('error', (e) => {
    if (ext.isGone(e.error || e.message)) {
      e.preventDefault();
      ext.markGone();
    }
  });
  // Notice it even when nothing is clicked: content scripts keep running after the cut-off.
  const aliveTimer = setInterval(() => {
    if (!ext.alive()) {
      clearInterval(aliveTimer);
      ext.markGone();
    }
  }, 3000);

  const IG_WEB_APP_ID = '936619743392459';
  // Same value instagram.com's own web app sends (BDHeaderConfig.ASBD_ID, checked 2026-12-12).
  const ASBD_ID = '359341';
  const TRANSCODE_MAX_ATTEMPTS = 30;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  class IgError extends Error {
    constructor(message, { status = 0, body = null } = {}) {
      super(message);
      this.name = 'IgError';
      this.status = status;
      this.body = body;
    }

    get isTranscodePending() {
      return this.status === 202 || /transcod/i.test(this.message);
    }

    get isAuth() {
      return (
        this.status === 401 ||
        this.body?.message === 'login_required' ||
        this.body?.require_login === true
      );
    }

    get isRateLimited() {
      return this.status === 429 || /wait a few minutes|feedback_required|spam/i.test(this.message);
    }
  }

  function getCookie(name) {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : '';
  }

  // The page's build number, which Instagram's web client sends as X-Instagram-AJAX.
  let rolloutHash;
  function getRolloutHash() {
    if (rolloutHash !== undefined) return rolloutHash;
    try {
      const m = document.documentElement.innerHTML.match(/"rollout_hash":"([0-9a-z]+)"/i);
      rolloutHash = m ? m[1] : '';
    } catch {
      rolloutHash = '';
    }
    return rolloutHash;
  }

  function baseHeaders() {
    const headers = {
      'X-CSRFToken': getCookie('csrftoken'),
      'X-IG-App-ID': IG_WEB_APP_ID,
      'X-ASBD-ID': ASBD_ID,
      'X-Requested-With': 'XMLHttpRequest',
    };
    const ajax = getRolloutHash();
    if (ajax) headers['X-Instagram-AJAX'] = ajax;
    // Also sent by instagram.com's own client when the cookies are readable.
    const mid = getCookie('mid');
    if (mid) headers['X-Mid'] = mid;
    const deviceId = getCookie('ig_did');
    if (deviceId) headers['X-Web-Device-Id'] = deviceId;
    try {
      const claim = sessionStorage.getItem('www-claim-v2');
      if (claim) headers['X-IG-WWW-Claim'] = claim;
    } catch {
      /* sessionStorage unavailable */
    }
    return headers;
  }

  function toFormValues(obj) {
    const out = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value === undefined || value === null) continue;
      out[key] = typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
    return out;
  }

  async function request(path, { method = 'GET', query, form, json, body, headers = {} } = {}) {
    let url = /^https:\/\//.test(path) ? path : location.origin + path;
    if (query) url += (url.includes('?') ? '&' : '?') + new URLSearchParams(toFormValues(query));

    const finalHeaders = { ...baseHeaders(), ...headers };
    let payload = body;
    if (form) {
      finalHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
      payload = new URLSearchParams(toFormValues(form)).toString();
    } else if (json) {
      finalHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(json);
    }

    let res;
    try {
      res = await fetch(url, { method, headers: finalHeaders, body: payload, credentials: 'include' });
    } catch (err) {
      throw new IgError(`Network error calling ${new URL(url).pathname}: ${err.message}`);
    }

    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { message: htmlErrorMessage(text, res.status), html: true };
    }

    if (!res.ok || res.status === 202 || data.status === 'fail') {
      const message = data.message || data.error_title || data.feedback_message || `HTTP ${res.status}`;
      throw new IgError(message, { status: res.status, body: data });
    }
    return data;
  }

  /** A short message for an HTML page (e.g. Instagram's "Page Not Found"), never its scripts. */
  function htmlErrorMessage(html, status) {
    const unescape = (t) => t.replace(/&bull;/g, '•').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;/g, "'");
    const title = (String(html).match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1];
    const text = title
      ? unescape(title)
      : String(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
    const short = text.replace(/\s+/g, ' ').trim().slice(0, 120);
    return short ? `HTTP ${status} (${short})` : `HTTP ${status}`;
  }

  let lastUploadId = 0;
  function newUploadId() {
    lastUploadId = Math.max(Date.now(), lastUploadId + 1);
    return String(lastUploadId);
  }

  // ---------------------------------------------------------------- uploads

  function ruploadPhoto(blob, { uploadId, width, height, mediaType = 1, isSidecar = false }) {
    const name = `fb_uploader_${uploadId}`;
    const params = {
      media_type: mediaType,
      upload_id: uploadId,
      upload_media_height: height,
      upload_media_width: width,
    };
    if (isSidecar) params.is_sidecar = '1';
    return request(`/rupload_igphoto/${name}`, {
      method: 'POST',
      body: blob,
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Entity-Name': name,
        'X-Entity-Length': String(blob.size),
        'X-Entity-Type': 'image/jpeg',
        'X-Instagram-Rupload-Params': JSON.stringify(params),
        Offset: '0',
      },
    });
  }

  function ruploadVideo(blob, { uploadId, width, height, durationMs, target }) {
    const name = `fb_uploader_${uploadId}`;
    const type = (blob.type || 'video/mp4').split(';')[0];
    const params = {
      'client-passthrough': '1',
      is_igtv_video: false,
      is_sidecar: target === 'sidecar' ? '1' : '0',
      is_unified_video: '1',
      media_type: 2,
      for_album: target === 'story',
      video_format: '',
      upload_id: uploadId,
      upload_media_duration_ms: Math.round(durationMs),
      upload_media_height: height,
      upload_media_width: width,
      video_transform: null,
    };
    if (target === 'clips') params.is_clips_video = '1';
    return request(`/rupload_igvideo/${name}`, {
      method: 'POST',
      body: blob,
      headers: {
        'Content-Type': type,
        'X-Entity-Name': name,
        'X-Entity-Length': String(blob.size),
        'X-Entity-Type': type,
        'X-Instagram-Rupload-Params': JSON.stringify(params),
        Offset: '0',
      },
    });
  }

  async function uploadVideoWithCover(item, target) {
    const uploadId = newUploadId();
    await ruploadVideo(item.blob, { ...item, uploadId, target });
    const coverOpts = {
      uploadId,
      width: item.width,
      height: item.height,
      isSidecar: target === 'sidecar',
    };
    try {
      await ruploadPhoto(item.cover, { ...coverOpts, mediaType: 2 });
    } catch (err) {
      if (err.isAuth || err.isRateLimited) throw err;
      await ruploadPhoto(item.cover, { ...coverOpts, mediaType: 1 });
    }
    return uploadId;
  }

  async function uploadImage(item, { isSidecar = false } = {}) {
    const uploadId = newUploadId();
    await ruploadPhoto(item.blob, { uploadId, width: item.width, height: item.height, isSidecar });
    return uploadId;
  }

  async function withTranscodeRetry(fn, log) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn();
      } catch (err) {
        if (!(err instanceof IgError) || !err.isTranscodePending || attempt >= TRANSCODE_MAX_ATTEMPTS) throw err;
        log?.(`Instagram is still processing the video (check ${attempt})…`);
        await sleep(Math.min(2000 + attempt * 1000, 10000));
      }
    }
  }

  /** A 400 that isn't login, rate limit or "still processing": the payload itself was refused. */
  function isPayloadRefusal(err) {
    return err instanceof IgError && err.status === 400 && !err.isTranscodePending && !err.isAuth && !err.isRateLimited;
  }

  /**
   * Publishes with the song tag; if Instagram refuses the tag, retries once without it.
   * mixed: the song is already in the video, so the post still has sound without the tag.
   * Without mixed (photo/carousel "song name only"), there would be no song at all, so it stops and says why.
   */
  async function withMusicTagFallback(send, fields, musicKeys, { mixed, log }) {
    const hasTag = musicKeys.some((k) => k in fields);
    try {
      return await send(fields);
    } catch (err) {
      if (!hasTag || !isPayloadRefusal(err)) throw err;
      if (!mixed) {
        throw new IgError(
          `Instagram refused the song on this post (${err.message}). Turn the photo into a video, or for a carousel choose “Mix the song into every slide”, so the song is part of the video.`,
          { status: err.status, body: err.body },
        );
      }
      log?.(`Instagram refused the song name tag (${err.message}). Posting again without the tag — the song still plays because it is mixed into the video.`);
      const plain = { ...fields };
      for (const k of musicKeys) delete plain[k];
      return send(plain);
    }
  }

  // ------------------------------------------------------------------ music
  // Field names follow what Instagram's mobile app sends; web support is unverified.

  // Payload shapes are checked against instagrapi (a working open-source client).

  /** Reel music params (product story_camera_clips_v2). */
  function musicParams(music, { product = 'story_camera_clips_v2', alacorn = 'null' } = {}) {
    const { track, startMs, overlapMs } = music;
    const params = {
      audio_asset_id: track.id,
      audio_cluster_id: track.clusterId,
      audio_asset_start_time_in_ms: Math.round(startMs),
      derived_content_start_time_in_ms: 0,
      overlap_duration_in_ms: Math.round(overlapMs),
      product,
      song_name: track.title,
      artist_name: track.artist,
      alacorn_session_id: alacorn,
    };
    if (track.canonicalId) params.music_canonical_id = track.canonicalId;
    return params;
  }

  /**
   * The song is already mixed into the rendered video, so the video's own
   * track must stay at full volume, otherwise Instagram can mute the reel.
   */
  function clipsAudioMetadata(music) {
    const { track } = music;
    const song = {
      volume_level: 1.0,
      is_saved: '0',
      artist_name: track.artist,
      audio_asset_id: track.id,
      audio_cluster_id: track.clusterId,
      track_name: track.title,
      is_picked_precapture: '1',
    };
    if (track.canonicalId) song.music_canonical_id = track.canonicalId;
    return { original: { volume_level: 1.0 }, song };
  }

  function musicFields(music) {
    if (!music) return {};
    return {
      music_params: musicParams(music),
      clips_audio_metadata: clipsAudioMetadata(music),
      audio_muted: false,
    };
  }

  /** Feed photo / carousel music ("music_in_feed"). */
  async function feedMusicParams(music) {
    const browseId = crypto.randomUUID();
    let alacorn = 'null';
    try {
      const data = await request('/api/v1/music/music_in_feed_audio_browser/', {
        method: 'POST',
        form: { product: 'music_in_feed', browse_session_id: browseId },
      });
      if (data.alacorn_session_id) alacorn = String(data.alacorn_session_id);
    } catch (err) {
      if (err.isAuth) throw err;
      /* optional: Instagram accepts 'null' too */
    }
    return {
      ...musicParams(music, { product: 'music_in_feed', alacorn }),
      browse_session_id: browseId,
      audio_apply_source: 0,
    };
  }

  /** Story music: the song is burned in, plus the music-overlay metadata. */
  function storyMusicFields(music) {
    if (!music) return {};
    const { track, startMs, overlapMs, originalVolume = 0 } = music;
    const start = Math.round(startMs);
    const overlap = Math.round(overlapMs);
    return {
      music_burnin_params: { asset_fbid: track.id, offset_ms: start },
      audio_muted: false,
      has_original_sound: originalVolume > 0 ? '1' : '0',
      music_params: {
        audio_asset_id: track.id,
        audio_cluster_id: track.clusterId,
        audio_asset_start_time_in_ms: start,
        overlap_duration_in_ms: overlap,
        product: 'story_camera_music_overlay_post_capture',
        song_name: track.title,
        artist_name: track.artist,
        alacorn_session_id: 'null',
        ...(track.canonicalId ? { music_canonical_id: track.canonicalId } : {}),
      },
      edits: {
        audio_state_edits: {
          has_music_sticker: true,
          is_music_burned_into_video: true,
          is_video_muted: false,
          did_user_mute_audio: false,
          force_play_video_audio: true,
        },
        media_audio_overlay_info: {
          audio_mix_burned_in: true,
          video_volume: originalVolume,
          media_audio_overlays: [
            {
              audio_asset_id: track.id,
              audio_overlay_uuid: crypto.randomUUID(),
              audio_volume: 1,
              seek_time_ms: start,
              start_at_time_ms: 0,
              audio_duration_ms: overlap,
              media_audio_overlay_type: 'audio_track',
            },
          ],
        },
      },
    };
  }

  /** First <BaseURL> in a DASH manifest (the plain audio file). */
  function dashBaseUrl(manifest) {
    if (typeof manifest !== 'string') return '';
    const m = manifest.match(/<BaseURL>(.+?)<\/BaseURL>/);
    if (!m) return '';
    return m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  }

  function normalizeTrack(t) {
    if (!t || typeof t !== 'object') return null;
    const id = t.audio_asset_id || t.id;
    const audioUrl =
      t.progressive_download_url ||
      t.fast_start_progressive_download_url ||
      t.uri ||
      t.reactive_audio_download_url ||
      dashBaseUrl(t.dash_manifest);
    if (!id || !audioUrl || !/^https:\/\//.test(audioUrl)) return null;
    return {
      id: String(id),
      clusterId: String(t.audio_cluster_id || ''),
      canonicalId: t.music_canonical_id ? String(t.music_canonical_id) : '',
      title: t.title || t.song_name || 'Untitled',
      artist: t.display_artist || t.artist_name || '',
      coverUrl: t.cover_artwork_thumbnail_uri || t.cover_artwork_uri || '',
      audioUrl,
      durationMs: Number(t.duration_in_ms) || 0,
      highlightsMs: Array.isArray(t.highlight_start_times_in_ms) ? t.highlight_start_times_in_ms : [],
      explicit: Boolean(t.is_explicit),
    };
  }

  /**
   * An "original sound" (audio someone recorded or uploaded, not in Instagram's music library).
   * It can't be tagged as Instagram music, but its audio file can be mixed into the video,
   * so it is treated like your own audio file.
   */
  function normalizeOriginalSound(o, by = '') {
    if (!o || typeof o !== 'object') return null;
    const audioUrl = o.progressive_download_url || o.fast_start_progressive_download_url || dashBaseUrl(o.dash_manifest);
    if (!audioUrl || !/^https:\/\//.test(audioUrl)) return null;
    const user = o.ig_artist?.username || by;
    return {
      id: `orig-${o.audio_asset_id || o.original_media_id || audioUrl.split('?')[0]}`,
      own: true,
      original: true,
      clusterId: '',
      canonicalId: '',
      title: o.original_audio_title && !/^original audio$/i.test(o.original_audio_title) ? o.original_audio_title : 'Original audio',
      artist: user ? `@${user}` : 'Original sound',
      coverUrl: o.ig_artist?.profile_pic_url || '',
      audioUrl,
      durationMs: Number(o.duration_in_ms) || 0,
      highlightsMs: [],
      explicit: false,
    };
  }

  function extractTracks(data) {
    const items = data.items || data.audio_assets || data.tracks || data.results || [];
    const seen = new Set();
    const tracks = [];
    for (const item of items) {
      const raw =
        item.track ||
        item.music_info?.music_asset_info ||
        item.metadata?.music_info?.music_asset_info ||
        item.metadata?.track ||
        item;
      const track = normalizeTrack(raw);
      if (track && !seen.has(track.id)) {
        seen.add(track.id);
        tracks.push(track);
      }
    }
    return tracks;
  }

  function musicSearchAttempts(query) {
    const sessionId = crypto.randomUUID();
    return [
      ['/api/v1/music/audio_global_search/', { query, browse_session_id: sessionId }],
      [
        '/api/v1/music/search_v2/',
        {
          from_typeahead: 'false',
          search_session_id: sessionId,
          product: 'story_camera_clips_v2',
          q: query,
          browse_session_id: sessionId,
        },
        'POST',
      ],
      [
        '/api/v1/music/search/',
        { q: query, search_session_id: sessionId, browse_session_id: sessionId, product: 'story_camera_clips_v2' },
      ],
    ];
  }

  function musicRequest(path, params, method = 'GET') {
    return method === 'POST' ? request(path, { method, form: params }) : request(path, { query: params });
  }

  /** Tries every music-search endpoint and reports each one (for the Tools → Check page). */
  async function diagnoseMusicSearch(query) {
    const out = [];
    for (const [path, params, method] of musicSearchAttempts(query)) {
      const name = path.replace(/^https:\/\/([^/]+)/, '$1 ');
      try {
        const data = await musicRequest(path, params, method);
        const tracks = extractTracks(data);
        out.push({ name, ok: tracks.length > 0, status: 200, message: `${tracks.length} songs`, keys: Object.keys(data).slice(0, 8), tracks });
      } catch (err) {
        out.push({ name, ok: false, status: err.status || 0, message: err.message });
      }
    }
    return out;
  }

  /**
   * Song search. Tries Instagram's music search first; if the website blocks it (common),
   * it finds reels that match the name and takes their songs. `skipMusicSearch` jumps
   * straight to the reel way when we already know the music search is blocked.
   */
  async function searchMusic(query, { skipMusicSearch = false, onStep } = {}) {
    if (!skipMusicSearch) {
      try {
        const tracks = await musicSearchOnly(query);
        if (tracks.length) return tracks;
      } catch (err) {
        if (!err.searchUnavailable) throw err;
        try {
          const found = await findSongsByName(query, { onStep });
          found.musicSearchBlocked = true;
          return found;
        } catch (err2) {
          if (err2.isAuth) throw err2;
          err2.searchUnavailable = true;
          err2.musicSearchBlocked = true;
          throw err2;
        }
      }
    }
    return findSongsByName(query, { onStep });
  }

  async function musicSearchOnly(query) {
    const attempts = musicSearchAttempts(query);
    const errors = [];
    const statuses = [];
    let anySucceeded = false;
    for (const [path, params, method] of attempts) {
      try {
        const data = await musicRequest(path, params, method);
        anySucceeded = true;
        const tracks = extractTracks(data);
        if (tracks.length) return tracks;
      } catch (err) {
        if (err.isAuth) throw err;
        statuses.push(err.status || 0);
        errors.push(`${path.replace(/^https:\/\/[^/]+/, '')} → ${err.message}`);
      }
    }
    if (anySucceeded) return [];
    const same = statuses.length && statuses.every((x) => x === statuses[0]) ? statuses[0] : 0;
    const err = new IgError(`Instagram's website has no song search for this account. (${errors.join('; ')})`, { status: same });
    err.searchUnavailable = true;
    throw err;
  }

  // ------------------------------------------------- songs by name (via reels)

  /**
   * Walks any Instagram response and collects songs from the reels inside it.
   * A reel keeps its song in clips_metadata.music_info.music_asset_info; we also note
   * the reel's code so we can ask for its full info when the search result is trimmed.
   */
  function collectSongsFromAnything(data, out = { tracks: [], codes: [] }) {
    const seenObj = new Set();
    let budget = 20000;
    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 14 || budget-- <= 0 || seenObj.has(node)) return;
      seenObj.add(node);
      if (Array.isArray(node)) {
        for (const x of node) walk(x, depth + 1);
        return;
      }
      if (node.code && (node.clips_metadata || node.product_type === 'clips' || node.media_type === 2)) {
        const cm = node.clips_metadata || {};
        const info = cm.music_info?.music_asset_info || node.music_metadata?.music_info?.music_asset_info;
        const track = normalizeTrack(info);
        const by = node.user?.username || node.owner?.username || '';
        const orig = track ? null : normalizeOriginalSound(cm.original_sound_info, by);
        if (track || orig) out.tracks.push({ ...(track || orig), fromReel: node.code, fromUser: by });
        else if (!cm.original_sound_info && cm.audio_type !== 'original_sounds') out.codes.push(String(node.code));
      } else if (node.music_asset_info) {
        const track = normalizeTrack(node.music_asset_info);
        if (track) out.tracks.push(track);
      } else if (node.audio_asset_id && (node.progressive_download_url || node.fast_start_progressive_download_url)) {
        const track = normalizeTrack(node);
        if (track) out.tracks.push(track);
      }
      for (const key of Object.keys(node)) {
        const v = node[key];
        if (v && typeof v === 'object') walk(v, depth + 1);
      }
    };
    walk(data, 0);
    return out;
  }

  function songWords(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .split(' ')
      .filter((w) => w.length > 1);
  }

  /** How well a song matches what the user typed: share of typed words found in title + artist. */
  function songScore(track, query) {
    const q = songWords(query);
    if (!q.length) return 0;
    const hay = new Set(songWords(`${track.title} ${track.artist}`));
    return q.filter((w) => hay.has(w)).length / q.length;
  }

  /** Places on Instagram's website where reels for a typed name can show up. */
  function reelSearchAttempts(query) {
    const sessionId = crypto.randomUUID();
    const tag = songWords(query).join('');
    const list = [
      ['/api/v1/fbsearch/web/top_serp/', { enable_metadata: 'true', query, search_session_id: sessionId }],
      ['/api/v1/fbsearch/reels_serp/', { query, search_session_id: sessionId }],
    ];
    if (tag && tag.length <= 60) {
      list.push(['/api/v1/tags/web_info/', { tag_name: tag }]);
      list.push([`/api/v1/tags/${encodeURIComponent(tag)}/sections/`, { tab: 'clips', surface: 'grid', include_persistent: '0' }, 'POST']);
    }
    return list;
  }

  /**
   * "Type a song name, get the song": when the music search is blocked, look for reels that
   * match the name and take the song they use. Returns tracks, best match first.
   */
  async function findSongsByName(query, { onStep } = {}) {
    const found = { tracks: [], codes: [] };
    const problems = [];
    for (const [path, params, method] of reelSearchAttempts(query)) {
      onStep?.(path);
      try {
        const data = method === 'POST' ? await request(path, { method, form: params }) : await request(path, { query: params });
        collectSongsFromAnything(data, found);
      } catch (err) {
        if (err.isAuth) throw err;
        problems.push(`${path} → ${err.message}`);
        IGDU.debug?.note('song by name', err);
      }
      if (uniqueTracks(found.tracks).filter((t) => songScore(t, query) >= 0.5).length >= 3) break;
    }
    // Search results often leave out the song file: open a few reels to read their song.
    if (uniqueTracks(found.tracks).length < 3) {
      for (const code of [...new Set(found.codes)].slice(0, 6)) {
        try {
          const t = await getReelSong(code);
          found.tracks.push({ ...t, fromReel: code });
        } catch {
          /* original sound or private: skip */
        }
      }
    }
    const tracks = uniqueTracks(found.tracks)
      .map((t) => ({ t, s: songScore(t, query) }))
      .filter(({ t, s }) => !t.original || s >= 0.5)
      .sort((a, b) => b.s - a.s || Number(Boolean(a.t.original)) - Number(Boolean(b.t.original)))
      .map(({ t, s }) => ({ ...t, match: s }));
    if (!tracks.length) {
      // Logged out, Instagram answers every search with "Page Not Found"; say the real reason.
      if (!getCookie('ds_user_id') && !getCookie('sessionid')) {
        throw new IgError('You are logged out of Instagram. Log in in this tab, then search again.', { status: 401 });
      }
      const why = problems.length ? ` (${problems.join('; ')})` : '';
      throw new IgError(`Couldn't find a reel that uses "${query}". Try the song name with the artist, or paste a reel link that uses it.${why}`, { status: 0 });
    }
    return tracks.slice(0, 20);
  }

  function uniqueTracks(list) {
    const seen = new Set();
    return list.filter((t) => t && !seen.has(t.id) && seen.add(t.id));
  }

  // ------------------------------------------------------------ people

  function normalizeUser(u) {
    if (!u) return null;
    const id = u.pk || u.pk_id || u.id;
    if (!id || !u.username) return null;
    return {
      id: String(id),
      username: u.username,
      fullName: u.full_name || '',
      pic: u.profile_pic_url || '',
      verified: Boolean(u.is_verified),
      isPrivate: Boolean(u.is_private),
    };
  }

  async function searchUsers(query) {
    const q = String(query).replace(/^@/, '').trim();
    if (!q) return [];
    let lastErr = null;
    for (const path of ['/api/v1/web/search/topsearch/', '/web/search/topsearch/']) {
      try {
        const data = await request(path, { query: { context: 'blended', query: q, include_reel: 'false' } });
        return (data.users || [])
          .map((x) => normalizeUser(x.user || x))
          .filter(Boolean)
          .slice(0, 8);
      } catch (err) {
        if (err.isAuth) throw err;
        lastErr = err;
      }
    }
    throw lastErr;
  }

  async function getUser(username) {
    const name = String(username).replace(/^@/, '').trim();
    const data = await request('/api/v1/users/web_profile_info/', { query: { username: name } });
    const u = data.data?.user;
    if (!u) throw new IgError(`Couldn't find @${name}.`, { status: 404 });
    return {
      ...normalizeUser(u),
      postCount: u.edge_owner_to_timeline_media?.count ?? null,
      followers: u.edge_followed_by?.count ?? null,
      following: u.edge_follow?.count ?? null,
      followedByViewer: Boolean(u.followed_by_viewer),
    };
  }

  async function topsearch(context, q) {
    let lastErr = null;
    for (const path of ['/api/v1/web/search/topsearch/', '/web/search/topsearch/']) {
      try {
        return await request(path, { query: { context, query: q, include_reel: 'false' } });
      } catch (err) {
        if (err.isAuth) throw err;
        lastErr = err;
      }
    }
    throw lastErr;
  }

  /** Hashtag search with post counts: [{name, count}]. */
  async function searchHashtags(query) {
    const q = String(query).replace(/^#/, '').trim();
    if (!q) return [];
    const norm = (t) => (t?.name ? { name: t.name, count: Number(t.media_count) || 0 } : null);
    try {
      const data = await topsearch('hashtag', q);
      const tags = (data.hashtags || []).map((x) => norm(x.hashtag || x)).filter(Boolean);
      if (tags.length) return tags.slice(0, 12);
    } catch (err) {
      if (err.isAuth) throw err;
    }
    const data = await request('/api/v1/tags/search/', { query: { q } });
    return (data.results || []).map(norm).filter(Boolean).slice(0, 12);
  }

  function normalizePlace(l) {
    if (!l) return null;
    const id = l.pk || l.facebook_places_id || l.external_id || l.id;
    if (!id || !l.name) return null;
    return {
      id: String(id),
      name: l.name,
      address: l.address || l.city || '',
      lat: Number(l.lat) || 0,
      lng: Number(l.lng) || 0,
      externalId: String(l.facebook_places_id || l.external_id || id),
      externalSource: l.external_source || 'facebook_places',
    };
  }

  /** Place search for post locations. */
  async function searchPlaces(query) {
    const q = String(query).trim();
    if (!q) return [];
    try {
      const data = await topsearch('place', q);
      const places = (data.places || []).map((x) => normalizePlace(x.place?.location || x.location)).filter(Boolean);
      if (places.length) return places.slice(0, 8);
    } catch (err) {
      if (err.isAuth) throw err;
    }
    const data = await request('/api/v1/location_search/', { query: { search_query: q, latitude: 0, longitude: 0 } });
    return (data.venues || []).map(normalizePlace).filter(Boolean).slice(0, 8);
  }

  /** The logged-in account. */
  async function currentUser() {
    try {
      const data = await request('/api/v1/accounts/current_user/', { query: { edit: 'true' } });
      const u = normalizeUser(data.user);
      if (u) return u;
    } catch (err) {
      if (err.isAuth) throw err;
    }
    const id = getCookie('ds_user_id');
    if (!id) throw new IgError('You are not logged in to Instagram.', { status: 401 });
    const data = await request(`/api/v1/users/${id}/info/`);
    const u = normalizeUser(data.user);
    if (!u) throw new IgError("Couldn't read your account.");
    return u;
  }

  /** One page of followers or following: {users, next}. */
  async function friendshipsPage(userId, kind, maxId) {
    if (kind !== 'followers' && kind !== 'following') throw new Error(`bad kind ${kind}`);
    const data = await request(`/api/v1/friendships/${userId}/${kind}/`, {
      query: { count: 50, max_id: maxId || undefined },
    });
    return {
      users: (data.users || []).map(normalizeUser).filter(Boolean),
      next: data.next_max_id || null,
    };
  }

  // ------------------------------------------------------------- media

  const SHORTCODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  /** Post code (from /p/CODE/) → numeric media id. Private-post codes carry a 28-char suffix. */
  function shortcodeToId(code) {
    const core = code.length > 28 ? code.slice(0, code.length - 28) : code;
    let id = 0n;
    for (const ch of core) {
      const i = SHORTCODE_ALPHABET.indexOf(ch);
      if (i < 0) throw new IgError(`"${code}" is not a valid post code.`);
      id = id * 64n + BigInt(i);
    }
    return id.toString();
  }

  const bySize = (a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0);
  const bestImage = (m) => (m?.image_versions2?.candidates || []).slice().sort(bySize)[0] || null;
  const bestVideo = (m) => (m?.video_versions || []).slice().sort(bySize)[0] || null;

  function resourceOf(m) {
    const v = bestVideo(m);
    if (v) return { kind: 'video', url: v.url, width: v.width, height: v.height };
    const i = bestImage(m);
    return i ? { kind: 'image', url: i.url, width: i.width, height: i.height } : null;
  }

  function normalizeMedia(m) {
    if (!m || typeof m !== 'object') return null;
    const children = m.carousel_media?.length ? m.carousel_media : [m];
    const thumb = bestImage(m) || bestImage(children[0]);
    const user = m.user || m.owner || {};
    let kind = 'photo';
    if (m.media_type === 8) kind = 'carousel';
    else if (m.product_type === 'clips') kind = 'reel';
    else if (m.media_type === 2) kind = 'video';
    return {
      id: String(m.pk || String(m.id || '').split('_')[0]),
      code: m.code || '',
      owner: { id: String(user.pk || user.id || ''), username: user.username || '' },
      kind,
      productType: m.product_type || '',
      caption: m.caption?.text || '',
      takenAt: m.taken_at ? new Date(m.taken_at * 1000) : null,
      thumb: thumb?.url || '',
      canReshare: m.can_reshare !== false && m.can_viewer_reshare !== false,
      pinned: Boolean(m.timeline_pinned_user_ids?.length || m.clips_tab_pinned_user_ids?.length),
      likes: m.like_count ?? null,
      comments: m.comment_count ?? null,
      plays: m.play_count ?? m.ig_play_count ?? m.view_count ?? null,
      durationSec: Number.isFinite(m.video_duration) ? m.video_duration : null,
      hasSong: Boolean(m.clips_metadata?.music_info?.music_asset_info || m.music_metadata?.music_info),
      resources: children.map(resourceOf).filter(Boolean),
    };
  }

  async function getMedia(code) {
    const data = await request(`/api/v1/media/${shortcodeToId(code)}/info/`);
    const media = normalizeMedia(data.items?.[0]);
    if (!media) throw new IgError("Couldn't load that post. It may be private or deleted.", { status: 404 });
    return media;
  }

  /**
   * The Instagram song used by a reel, like the app's "Use audio" button.
   * Reels with an "original sound" have no licensed song to attach.
   */
  async function getReelSong(code) {
    const data = await request(`/api/v1/media/${shortcodeToId(code)}/info/`);
    const m = data.items?.[0];
    if (!m) throw new IgError("Couldn't load that reel. It may be private or deleted.", { status: 404 });
    const cm = m.clips_metadata || {};
    const info = cm.music_info?.music_asset_info || m.music_metadata?.music_info?.music_asset_info;
    const track = normalizeTrack(info);
    if (track) return track;
    if (cm.original_sound_info || cm.audio_type === 'original_sounds') {
      const orig = normalizeOriginalSound(cm.original_sound_info, m.user?.username);
      if (orig) return orig;
      const by = cm.original_sound_info?.ig_artist?.username;
      throw new IgError(`This reel uses an original sound${by ? ` by @${by}` : ''} and Instagram didn't give its audio file. Try another reel with the song, or “My own audio”.`);
    }
    throw new IgError("That post has no sound to take. Paste a reel that plays the song.");
  }

  /**
   * The song on an audio page (instagram.com/reels/audio/<id>/). Reads the page's music info;
   * if Instagram gives no playable file there, it takes the song from the first reel on the page.
   */
  async function getAudioPageSong(audioId) {
    let data;
    try {
      data = await request('/api/v1/clips/music/', {
        method: 'POST',
        form: { audio_cluster_id: audioId, original_sound_audio_asset_id: audioId },
      });
    } catch (err) {
      if (err.isAuth || err.isRateLimited) throw err;
      throw new IgError(`Instagram didn't open that song page from the web (${err.message}). Open any reel that uses the song and paste that reel's link instead.`, { status: err.status, body: err.body });
    }
    const meta = data.metadata || {};
    const track = normalizeTrack(meta.music_info?.music_asset_info);
    if (track) return track;
    if (meta.original_sound_info) {
      const orig = normalizeOriginalSound(meta.original_sound_info);
      if (orig) return orig;
    }
    const reels = (data.items || []).map((x) => x.media || x).filter((m) => m && m.code);
    for (const m of reels.slice(0, 3)) {
      try {
        return await getReelSong(m.code);
      } catch {
        /* try the next reel */
      }
    }
    throw new IgError("Couldn't get a playable song from that page. Open a reel that uses the song and paste that reel's link instead.");
  }

  async function userFeedPage(userId, maxId) {
    const data = await request(`/api/v1/feed/user/${userId}/`, { query: { count: 12, max_id: maxId || undefined } });
    return {
      items: (data.items || []).map(normalizeMedia).filter(Boolean),
      next: data.more_available ? data.next_max_id || null : null,
    };
  }

  async function userClipsPage(userId, maxId) {
    const data = await request('/api/v1/clips/user/', {
      method: 'POST',
      form: { target_user_id: userId, page_size: 12, include_feed_video: 'true', max_id: maxId || undefined },
    });
    return {
      items: (data.items || []).map((x) => normalizeMedia(x.media || x)).filter(Boolean),
      next: data.paging_info?.more_available ? data.paging_info.max_id || null : null,
    };
  }

  /** Highlight albums of a user: [{id, title, cover, count}]. */
  async function highlights(userId) {
    const data = await request(`/api/v1/highlights/${userId}/highlights_tray/`);
    return (data.tray || []).map((t) => ({
      id: String(t.id),
      title: t.title || 'Highlight',
      cover: t.cover_media?.cropped_image_version?.url || '',
      count: t.media_count ?? null,
    }));
  }

  /** Items of reels (highlight ids look like "highlight:123"). Returns {reelId: [media]}. */
  async function reelsMedia(reelIds) {
    const qs = reelIds.map((id) => `reel_ids=${encodeURIComponent(id)}`).join('&');
    let data;
    try {
      data = await request(`/api/v1/feed/reels_media/?${qs}`);
    } catch (err) {
      if (err.isAuth || err.isRateLimited) throw err;
      // The app's form: POST user_ids as a JSON list.
      data = await request('/api/v1/feed/reels_media/', {
        method: 'POST',
        form: { user_ids: JSON.stringify(reelIds.map(String)), source: 'profile' },
      });
    }
    const out = {};
    const reels = data.reels || {};
    const list = Object.keys(reels).length ? Object.values(reels) : data.reels_media || [];
    for (const r of list) out[String(r.id)] = (r.items || []).map(normalizeMedia).filter(Boolean);
    return out;
  }

  /**
   * One story (instagram.com/stories/<username>/<id>/), with who it mentions, so we can
   * follow Instagram's rule: you can add a story to your story if it mentions you (or it's yours).
   */
  async function getStory(username, storyId) {
    const id = String(storyId);
    let raw = null;
    try {
      const data = await request(`/api/v1/media/${id}/info/`);
      raw = data.items?.[0] || null;
    } catch (err) {
      if (err.isAuth || err.isRateLimited) throw err;
    }
    if (!raw) {
      const user = await getUser(username);
      const data = await request(`/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(user.id)}`);
      const reel = Object.values(data.reels || {})[0] || (data.reels_media || [])[0];
      raw = (reel?.items || []).find((x) => String(x.pk || String(x.id || '').split('_')[0]) === id) || null;
    }
    const story = normalizeMedia(raw);
    if (!story) throw new IgError("Couldn't load that story. Stories disappear after 24 hours, and private accounts' stories need you to follow them.", { status: 404 });
    if (!story.owner.username) story.owner.username = String(username).replace(/^@/, '');
    const mentionIds = new Set();
    for (const m of raw.reel_mentions || []) {
      const uid = m.user?.pk || m.user?.id;
      if (uid) mentionIds.add(String(uid));
    }
    for (const b of raw.story_bloks_stickers || []) {
      const uid = b.bloks_sticker?.sticker_data?.ig_mention?.account_id;
      if (uid) mentionIds.add(String(uid));
    }
    return { ...story, isStory: true, mentionIds: [...mentionIds] };
  }

  // ------------------------------------------------ tags, mentions, reshare

  const r4 = (n) => Math.round(n * 10000) / 10000;

  /** Photo tags ({in: [{user_id, position}]}). Reels and videos use position [0, 0]. */
  function usertags(people, positioned = true) {
    if (!people?.length) return undefined;
    return {
      in: people.map((p) => ({ user_id: p.id, position: positioned ? [r4(p.x), r4(p.y)] : [0.0, 0.0] })),
    };
  }

  const box4 = (b) => ({ x: r4(b.x), y: r4(b.y), z: 0, width: r4(b.width), height: r4(b.height), rotation: 0.0 });

  function mentionModels(mentions) {
    return (mentions || []).map((m) => ({
      ...box4(m.box),
      type: 'mention',
      user_id: String(m.id),
      is_sticker: false,
      display_type: 'mention_username',
      tap_state: 0,
      tap_state_str_id: 'mention_text',
    }));
  }

  /** Instagram allows one link sticker per story. */
  function linkModels(links) {
    const l = links?.[0];
    if (!l) return [];
    return [
      {
        ...box4(l.box),
        type: 'story_link',
        is_sticker: true,
        selected_index: 0,
        tap_state: 0,
        link_type: 'web',
        url: l.url,
        tap_state_str_id: 'link_sticker_default',
      },
    ];
  }

  function reshareModels(reshare) {
    if (!reshare) return [];
    const { media, box } = reshare;
    return [
      {
        ...box4(box),
        type: 'feed_media',
        media_id: String(media.id),
        media_owner_id: String(media.owner?.id || ''),
        product_type: media.productType === 'clips' ? 'clips' : 'feed',
        is_sticker: true,
        tap_state: 0,
        tap_state_str_id: 'feed_post_sticker_square',
      },
    ];
  }

  /**
   * Story stickers (mentions, link, reshared post) as Instagram's app sends them:
   * one tap_models list and a comma-separated story_sticker_ids.
   */
  function storyStickerFields({ mentions, links, reshare } = {}, isVideo = false) {
    const mentionList = mentionModels(mentions);
    const tapModels = [...mentionList, ...linkModels(links), ...reshareModels(reshare)];
    if (!tapModels.length) return {};
    const out = { tap_models: tapModels };
    const ids = [];
    if (mentionList.length) {
      if (isVideo) {
        out.text_metadata = mentionList.map((m) => ({
          font_size: 24.0,
          scale: 1.0,
          width: 366.0,
          height: 102.0,
          x: m.x,
          y: m.y,
          rotation: 0.0,
        }));
      } else {
        out.reel_mentions = mentionList;
      }
    }
    if (links?.length) ids.push('link_sticker_default');
    if (reshare) {
      const id = String(reshare.media.id);
      out.reshared_media_id = id;
      out.attached_media = [{ ...box4(reshare.box), media_id: id, is_sticker: true }];
      out.static_models = [];
      ids.push(`media_simple_${id}`);
    }
    if (ids.length) out.story_sticker_ids = ids.join(',');
    return out;
  }

  /** Instagram checks a link before it allows a link sticker. */
  async function validateStoryLink(url) {
    try {
      await request('/api/v1/media/validate_reel_url/', { method: 'POST', form: { url } });
    } catch (err) {
      if (err.isAuth || err.isRateLimited || !err.status) throw err;
      throw new IgError(`Instagram refused the link sticker (${err.message}). Check the link, or remove it and try again.`, {
        status: err.status,
        body: err.body,
      });
    }
  }

  function locationFields(location) {
    if (!location) return {};
    return {
      location: {
        name: location.name,
        address: location.address || '',
        lat: location.lat,
        lng: location.lng,
        external_source: location.externalSource || 'facebook_places',
        facebook_places_id: location.externalId || location.id,
      },
      geotag_enabled: '1',
      posting_latitude: location.lat,
      posting_longitude: location.lng,
    };
  }

  // ---------------------------------------------------------------- publish

  function postFields(caption, opts = {}) {
    return {
      source_type: 'library',
      caption: caption || '',
      disable_comments: opts.disableComments ? '1' : '0',
      like_and_view_counts_disabled: opts.hideLikes ? '1' : '0',
    };
  }

  function toResult(res, kind) {
    const media = res.media || res;
    const code = media.code || null;
    const username = media.user?.username;
    let url = null;
    if (kind === 'story') url = username ? `https://www.instagram.com/stories/${username}/` : null;
    else if (code) url = `https://www.instagram.com/${kind}/${code}/`;
    return { id: media.pk || media.id || null, code, url };
  }

  async function publishPhoto(item, { caption, music, people, location, ...opts }, log) {
    log('Uploading photo…');
    const uploadId = await uploadImage(item);
    log('Publishing post…');
    const form = {
      ...postFields(caption, opts),
      upload_id: uploadId,
      usertags: usertags(people),
      ...locationFields(location),
    };
    if (music) form.music_params = await feedMusicParams(music);
    const res = await withMusicTagFallback((f) => request('/api/v1/media/configure/', { method: 'POST', form: f }), form, ['music_params'], { mixed: false, log });
    return toResult(res, 'p');
  }

  async function publishReel(item, { caption, music, people, location, shareToFeed = true, ...opts }, log) {
    log('Uploading video…');
    const uploadId = await uploadVideoWithCover(item, 'clips');
    log('Publishing reel…');
    const form = {
      ...postFields(caption, opts),
      upload_id: uploadId,
      clips_share_preview_to_feed: shareToFeed ? '1' : '0',
      video_subtitles_enabled: '0',
      usertags: usertags(people, false),
      ...musicFields(music),
      ...locationFields(location),
    };
    const send = (f) => withTranscodeRetry(() => request('/api/v1/media/configure_to_clips/?video=1', { method: 'POST', form: f }), log);
    // Reels always have the song mixed in, so a refused tag doesn't lose the sound.
    const res = await withMusicTagFallback(send, form, ['music_params', 'clips_audio_metadata', 'audio_muted'], { mixed: true, log });
    return toResult(res, 'reel');
  }

  async function publishCarousel(items, { caption, music, musicMixed = false, location, ...opts }, log) {
    const children = [];
    for (const [i, item] of items.entries()) {
      log(`Uploading item ${i + 1} of ${items.length}…`);
      const uploadId =
        item.kind === 'video'
          ? await uploadVideoWithCover(item, 'sidecar')
          : await uploadImage(item, { isSidecar: true });
      const tags = item.kind === 'image' ? usertags(item.people) : undefined;
      children.push(tags ? { upload_id: uploadId, usertags: tags } : { upload_id: uploadId });
    }
    log('Publishing carousel…');
    const fields = {
      ...postFields(caption, opts),
      client_sidecar_id: newUploadId(),
      children_metadata: children,
      ...locationFields(location),
    };
    if (music) fields.music_params = JSON.stringify(await feedMusicParams(music));

    const send = (f) =>
      withTranscodeRetry(async () => {
        try {
          return await request('/api/v1/media/configure_sidecar/', { method: 'POST', json: f });
        } catch (err) {
          // Some rollouts expect a form body instead of JSON.
          if (err.status !== 400 || err.isTranscodePending) throw err;
          return request('/api/v1/media/configure_sidecar/', { method: 'POST', form: f });
        }
      }, log);
    const res = await withMusicTagFallback(send, fields, ['music_params'], { mixed: musicMixed, log });
    return toResult(res, 'p');
  }

  async function publishStory(item, { music, mentions, links, reshare } = {}, log) {
    const isVideo = item.kind === 'video';
    log(isVideo ? 'Uploading story video…' : 'Uploading story photo…');
    const uploadId = isVideo ? await uploadVideoWithCover(item, 'story') : await uploadImage(item);
    if (links?.length) {
      log('Checking the link…');
      await validateStoryLink(links[0].url);
    }
    log('Publishing story…');

    const extras = {
      ...storyMusicFields(music),
      ...storyStickerFields({ mentions, links, reshare }, isVideo),
    };
    const hasExtras = Object.keys(extras).length > 0;
    const form = { source_type: '4', configure_mode: '1', upload_id: uploadId, caption: '', ...extras };
    const res = await withTranscodeRetry(async () => {
      try {
        return await request(`/api/v1/media/configure_to_story/${isVideo ? '?video=1' : ''}`, { method: 'POST', form });
      } catch (err) {
        // The mobile-web endpoint can't carry stickers, so only fall back for plain photo stories.
        if (isVideo || hasExtras || err.isTranscodePending || err.isAuth || err.isRateLimited) throw err;
        log(`Main story endpoint refused (${err.message}); trying the mobile-web endpoint…`);
        return request('/api/v1/web/create/configure_to_story/', {
          method: 'POST',
          form: { caption: '', upload_id: uploadId },
        });
      }
    }, log);
    return toResult(res, 'story');
  }

  /**
   * Publishes a prepared, serializable job (see ui.js prepareJob):
   * {type: 'photo'|'reel'|'carousel'|'story', items: [...], options: {...}}.
   */
  function publishJob(job, log = () => {}) {
    const { type, items, options = {} } = job;
    if (!items?.length) throw new IgError('Nothing to publish.');
    switch (type) {
      case 'photo':
        return publishPhoto(items[0], options, log);
      case 'reel':
        return publishReel(items[0], options, log);
      case 'carousel':
        return publishCarousel(items, options, log);
      case 'story':
        return publishStory(items[0], options, log);
      default:
        throw new IgError(`Unknown post type "${type}".`);
    }
  }

  /**
   * Uploads one carousel slide video + cover exactly like publishCarousel does, but never
   * publishes it: unpublished uploads are not shown anywhere. Used by Tools → Check what works.
   */
  async function testSidecarVideoUpload(item) {
    return uploadVideoWithCover(item, 'sidecar');
  }

  IGDU.api = {
    testSidecarVideoUpload,
    IgError,
    searchHashtags,
    searchPlaces,
    currentUser,
    friendshipsPage,
    highlights,
    reelsMedia,
    publishJob,
    searchMusic,
    musicSearchOnly,
    findSongsByName,
    searchUsers,
    getUser,
    getStory,
    getMedia,
    getReelSong,
    getAudioPageSong,
    diagnoseMusicSearch,
    userFeedPage,
    userClipsPage,
    shortcodeToId,
    publishPhoto,
    publishReel,
    publishCarousel,
    publishStory,
    // exposed for tests
    _internal: {
      extractTracks,
      musicParams,
      clipsAudioMetadata,
      storyMusicFields,
      storyStickerFields,
      normalizeTrack,
      normalizeOriginalSound,
      collectSongsFromAnything,
      songScore,
      dashBaseUrl,
      toFormValues,
      normalizeMedia,
      usertags,
      locationFields,
    },
  };
})();

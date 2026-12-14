/*
 * The uploader panel on instagram.com: Create (post/carousel/reel/story), Reshare, Download.
 * Other tabs (Planner, Insights, Tools) register themselves through IGDU.shell.addView().
 * Built inside a shadow root with DOM APIs only (no innerHTML), so Instagram's CSS, CSP and
 * Trusted Types don't interfere.
 */
(() => {
  'use strict';

  if (window.top !== window || globalThis.__igduLoaded) return;
  globalThis.__igduLoaded = true;

  const IGDU = globalThis.IGDU;
  const { api, media, dom, store } = IGDU;
  const { fmtTime, sleep } = dom;

  const ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime';
  const ACCEPTED = /^(image\/(jpeg|png|webp)|video\/(mp4|quicktime))$/;
  const CAPTION_MAX = 2200;
  const MAX_CAPTION_MENTIONS = 20;
  const MAX_HASHTAGS = 30;
  const CAROUSEL_MAX = 20;
  const STORY_VIDEO_MAX_SEC = 60;
  const DEFAULT_CLIP_MS = 15000;
  const CAROUSEL_VIDEO_MAX_SEC = 60; // Instagram's limit for one video inside a carousel
  const DOWNLOAD_MAX = 1000;
  const PAGE_DELAY_MS = 1200;

  const TABS = {
    post: { label: 'Post', max: 1, caption: true, action: 'Share post', hint: 'One photo or video. Instagram publishes every new feed video as a Reel.' },
    carousel: { label: 'Carousel', max: CAROUSEL_MAX, caption: true, action: 'Share carousel', hint: `2–${CAROUSEL_MAX} photos or videos, all in the first item's shape.` },
    reel: { label: 'Reel', max: 1, caption: true, action: 'Share reel', hint: 'One video, or one photo turned into a video.' },
    story: { label: 'Story', max: 1, caption: false, action: 'Share to story', hint: `One photo or video (up to ${STORY_VIDEO_MAX_SEC} s), shown at 9:16.` },
  };

  const state = {
    mode: 'create',
    tab: 'post',
    items: [],
    fill: 'blur',
    shareToFeed: true,
    hideLikes: false,
    disableComments: false,
    photoSeconds: 15,
    music: null, // { track, startMs }; track.file is set for the user's own audio
    tracks: [],
    musicSource: 'ig', // 'ig' (Instagram music) | 'own' (an audio file from the computer)
    photoAsVideo: true, // photo post + song → publish as a video so the song really plays
    carouselMusic: 'mix', // 'mix': the song is mixed into every slide (photos become short videos) | 'tag': Instagram song name only
    slideSeconds: 6, // how long each photo slide plays when the song is mixed in
    originalVolume: 0,
    videoTags: [], // people tagged on reels / video posts
    location: null, // {id, name, address, lat, lng, ...}
    draftId: null, // planner record being edited
    busy: false,
  };

  const $ = {};
  const h = dom.makeH($);

  // ------------------------------------------------------------- skeleton

  const createLog = dom.makeLog();
  const reshareLog = dom.makeLog();
  const downloadLog = dom.makeLog();

  const createView = h(
    'div',
    { class: 'view', ref: 'createView' },
    h('nav', { class: 'tabs', ref: 'tabsNav', role: 'tablist' }),
    h(
      'section',
      { class: 'body' },
      h('p', { class: 'hint', ref: 'hint' }),
      h(
        'label',
        { class: 'drop', ref: 'drop' },
        h('input', { type: 'file', ref: 'file', accept: ACCEPT }),
        h('strong', { ref: 'dropTitle' }, 'Choose a photo or video'),
        h('span', {}, 'or drag and drop it here'),
      ),
      h('ul', { class: 'items', ref: 'items' }),
      h(
        'div',
        { class: 'field', ref: 'captionField' },
        h('label', { for: 'igdu-caption' }, 'Caption', h('span', { class: 'count', ref: 'count' }, `0 / ${CAPTION_MAX}`)),
        h('textarea', { id: 'igdu-caption', ref: 'caption', maxlength: String(CAPTION_MAX), placeholder: 'Write a caption… type @ to mention someone' }),
        h('ul', { class: 'suggest', ref: 'suggest', role: 'listbox', 'aria-label': 'Mention suggestions' }),
        h(
          'details',
          { class: 'subpanel', ref: 'tagsPanel' },
          h('summary', {}, '＃ Hashtags', h('span', { class: 'count', ref: 'tagCount' }, `0 / ${MAX_HASHTAGS}`)),
          h('div', { ref: 'tagSearch' }),
          h('span', { class: 'label' }, 'Saved sets'),
          h('div', { class: 'row wrap', ref: 'tagSets' }),
          h(
            'div',
            { class: 'row' },
            h('input', { type: 'text', ref: 'tagSetName', placeholder: 'Name for a new set', 'aria-label': 'Name for a new hashtag set', maxlength: '40' }),
            h('button', { class: 'btn', type: 'button', ref: 'tagSetSave' }, 'Save caption tags'),
          ),
        ),
        h(
          'details',
          { class: 'subpanel', ref: 'tplPanel' },
          h('summary', {}, '✎ Caption templates'),
          h('div', { class: 'row wrap', ref: 'tplList' }),
          h('p', { class: 'small' }, 'Make and edit templates in Tools → Templates.'),
        ),
      ),
      h('div', { class: 'field', ref: 'locationField' }, h('span', { class: 'label' }, 'Location'), h('div', { ref: 'locationBody' })),
      h(
        'div',
        { class: 'field', ref: 'linkField' },
        h('label', { for: 'igdu-link' }, 'Link sticker'),
        h(
          'div',
          { class: 'row' },
          h('input', { type: 'url', id: 'igdu-link', ref: 'link', placeholder: 'https://… (optional)' }),
          h(
            'select',
            { ref: 'linkPos', 'aria-label': 'Link sticker position' },
            h('option', { value: '0.2' }, 'Top'),
            h('option', { value: '0.5' }, 'Middle'),
            h('option', { value: '0.8', selected: true }, 'Bottom'),
          ),
        ),
      ),
      h('div', { class: 'field', ref: 'peopleField' }, h('span', { class: 'label', ref: 'peopleLabel' }, 'Tag people'), h('div', { class: 'picker', ref: 'peopleBody' })),
      h(
        'div',
        { class: 'field', ref: 'fillField' },
        h('label', { for: 'igdu-fill' }, 'Fill around photos that don’t fit'),
        h(
          'select',
          { id: 'igdu-fill', ref: 'fill' },
          h('option', { value: 'blur' }, 'Blurred photo'),
          h('option', { value: 'white' }, 'White'),
          h('option', { value: 'black' }, 'Black'),
        ),
      ),
      h(
        'div',
        { class: 'field', ref: 'secondsField' },
        h('span', { class: 'label' }, 'Photo video length', h('span', { class: 'count', ref: 'secondsLabel' }, '15 s')),
        h('div', { class: 'row' }, h('input', { type: 'range', min: '3', max: '60', step: '1', value: '15', ref: 'seconds', 'aria-label': 'Photo video length in seconds' })),
      ),
      h('label', { class: 'check', ref: 'photoVideoField' }, h('input', { type: 'checkbox', ref: 'photoAsVideo', checked: true }), 'Turn the photo into a video so the song plays (recommended)'),
      h(
        'fieldset',
        { class: 'field carousel-music', ref: 'carouselMusicField' },
        h('legend', { class: 'label' }, 'How the song plays in the carousel'),
        h(
          'label',
          { class: 'check' },
          h('input', { type: 'radio', name: 'igdu-carousel-music', value: 'mix', ref: 'cmMix', checked: true }),
          h('span', {}, h('b', {}, 'Mix the song into every slide'), ' (recommended). Works with Instagram songs and your own audio. Photos become short video slides, and each slide plays the next part of the song.'),
        ),
        h(
          'label',
          { class: 'check' },
          h('input', { type: 'radio', name: 'igdu-carousel-music', value: 'tag', ref: 'cmTag' }),
          h('span', {}, h('b', {}, 'Song name only'), '. Photos stay photos and Instagram adds the song, like the app. Instagram songs only; Instagram may ignore it on the web.'),
        ),
        h(
          'div',
          { ref: 'slideField' },
          h('span', { class: 'label' }, 'Each photo slide plays for', h('span', { class: 'count', ref: 'slideLabel' }, '6 s')),
          h('div', { class: 'row' }, h('input', { type: 'range', min: '3', max: '15', step: '1', value: '6', ref: 'slideSeconds', 'aria-label': 'Seconds per photo slide' })),
        ),
      ),
      h('label', { class: 'check', ref: 'feedField' }, h('input', { type: 'checkbox', ref: 'shareToFeed', checked: true }), 'Also show the reel in your feed'),
      h(
        'details',
        { ref: 'advanced' },
        h('summary', {}, 'Advanced settings'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', ref: 'hideLikes' }), 'Hide like and view counts'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', ref: 'disableComments' }), 'Turn off commenting'),
      ),
      h(
        'section',
        { class: 'music', ref: 'music' },
        h('div', { class: 'music-head' }, h('strong', {}, 'Music'), h('span', { class: 'tag' }, 'Experimental')),
        h('p', { class: 'small', ref: 'musicNote' }),
        h(
          'div',
          { class: 'seg', ref: 'musicSrc' },
          h('button', { type: 'button', 'data-src': 'ig' }, '🎵 Instagram music'),
          h('button', { type: 'button', 'data-src': 'own' }, '📁 My own audio'),
        ),
        h(
          'div',
          { class: 'music-src', ref: 'igBox' },
          h(
            'form',
            { class: 'search', ref: 'searchForm' },
            h('input', { type: 'search', ref: 'query', placeholder: 'Song name, or paste a reel link', 'aria-label': 'Song name or reel link' }),
            h('button', { class: 'btn', type: 'submit', ref: 'searchBtn' }, 'Get song'),
          ),
          h('button', { class: 'btn', type: 'button', ref: 'useThisReel', hidden: true }, '🎵 Use the sound from this reel'),
          h('p', { class: 'small' }, 'Type the song and artist, or paste a reel / song page link (share ➤ → Copy link). Works with song names and original sounds.'),
        ),
        h(
          'div',
          { class: 'music-src', ref: 'ownBox', hidden: true },
          h(
            'label',
            { class: 'btn file-btn' },
            h('input', { type: 'file', ref: 'ownFile', accept: 'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm,.mp3,.m4a,.aac,.wav,.ogg' }),
            '📁 Choose a song file (MP3, M4A, WAV)',
          ),
          h('p', { class: 'small' }, 'Your song is mixed into the video. Instagram won’t show a song name, and it may mute videos with copyrighted songs it recognises.'),
        ),
        h('p', { class: 'small', ref: 'searchStatus', hidden: true }),
        h(
          'div',
          { class: 'selected-track', ref: 'selected', hidden: true },
          h('span', { class: 'label' }, 'Start the song at', h('span', { class: 'count', ref: 'startLabel' }, '0:00')),
          h('div', { class: 'row' }, h('input', { type: 'range', min: '0', max: '0', step: '500', value: '0', ref: 'start', 'aria-label': 'Song start time' })),
          h('div', { class: 'pills', ref: 'highlights' }),
          h(
            'div',
            { ref: 'volumeField' },
            h('span', { class: 'label' }, 'Original video sound', h('span', { class: 'count', ref: 'volumeLabel' }, '0%')),
            h('div', { class: 'row' }, h('input', { type: 'range', min: '0', max: '100', step: '5', value: '0', ref: 'volume', 'aria-label': 'Original video sound volume' })),
          ),
          h(
            'div',
            { class: 'row' },
            h('button', { class: 'btn', type: 'button', ref: 'previewBtn' }, '▶ Preview'),
            h('button', { class: 'btn', type: 'button', ref: 'removeMusic' }, 'Remove song'),
          ),
        ),
        h('ul', { class: 'tracks', ref: 'tracks' }),
        h('audio', { ref: 'audio', preload: 'none' }),
      ),
    ),
    h(
      'footer',
      { class: 'foot' },
      ...createLog.els,
      h('p', { class: 'predict', ref: 'predict', hidden: true, 'aria-live': 'polite' }),
      h(
        'div',
        { class: 'schedule-box', ref: 'schedBox', hidden: true },
        h('label', { for: 'igdu-when' }, 'Post on'),
        h(
          'div',
          { class: 'row' },
          h('input', { type: 'datetime-local', id: 'igdu-when', ref: 'when' }),
          h('button', { class: 'btn', type: 'button', ref: 'nextSlot' }, 'Next free slot'),
        ),
        h('p', { class: 'small' }, 'Chrome must be running at that time (it opens Instagram in the background to post). The video is prepared now, so keep this tab visible until it says “Scheduled”.'),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn', type: 'button', ref: 'schedCancel' }, 'Cancel'),
          h('button', { class: 'btn primary', type: 'button', ref: 'schedConfirm' }, 'Confirm schedule'),
        ),
      ),
      h(
        'div',
        { class: 'row actions' },
        h('button', { class: 'btn', type: 'button', ref: 'saveDraft' }, 'Save draft'),
        h('button', { class: 'btn', type: 'button', ref: 'scheduleBtn' }, '🗓 Schedule'),
        h('button', { class: 'publish', type: 'button', ref: 'publish' }, 'Share post'),
      ),
    ),
  );

  const reshareView = h(
    'div',
    { class: 'view', ref: 'reshareView', hidden: true },
    h(
      'section',
      { class: 'body' },
      h('p', { class: 'hint' }, 'Put a post, reel or story on your story. Posts and reels get a sticker that links to the original. A story opens in Create → Story with the creator @mentioned. Instagram only lets you reshare a story that mentions you (or your own).'),
      h(
        'form',
        { class: 'search', ref: 'reshareForm' },
        h('input', { type: 'search', ref: 'reshareInput', placeholder: 'Paste a post, reel or story link', 'aria-label': 'Post, reel or story link' }),
        h('button', { class: 'btn', type: 'submit', ref: 'reshareLoad' }, 'Load'),
      ),
      h(
        'div',
        { class: 'reshare-preview', ref: 'resharePreview', hidden: true },
        h('img', { ref: 'reshareImg', alt: 'Story preview' }),
        h(
          'div',
          { class: 'reshare-meta' },
          h('strong', { ref: 'reshareOwner' }),
          h('p', { class: 'small', ref: 'reshareCaption' }),
          h('p', { class: 'small', ref: 'reshareStatus' }),
        ),
      ),
      h(
        'div',
        { class: 'field', ref: 'reshareStyleField', hidden: true },
        h('label', { for: 'igdu-rs-style' }, 'Background'),
        h(
          'select',
          { id: 'igdu-rs-style', ref: 'reshareStyle' },
          h('option', { value: 'blur' }, 'Blurred from the post'),
          h('option', { value: 'dark' }, 'Dark'),
          h('option', { value: 'gradient' }, 'Colourful gradient'),
        ),
      ),
    ),
    h('footer', { class: 'foot' }, ...reshareLog.els, h('button', { class: 'publish', type: 'button', ref: 'resharePublish', disabled: true }, 'Add to your story')),
  );

  const downloadView = h(
    'div',
    { class: 'view', ref: 'downloadView', hidden: true },
    h(
      'section',
      { class: 'body' },
      h('p', { class: 'hint' }, 'Save posts and reels you can see to your computer. They belong to their creators: don’t repost them without permission.'),
      h(
        'form',
        { class: 'search', ref: 'dlForm' },
        h('input', { type: 'search', ref: 'dlInput', placeholder: '@username, or a post / reel link', 'aria-label': 'Username or post link' }),
        h('button', { class: 'btn', type: 'submit', ref: 'dlFind' }, 'Find'),
      ),
      h(
        'div',
        { class: 'profile-head', ref: 'dlHead', hidden: true },
        h('img', { ref: 'dlPic', alt: '' }),
        h('div', { class: 'u-meta' }, h('strong', { ref: 'dlName' }), h('span', { class: 'small', ref: 'dlInfo' })),
      ),
      h(
        'div',
        { class: 'row', ref: 'dlControls' },
        h('select', { ref: 'dlType', 'aria-label': 'What to download' }, h('option', { value: 'all' }, 'Posts + reels'), h('option', { value: 'posts' }, 'Posts only'), h('option', { value: 'reels' }, 'Reels only'), h('option', { value: 'highlights' }, 'Story highlights')),
        h('input', { type: 'number', ref: 'dlCount', min: '1', max: String(DOWNLOAD_MAX), value: '24', 'aria-label': 'How many', title: 'How many' }),
        h('button', { class: 'btn', type: 'button', ref: 'dlLoad', disabled: true, title: 'Reload this profile with these settings' }, 'Reload'),
      ),
      h(
        'div',
        { class: 'row', ref: 'dlSelectRow', hidden: true },
        h('button', { class: 'btn', type: 'button', ref: 'dlAll' }, 'Select all'),
        h('button', { class: 'btn', type: 'button', ref: 'dlNone' }, 'Select none'),
        h('span', { class: 'small', ref: 'dlSelCount' }),
      ),
      h('ul', { class: 'grid', ref: 'dlGrid' }),
    ),
    h('footer', { class: 'foot' }, ...downloadLog.els, h('button', { class: 'publish', type: 'button', ref: 'dlGo', disabled: true }, 'Download')),
  );

  const root = h(
    'div',
    { class: 'root', ref: 'root' },
    h('button', { class: 'launcher', type: 'button', ref: 'launcher', title: 'Open KonteySocial', 'aria-label': 'Open KonteySocial' }, h('span', { class: 'launcher-cat', 'aria-hidden': 'true' })),
    h(
      'aside',
      { class: 'panel', ref: 'panel', role: 'dialog', 'aria-label': 'KonteySocial', hidden: true },
      h('header', {}, h('strong', {}, h('span', { class: 'brand-cat', 'aria-hidden': 'true' }), 'KonteySocial', h('small', { class: 'ver', ref: 'version' }, `v${chrome.runtime.getManifest().version}`)), h('button', { class: 'icon-btn', type: 'button', ref: 'close', 'aria-label': 'Close' }, '×')),
      h(
        'div',
        { class: 'stale', ref: 'stale', role: 'alert', hidden: true },
        h('span', {}, 'KonteySocial was updated. Reload this tab to keep using it.'),
        h('button', { class: 'btn primary', type: 'button', ref: 'staleReload' }, '↻ Reload tab'),
      ),
      h(
        'section',
        { class: 'welcome', ref: 'welcome', hidden: true, 'aria-label': 'Welcome' },
        h('strong', {}, 'Welcome to KonteySocial'),
        h(
          'ol',
          {},
          h('li', {}, 'Pick what to make: Post, Carousel, Reel or Story.'),
          h('li', {}, 'Choose your photo or video. Add a caption and music if you want.'),
          h('li', {}, 'Press Share — or save it and post it later from the Planner.'),
        ),
        h('p', { class: 'small' }, 'Tip: pin KonteySocial. Click the puzzle piece 🧩 at the top right of Chrome, then the pin next to KonteySocial. One click on the cat opens this panel.'),
        h('button', { class: 'btn primary', type: 'button', ref: 'welcomeOk' }, 'Got it'),
      ),
      h('nav', { class: 'modes', ref: 'modesNav', role: 'tablist' }),
      createView,
      reshareView,
      downloadView,
    ),
  );

  const host = document.createElement('div');
  host.id = 'igdu-host';
  const shadow = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(IGDU.css);
  shadow.adoptedStyleSheets = [sheet];
  shadow.append(root);
  document.documentElement.append(host);
  const editor = IGDU.createEditor(root);

  // ---------------------------------------------------------------- panel

  // The heading font is loaded once, the first time the panel opens, from the extension package.
  let fontRequested = false;
  function loadDisplayFont() {
    if (fontRequested || typeof FontFace !== 'function') return;
    fontRequested = true;
    IGDU.ext
      .send({ type: 'IGDU_FONT' })
      .then((res) => {
        if (!res?.base64) return;
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const face = new FontFace('IGDU Boho', bytes.buffer, { weight: '700' });
        return face.load().then(() => document.fonts.add(face));
      })
      .catch(() => {}); // falls back to a system font
  }

  function openPanel(mode) {
    loadDisplayFont();
    showWelcomeOnce();
    $.panel.hidden = false;
    $.launcher.hidden = true;
    if (mode) setMode(mode);
  }

  function closePanel() {
    if (state.busy) return;
    editor.close();
    $.panel.hidden = true;
    $.launcher.hidden = false;
    $.audio.pause();
  }

  // First open only: a 3-step "how to use" card. Dismissed for good with "Got it".
  let welcomeChecked = false;
  function showWelcomeOnce() {
    if (welcomeChecked) return;
    welcomeChecked = true;
    IGDU.store
      .get('welcomed')
      .then((seen) => {
        $.welcome.hidden = !!seen;
      })
      .catch(() => {});
  }
  $.welcomeOk.addEventListener('click', () => {
    $.welcome.hidden = true;
    IGDU.store.set('welcomed', true).catch(() => {});
  });

  // This tab lost its link to the extension (it was updated/reloaded): say so and offer a reload.
  IGDU.ext.onGone(() => {
    $.stale.hidden = false;
    $.launcher.title = 'KonteySocial was updated: reload this tab';
    $.launcher.classList.add('stale-dot');
  });
  $.staleReload.addEventListener('click', () => location.reload());

  $.launcher.addEventListener('click', () => openPanel());
  $.close.addEventListener('click', closePanel);
  $.panel.addEventListener('keydown', (e) => {
    e.stopPropagation(); // keep Instagram's keyboard shortcuts out of our inputs
    if (e.key === 'Escape') closePanel();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'IGDU_TOGGLE_PANEL') ($.panel.hidden ? openPanel : closePanel)();
    if (msg?.type === 'IGDU_OPEN_PANEL') openPanel();
  });
  if (new URLSearchParams(location.search).get('igdu') === 'open') openPanel();

  const views = {};

  /** Registers a top-level tab. onShow runs every time the tab is opened. */
  function addView(key, label, el, { onShow } = {}) {
    views[key] = { el, onShow };
    if (el !== $.createView && el !== $.reshareView && el !== $.downloadView) {
      el.hidden = true;
      $.panel.append(el);
    }
    $.modesNav.append(h('button', { type: 'button', role: 'tab', 'data-mode': key, onclick: () => setMode(key) }, label));
  }

  function setMode(mode) {
    if (!views[mode]) return;
    if (state.busy && mode !== state.mode) return;
    state.mode = mode;
    $.modesNav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    for (const [key, v] of Object.entries(views)) v.el.hidden = key !== mode;
    try {
      Promise.resolve(views[mode].onShow?.()).catch((err) => IGDU.debug.note(`open ${mode}`, err));
    } catch (err) {
      IGDU.debug.note(`open ${mode}`, err);
    }
    const ctx = pageContext();
    if (mode === 'reshare' && !$.reshareInput.value && (ctx.code || parseStoryLink(location.href))) $.reshareInput.value = location.href;
    if (mode === 'download' && !$.dlInput.value) {
      if (ctx.code) $.dlInput.value = location.href;
      else if (ctx.username) $.dlInput.value = `@${ctx.username}`;
    }
  }

  // ------------------------------------------------------- page context

  const RESERVED_PATHS = new Set(['explore', 'reels', 'reel', 'p', 'tv', 'stories', 'direct', 'accounts', 'about', 'legal', 'developer', 'challenge', 'emails', 'web', 'api', 'graphql', 'create', 'your_activity', 'notifications', 'lite', 'privacy', 'session', 'oauth', 'topics', 'locations']);

  function parseCode(text) {
    const m = String(text || '').match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/);
    return m ? m[1] : null;
  }

  /** A reel/post link → {kind:'reel', code}; a song page (instagram.com/reels/audio/<id>/) → {kind:'audio', id}. */
  function parseMusicLink(text) {
    const audio = String(text || '').match(/\/reels?\/audio\/(\d+)/);
    if (audio) return { kind: 'audio', id: audio[1] };
    const code = parseCode(text);
    return code ? { kind: 'reel', code } : null;
  }

  function parseUsername(text) {
    const t = String(text || '').trim();
    const fromUrl = t.match(/instagram\.com\/([A-Za-z0-9._]{1,30})\/?(?:[?#].*)?$/);
    const name = fromUrl ? fromUrl[1] : (t.match(/^@?([A-Za-z0-9._]{1,30})$/) || [])[1];
    return name && !RESERVED_PATHS.has(name.toLowerCase()) ? name : null;
  }

  function pageContext() {
    const code = parseCode(location.pathname);
    if (code) return { code };
    const parts = location.pathname.split('/').filter(Boolean);
    if (parts.length === 1 && !RESERVED_PATHS.has(parts[0].toLowerCase())) return { username: parts[0] };
    return {};
  }

  /** Short, safe technical details for bug reports (no cookies or tokens). */
  function errorDetails(err) {
    if (!(err instanceof api.IgError)) return '';
    const b = err.body || {};
    const pick = {};
    for (const k of ['message', 'error_type', 'error_title', 'feedback_title', 'feedback_message', 'status', 'spam']) if (b[k] != null) pick[k] = b[k];
    return `HTTP ${err.status || '?'} ${JSON.stringify(pick).slice(0, 300)}`;
  }

  function explain(err) {
    if (err?.extensionGone || IGDU.ext.isGone(err)) {
      IGDU.ext.markGone();
      return IGDU.ext.STALE_MESSAGE;
    }
    if (err instanceof api.IgError) {
      if (err.isAuth) return 'You are logged out. Log in to Instagram in this tab, then try again.';
      if (err.isRateLimited) return `Instagram is limiting this account: ${err.message}. Wait a while before trying again.`;
      if (err.status === 403) return `Instagram refused the request (403: ${err.message}). Reload the page and try again.`;
      if (err.status === 404) return err.message.startsWith('HTTP') ? 'Not found. It may be private, deleted, or the link is wrong.' : err.message;
      return `Instagram error: ${err.message}`;
    }
    return err?.message || String(err);
  }

  /** "📋 Copy error report" under a failed action: version, what was tried, the steps and Instagram's answer. */
  function offerReport(log, err) {
    log.action('📋 Copy error report', () => {
      const lines = [
        `KonteySocial ${chrome.runtime.getManifest?.().version || '?'} · ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || 'Chrome ?'} · ${navigator.platform}`,
        `Tab: ${state.tab} · items: ${state.items.map((it) => it.kind).join(', ') || 'none'} · music: ${state.music ? (state.music.track.original ? 'original sound' : state.music.track.own ? 'own audio' : 'Instagram song') : 'none'}${state.tab === 'carousel' && state.music ? ` (${state.carouselMusic})` : ''}`,
        `Recorder: ${media.pickRecorderMime() || 'none'}`,
        '',
        'Steps:',
        log.text(),
      ];
      if (errorDetails(err)) lines.push('', `Details: ${errorDetails(err)}`);
      const problems = IGDU.debug?.recent() || [];
      if (problems.length) {
        lines.push('', 'Recent problems:');
        for (const p of problems) lines.push(`- ${p.at} ${p.where}${p.status ? ` (HTTP ${p.status})` : ''}: ${p.message}`);
      }
      navigator.clipboard.writeText(lines.join('\n')).then(
        () => log.log('Copied. Paste it in your message.'),
        () => log.log('Couldn’t copy. Select the lines above and copy them by hand.', 'error'),
      );
    });
  }

  addView('create', 'Create', $.createView);
  addView('reshare', 'Reshare', $.reshareView);
  addView('download', 'Download', $.downloadView);

  // =================================================================
  // CREATE
  // =================================================================

  for (const [key, cfg] of Object.entries(TABS)) {
    $.tabsNav.append(h('button', { type: 'button', role: 'tab', 'data-tab': key, onclick: () => setTab(key) }, cfg.label));
  }

  function setTab(tab) {
    if (state.busy || tab === state.tab) return;
    state.tab = tab;
    const max = TABS[tab].max;
    if (state.items.length > max) state.items.splice(max).forEach(releaseItem);
    createLog.reset();
    render();
  }

  /** How Instagram will treat an item on the current tab. */
  function targetFor(item, tab = state.tab) {
    if (tab === 'story') return 'story';
    if (tab === 'reel' || item.kind === 'video') return 'reel';
    return 'feed';
  }

  const fillFor = (item) => (item.kind === 'video' ? 'black' : state.fill);
  const naturalAspect = (item) => media.rotatedAspect(item.meta.aspect, item.edits?.rotate);

  function carouselAspect() {
    const first = state.items[0];
    return media.frameAspect('feed', first.edits, naturalAspect(first), first.kind);
  }

  // ---------------------------------------------------------------- items

  let nextItemId = 1;

  function addFiles(fileList, presets = []) {
    if (state.busy) return;
    const cfg = TABS[state.tab];
    const all = [...fileList];
    const files = all.filter((f) => ACCEPTED.test(f.type));
    if (files.length < all.length) createLog.log(`${all.length - files.length} file(s) skipped: use JPEG, PNG, WebP, MP4 or MOV.`, 'error');
    if (cfg.max === 1 && files.length) {
      state.items.splice(0).forEach(releaseItem);
      files.splice(1);
    }
    const room = cfg.max - state.items.length;
    if (files.length > room) {
      createLog.log(`Only ${cfg.max} items allowed; extra files skipped.`, 'error');
      files.splice(room);
    }
    for (const [i, file] of files.entries()) {
      const kind = file.type.startsWith('video/') ? 'video' : 'image';
      const preset = presets[i] || {};
      const item = {
        id: nextItemId++,
        file,
        kind,
        url: URL.createObjectURL(file),
        meta: null,
        error: null,
        edits: media.withDefaults(preset.edits),
        people: preset.people || [],
        customCover: preset.customCover || null,
      };
      item.ready = (kind === 'video' ? media.probeVideo(file) : media.imageAspect(file).then((aspect) => ({ aspect })))
        .then(
          (meta) => {
            item.meta = meta;
          },
          (err) => {
            item.error = err.message;
          },
        )
        .finally(render);
      state.items.push(item);
    }
    render();
  }

  function releaseItem(item) {
    URL.revokeObjectURL(item.url);
  }

  function removeItem(id) {
    const i = state.items.findIndex((it) => it.id === id);
    if (i >= 0) releaseItem(state.items.splice(i, 1)[0]);
    render();
  }

  function moveItem(id, delta) {
    const i = state.items.findIndex((it) => it.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= state.items.length) return;
    [state.items[i], state.items[j]] = [state.items[j], state.items[i]];
    render();
  }

  async function editItem(item, startTool) {
    if (state.busy) return;
    await item.ready;
    if (item.error) return;
    const target = targetFor(item);
    const lockedAspect = state.tab === 'carousel' && state.items[0] !== item ? carouselAspect() : null;
    let peopleMode = null;
    if (state.tab === 'story') peopleMode = 'mention';
    else if (target === 'feed' && item.kind === 'image') peopleMode = 'tag';
    try {
      await editor.open({
        item,
        target,
        lockedAspect,
        fill: fillFor(item),
        peopleMode,
        allowCover: item.kind === 'video' && target === 'reel' && state.tab !== 'carousel',
        startTool,
        title: `Edit ${item.kind === 'video' ? 'video' : 'photo'}`,
        onSave: ({ edits, people, cover }) => {
          item.edits = edits;
          item.people = people;
          item.customCover = cover;
          render();
        },
      });
    } catch (err) {
      createLog.log(explain(err), 'error');
    }
  }

  function renderItems() {
    const multi = TABS[state.tab].max > 1;
    $.items.replaceChildren(
      ...state.items.map((item, index) => {
        const thumb = item.kind === 'video' ? h('video', { src: item.url, muted: true, preload: 'metadata', playsinline: true }) : h('img', { src: item.url, alt: '' });
        const badge = item.kind === 'video' ? `Video${item.meta ? ` · ${fmtTime(item.meta.durationMs)}` : ''}` : 'Photo';
        const edited = !media.isNeutralEdits(item.edits) || item.edits.aspect != null || item.edits.fit !== 'fit';
        return h(
          'li',
          { class: `item${item.error ? ' error' : ''}` },
          thumb,
          multi ? h('span', { class: 'num' }, String(index + 1)) : null,
          h('span', { class: 'badge' }, badge),
          h(
            'div',
            { class: 'flags' },
            edited ? h('span', {}, 'Edited') : null,
            item.people.length ? h('span', {}, `${item.people.length} @`) : null,
            item.customCover ? h('span', {}, 'Cover') : null,
          ),
          h(
            'div',
            { class: 'tools' },
            item.error ? null : h('button', { type: 'button', title: 'Edit', 'aria-label': 'Edit', onclick: () => editItem(item) }, '✎'),
            multi && index > 0 ? h('button', { type: 'button', title: 'Move left', 'aria-label': 'Move left', onclick: () => moveItem(item.id, -1) }, '‹') : null,
            multi && index < state.items.length - 1 ? h('button', { type: 'button', title: 'Move right', 'aria-label': 'Move right', onclick: () => moveItem(item.id, 1) }, '›') : null,
            h('button', { type: 'button', title: 'Remove', 'aria-label': 'Remove', onclick: () => removeItem(item.id) }, '×'),
          ),
          item.error ? h('span', { class: 'err' }, item.error) : null,
        );
      }),
    );
  }

  $.file.addEventListener('change', () => {
    addFiles($.file.files);
    $.file.value = '';
  });
  for (const type of ['dragenter', 'dragover']) {
    $.drop.addEventListener(type, (e) => {
      e.preventDefault();
      $.drop.classList.add('over');
    });
  }
  $.drop.addEventListener('dragleave', () => $.drop.classList.remove('over'));
  $.drop.addEventListener('drop', (e) => {
    e.preventDefault();
    $.drop.classList.remove('over');
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  });

  // ----------------------------------------------------- people field

  function renderPeople() {
    const first = state.items[0];
    const tab = state.tab;
    $.peopleField.hidden = !first;
    if (!first) return;

    // Reels and video posts: tags have no position, so pick them here.
    if (tab === 'reel' || (tab === 'post' && first.kind === 'video')) {
      $.peopleLabel.textContent = 'Tag people';
      const chips = h(
        'div',
        { class: 'chips' },
        state.videoTags.map((p, i) =>
          h('span', { class: 'chip' }, `@${p.username}`, h('button', { type: 'button', 'aria-label': `Remove ${p.username}`, onclick: () => (state.videoTags.splice(i, 1), renderPeople()) }, '×')),
        ),
      );
      $.peopleBody.replaceChildren(
        dom.userPicker({
          placeholder: 'Tag someone',
          onPick: (u) => {
            if (!state.videoTags.some((p) => p.id === u.id) && state.videoTags.length < 20) state.videoTags.push({ id: u.id, username: u.username });
            renderPeople();
          },
        }),
        chips,
      );
      return;
    }

    const isStory = tab === 'story';
    $.peopleLabel.textContent = isStory ? 'Mentions' : 'Tag people';
    const placed = state.items.reduce((n, it) => n + it.people.length, 0);
    const photos = state.items.filter((it) => it.kind === 'image');
    if (!isStory && !photos.length) {
      $.peopleBody.replaceChildren(h('p', { class: 'small' }, 'Tags in carousels go on photos. Add a photo to tag people.'));
      return;
    }
    const targetItem = isStory ? first : photos[0];
    $.peopleBody.replaceChildren(
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'btn', onclick: () => editItem(targetItem, 'people') }, isStory ? '@ Add mentions' : '@ Tag people on photo'),
        h('span', { class: 'small' }, placed ? `${placed} ${isStory ? 'mentioned' : 'tagged'}` : ''),
      ),
      tab === 'carousel' ? h('p', { class: 'small' }, 'Use ✎ on each photo to tag people on it.') : null,
    );
  }

  // -------------------------------------------- caption @ autocomplete

  let mentionTimer = null;
  let mentionSeq = 0;

  function mentionQuery() {
    const pos = $.caption.selectionStart;
    const before = $.caption.value.slice(0, pos);
    const m = before.match(/(?:^|[\s(])@([A-Za-z0-9._]{1,30})$/);
    return m ? { query: m[1], start: pos - m[1].length - 1, end: pos } : null;
  }

  const hashtagsIn = (text) => (text.match(/(?:^|\s)#[^\s#]+/g) || []).map((t) => t.trim().slice(1));

  function updateCount() {
    $.count.textContent = `${$.caption.value.length} / ${CAPTION_MAX}`;
    const n = hashtagsIn($.caption.value).length;
    $.tagCount.textContent = `${n} / ${MAX_HASHTAGS}`;
    $.tagCount.classList.toggle('error-text', n > MAX_HASHTAGS);
  }

  /** Appends text to the caption (new paragraph when the caption isn't empty). */
  function appendToCaption(text, { inline = false } = {}) {
    const v = $.caption.value;
    const sep = !v ? '' : inline ? (/\s$/.test(v) ? '' : ' ') : /\n\n$/.test(v) ? '' : v.endsWith('\n') ? '\n' : '\n\n';
    $.caption.value = (v + sep + text).slice(0, CAPTION_MAX);
    updateCount();
  }

  $.caption.addEventListener('input', () => {
    updateCount();
    clearTimeout(mentionTimer);
    const q = mentionQuery();
    if (!q) {
      $.suggest.replaceChildren();
      return;
    }
    mentionTimer = setTimeout(async () => {
      const mine = ++mentionSeq;
      try {
        const users = await api.searchUsers(q.query);
        if (mine === mentionSeq) $.suggest.replaceChildren(...users.map((u) => dom.userRow(u, insertMention)));
      } catch {
        $.suggest.replaceChildren();
      }
    }, 250);
  });
  $.caption.addEventListener('blur', () => setTimeout(() => $.suggest.replaceChildren(), 150));

  function insertMention(user) {
    const q = mentionQuery();
    if (!q) return;
    const v = $.caption.value;
    $.caption.value = `${v.slice(0, q.start)}@${user.username} ${v.slice(q.end)}`;
    const caret = q.start + user.username.length + 2;
    $.caption.setSelectionRange(caret, caret);
    $.caption.focus();
    $.suggest.replaceChildren();
    updateCount();
  }

  // -------------------------------------------------------------- options

  $.fill.addEventListener('change', () => (state.fill = $.fill.value));
  $.seconds.addEventListener('input', () => {
    state.photoSeconds = Number($.seconds.value);
    $.secondsLabel.textContent = `${state.photoSeconds} s`;
    renderMusic();
  });
  $.shareToFeed.addEventListener('change', () => (state.shareToFeed = $.shareToFeed.checked));
  $.photoAsVideo.addEventListener('change', () => {
    state.photoAsVideo = $.photoAsVideo.checked;
    render();
  });
  for (const radio of [$.cmMix, $.cmTag]) {
    radio.addEventListener('change', () => {
      if (radio.checked) state.carouselMusic = radio.value;
      render();
    });
  }
  $.slideSeconds.addEventListener('input', () => {
    state.slideSeconds = Number($.slideSeconds.value);
    $.slideLabel.textContent = `${state.slideSeconds} s`;
    renderMusic();
  });
  $.hideLikes.addEventListener('change', () => (state.hideLikes = $.hideLikes.checked));
  $.disableComments.addEventListener('change', () => (state.disableComments = $.disableComments.checked));

  // ------------------------------------------------------------ hashtags

  function sizeLabel(count) {
    if (count >= 1e6) return 'very popular';
    if (count >= 1e5) return 'popular';
    if (count >= 1e4) return 'medium';
    return 'niche';
  }

  $.tagSearch.append(
    dom.searchPicker({
      placeholder: 'Search hashtags',
      empty: 'No hashtags found.',
      search: (q) => api.searchHashtags(q),
      renderRow: (t, pick) =>
        h(
          'li',
          {},
          h(
            'button',
            { type: 'button', class: 'user-row', onmousedown: (e) => e.preventDefault(), onclick: () => pick(t) },
            h('span', { class: 'u-meta' }, h('strong', {}, `#${t.name}`), h('span', { class: 'small' }, `${dom.fmtCount(t.count)} posts · ${sizeLabel(t.count)}`)),
          ),
        ),
      onPick: (t) => {
        if (hashtagsIn($.caption.value).some((x) => x.toLowerCase() === t.name.toLowerCase())) return;
        appendToCaption(`#${t.name}`, { inline: /#[^\s#]+\s*$/.test($.caption.value) });
      },
    }),
  );

  async function renderTagSets() {
    const sets = await store.get('hashtagSets');
    $.tagSets.replaceChildren(
      ...(sets.length
        ? sets.map((set) =>
            h(
              'span',
              { class: 'chip' },
              h('button', { type: 'button', class: 'chip-main', title: set.tags.map((t) => `#${t}`).join(' '), onclick: () => insertTagSet(set) }, `${set.name} (${set.tags.length})`),
              h('button', { type: 'button', 'aria-label': `Delete set ${set.name}`, onclick: () => deleteTagSet(set.id) }, '×'),
            ),
          )
        : [h('span', { class: 'small' }, 'No saved sets yet.')]),
    );
  }

  function insertTagSet(set) {
    const have = new Set(hashtagsIn($.caption.value).map((t) => t.toLowerCase()));
    const add = set.tags.filter((t) => !have.has(t.toLowerCase()));
    if (add.length) appendToCaption(add.map((t) => `#${t}`).join(' '));
  }

  async function deleteTagSet(id) {
    const sets = await store.get('hashtagSets');
    await store.set('hashtagSets', sets.filter((x) => x.id !== id));
    renderTagSets();
  }

  $.tagSetSave.addEventListener('click', async () => {
    const tags = [...new Set(hashtagsIn($.caption.value))].slice(0, MAX_HASHTAGS);
    const name = $.tagSetName.value.trim() || `Set ${new Date().toLocaleDateString()}`;
    if (!tags.length) {
      createLog.log('Add some #hashtags to the caption first, then save them as a set.', 'error');
      return;
    }
    const sets = await store.get('hashtagSets');
    sets.push({ id: store.newId(), name, tags });
    await store.set('hashtagSets', sets);
    $.tagSetName.value = '';
    renderTagSets();
  });

  async function renderTemplates() {
    const templates = await store.get('templates');
    $.tplList.replaceChildren(
      ...(templates.length
        ? templates.map((t) => h('button', { type: 'button', class: 'pill', title: t.text.slice(0, 200), onclick: () => appendToCaption(t.text) }, t.name))
        : [h('span', { class: 'small' }, 'No templates yet.')]),
    );
  }

  $.tagsPanel.addEventListener('toggle', () => $.tagsPanel.open && renderTagSets());
  $.tplPanel.addEventListener('toggle', () => $.tplPanel.open && renderTemplates());

  // ------------------------------------------------------------ location

  function renderLocation() {
    if (state.location) {
      const l = state.location;
      $.locationBody.replaceChildren(
        h(
          'div',
          { class: 'chips' },
          h('span', { class: 'chip' }, `📍 ${l.name}`, h('button', { type: 'button', 'aria-label': 'Remove location', onclick: () => ((state.location = null), renderLocation()) }, '×')),
        ),
      );
      return;
    }
    $.locationBody.replaceChildren(
      dom.searchPicker({
        placeholder: 'Add location',
        empty: 'No places found.',
        search: (q) => api.searchPlaces(q),
        renderRow: (pl, pick) =>
          h(
            'li',
            {},
            h(
              'button',
              { type: 'button', class: 'user-row', onmousedown: (e) => e.preventDefault(), onclick: () => pick(pl) },
              h('span', { class: 'u-meta' }, h('strong', {}, pl.name), h('span', { class: 'small' }, pl.address)),
            ),
          ),
        onPick: (pl) => {
          state.location = pl;
          renderLocation();
        },
      }),
    );
  }

  // ------------------------------------------------------------ link sticker

  function storyLinks() {
    const url = $.link.value.trim();
    if (!url || state.tab !== 'story') return [];
    return [{ url, x: 0.5, y: Number($.linkPos.value) }];
  }

  // ---------------------------------------------------------------- music

  // One box: a link gets the sound from that reel or song page; anything else is a song name.
  // When Instagram's website blocks its music search, that's remembered for 7 days and the
  // search goes straight to finding reels that use the song.
  const SEARCH_OFF_MS = 7 * 24 * 3600 * 1000;
  let skipMusicSearch = false;
  IGDU.store
    .get('musicSearchOff')
    .then((at) => (skipMusicSearch = Boolean(at) && Date.now() - at < SEARCH_OFF_MS))
    .catch(() => {});
  const STEP_NAMES = {
    '/api/v1/fbsearch/web/top_serp/': 'Looking in search results…',
    '/api/v1/fbsearch/reels_serp/': 'Looking in reels…',
  };

  $.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $.query.value.trim();
    if (!text) return;
    if (/instagram\.com\//i.test(text) || /^https?:\/\//i.test(text)) useReelSong(text);
    else findSong(text);
  });
  $.useThisReel.addEventListener('click', () => useReelSong(location.href));

  function busy(on) {
    $.searchBtn.disabled = on;
    $.useThisReel.disabled = on;
  }

  async function findSong(query) {
    busy(true);
    setSearchStatus('Finding the song…');
    try {
      const onStep = (path) => setSearchStatus(STEP_NAMES[path] || 'Looking in hashtag reels…');
      const tracks = await api.searchMusic(query, { skipMusicSearch, onStep });
      if (tracks.musicSearchBlocked) {
        skipMusicSearch = true;
        IGDU.store.set('musicSearchOff', Date.now()).catch(() => {});
      }
      state.tracks = tracks;
      const fromReels = tracks.some((t) => t.match !== undefined);
      if (!tracks.length) setSearchStatus(`No songs found for "${query}". Try the song name with the artist.`);
      else if (!fromReels) setSearchStatus('');
      else if (tracks.some((t) => t.match >= 0.5))
        setSearchStatus(`Found ${tracks.length} from reels, best match first. Press ▶ to check it’s the right one, then Use.`);
      else setSearchStatus(`No exact match for "${query}". These come from reels that match it — press ▶ to check, or add the artist name.`);
    } catch (err) {
      state.tracks = [];
      if (err?.musicSearchBlocked) {
        skipMusicSearch = true;
        IGDU.store.set('musicSearchOff', Date.now()).catch(() => {});
      }
      setSearchStatus(err?.isAuth ? explain(err) : err.message.replace(/ \(\/api.*$/, ''), true);
      IGDU.debug.note('music search', err);
    } finally {
      busy(false);
      renderTracks();
    }
  }

  // Sound from a reel or a song page: a library song is tagged; an original sound is mixed in.
  async function useReelSong(link) {
    const target = parseMusicLink(link);
    if (!target) {
      setSearchStatus('That link isn’t a reel or song page. Paste instagram.com/reel/… or instagram.com/reels/audio/…, or type a song name.', true);
      return;
    }
    busy(true);
    setSearchStatus('Getting the sound…');
    try {
      const track = target.kind === 'audio' ? await api.getAudioPageSong(target.id) : await api.getReelSong(target.code);
      state.tracks = [track, ...state.tracks.filter((t) => t.id !== track.id)];
      selectTrack(track);
      $.query.value = '';
    } catch (err) {
      setSearchStatus(explain(err), true);
      IGDU.debug.note('song from link', err);
    } finally {
      busy(false);
    }
  }

  // The user's own audio file.
  const OWN_AUDIO_MAX = 30 * 1024 * 1024;
  $.ownFile.addEventListener('change', async () => {
    const file = $.ownFile.files[0];
    $.ownFile.value = '';
    if (!file) return;
    if (file.size > OWN_AUDIO_MAX) {
      setSearchStatus('That file is over 30 MB. Use a shorter song or an MP3.', true);
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const probe = new Audio();
      probe.preload = 'metadata';
      const durationMs = await new Promise((resolve, reject) => {
        probe.onloadedmetadata = () => resolve(Math.round(probe.duration * 1000));
        probe.onerror = () => reject(new Error('Chrome can’t play that file. Use MP3, M4A or WAV.'));
        probe.src = url;
      });
      const track = {
        id: `own-${Date.now()}`,
        own: true,
        file,
        title: file.name.replace(/\.[^.]+$/, '') || 'My audio',
        artist: 'Your audio',
        coverUrl: '',
        audioUrl: '',
        durationMs: Number.isFinite(durationMs) ? durationMs : 0,
        highlightsMs: [],
        explicit: false,
      };
      selectTrack(track);
      setSearchStatus(`Using your file “${track.title}”.`);
    } catch (err) {
      setSearchStatus(err.message, true);
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  function setMusicSource(src) {
    state.musicSource = src;
    renderMusic();
  }
  $.musicSrc.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setMusicSource(b.dataset.src)));

  function setSearchStatus(text, isError = false) {
    $.searchStatus.hidden = !text;
    $.searchStatus.textContent = text;
    $.searchStatus.classList.toggle('error-text', isError);
  }

  function renderTracks() {
    $.tracks.replaceChildren(
      ...state.tracks.map((track) =>
        h(
          'li',
          { class: `track${state.music?.track.id === track.id ? ' selected' : ''}` },
          track.coverUrl ? h('img', { src: track.coverUrl, alt: '' }) : h('span', { class: 'cover' }),
          h(
            'div',
            { class: 'meta' },
            h('div', { class: 'title' }, track.explicit ? `${track.title} 🅴` : track.title, track.original ? h('span', { class: 'orig' }, ' · original sound') : null),
            h('div', { class: 'artist' }, [track.artist, track.durationMs ? fmtTime(track.durationMs) : ''].filter(Boolean).join(' · ')),
            track.fromUser ? h('div', { class: 'artist from' }, `from a reel by @${track.fromUser}`) : null,
          ),
          h(
            'div',
            { class: 'actions' },
            h('button', { type: 'button', 'aria-label': `Preview ${track.title}`, onclick: () => previewTrack(track, 0) }, '▶'),
            h('button', { type: 'button', onclick: () => selectTrack(track) }, state.music?.track.id === track.id ? 'Selected' : 'Use'),
          ),
        ),
      ),
    );
  }

  function selectTrack(track) {
    state.music = { track, startMs: track.highlightsMs[0] || 0 };
    setSearchStatus(
      `Using “${track.title}”${track.artist ? ` by ${track.artist}` : ''}.` +
        (track.original ? ' It’s an original sound, so it’s mixed into the video (Instagram won’t show a song name).' : ''),
    );
    render();
    renderTracks();
  }

  function clipLengthMs() {
    const item = state.items[0];
    if (item?.kind === 'video' && item.meta && state.tab !== 'carousel') {
      const [a, b] = media.trimRange(item.edits, item.meta.durationMs / 1000);
      return (b - a) * 1000;
    }
    if (needsPhotoVideo()) return state.photoSeconds * 1000;
    // Slides that don't fit restart the song, so only the first slide limits where it can start.
    if (carouselMixes()) return (slidePlan()[0]?.sec || state.slideSeconds) * 1000;
    return DEFAULT_CLIP_MS;
  }

  /** Carousel + song + "mix" mode: every slide is rendered as a video with its part of the song. */
  function carouselMixes() {
    return state.tab === 'carousel' && Boolean(state.music) && state.carouselMusic === 'mix';
  }

  /** Length of each carousel slide in seconds, in order (photos: slideSeconds; videos: trimmed, ≤ 60 s). */
  function slidePlan() {
    return state.items.map((item) => {
      if (item.kind === 'image' || !item.meta) return { item, sec: state.slideSeconds };
      const [a, b] = media.trimRange(item.edits, item.meta.durationMs / 1000);
      return { item, sec: Math.min(b - a, CAROUSEL_VIDEO_MAX_SEC) };
    });
  }

  function renderMusic() {
    const tab = state.tab;
    const first = state.items[0];
    const own = state.music?.track.own;
    if (tab === 'carousel') {
      $.musicNote.textContent = carouselMixes() || (!state.music && state.carouselMusic === 'mix')
        ? 'The song is mixed into every slide, so it really plays. Rendering runs in real time (about the total slide length).'
        : 'Only the Instagram song name is attached. No sound is mixed in, and Instagram may ignore it on the web.';
    }
    else if (tab === 'post' && first?.kind === 'image' && !state.photoAsVideo)
      $.musicNote.textContent = 'The song is attached as Instagram music info only. If it doesn’t show, tick “Turn the photo into a video”.';
    else $.musicNote.textContent = own ? 'This sound is mixed into the video (no Instagram song name). Rendering runs in real time.' : 'The song is mixed into the video and tagged as Instagram music. Rendering runs in real time.';

    $.musicSrc.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.src === state.musicSource)));
    $.igBox.hidden = state.musicSource !== 'ig';
    $.ownBox.hidden = state.musicSource !== 'own';
    $.tracks.hidden = state.musicSource !== 'ig';
    $.useThisReel.hidden = !/^\/(reel|reels)\//.test(location.pathname);
    $.useThisReel.textContent = /\/reels?\/audio\//.test(location.pathname) ? '🎵 Use the sound from this page' : '🎵 Use the sound from this reel';

    const music = state.music;
    $.selected.hidden = !music;
    if (!music) return;
    const { track } = music;
    const max = Math.max(0, (track.durationMs || 0) - Math.min(clipLengthMs(), track.durationMs || 0));
    $.start.max = String(max);
    music.startMs = Math.min(music.startMs, max);
    $.start.value = String(music.startMs);
    $.startLabel.textContent = `${fmtTime(music.startMs)} · ${track.title}`;
    $.start.disabled = max === 0;
    $.highlights.replaceChildren(
      ...track.highlightsMs.slice(0, 4).map((ms, i) =>
        h('button', { type: 'button', class: 'pill', onclick: () => ((music.startMs = ms), renderMusic()) }, `Highlight ${i + 1} (${fmtTime(ms)})`),
      ),
    );
    $.volumeField.hidden = !(state.items.some((it) => it.kind === 'video') && (tab !== 'carousel' || carouselMixes()));
    $.volume.value = String(Math.round(state.originalVolume * 100));
    $.volumeLabel.textContent = `${Math.round(state.originalVolume * 100)}%`;
  }

  $.start.addEventListener('input', () => {
    if (!state.music) return;
    state.music.startMs = Number($.start.value);
    $.startLabel.textContent = `${fmtTime(state.music.startMs)} · ${state.music.track.title}`;
  });
  $.volume.addEventListener('input', () => {
    state.originalVolume = Number($.volume.value) / 100;
    $.volumeLabel.textContent = `${$.volume.value}%`;
  });
  $.removeMusic.addEventListener('click', () => {
    state.music = null;
    $.audio.pause();
    render();
    renderTracks();
  });
  $.previewBtn.addEventListener('click', () => state.music && previewTrack(state.music.track, state.music.startMs));

  let previewTimer = null;
  function previewTrack(track, startMs) {
    const audio = $.audio;
    clearTimeout(previewTimer);
    if (!audio.paused && audio.dataset.trackId === track.id) {
      audio.pause();
      return;
    }
    audio.dataset.trackId = track.id;
    if (audio.dataset.blobUrl) URL.revokeObjectURL(audio.dataset.blobUrl);
    audio.dataset.blobUrl = '';
    if (track.file) {
      audio.dataset.blobUrl = URL.createObjectURL(track.file);
      audio.src = audio.dataset.blobUrl;
    } else audio.src = track.audioUrl;
    audio.currentTime = startMs / 1000;
    audio.play().catch((err) => setSearchStatus(`Preview failed: ${err.message}`, true));
    previewTimer = setTimeout(() => audio.pause(), Math.min(clipLengthMs(), 30000));
  }

  // --------------------------------------------------------------- render

  function needsPhotoVideo() {
    const first = state.items[0];
    if (first?.kind !== 'image') return false;
    if (state.tab === 'post') return Boolean(state.music) && state.photoAsVideo;
    return state.tab === 'reel' || (state.tab === 'story' && Boolean(state.music));
  }

  function render() {
    const cfg = TABS[state.tab];
    $.tabsNav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
    $.hint.textContent = cfg.hint;
    $.file.multiple = cfg.max > 1;
    $.dropTitle.textContent = cfg.max > 1 ? 'Choose photos and videos' : 'Choose a photo or video';
    $.drop.hidden = cfg.max > 1 && state.items.length >= cfg.max;
    $.captionField.hidden = !cfg.caption;
    $.advanced.hidden = !cfg.caption;
    $.feedField.hidden = state.tab !== 'reel';
    $.photoVideoField.hidden = !(state.tab === 'post' && state.items[0]?.kind === 'image' && state.music);
    $.fillField.hidden = !state.items.some((it) => it.kind === 'image');
    $.secondsField.hidden = !needsPhotoVideo();
    $.carouselMusicField.hidden = !(state.tab === 'carousel' && state.music);
    const own = Boolean(state.music?.track.own);
    if (own && state.carouselMusic === 'tag') state.carouselMusic = 'mix'; // own audio can only be mixed in
    $.cmTag.disabled = own;
    $.cmMix.checked = state.carouselMusic === 'mix';
    $.cmTag.checked = state.carouselMusic === 'tag';
    $.slideField.hidden = !(carouselMixes() && state.items.some((it) => it.kind === 'image'));
    $.locationField.hidden = state.tab === 'story' || !state.items.length;
    $.linkField.hidden = state.tab !== 'story';
    if (!state.busy) $.publish.textContent = cfg.action;
    renderItems();
    renderPeople();
    renderMusic();
    schedulePrediction();
  }

  // -------------------------------------------------------------- publish

  function setBusy(busy) {
    state.busy = busy;
    $.publish.disabled = busy;
    $.publish.textContent = busy ? 'Working…' : TABS[state.tab].action;
    $.tabsNav.querySelectorAll('button').forEach((b) => (b.disabled = busy));
    $.modesNav.querySelectorAll('button').forEach((b) => (b.disabled = busy && b.dataset.mode !== state.mode));
    $.file.disabled = busy;
    $.saveDraft.disabled = busy;
    $.scheduleBtn.disabled = busy;
    $.schedConfirm.disabled = busy;
  }

  function validate() {
    const { tab, items } = state;
    if (tab === 'carousel' && items.length < 2) return 'A carousel needs at least 2 items.';
    if (!items.length) return 'Add a photo or video first.';
    const broken = items.find((it) => it.error);
    if (broken) return broken.error;
    if (TABS[tab].caption) {
      const caption = $.caption.value;
      if ((caption.match(/(^|\s)@[A-Za-z0-9._]+/g) || []).length > MAX_CAPTION_MENTIONS) return `Instagram allows up to ${MAX_CAPTION_MENTIONS} @mentions in a caption.`;
      if ((caption.match(/(^|\s)#[^\s#]+/g) || []).length > MAX_HASHTAGS) return `Instagram allows up to ${MAX_HASHTAGS} hashtags in a caption.`;
    }
    if (tab === 'story' && $.link.value.trim()) {
      let ok = false;
      try {
        ok = /^https?:$/.test(new URL($.link.value.trim()).protocol);
      } catch {
        ok = false;
      }
      if (!ok) return 'The link sticker needs a full web address starting with https://';
    }
    if (tab === 'story') {
      const v = items[0];
      if (v.kind === 'video') {
        const [a, b] = media.trimRange(v.edits, v.meta.durationMs / 1000);
        if (b - a > STORY_VIDEO_MAX_SEC + 0.5) return `Stories take videos up to ${STORY_VIDEO_MAX_SEC} s. This one is ${fmtTime((b - a) * 1000)}: use ✎ Edit → Trim.`;
      }
    }
    if (state.music?.track.own && tab === 'carousel' && state.carouselMusic !== 'mix') {
      return 'This sound can only be mixed in: choose “Mix the song into every slide”.';
    }
    if (state.music?.track.own && tab === 'post' && items[0].kind === 'image' && !state.photoAsVideo) {
      return 'This sound can only be mixed in: tick “Turn the photo into a video”.';
    }
    const mayRender = items.some((it) => it.kind === 'video') || state.music || needsPhotoVideo();
    if (mayRender && !media.canRenderMp4() && (state.music || needsPhotoVideo() || items.some((it) => it.kind === 'video' && !media.isNeutralEdits(it.edits)))) {
      return 'This browser cannot record MP4 video, which music, edited videos and photo-to-video need. Update to Chrome 126 or newer.';
    }
    return null;
  }

  async function loadTrackBuffer(track, audioCtx) {
    try {
      const blob = track.file || (await dom.fetchBlob(track.audioUrl, 'audio'));
      return await audioCtx.decodeAudioData(await blob.arrayBuffer());
    } catch (err) {
      if (err?.extensionGone || IGDU.ext.isGone(err)) throw IGDU.ext.staleError();
      throw new Error(`Couldn't load the song: ${err.message}`);
    }
  }

  /** Upload-ready video for an item: the original file when untouched, otherwise a fresh render. */
  async function applyCover(item, upload) {
    if (!item.customCover || item.kind !== 'video') return upload;
    createLog.log('Making the cover…');
    const cover = await media.makeCover({
      videoFile: item.file,
      imageFile: item.customCover.file,
      time: item.customCover.time ?? 0,
      edits: item.edits,
      width: upload.width,
      height: upload.height,
      fill: fillFor(item),
    });
    return { ...upload, cover };
  }

  async function buildVideo(item, opts, audioCtx) {
    const out = await buildVideoRaw(item, opts, audioCtx);
    out.upload = await applyCover(item, out.upload);
    return out;
  }

  async function buildVideoRaw(item, { target, aspect, useMusic, mentions = [], links = [], song = null, photoSec = null, maxSec }, audioCtx) {
    const L = createLog;
    const selected = useMusic ? state.music : null;
    const isImage = item.kind === 'image';
    const frame = aspect || media.frameAspect(target, item.edits, naturalAspect(item), item.kind);

    if (!isImage && !selected && !mentions.length && !links.length && media.isNeutralEdits(item.edits) && Math.abs(frame - item.meta.aspect) < 0.01) {
      return { upload: { kind: 'video', blob: item.file, ...item.meta }, music: null, mentions: [], links: [] };
    }

    let buffer = null;
    let startSec = 0;
    if (song) {
      ({ buffer, startSec } = song); // carousel slides share one decoded song
    } else if (selected) {
      L.log('Downloading the song…');
      buffer = await loadTrackBuffer(selected.track, audioCtx);
      startSec = Math.min(selected.startMs / 1000, Math.max(0, buffer.duration - 1));
    }

    let durationSec = isImage ? photoSec ?? state.photoSeconds : null;
    if (isImage && buffer && !song) durationSec = Math.min(durationSec, buffer.duration - startSec);
    const maxDurationSec = maxSec ?? (target === 'story' ? STORY_VIDEO_MAX_SEC : undefined);
    const length = isImage ? durationSec : (([a, b]) => b - a)(media.trimRange(item.edits, item.meta.durationMs / 1000));

    const { width, height } = media.sizeForAspect(frame);
    const source = isImage ? { type: 'image', bitmap: await media.loadBitmap(item.file) } : { type: 'video', file: item.file };
    L.log(`Rendering ${Math.ceil(Math.min(length, maxDurationSec || Infinity))} s of video${buffer ? ' with the song' : ''}. Keep this tab open and visible…`);
    L.progress(0);
    let rendered;
    try {
      rendered = await media.renderVideo({
        source,
        music: buffer ? { buffer, startSec, volume: 1 } : null,
        width,
        height,
        durationSec,
        maxDurationSec,
        originalVolume: buffer ? state.originalVolume : 1,
        fill: fillFor(item),
        edits: item.edits,
        mentions,
        links,
        audioCtx,
        onProgress: L.progress,
      });
    } finally {
      source.bitmap?.close();
      L.progress(null);
    }
    const size = rendered.blob.size;
    L.log(`Rendered ${size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB`} (${rendered.mimeType}).`);

    // Own audio is only mixed in; there is no Instagram song to tag.
    const music = selected && !selected.track.own
      ? { track: selected.track, startMs: startSec * 1000, overlapMs: Math.min(rendered.durationMs, (buffer.duration - startSec) * 1000), originalVolume: state.originalVolume }
      : null;
    return { upload: rendered, music, mentions: rendered.mentions, links: rendered.links };
  }

  function photoMusic() {
    if (!state.music || state.music.track.own) return null;
    const { track, startMs } = state.music;
    const remaining = track.durationMs ? track.durationMs - startMs : DEFAULT_CLIP_MS;
    return { track, startMs, overlapMs: Math.max(1000, Math.min(DEFAULT_CLIP_MS, remaining)), originalVolume: 0 };
  }

  /**
   * Renders everything and returns a serializable job for api.publishJob:
   * { type, items: [upload-ready media with Blobs], options }. Stored as-is for scheduled posts.
   */
  async function prepareJob(audioCtx) {
    const log = createLog.log;
    const { tab, items } = state;
    const opts = { caption: $.caption.value, hideLikes: state.hideLikes, disableComments: state.disableComments, location: state.location };
    const first = items[0];

    if (tab === 'post' && first.kind === 'image' && state.music && state.photoAsVideo) {
      const aspect = media.frameAspect('feed', first.edits, naturalAspect(first), 'image');
      const { upload, music } = await buildVideo(first, { target: 'reel', aspect, useMusic: true }, audioCtx);
      return {
        type: 'reel',
        items: [upload],
        options: { ...opts, shareToFeed: true, music, people: first.people.map(({ id, username }) => ({ id, username })) },
      };
    }

    if (tab === 'post' && first.kind === 'image') {
      log('Preparing photo…');
      const photo = await media.prepareImage(first.file, { target: 'feed', fill: state.fill, edits: first.edits });
      return { type: 'photo', items: [photo], options: { ...opts, music: photoMusic(), people: first.people } };
    }

    if (tab === 'post' || tab === 'reel') {
      const { upload, music } = await buildVideo(first, { target: 'reel', useMusic: true }, audioCtx);
      return {
        type: 'reel',
        items: [upload],
        options: { ...opts, shareToFeed: tab === 'post' || state.shareToFeed, music, people: state.videoTags },
      };
    }

    if (tab === 'carousel' && carouselMixes()) {
      const aspect = carouselAspect();
      log('Downloading the song…');
      const buffer = await loadTrackBuffer(state.music.track, audioCtx);
      const songStart = Math.min(state.music.startMs / 1000, Math.max(0, buffer.duration - 1));
      const prepared = [];
      let pos = songStart;
      let totalSec = 0;
      for (const [i, { item, sec }] of slidePlan().entries()) {
        // Each slide continues the song; a slide that wouldn't fit in what's left starts the song again (no silent gap).
        if (pos > songStart && pos + sec > buffer.duration) pos = songStart;
        log(`Slide ${i + 1} of ${items.length}: rendering ${Math.ceil(sec)} s with the song from ${fmtTime(pos * 1000)}…`);
        const built = await buildVideo(
          item,
          { target: 'feed', aspect, useMusic: true, song: { buffer, startSec: pos }, photoSec: sec, maxSec: CAROUSEL_VIDEO_MAX_SEC },
          audioCtx,
        );
        prepared.push(built.upload);
        pos += sec;
        totalSec += sec;
      }
      // An Instagram song is also tagged, so the song name shows. If Instagram refuses the tag, the post goes out without it.
      const tag = state.music.track.own ? null : { ...photoMusic(), overlapMs: Math.max(1000, Math.min(totalSec, buffer.duration - songStart) * 1000), originalVolume: state.originalVolume };
      return { type: 'carousel', items: prepared, options: { ...opts, music: tag, musicMixed: true } };
    }

    if (tab === 'carousel') {
      const aspect = carouselAspect();
      const prepared = [];
      for (const [i, item] of items.entries()) {
        if (item.kind === 'image') {
          log(`Preparing photo ${i + 1}…`);
          const photo = await media.prepareImage(item.file, { target: 'feed', aspect, fill: state.fill, edits: item.edits });
          prepared.push({ ...photo, people: item.people });
        } else {
          prepared.push((await buildVideo(item, { target: 'feed', aspect, useMusic: false }, audioCtx)).upload);
        }
      }
      return { type: 'carousel', items: prepared, options: { ...opts, music: photoMusic() } };
    }

    // Story
    const links = storyLinks();
    if (first.kind === 'image' && !state.music) {
      log('Preparing photo…');
      const photo = await media.prepareImage(first.file, { target: 'story', fill: state.fill, edits: first.edits, mentions: first.people, links });
      return { type: 'story', items: [photo], options: { mentions: photo.mentions, links: photo.links } };
    }
    const built = await buildVideo(first, { target: 'story', useMusic: true, mentions: first.people, links }, audioCtx);
    return { type: 'story', items: [built.upload], options: { music: built.music, mentions: built.mentions, links: built.links } };
  }

  function resetCreate() {
    state.items.splice(0).forEach(releaseItem);
    state.music = null;
    state.videoTags = [];
    state.location = null;
    state.draftId = null;
    $.caption.value = '';
    $.link.value = '';
    $.schedBox.hidden = true;
    updateCount();
    renderTracks();
    renderLocation();
  }

  // ------------------------------------------------------- view prediction

  /** What the post will be, for the predictor: {kind, t, dur}. Mirrors prepareJob's choices. */
  function plannedInput(t) {
    const first = state.items[0];
    if (!first) return null;
    let kind = 'reel';
    if (state.tab === 'story') kind = 'story';
    else if (state.tab === 'carousel') kind = 'carousel';
    else if (state.tab === 'post' && first.kind === 'image' && !(state.music && state.photoAsVideo)) kind = 'photo';
    let dur = null;
    if (kind === 'reel') {
      if (first.kind === 'image') dur = state.photoSeconds;
      else if (first.meta) dur = (([a, b]) => b - a)(media.trimRange(first.edits, first.meta.durationMs / 1000));
    }
    return { kind, t, dur };
  }

  function jobInput(job, t) {
    const dur = job.items[0]?.durationMs ? job.items[0].durationMs / 1000 : null;
    return { kind: job.type, t, dur };
  }

  let predictTimer = null;
  function schedulePrediction() {
    clearTimeout(predictTimer);
    predictTimer = setTimeout(showPrediction, 250);
  }

  async function showPrediction() {
    if (!IGDU.feed) return;
    const when = !$.schedBox.hidden && $.when.value ? new Date($.when.value).getTime() : Date.now();
    const input = plannedInput(Number.isFinite(when) ? when : Date.now());
    if (!input || input.kind === 'story') {
      $.predict.hidden = true;
      return;
    }
    try {
      const p = await IGDU.feed.predictFor(input);
      $.predict.hidden = false;
      $.predict.replaceChildren();
      if (!p.ok) {
        $.predict.append(h('span', { class: 'small' }, `📈 No view estimate yet. ${p.reason}`));
        return;
      }
      $.predict.append(
        '📈 Expected: ',
        h('b', {}, `about ${dom.fmtCount(p.value)} ${p.label}`),
        h('span', { class: 'small' }, ` (likely ${dom.fmtCount(p.low)}–${dom.fmtCount(p.high)} · confidence ${p.confidence} · from your last ${p.n} posts)`),
      );
    } catch (err) {
      $.predict.hidden = true;
    }
  }

  /** Saves the estimate made before posting, so it can be checked against the real number later. */
  async function savePrediction(ref, input, extra) {
    try {
      const p = await IGDU.feed?.predictFor(input);
      if (!p?.ok) return null;
      await IGDU.feed.logPrediction(ref, input, p, extra);
      return p;
    } catch (err) {
      IGDU.debug.note('prediction not saved', err);
      return null;
    }
  }

  $.caption.addEventListener('input', schedulePrediction);
  $.when.addEventListener('change', schedulePrediction);

  $.publish.addEventListener('click', async () => {
    if (state.busy) return;
    // Created inside the click so Chrome lets audio start; closed when done.
    const audioCtx = new AudioContext();
    setBusy(true);
    createLog.reset();
    try {
      await Promise.all(state.items.map((it) => it.ready));
      render();
      const problem = validate();
      if (problem) {
        createLog.log(problem, 'error');
        return;
      }
      $.audio.pause();
      const job = await prepareJob(audioCtx);
      const input = jobInput(job, Date.now());
      const result = await api.publishJob(job, createLog.log);
      createLog.link('Shared! ', result.url, 'Open it on Instagram');
      if (result.code && input.kind !== 'story') {
        const p = await savePrediction(store.newId(), input, { code: result.code, postedAt: Date.now() });
        if (p) createLog.log(`Prediction saved: about ${dom.fmtCount(p.value)} ${p.label}. It's checked against the real number in 48 hours (Grow → Predict).`);
      }
      const draftId = state.draftId;
      await IGDU.planner?.recordPublished?.({ job, result, draftId, thumb: await draftThumb() });
      resetCreate();
    } catch (err) {
      IGDU.debug.note('create', err);
      createLog.log(explain(err), 'error');
      if (errorDetails(err)) createLog.log(`Details (send these if you ask for help): ${errorDetails(err)}`, 'error');
      if (state.music && !(err?.extensionGone || IGDU.ext.isGone(err))) createLog.log('If this keeps failing, remove the song and try again; Instagram may not accept music from the web.', 'error');
      offerReport(createLog, err);
    } finally {
      createLog.progress(null);
      audioCtx.close();
      setBusy(false);
      render();
    }
  });

  // =================================================================
  // DRAFTS & SCHEDULING (records live in IGDU.store.posts; Planner shows them)
  // =================================================================

  const TYPE_OF_TAB = { post: 'post', carousel: 'carousel', reel: 'reel', story: 'story' };

  async function draftThumb() {
    const first = state.items[0];
    if (!first) return null;
    await first.ready;
    if (first.kind === 'image') return first.file;
    return first.meta?.cover || null;
  }

  /** Everything needed to reopen the Create form later. Files are stored as-is. */
  function draftState() {
    return {
      tab: state.tab,
      items: state.items.filter((it) => !it.error).map((it) => ({ file: it.file, edits: it.edits, people: it.people, customCover: it.customCover })),
      caption: $.caption.value,
      fill: state.fill,
      shareToFeed: state.shareToFeed,
      hideLikes: state.hideLikes,
      disableComments: state.disableComments,
      photoSeconds: state.photoSeconds,
      music: state.music,
      musicSource: state.musicSource,
      photoAsVideo: state.photoAsVideo,
      carouselMusic: state.carouselMusic,
      slideSeconds: state.slideSeconds,
      originalVolume: state.originalVolume,
      videoTags: state.videoTags,
      location: state.location,
      link: $.link.value,
      linkPos: $.linkPos.value,
    };
  }

  async function baseRecord(status) {
    const existing = state.draftId ? await store.posts.get(state.draftId) : null;
    return {
      id: state.draftId || store.newId(),
      createdAt: existing?.createdAt || Date.now(),
      status,
      tab: state.tab,
      kind: TYPE_OF_TAB[state.tab],
      caption: $.caption.value,
      thumb: await draftThumb(),
      draft: draftState(),
    };
  }

  $.saveDraft.addEventListener('click', async () => {
    if (state.busy) return;
    createLog.reset();
    if (!state.items.length) {
      createLog.log('Add a photo or video first.', 'error');
      return;
    }
    try {
      await Promise.all(state.items.map((it) => it.ready));
      const rec = await baseRecord('draft');
      await IGDU.planner?.unschedule?.(rec.id);
      await store.posts.put(rec);
      state.draftId = rec.id;
      createLog.log('Draft saved. Find it in Planner → Drafts.');
    } catch (err) {
      createLog.log(`Couldn't save the draft: ${explain(err)}`, 'error');
    }
  });

  $.scheduleBtn.addEventListener('click', async () => {
    if (state.busy) return;
    const open = $.schedBox.hidden;
    $.schedBox.hidden = !open;
    if (open && !$.when.value) {
      const next = (await IGDU.planner?.nextFreeSlot?.()) || Date.now() + 3600e3;
      $.when.value = dom.toLocalInput(next);
    }
    schedulePrediction();
  });
  $.schedCancel.addEventListener('click', () => ($.schedBox.hidden = true));
  $.nextSlot.addEventListener('click', async () => {
    const next = await IGDU.planner?.nextFreeSlot?.();
    if (next) $.when.value = dom.toLocalInput(next);
    schedulePrediction();
  });

  $.schedConfirm.addEventListener('click', async () => {
    if (state.busy) return;
    const when = new Date($.when.value).getTime();
    createLog.reset();
    if (!Number.isFinite(when)) {
      createLog.log('Pick a date and time.', 'error');
      return;
    }
    if (when < Date.now() + 60e3) {
      createLog.log('Pick a time at least a minute from now, or use Share now.', 'error');
      return;
    }
    const audioCtx = new AudioContext();
    setBusy(true);
    try {
      await Promise.all(state.items.map((it) => it.ready));
      render();
      const problem = validate();
      if (problem) {
        createLog.log(problem, 'error');
        return;
      }
      $.audio.pause();
      const job = await prepareJob(audioCtx);
      const rec = { ...(await baseRecord('scheduled')), when, job, error: null };
      createLog.log('Saving…');
      await store.posts.put(rec);
      await IGDU.planner.syncAlarm(rec);
      createLog.log(`Scheduled for ${dom.fmtDateTime(when)}. See it in Planner.`);
      if (job.type !== 'story') {
        const p = await savePrediction(rec.id, jobInput(job, when));
        if (p) createLog.log(`Expected: about ${dom.fmtCount(p.value)} ${p.label} (likely ${dom.fmtCount(p.low)}–${dom.fmtCount(p.high)}).`);
      }
      resetCreate();
    } catch (err) {
      IGDU.debug.note('create', err);
      createLog.log(explain(err), 'error');
      if (errorDetails(err)) createLog.log(`Details: ${errorDetails(err)}`, 'error');
      offerReport(createLog, err);
    } finally {
      createLog.progress(null);
      audioCtx.close();
      setBusy(false);
      render();
    }
  });

  /** Reopens a planner record in Create. A scheduled post becomes a draft again. */
  async function loadDraft(rec) {
    if (state.busy) return false;
    const d = rec.draft;
    if (!d) return false;
    resetCreate();
    openPanel('create');
    state.tab = d.tab;
    state.fill = d.fill;
    $.fill.value = d.fill;
    state.shareToFeed = d.shareToFeed;
    $.shareToFeed.checked = d.shareToFeed;
    state.hideLikes = d.hideLikes;
    $.hideLikes.checked = d.hideLikes;
    state.disableComments = d.disableComments;
    $.disableComments.checked = d.disableComments;
    state.photoSeconds = d.photoSeconds;
    $.seconds.value = String(d.photoSeconds);
    $.secondsLabel.textContent = `${d.photoSeconds} s`;
    state.music = d.music;
    state.musicSource = d.musicSource || (d.music?.track.own && !d.music.track.original ? 'own' : 'ig');
    state.photoAsVideo = d.photoAsVideo ?? true;
    $.photoAsVideo.checked = state.photoAsVideo;
    state.carouselMusic = d.carouselMusic === 'tag' ? 'tag' : 'mix';
    state.slideSeconds = d.slideSeconds || 6;
    $.slideSeconds.value = String(state.slideSeconds);
    $.slideLabel.textContent = `${state.slideSeconds} s`;
    state.originalVolume = d.originalVolume;
    state.videoTags = d.videoTags || [];
    state.location = d.location || null;
    $.caption.value = d.caption || '';
    $.link.value = d.link || '';
    $.linkPos.value = d.linkPos || '0.8';
    addFiles(
      d.items.map((x) => x.file),
      d.items,
    );
    if (rec.status === 'scheduled' || rec.status === 'failed' || rec.status === 'missed') {
      await IGDU.planner?.unschedule?.(rec.id);
      await store.posts.put({ ...rec, status: 'draft', job: null, when: null });
      createLog.log('Opened as a draft. Schedule it again when you are done.');
    }
    state.draftId = rec.id;
    if (state.music && (!state.music.track.own || state.music.track.original)) state.tracks = [state.music.track];
    updateCount();
    renderTracks();
    renderLocation();
    render();
    return true;
  }

  // =================================================================
  // RESHARE (someone's post/reel → your story, credited and linked)
  // =================================================================

  const reshare = { media: null, bitmap: null, card: null, url: null, story: null };

  /** instagram.com/stories/<username>/<story id>/ → {username, id}. */
  function parseStoryLink(text) {
    const m = String(text || '').match(/instagram\.com\/stories\/([A-Za-z0-9._]+)\/(\d+)/);
    return m && m[1] !== 'highlights' ? { username: m[1], id: m[2] } : null;
  }

  async function loadStoryReshare(target) {
    $.reshareLoad.disabled = true;
    $.resharePublish.disabled = true;
    reshare.media = null;
    reshare.card = null;
    try {
      reshareLog.status('Loading story…');
      const [story, me] = await Promise.all([api.getStory(target.username, target.id), api.currentUser()]);
      const own = story.owner.id && story.owner.id === String(me.id);
      const mentioned = story.mentionIds.includes(String(me.id));
      story.own = Boolean(own);
      story.allowed = story.own || mentioned;
      reshare.story = story;
      if (reshare.url) URL.revokeObjectURL(reshare.url);
      reshare.url = null;
      $.reshareImg.src = story.thumb || '';
      $.reshareOwner.textContent = `@${story.owner.username} · story · ${story.resources[0]?.kind === 'video' ? 'video' : 'photo'}`;
      $.reshareCaption.textContent = '';
      $.reshareStatus.textContent = own
        ? 'This is your own story.'
        : mentioned
          ? `@${story.owner.username} mentioned you, so you can add it to your story.`
          : `Instagram only lets you reshare a story that mentions you. @${story.owner.username} didn't mention you in this one.`;
      $.reshareStatus.classList.toggle('error-text', !story.allowed);
      $.resharePreview.hidden = false;
      $.reshareStyleField.hidden = true;
      $.resharePublish.textContent = 'Open in Create → Story';
      reshareLog.reset();
      $.resharePublish.disabled = !story.allowed;
    } catch (err) {
      reshareLog.log(explain(err), 'error');
      IGDU.debug.note('story reshare', err);
    } finally {
      $.reshareLoad.disabled = false;
    }
  }

  /** Downloads the story and hands it to Create → Story, with the creator @mentioned as credit. */
  async function openStoryInCreate() {
    const story = reshare.story;
    const res = story?.resources[0];
    if (!story?.allowed || !res) return;
    $.resharePublish.disabled = true;
    reshareLog.reset();
    try {
      reshareLog.status(`Downloading the ${res.kind === 'video' ? 'video' : 'photo'}…`);
      const blob = await dom.fetchBlob(res.url, res.kind === 'video' ? 'video' : 'image');
      const type = ACCEPTED.test(blob.type) ? blob.type : res.kind === 'video' ? 'video/mp4' : 'image/jpeg';
      const file = new File([blob], `story-${story.owner.username}-${story.id}.${res.kind === 'video' ? 'mp4' : 'jpg'}`, { type });
      const credit = story.owner.id && !story.own ? [{ id: story.owner.id, username: story.owner.username, x: 0.5, y: 0.86 }] : [];
      setMode('create');
      setTab('story');
      addFiles([file], [{ people: credit }]);
      reshareLog.reset();
      createLog.reset();
      createLog.log(
        credit.length
          ? `Story from @${story.owner.username} added, with @${story.owner.username} mentioned as credit. Add music or text if you like, then press Share.`
          : 'Your story was added. Add music or text if you like, then press Share.',
      );
    } catch (err) {
      reshareLog.log(explain(err), 'error');
      IGDU.debug.note('story reshare', err);
    } finally {
      $.resharePublish.disabled = !reshare.story?.allowed;
    }
  }

  async function loadReshare(link) {
    const storyTarget = parseStoryLink(link);
    reshareLog.reset();
    reshare.story = null;
    $.resharePublish.textContent = 'Add to your story';
    if (storyTarget) return loadStoryReshare(storyTarget);
    const code = parseCode(link);
    if (!code) {
      reshareLog.log('Paste a link to a post, reel or story, like instagram.com/p/…, instagram.com/reel/… or instagram.com/stories/name/…', 'error');
      return;
    }
    $.reshareLoad.disabled = true;
    $.resharePublish.disabled = true;
    try {
      reshareLog.status('Loading post…');
      const m = await api.getMedia(code);
      if (!m.thumb) throw new Error('This post has no preview image.');
      const blob = await dom.fetchBlob(m.thumb, 'image');
      reshare.bitmap?.close();
      reshare.bitmap = await createImageBitmap(blob);
      reshare.media = m;
      $.reshareOwner.textContent = `@${m.owner.username} · ${m.kind}`;
      $.reshareCaption.textContent = m.caption.length > 140 ? `${m.caption.slice(0, 140)}…` : m.caption;
      $.reshareStatus.textContent = m.canReshare ? 'The creator allows resharing.' : `@${m.owner.username} has turned off resharing for this post.`;
      $.reshareStatus.classList.toggle('error-text', !m.canReshare);
      $.resharePreview.hidden = false;
      $.reshareStyleField.hidden = false;
      await renderResharePreview();
      reshareLog.reset();
      $.resharePublish.disabled = !m.canReshare;
    } catch (err) {
      reshareLog.log(explain(err), 'error');
    } finally {
      $.reshareLoad.disabled = false;
    }
  }

  async function renderResharePreview() {
    if (!reshare.bitmap) return;
    reshare.card = await media.renderReshareCard({ bitmap: reshare.bitmap, username: reshare.media.owner.username, style: $.reshareStyle.value });
    if (reshare.url) URL.revokeObjectURL(reshare.url);
    reshare.url = URL.createObjectURL(reshare.card.blob);
    $.reshareImg.src = reshare.url;
  }

  $.reshareForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loadReshare($.reshareInput.value);
  });
  $.reshareStyle.addEventListener('change', renderResharePreview);
  $.resharePublish.addEventListener('click', async () => {
    if (reshare.story) return openStoryInCreate();
    if (state.busy || !reshare.card || !reshare.media?.canReshare) return;
    state.busy = true;
    $.resharePublish.disabled = true;
    reshareLog.reset();
    try {
      const { card } = reshare;
      const result = await api.publishStory(card, { reshare: { media: reshare.media, box: card.box } }, reshareLog.log);
      reshareLog.link('Added to your story! ', result.url, 'View your story');
    } catch (err) {
      IGDU.debug.note('reshare', err);
      reshareLog.log(explain(err), 'error');
    } finally {
      state.busy = false;
      $.resharePublish.disabled = !reshare.media?.canReshare;
    }
  });

  // =================================================================
  // DOWNLOAD
  // =================================================================

  const dl = { user: null, items: [], selected: new Set(), running: false, cancel: false };

  function setDlRunning(running, label) {
    dl.running = running;
    dl.cancel = false;
    state.busy = running;
    $.dlFind.disabled = running;
    $.dlLoad.disabled = running || !dl.user;
    $.dlGo.disabled = !running && dl.selected.size === 0;
    $.dlGo.textContent = running ? label || 'Stop' : downloadLabel();
  }

  function downloadLabel() {
    const files = dl.items.filter((m) => dl.selected.has(m.id)).reduce((n, m) => n + m.resources.length, 0);
    return files ? `Download ${files} file${files === 1 ? '' : 's'}` : 'Download';
  }

  function renderGrid() {
    $.dlGrid.replaceChildren(
      ...dl.items.map((m) => {
        const selected = dl.selected.has(m.id);
        let badge = 'Photo';
        if (m.kind === 'reel') badge = 'Reel';
        else if (m.kind === 'video') badge = 'Video';
        else if (m.kind === 'carousel') badge = `▣ ${m.resources.length}`;
        return h(
          'li',
          { class: `tile${selected ? ' selected' : ''}` },
          m.thumb ? h('img', { src: m.thumb, alt: (m.highlightTitle || m.caption).slice(0, 80) }) : null,
          h('span', { class: 'badge' }, badge),
          h('span', { class: 'check', 'aria-hidden': 'true' }, selected ? '✓' : ''),
          h(
            'button',
            {
              type: 'button',
              class: 'sel',
              'aria-pressed': String(selected),
              'aria-label': `${badge} ${m.code}${selected ? ', selected' : ''}`,
              onclick: () => {
                if (dl.running) return;
                if (dl.selected.has(m.id)) dl.selected.delete(m.id);
                else dl.selected.add(m.id);
                renderGrid();
              },
            },
          ),
        );
      }),
    );
    $.dlSelectRow.hidden = dl.items.length < 2;
    $.dlSelCount.textContent = `${dl.selected.size} of ${dl.items.length} selected`;
    if (!dl.running) {
      $.dlGo.disabled = dl.selected.size === 0;
      $.dlGo.textContent = downloadLabel();
    }
  }

  async function findDownload() {
    const input = $.dlInput.value.trim();
    downloadLog.reset();
    dl.items = [];
    dl.selected.clear();
    dl.user = null;
    $.dlHead.hidden = true;
    renderGrid();

    const code = parseCode(input);
    const username = code ? null : parseUsername(input);
    if (!code && !username) {
      downloadLog.log('Enter a @username or paste a post/reel link.', 'error');
      return;
    }
    setDlRunning(true, 'Loading…');
    try {
      if (code) {
        const m = await api.getMedia(code);
        dl.items = [m];
        dl.selected.add(m.id);
        downloadLog.log(`@${m.owner.username} · ${m.kind} · ${m.resources.length} file${m.resources.length === 1 ? '' : 's'}`);
        return;
      }
      const user = await api.getUser(username);
      dl.user = user;
      $.dlPic.src = user.pic || '';
      $.dlName.textContent = `@${user.username}${user.verified ? ' ✓' : ''}`;
      $.dlInfo.textContent = [user.fullName, user.postCount != null ? `${user.postCount} posts` : '', user.isPrivate ? 'Private' : ''].filter(Boolean).join(' · ');
      $.dlHead.hidden = false;
      if (user.isPrivate && !user.followedByViewer) {
        downloadLog.log('This account is private. You can only download from private accounts you follow.', 'error');
        return;
      }
    } catch (err) {
      downloadLog.log(explain(err), 'error');
      return;
    } finally {
      setDlRunning(false);
      renderGrid();
    }
    await loadProfileItems();
  }

  async function loadProfileItems() {
    if (!dl.user || dl.running) return;
    const want = media.clamp(Math.round(Number($.dlCount.value) || 24), 1, DOWNLOAD_MAX);
    $.dlCount.value = String(want);
    const filter = $.dlType.value;
    dl.items = [];
    dl.selected.clear();
    renderGrid();
    downloadLog.reset();
    setDlRunning(true);

    if (filter === 'highlights') {
      try {
        await loadHighlights(want);
      } catch (err) {
        downloadLog.log(explain(err), 'error');
      } finally {
        setDlRunning(false);
        renderGrid();
      }
      return;
    }

    let next = null;
    let useClips = filter === 'reels';
    let pages = 0;
    try {
      while (dl.items.length < want && !dl.cancel) {
        let page;
        try {
          page = useClips ? await api.userClipsPage(dl.user.id, next) : await api.userFeedPage(dl.user.id, next);
        } catch (err) {
          if (useClips && pages === 0 && !err.isAuth && !err.isRateLimited) {
            useClips = false; // fall back to filtering the main feed
            continue;
          }
          throw err;
        }
        pages++;
        for (const m of page.items) {
          if (filter === 'posts' && m.kind === 'reel') continue;
          if (filter === 'reels' && m.kind !== 'reel') continue;
          if (dl.items.some((x) => x.id === m.id)) continue;
          dl.items.push(m);
          dl.selected.add(m.id);
          if (dl.items.length >= want) break;
        }
        renderGrid();
        downloadLog.status(`Found ${dl.items.length} of ${want}…`);
        if (!page.next) break;
        next = page.next;
        await sleep(PAGE_DELAY_MS); // pace requests so Instagram doesn't flag the account
      }
      downloadLog.status(
        dl.items.length < want && !dl.cancel ? `Found ${dl.items.length} (that's everything available).` : `Found ${dl.items.length}.`,
      );
    } catch (err) {
      downloadLog.log(explain(err), 'error');
    } finally {
      setDlRunning(false);
      renderGrid();
    }
  }

  async function loadHighlights(want) {
    const tray = await api.highlights(dl.user.id);
    if (!tray.length) {
      downloadLog.status('This account has no story highlights.');
      return;
    }
    downloadLog.status(`${tray.length} highlight${tray.length === 1 ? '' : 's'}. Loading items…`);
    for (let i = 0; i < tray.length && dl.items.length < want && !dl.cancel; i += 3) {
      const batch = tray.slice(i, i + 3);
      const byReel = await api.reelsMedia(batch.map((t) => t.id));
      for (const t of batch) {
        const list = byReel[t.id] || byReel[t.id.replace(/^highlight:/, '')] || [];
        for (const m of list) {
          if (dl.items.length >= want) break;
          if (dl.items.some((x) => x.id === m.id)) continue;
          m.highlightTitle = t.title;
          dl.items.push(m);
          dl.selected.add(m.id);
        }
      }
      renderGrid();
      downloadLog.status(`Found ${dl.items.length}…`);
      if (i + 3 < tray.length) await sleep(PAGE_DELAY_MS);
    }
    downloadLog.status(`Found ${dl.items.length} highlight item${dl.items.length === 1 ? '' : 's'}.`);
  }

  function filenameFor(m, res, index) {
    const date = m.takenAt ? m.takenAt.toISOString().slice(0, 10) : 'undated';
    let ext = (new URL(res.url).pathname.match(/\.(jpe?g|png|webp|heic|mp4|mov)$/i) || [])[1];
    ext = ext ? ext.toLowerCase().replace('jpeg', 'jpg') : res.kind === 'video' ? 'mp4' : 'jpg';
    const owner = (m.owner.username || 'unknown').replace(/[^\w.]+/g, '_');
    const suffix = m.resources.length > 1 ? `_${index + 1}` : '';
    if (m.highlightTitle) {
      const title = m.highlightTitle.replace(/[^\w.\-]+/g, '_').slice(0, 40) || 'highlight';
      return `Instagram/${owner}/highlights/${title}/${date}_${m.id}${suffix}.${ext}`;
    }
    return `Instagram/${owner}/${date}_${m.code || m.id}${suffix}.${ext}`;
  }

  async function downloadSelected() {
    if (dl.running) {
      dl.cancel = true;
      return;
    }
    const queue = [];
    for (const m of dl.items) {
      if (!dl.selected.has(m.id)) continue;
      m.resources.forEach((res, i) => queue.push({ url: res.url, filename: filenameFor(m, res, i) }));
    }
    if (!queue.length) return;
    downloadLog.reset();
    setDlRunning(true);
    let ok = 0;
    let failed = 0;
    try {
      for (const [i, job] of queue.entries()) {
        if (dl.cancel) break;
        downloadLog.status(`Saving ${i + 1} of ${queue.length}…`);
        downloadLog.progress(i / queue.length);
        const res = await IGDU.ext.send({ type: 'IGDU_DOWNLOAD', ...job });
        if (res?.error) {
          failed++;
          downloadLog.log(`${job.filename.split('/').pop()}: ${res.error}`, 'error');
        } else ok++;
        await sleep(250);
      }
      downloadLog.progress(null);
      downloadLog.link(
        `${dl.cancel ? 'Stopped. ' : ''}Saved ${ok} file${ok === 1 ? '' : 's'} to Downloads/Instagram${failed ? ` (${failed} failed)` : ''}.`,
        null,
      );
    } finally {
      setDlRunning(false);
      renderGrid();
    }
  }

  $.dlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    findDownload();
  });
  $.dlLoad.addEventListener('click', loadProfileItems);
  $.dlGo.addEventListener('click', downloadSelected);
  $.dlAll.addEventListener('click', () => {
    dl.items.forEach((m) => dl.selected.add(m.id));
    renderGrid();
  });
  $.dlNone.addEventListener('click', () => {
    dl.selected.clear();
    renderGrid();
  });

  // ---------------------------------------------------------------- init

  IGDU.ui = {
    openReshare(link) {
      openPanel('reshare');
      $.reshareInput.value = link;
      loadReshare(link);
    },
    loadDraft,
  };

  IGDU.shell = {
    addView,
    openPanel,
    setMode,
    explain,
    errorDetails,
    isBusy: () => state.busy,
    setBusy(busy) {
      state.busy = busy;
      $.modesNav.querySelectorAll('button').forEach((b) => (b.disabled = busy && b.dataset.mode !== state.mode));
    },
    root,
  };

  setMode('create');
  renderLocation();
  render();
})();

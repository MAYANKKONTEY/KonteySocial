/*
 * Media engine: framing/cropping/adjusting photos and videos to Instagram shapes,
 * mention stickers, reshare cards, and real-time MP4 rendering (canvas + MediaRecorder).
 */
(() => {
  'use strict';

  const IGDU = (globalThis.IGDU = globalThis.IGDU || {});

  const FEED_MIN_ASPECT = 4 / 5;
  const FEED_MAX_ASPECT = 1.91;
  const STORY_ASPECT = 9 / 16;
  const OUTPUT_WIDTH = 1080;
  const MAX_OUTPUT_HEIGHT = 1920;
  const FPS = 30;
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

  /** Aspect presets per target. 'original' = the media's own shape (clamped to what Instagram allows). */
  const ASPECT_PRESETS = {
    feed: [
      ['Original', 'original'],
      ['1:1', 1],
      ['4:5', 4 / 5],
      ['1.91:1', 1.91],
    ],
    reel: [
      ['Original', 'original'],
      ['9:16', STORY_ASPECT],
      ['4:5', 4 / 5],
      ['1:1', 1],
    ],
    story: [],
  };

  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const clampFeedAspect = (a) => clamp(a, FEED_MIN_ASPECT, FEED_MAX_ASPECT);
  const normRotation = (r) => (((r || 0) % 360) + 360) % 360;

  function defaultEdits() {
    return {
      aspect: null,
      fit: 'fit', // 'fit' = whole picture visible, 'fill' = crop to fill the frame
      zoom: 1,
      panX: 0,
      panY: 0,
      rotate: 0,
      flip: false,
      brightness: 100,
      contrast: 100,
      saturation: 100,
      trimStart: 0,
      trimEnd: null,
    };
  }

  const withDefaults = (edits) => ({ ...defaultEdits(), ...(edits || {}) });

  /** True when nothing but aspect/fit changed (aspect changes are detected by comparing frame shapes). */
  function isNeutralEdits(edits) {
    const d = defaultEdits();
    const e = withDefaults(edits);
    return ['zoom', 'panX', 'panY', 'rotate', 'flip', 'brightness', 'contrast', 'saturation', 'trimStart', 'trimEnd'].every(
      (k) => e[k] === d[k],
    );
  }

  const rotatedAspect = (aspect, rotate) => (normRotation(rotate) % 180 ? 1 / aspect : aspect);

  /** The output frame shape for a target ('feed' | 'reel' | 'story'). `natural` is rotation-aware. */
  function frameAspect(target, edits, natural, kind) {
    const e = withDefaults(edits);
    if (target === 'story') return STORY_ASPECT;
    const picked = e.aspect === 'original' ? natural : e.aspect;
    if (target === 'reel') return clamp(picked ?? (kind === 'image' ? STORY_ASPECT : natural), STORY_ASPECT, FEED_MAX_ASPECT);
    return clampFeedAspect(picked ?? natural);
  }

  function trimRange(edits, durationSec) {
    const e = withDefaults(edits);
    const start = clamp(e.trimStart || 0, 0, Math.max(0, durationSec - 0.5));
    const end = e.trimEnd == null ? durationSec : clamp(e.trimEnd, start + 0.5, durationSec);
    return [start, end];
  }

  function makeCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function sizeForAspect(aspect) {
    let width = OUTPUT_WIDTH;
    let height = width / aspect;
    if (height > MAX_OUTPUT_HEIGHT) {
      height = MAX_OUTPUT_HEIGHT;
      width = height * aspect;
    }
    return { width: even(width), height: even(height) };
  }

  function toJpeg(canvas, quality = 0.92) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode JPEG'))), 'image/jpeg', quality);
    });
  }

  /** Where the source lands inside a W×H frame for the given edits. */
  function layout(srcW, srcH, W, H, edits) {
    const e = withDefaults(edits);
    const rot = normRotation(e.rotate);
    const rw = rot % 180 ? srcH : srcW;
    const rh = rot % 180 ? srcW : srcH;
    const base = e.fit === 'fill' ? Math.max(W / rw, H / rh) : Math.min(W / rw, H / rh);
    const scale = base * e.zoom;
    const maxX = Math.abs(rw * scale - W) / 2;
    const maxY = Math.abs(rh * scale - H) / 2;
    return { rot, scale, maxX, maxY, cx: W / 2 + e.panX * maxX, cy: H / 2 + e.panY * maxY };
  }

  function drawSource(ctx, src, srcW, srcH, cx, cy, scale, rot, flip) {
    ctx.save();
    ctx.translate(cx, cy);
    if (rot) ctx.rotate((rot * Math.PI) / 180);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(src, (-srcW * scale) / 2, (-srcH * scale) / 2, srcW * scale, srcH * scale);
    ctx.restore();
  }

  /** Draws an edited photo/video frame into W×H. fill: 'blur' | 'white' | 'black'. */
  function drawFrame(ctx, src, srcW, srcH, W, H, edits, fill = 'black') {
    const e = withDefaults(edits);
    const L = layout(srcW, srcH, W, H, e);
    const adjust =
      e.brightness !== 100 || e.contrast !== 100 || e.saturation !== 100
        ? `brightness(${e.brightness}%) contrast(${e.contrast}%) saturate(${e.saturation}%)`
        : '';
    ctx.save();
    ctx.fillStyle = fill === 'white' ? '#fff' : '#000';
    ctx.fillRect(0, 0, W, H);
    if (fill === 'blur') {
      const cover = layout(srcW, srcH, W, H, { ...e, fit: 'fill', zoom: 1, panX: 0, panY: 0 });
      ctx.filter = `blur(${Math.round(W * 0.045)}px) brightness(0.75) ${adjust}`.trim();
      drawSource(ctx, src, srcW, srcH, cover.cx, cover.cy, cover.scale * 1.1, cover.rot, e.flip);
    }
    ctx.filter = adjust || 'none';
    drawSource(ctx, src, srcW, srcH, L.cx, L.cy, L.scale, L.rot, e.flip);
    ctx.restore();
  }

  /** Story mention sticker. Returns its normalized box {x, y (centre), width, height}. */
  function drawMention(ctx, W, H, person) {
    const size = Math.round(W * 0.042);
    const text = `@${person.username}`.toUpperCase();
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    const w = ctx.measureText(text).width + size * 1.1;
    const h = size * 1.8;
    const cx = clamp(person.x, 0, 1) * W;
    const cy = clamp(person.y, 0, 1) * H;
    ctx.shadowColor = 'rgba(0,0,0,.25)';
    ctx.shadowBlur = size * 0.4;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h * 0.22);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#d6246e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + size * 0.05);
    ctx.restore();
    return { x: cx / W, y: cy / H, width: w / W, height: h / H };
  }

  /** Photo tag label (editor preview only; Instagram shows tags itself when tapped). */
  function drawTag(ctx, W, H, person) {
    const size = Math.round(W * 0.034);
    const text = person.username;
    ctx.save();
    ctx.font = `600 ${size}px ${FONT}`;
    const w = ctx.measureText(text).width + size * 1.2;
    const h = size * 1.9;
    const cx = clamp(person.x, 0, 1) * W;
    const cy = clamp(person.y, 0, 1) * H;
    ctx.fillStyle = 'rgba(0,0,0,.8)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - h / 2 - size * 0.45);
    ctx.lineTo(cx - size * 0.45, cy - h / 2 + 1);
    ctx.lineTo(cx + size * 0.45, cy - h / 2 + 1);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, size * 0.35);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
    ctx.restore();
    return { x: cx / W, y: cy / H, width: w / W, height: h / H };
  }

  /** Link sticker: a white pill with 🔗 and the link's host. Returns the normalized box. */
  function drawLink(ctx, W, H, link) {
    const size = Math.round(W * 0.038);
    let label = link.label || '';
    if (!label) {
      try {
        label = new URL(link.url).hostname.replace(/^www\./, '');
      } catch {
        label = link.url;
      }
    }
    label = label.toUpperCase().slice(0, 32);
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    const text = `🔗 ${label}`;
    const w = ctx.measureText(text).width + size * 1.4;
    const h = size * 2;
    const cx = clamp(link.x ?? 0.5, 0, 1) * W;
    const cy = clamp(link.y ?? 0.8, 0, 1) * H;
    ctx.shadowColor = 'rgba(0,0,0,.25)';
    ctx.shadowBlur = size * 0.4;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h * 0.25);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#1a73e8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + size * 0.05);
    ctx.restore();
    return { x: cx / W, y: cy / H, width: w / W, height: h / H };
  }

  async function loadBitmap(file) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      throw new Error(`Can't read image "${file.name || 'image'}". Use JPEG, PNG or WebP.`);
    }
  }

  /**
   * Upload-ready JPEG. target: 'feed' | 'story'. `aspect` forces the frame (carousels).
   * `mentions` ([{id, username, x, y}]) are drawn as story stickers and returned with boxes.
   */
  async function prepareImage(file, { target = 'feed', aspect, fill = 'blur', edits, mentions = [], links = [] } = {}) {
    const bitmap = await loadBitmap(file);
    try {
      const e = withDefaults(edits);
      const natural = rotatedAspect(bitmap.width / bitmap.height, e.rotate);
      const finalAspect = aspect || frameAspect(target, e, natural, 'image');
      const { width, height } = sizeForAspect(finalAspect);
      const canvas = makeCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      drawFrame(ctx, bitmap, bitmap.width, bitmap.height, width, height, e, fill);
      const placed = mentions.map((m) => ({ ...m, box: drawMention(ctx, width, height, m) }));
      const placedLinks = links.map((l) => ({ ...l, box: drawLink(ctx, width, height, l) }));
      const blob = await toJpeg(canvas);
      return { kind: 'image', blob, width, height, mentions: placed, links: placedLinks };
    } finally {
      bitmap.close();
    }
  }

  async function imageAspect(file) {
    const bitmap = await loadBitmap(file);
    const aspect = bitmap.width / bitmap.height;
    bitmap.close();
    return aspect;
  }

  function waitFor(target, event, errorMessage) {
    return new Promise((resolve, reject) => {
      const ok = () => {
        target.removeEventListener('error', bad);
        resolve();
      };
      const bad = () => {
        target.removeEventListener(event, ok);
        reject(new Error(errorMessage));
      };
      target.addEventListener(event, ok, { once: true });
      target.addEventListener('error', bad, { once: true });
    });
  }

  /** Loads a video element from a File/Blob URL, ready to draw. */
  async function loadVideo(url, name = 'video') {
    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    video.muted = true;
    const unreadable = `Can't read video "${name}". Use MP4 (H.264/AAC) or MOV.`;
    const loaded = waitFor(video, 'loadeddata', unreadable);
    video.src = url;
    await loaded;
    if (!video.videoWidth || !Number.isFinite(video.duration)) throw new Error(unreadable);
    return video;
  }

  async function seekVideo(video, time) {
    if (Math.abs(video.currentTime - time) < 0.01) return;
    const seeked = waitFor(video, 'seeked', 'Seeking failed');
    video.currentTime = time;
    await seeked;
  }

  /** Reads duration/dimensions and grabs a JPEG cover frame. */
  async function probeVideo(file) {
    const url = URL.createObjectURL(file);
    let video;
    try {
      video = await loadVideo(url, file.name);
      await seekVideo(video, Math.min(0.5, video.duration / 2));
      const width = video.videoWidth;
      const height = video.videoHeight;
      const coverSize = sizeForAspect(width / height);
      const canvas = makeCanvas(coverSize.width, coverSize.height);
      canvas.getContext('2d').drawImage(video, 0, 0, coverSize.width, coverSize.height);
      const cover = await toJpeg(canvas);
      return { durationMs: Math.round(video.duration * 1000), width, height, aspect: width / height, cover };
    } finally {
      if (video) {
        video.removeAttribute('src');
        video.load();
      }
      URL.revokeObjectURL(url);
    }
  }

  function pickRecorderMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    const candidates = [
      'video/mp4;codecs="avc1.640028,mp4a.40.2"',
      'video/mp4;codecs="avc1.42E01F,mp4a.40.2"',
      'video/mp4;codecs=avc1,mp4a',
      // Linux Chrome has no AAC encoder: keep H.264 video, fall back to Opus audio.
      'video/mp4;codecs="avc1.42E01F,opus"',
      'video/mp4;codecs=avc1,opus',
      'video/mp4',
    ];
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || null;
  }

  const canRenderMp4 = () => Boolean(pickRecorderMime());

  /**
   * Renders an edited photo or video (optionally with music and mention stickers) into an MP4.
   * Runs in real time, so the tab must stay visible.
   *
   * source: { type: 'image', bitmap } | { type: 'video', file }
   * music:  { buffer: AudioBuffer, startSec, volume } | null
   * durationSec: length for photos; videos use their (trimmed) length, capped by maxDurationSec.
   */
  async function renderVideo({
    source,
    music = null,
    width,
    height,
    durationSec,
    maxDurationSec,
    originalVolume = 1,
    fill = 'black',
    edits,
    mentions = [],
    links = [],
    audioCtx,
    onProgress,
  }) {
    const mimeType = pickRecorderMime();
    if (!mimeType) throw new Error('This browser cannot record MP4 video. Update to Chrome 126 or newer.');

    const e = withDefaults(edits);
    width = even(width);
    height = even(height);
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const videoStream = canvas.captureStream(FPS);
    const audioDest = audioCtx.createMediaStreamDestination();

    // A silent bed guarantees the MP4 always has an audio track, even for photo-only videos.
    const silence = audioCtx.createConstantSource();
    silence.offset.value = 0;
    silence.connect(audioDest);
    silence.start();

    let video = null;
    let videoUrl = null;
    let musicNode = null;

    const cleanup = () => {
      for (const node of [musicNode, silence]) {
        try {
          node?.stop();
        } catch {
          /* already stopped */
        }
      }
      videoStream.getTracks().forEach((t) => t.stop());
      audioDest.stream.getTracks().forEach((t) => t.stop());
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };

    try {
      let startSec = 0;
      let endSec = durationSec;
      if (source.type === 'video') {
        videoUrl = URL.createObjectURL(source.file);
        video = await loadVideo(videoUrl, source.file.name);
        [startSec, endSec] = trimRange(e, video.duration);
        if (originalVolume > 0) {
          video.muted = false;
          const gain = audioCtx.createGain();
          gain.gain.value = originalVolume;
          audioCtx.createMediaElementSource(video).connect(gain).connect(audioDest);
        }
        await seekVideo(video, startSec);
      }
      if (maxDurationSec) endSec = Math.min(endSec, startSec + maxDurationSec);
      const total = endSec - startSec;
      if (!(total > 0)) throw new Error('Nothing to render: duration is zero.');

      if (music) {
        musicNode = audioCtx.createBufferSource();
        musicNode.buffer = music.buffer;
        const gain = audioCtx.createGain();
        gain.gain.value = music.volume ?? 1;
        musicNode.connect(gain).connect(audioDest);
      }

      let placed = [];
      let placedLinks = [];
      const draw = () => {
        if (video) drawFrame(ctx, video, video.videoWidth, video.videoHeight, width, height, e, fill);
        else drawFrame(ctx, source.bitmap, source.bitmap.width, source.bitmap.height, width, height, e, fill);
        placed = mentions.map((m) => ({ ...m, box: drawMention(ctx, width, height, m) }));
        placedLinks = links.map((l) => ({ ...l, box: drawLink(ctx, width, height, l) }));
      };
      draw();
      const cover = await toJpeg(canvas);

      const recorder = new MediaRecorder(
        new MediaStream([...videoStream.getVideoTracks(), ...audioDest.stream.getAudioTracks()]),
        { mimeType, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 },
      );
      const chunks = [];
      recorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      const stopped = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = (ev) => reject(ev.error || new Error('Recording failed'));
      });

      if (audioCtx.state !== 'running') await audioCtx.resume();
      recorder.start(1000);
      const t0 = audioCtx.currentTime;
      if (musicNode) {
        const available = Math.max(0.1, music.buffer.duration - music.startSec);
        musicNode.start(t0, music.startSec, Math.min(total, available));
      }

      await new Promise((resolve, reject) => {
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        if (video) {
          video.addEventListener('ended', finish, { once: true });
          const onFrame = () => {
            draw();
            if (!done) video.requestVideoFrameCallback(onFrame);
          };
          video.requestVideoFrameCallback(onFrame);
          video.play().catch(reject);
        }
        const tick = () => {
          if (done) return;
          if (!video) draw();
          const elapsed = video ? video.currentTime - startSec : audioCtx.currentTime - t0;
          onProgress?.(clamp(elapsed / total, 0, 1));
          if (elapsed >= total) finish();
          else setTimeout(tick, 1000 / FPS);
        };
        tick();
      });

      video?.pause();
      draw();
      recorder.stop();
      await stopped;
      onProgress?.(1);

      const blob = new Blob(chunks, { type: 'video/mp4' });
      if (!blob.size) throw new Error('Rendering produced an empty video.');
      return {
        kind: 'video',
        blob,
        width,
        height,
        durationMs: Math.round(total * 1000),
        cover,
        mimeType,
        mentions: placed,
        links: placedLinks,
      };
    } finally {
      cleanup();
    }
  }

  /**
   * Custom cover JPEG sized like the rendered video: either a frame of the source video at
   * `time` (seconds, with the same edits), or an uploaded photo cropped to fill the frame.
   */
  async function makeCover({ videoFile, imageFile, time = 0, edits, width, height, fill = 'black' }) {
    const canvas = makeCanvas(even(width), even(height));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    if (imageFile) {
      const bitmap = await loadBitmap(imageFile);
      try {
        drawFrame(ctx, bitmap, bitmap.width, bitmap.height, canvas.width, canvas.height, { ...defaultEdits(), fit: 'fill' }, fill);
      } finally {
        bitmap.close();
      }
      return toJpeg(canvas);
    }
    const url = URL.createObjectURL(videoFile);
    let video;
    try {
      video = await loadVideo(url, videoFile.name);
      await seekVideo(video, clamp(time, 0, Math.max(0, video.duration - 0.05)));
      drawFrame(ctx, video, video.videoWidth, video.videoHeight, canvas.width, canvas.height, withDefaults(edits), fill);
      return await toJpeg(canvas);
    } finally {
      if (video) {
        video.removeAttribute('src');
        video.load();
      }
      URL.revokeObjectURL(url);
    }
  }

  /**
   * Story image showing someone's post as a card (like the app's "Add post to your story").
   * Returns the JPEG and the card's normalized box for the tappable sticker.
   */
  async function renderReshareCard({ bitmap, username, style = 'blur' }) {
    const W = 1080;
    const H = 1920;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const bw = bitmap.width;
    const bh = bitmap.height;

    if (style === 'blur') {
      const s = Math.max(W / bw, H / bh) * 1.15;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.filter = 'blur(60px) brightness(0.6)';
      ctx.drawImage(bitmap, (W - bw * s) / 2, (H - bh * s) / 2, bw * s, bh * s);
      ctx.filter = 'none';
    } else if (style === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#4f5bd5');
      g.addColorStop(0.5, '#d62976');
      g.addColorStop(1, '#feda75');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = '#121212';
      ctx.fillRect(0, 0, W, H);
    }

    const a = clamp(bw / bh, STORY_ASPECT, FEED_MAX_ASPECT);
    const header = Math.round(W * 0.085);
    let cardW = W * 0.76;
    let imgH = cardW / a;
    const maxH = H * 0.7;
    if (imgH + header > maxH) {
      imgH = maxH - header;
      cardW = imgH * a;
    }
    const cardH = imgH + header;
    const x = (W - cardW) / 2;
    const y = (H - cardH) / 2;
    const r = W * 0.03;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 40;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, r);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#111';
    ctx.font = `700 ${Math.round(header * 0.4)}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(`@${username}`, x + header * 0.4, y + header / 2, cardW - header * 0.8);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y + header, cardW, imgH, [0, 0, r, r]);
    ctx.clip();
    const s = Math.max(cardW / bw, imgH / bh);
    ctx.drawImage(bitmap, x + (cardW - bw * s) / 2, y + header + (imgH - bh * s) / 2, bw * s, bh * s);
    ctx.restore();

    const blob = await toJpeg(canvas);
    return { kind: 'image', blob, width: W, height: H, box: { x: 0.5, y: 0.5, width: cardW / W, height: cardH / H } };
  }

  IGDU.media = {
    FEED_MIN_ASPECT,
    FEED_MAX_ASPECT,
    STORY_ASPECT,
    ASPECT_PRESETS,
    clamp,
    clampFeedAspect,
    defaultEdits,
    withDefaults,
    isNeutralEdits,
    rotatedAspect,
    frameAspect,
    trimRange,
    sizeForAspect,
    layout,
    drawFrame,
    drawMention,
    drawTag,
    drawLink,
    makeCover,
    loadBitmap,
    loadVideo,
    seekVideo,
    prepareImage,
    imageAspect,
    probeVideo,
    renderVideo,
    renderReshareCard,
    canRenderMp4,
    pickRecorderMime,
  };
})();

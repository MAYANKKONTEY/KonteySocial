/*
 * Media editor modal: crop/resize (aspect, fit/fill, zoom, pan), rotate/flip,
 * brightness/contrast/saturation, video trim, and placing people tags or story mentions.
 */
(() => {
  'use strict';

  const IGDU = globalThis.IGDU;
  const { media, dom } = IGDU;
  const { clamp } = media;

  IGDU.createEditor = function createEditor(container) {
    const r = {};
    const h = dom.makeH(r);
    let s = null; // current session
    let raf = 0;

    const backdrop = h(
      'div',
      { class: 'modal-backdrop', hidden: true, ref: 'backdrop' },
      h(
        'div',
        { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'igdu-editor-title' },
        h(
          'header',
          {},
          h('strong', { id: 'igdu-editor-title', ref: 'title' }, 'Edit'),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cancel', onclick: () => close() }, '×'),
        ),
        h('div', { class: 'stage' }, h('canvas', { ref: 'canvas', 'aria-label': 'Preview. Drag to move, scroll to zoom.' })),
        h('nav', { class: 'tabs', ref: 'toolNav', role: 'tablist' }),
        h('div', { class: 'tool-body', ref: 'toolBody' }),
        h(
          'footer',
          { class: 'modal-foot' },
          h('button', { type: 'button', class: 'btn', onclick: () => resetEdits() }, 'Reset'),
          h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'btn', onclick: () => close() }, 'Cancel'),
          h('button', { type: 'button', class: 'btn primary', onclick: () => save() }, 'Done'),
        ),
      ),
    );
    container.append(backdrop);
    backdrop.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
    });
    const canvas = r.canvas;

    // ------------------------------------------------------------ drawing

    const natural = () => media.rotatedAspect(s.srcW / s.srcH, s.edits.rotate);
    const frame = () => s.lockedAspect || media.frameAspect(s.target, s.edits, natural(), s.item.kind);

    function redraw() {
      raf = 0;
      if (!s) return;
      const W = 540;
      const H = Math.round(W / frame());
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const ctx = canvas.getContext('2d');
      if (s.tool === 'cover' && s.cover?.bitmap) {
        const b = s.cover.bitmap;
        media.drawFrame(ctx, b, b.width, b.height, W, H, { ...media.defaultEdits(), fit: 'fill' }, s.fill);
        s.boxes = [];
        return;
      }
      media.drawFrame(ctx, s.source, s.srcW, s.srcH, W, H, s.edits, s.fill);
      const drawPerson = s.peopleMode === 'mention' ? media.drawMention : media.drawTag;
      s.boxes = s.peopleMode ? s.people.map((p) => drawPerson(ctx, W, H, p)) : [];
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(redraw);
    };

    // ------------------------------------------------------------ pointer

    let drag = null;
    const toNorm = (e) => {
      const rect = canvas.getBoundingClientRect();
      return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    };
    const hitPerson = (x, y) =>
      s.boxes.findIndex((b) => Math.abs(x - b.x) <= b.width / 2 + 0.01 && Math.abs(y - b.y) <= b.height / 2 + 0.01);

    canvas.addEventListener('pointerdown', (e) => {
      if (!s) return;
      const p = toNorm(e);
      if (s.tool === 'cover') return;
      if (s.tool === 'people') {
        const i = hitPerson(p.x, p.y);
        if (i < 0) return;
        drag = { type: 'person', i };
      } else {
        drag = { type: 'pan', x: e.clientX, y: e.clientY };
      }
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!s || !drag) return;
      if (drag.type === 'person') {
        const p = toNorm(e);
        s.people[drag.i].x = clamp(p.x, 0.03, 0.97);
        s.people[drag.i].y = clamp(p.y, 0.03, 0.97);
      } else {
        const rect = canvas.getBoundingClientRect();
        const k = canvas.width / rect.width;
        const L = media.layout(s.srcW, s.srcH, canvas.width, canvas.height, s.edits);
        if (L.maxX > 0.5) s.edits.panX = clamp(s.edits.panX + ((e.clientX - drag.x) * k) / L.maxX, -1, 1);
        if (L.maxY > 0.5) s.edits.panY = clamp(s.edits.panY + ((e.clientY - drag.y) * k) / L.maxY, -1, 1);
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
      schedule();
    });
    const endDrag = () => {
      drag = null;
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!s) return;
        e.preventDefault();
        setZoom(s.edits.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06));
      },
      { passive: false },
    );

    // -------------------------------------------------------------- tools

    function setZoom(z) {
      s.edits.zoom = clamp(Math.round(z * 100) / 100, 0.5, 4);
      if (r.zoom) r.zoom.value = String(s.edits.zoom);
      schedule();
    }

    function slider({ label, min, max, step, value, format, onInput }) {
      const out = h('span', { class: 'count' }, format(value));
      const input = h('input', { type: 'range', min, max, step, value: String(value), 'aria-label': label });
      input.addEventListener('input', () => {
        const v = Number(input.value);
        out.textContent = format(v);
        onInput(v);
      });
      return h('div', { class: 'field' }, h('span', { class: 'label' }, label, out), h('div', { class: 'row' }, input));
    }

    function pills(options, current, onPick) {
      return h(
        'div',
        { class: 'pills' },
        options.map(([label, value]) =>
          h(
            'button',
            {
              type: 'button',
              class: 'pill',
              'aria-pressed': String(current === value),
              onclick: () => onPick(value),
            },
            label,
          ),
        ),
      );
    }

    const TOOLS = {
      crop: () => {
        const presets = s.lockedAspect ? [] : media.ASPECT_PRESETS[s.target] || [];
        const currentAspect = s.edits.aspect ?? (s.target === 'reel' && s.item.kind === 'image' ? media.STORY_ASPECT : 'original');
        const rotateBy = (deg) => {
          s.edits.rotate = (((s.edits.rotate + deg) % 360) + 360) % 360;
          s.edits.panX = 0;
          s.edits.panY = 0;
          schedule();
        };
        return [
          presets.length
            ? h('div', { class: 'field' }, h('span', { class: 'label' }, 'Shape'), pills(presets, currentAspect, (v) => {
                s.edits.aspect = v;
                s.edits.panX = 0;
                s.edits.panY = 0;
                renderTool();
                schedule();
              }))
            : h(
                'p',
                { class: 'small' },
                s.lockedAspect
                  ? 'Every carousel item uses the first item’s shape. Change the shape on item 1.'
                  : 'Stories are always 9:16. Use Fit/Fill, zoom and drag to frame your shot.',
              ),
          h(
            'div',
            { class: 'field' },
            h('span', { class: 'label' }, 'Framing'),
            pills(
              [
                ['Fit (whole picture)', 'fit'],
                ['Fill (crop)', 'fill'],
              ],
              s.edits.fit,
              (v) => {
                s.edits.fit = v;
                s.edits.zoom = 1;
                s.edits.panX = 0;
                s.edits.panY = 0;
                renderTool();
                schedule();
              },
            ),
          ),
          (() => {
            const el = slider({
              label: 'Zoom',
              min: 0.5,
              max: 4,
              step: 0.01,
              value: s.edits.zoom,
              format: (v) => `${Math.round(v * 100)}%`,
              onInput: (v) => setZoom(v),
            });
            r.zoom = el.querySelector('input');
            return el;
          })(),
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn', onclick: () => rotateBy(-90) }, '⟲ Rotate left'),
            h('button', { type: 'button', class: 'btn', onclick: () => rotateBy(90) }, '⟳ Rotate right'),
            h('button', { type: 'button', class: 'btn', onclick: () => ((s.edits.flip = !s.edits.flip), schedule()) }, '⇋ Flip'),
          ),
          h('p', { class: 'small' }, 'Drag the preview to reposition. Scroll on it to zoom.'),
        ];
      },
      adjust: () => [
        slider({ label: 'Brightness', min: 50, max: 150, step: 1, value: s.edits.brightness, format: (v) => `${v - 100 > 0 ? '+' : ''}${v - 100}`, onInput: (v) => ((s.edits.brightness = v), schedule()) }),
        slider({ label: 'Contrast', min: 50, max: 150, step: 1, value: s.edits.contrast, format: (v) => `${v - 100 > 0 ? '+' : ''}${v - 100}`, onInput: (v) => ((s.edits.contrast = v), schedule()) }),
        slider({ label: 'Saturation', min: 0, max: 200, step: 1, value: s.edits.saturation, format: (v) => `${v - 100 > 0 ? '+' : ''}${v - 100}`, onInput: (v) => ((s.edits.saturation = v), schedule()) }),
      ],
      trim: () => {
        const dur = s.source.duration;
        const [start, end] = media.trimRange(s.edits, dur);
        const label = h('span', { class: 'count' });
        const updateLabel = () => {
          const [a, b] = media.trimRange(s.edits, dur);
          label.textContent = `${dom.fmtTime(a * 1000)} – ${dom.fmtTime(b * 1000)} (${(b - a).toFixed(1)} s)`;
        };
        updateLabel();
        const scrub = (t) => media.seekVideo(s.source, t).then(schedule, () => {});
        return [
          h('span', { class: 'label' }, 'Keep', label),
          slider({
            label: 'Start',
            min: 0,
            max: dur,
            step: 0.1,
            value: start,
            format: (v) => dom.fmtTime(v * 1000),
            onInput: (v) => {
              s.edits.trimStart = v > 0.05 ? v : 0;
              updateLabel();
              scrub(media.trimRange(s.edits, dur)[0]);
            },
          }),
          slider({
            label: 'End',
            min: 0,
            max: dur,
            step: 0.1,
            value: end,
            format: (v) => dom.fmtTime(v * 1000),
            onInput: (v) => {
              s.edits.trimEnd = v < dur - 0.05 ? v : null;
              updateLabel();
              scrub(Math.max(0, media.trimRange(s.edits, dur)[1] - 0.05));
            },
          }),
          s.target === 'story' ? h('p', { class: 'small' }, 'Story videos can be up to 60 s.') : null,
        ];
      },
      cover: () => {
        const dur = s.source.duration;
        const [start, end] = media.trimRange(s.edits, dur);
        const useFrame = !s.cover?.file;
        const time = clamp(s.cover?.time ?? start, start, end);
        const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
        fileInput.addEventListener('change', async () => {
          const file = fileInput.files[0];
          if (!file) return;
          try {
            const bitmap = await media.loadBitmap(file);
            s.cover?.bitmap?.close?.();
            s.cover = { file, bitmap };
          } catch (err) {
            alert(err.message);
          }
          renderTool();
          schedule();
        });
        const seekTo = (t) => media.seekVideo(s.source, t).then(schedule, () => {});
        if (useFrame) seekTo(time);
        return [
          h(
            'p',
            { class: 'small' },
            'The cover is the picture people see on your profile grid before the video plays.',
          ),
          useFrame
            ? slider({
                label: 'Pick a frame',
                min: start,
                max: Math.max(start, end - 0.05),
                step: 0.05,
                value: time,
                format: (v) => dom.fmtTime(v * 1000),
                onInput: (v) => {
                  s.cover = { time: v };
                  seekTo(v);
                },
              })
            : h('p', { class: 'small' }, `Using photo: ${s.cover.file.name}`),
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn', onclick: () => fileInput.click() }, '🖼 Upload a cover photo'),
            useFrame
              ? null
              : h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn',
                    onclick: () => {
                      s.cover?.bitmap?.close?.();
                      s.cover = { time: start };
                      renderTool();
                    },
                  },
                  'Use a video frame',
                ),
          ),
          fileInput,
        ];
      },
      people: () => {
        const isMention = s.peopleMode === 'mention';
        const chips = h('div', { class: 'chips' });
        const renderChips = () =>
          chips.replaceChildren(
            ...s.people.map((p, i) =>
              h(
                'span',
                { class: 'chip' },
                `@${p.username}`,
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-label': `Remove ${p.username}`,
                    onclick: () => {
                      s.people.splice(i, 1);
                      renderChips();
                      schedule();
                    },
                  },
                  '×',
                ),
              ),
            ),
          );
        renderChips();
        return [
          h(
            'p',
            { class: 'small' },
            isMention
              ? 'Mentions appear as stickers on your story and notify the person. Drag them on the preview to move.'
              : 'Tagged people show up when viewers tap the photo. Drag a tag on the preview to move it.',
          ),
          dom.userPicker({
            placeholder: isMention ? 'Mention someone' : 'Tag someone',
            onPick: (u) => {
              if (s.people.some((p) => p.id === u.id)) return;
              if (s.people.length >= 20) return;
              const offset = (s.people.length % 5) * 0.08;
              s.people.push({ id: u.id, username: u.username, x: 0.5, y: clamp(0.35 + offset, 0.05, 0.95) });
              renderChips();
              schedule();
            },
          }),
          chips,
        ];
      },
    };

    const TOOL_LABELS = { crop: 'Crop', adjust: 'Adjust', trim: 'Trim', cover: 'Cover', people: 'People' };

    function availableTools() {
      const tools = ['crop', 'adjust'];
      if (s.item.kind === 'video') tools.push('trim');
      if (s.item.kind === 'video' && s.allowCover) tools.push('cover');
      if (s.peopleMode) tools.push('people');
      return tools;
    }

    function renderTool() {
      r.toolNav.replaceChildren(
        ...availableTools().map((t) =>
          h(
            'button',
            { type: 'button', role: 'tab', 'aria-selected': String(s.tool === t), onclick: () => setTool(t) },
            t === 'people' ? (s.peopleMode === 'mention' ? 'Mentions' : 'Tag people') : TOOL_LABELS[t],
          ),
        ),
      );
      r.zoom = null;
      r.toolBody.replaceChildren(...[TOOLS[s.tool]()].flat().filter(Boolean));
      canvas.classList.toggle('people', s.tool === 'people');
    }

    function setTool(tool) {
      s.tool = tool;
      renderTool();
    }

    function resetEdits() {
      if (!s) return;
      s.edits = media.defaultEdits();
      s.cover?.bitmap?.close?.();
      s.cover = null;
      if (s.item.kind === 'video') media.seekVideo(s.source, 0).then(schedule, () => {});
      renderTool();
      schedule();
    }

    // ------------------------------------------------------------ session

    /**
     * open({ item, target: 'feed'|'reel'|'story', lockedAspect, fill, peopleMode: 'tag'|'mention'|null,
     *        allowCover, startTool, title, onSave({ edits, people, cover }) })
     * cover: null | { time } (a frame, seconds) | { file } (an uploaded photo).
     */
    async function open(opts) {
      close();
      const { item } = opts;
      let source;
      let srcW;
      let srcH;
      let videoUrl = null;
      if (item.kind === 'image') {
        source = await media.loadBitmap(item.file);
        srcW = source.width;
        srcH = source.height;
      } else {
        videoUrl = URL.createObjectURL(item.file);
        source = await media.loadVideo(videoUrl, item.file.name);
        srcW = source.videoWidth;
        srcH = source.videoHeight;
        const [start] = media.trimRange(item.edits, source.duration);
        await media.seekVideo(source, start || Math.min(0.1, source.duration / 2));
      }
      s = {
        ...opts,
        source,
        srcW,
        srcH,
        videoUrl,
        edits: media.withDefaults(item.edits),
        people: (item.people || []).map((p) => ({ ...p })),
        cover: item.customCover ? { ...item.customCover } : null,
        boxes: [],
        tool: opts.startTool && (opts.startTool !== 'people' || opts.peopleMode) ? opts.startTool : 'crop',
      };
      if (s.cover?.file) {
        try {
          s.cover.bitmap = await media.loadBitmap(s.cover.file);
        } catch {
          s.cover = null;
        }
      }
      r.title.textContent = opts.title || 'Edit';
      renderTool();
      backdrop.hidden = false;
      redraw();
      canvas.focus?.();
    }

    function release() {
      if (!s) return;
      s.cover?.bitmap?.close?.();
      if (s.item.kind === 'image') s.source.close?.();
      else {
        s.source.removeAttribute('src');
        s.source.load();
        URL.revokeObjectURL(s.videoUrl);
      }
    }

    function close() {
      release();
      s = null;
      drag = null;
      backdrop.hidden = true;
    }

    function save() {
      if (!s) return;
      const { onSave, edits, people } = s;
      const cover = s.cover ? (s.cover.file ? { file: s.cover.file } : { time: s.cover.time }) : null;
      close();
      onSave({ edits, people, cover });
    }

    return { open, close, isOpen: () => Boolean(s) };
  };
})();

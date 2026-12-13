/* Panel + editor styles, applied to the shadow root as a constructed stylesheet (CSP-safe). */
(() => {
  'use strict';
  const IGDU = (globalThis.IGDU = globalThis.IGDU || {});

  IGDU.css = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .root {
      /* Desert theme: cream sand, brown ink, sunset band (matches dashboard.css). */
      --bg: #fff8ee; --bg-2: #ffedd8; --fg: #3d2200; --muted: #7a4e24; --line: #ebcfaf;
      --accent: #7e4300; --accent-fg: #fff8ee; --danger: #b3261e; --ok: #2e6b1f;
      --sunset: linear-gradient(165deg, #ff7b00 0%, #ffa200 55%, #ffd000 100%); --sunset-fg: #2b1600;
      --strip: linear-gradient(90deg, #ffedd8 0 10%, #f3d5b5 0 20%, #e7bc91 0 30%, #d4a276 0 40%, #bc8a5f 0 50%, #a47148 0 60%, #8b5e34 0 70%, #6f4518 0 80%, #603808 0 90%, #583101 0);
      --head: "IGDU Boho", "Amatic SC", "Arial Narrow", sans-serif;
      font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: var(--fg);
    }
    @media (prefers-color-scheme: dark) {
      .root {
        --bg: #241502; --bg-2: #33200a; --fg: #ffedd8; --muted: #d4a276; --line: #5a3a16;
        --accent: #ffa200; --accent-fg: #241502; --danger: #ff8a80; --ok: #8fd694;
        --sunset: linear-gradient(165deg, #6f4518 0%, #583101 60%, #3e2302 100%); --sunset-fg: #ffedd8;
      }
    }
    .root { accent-color: var(--accent); }
    [hidden] { display: none !important; }
    button, input, select, textarea { font: inherit; color: inherit; }
    button { cursor: pointer; }
    button:disabled { cursor: not-allowed; opacity: .55; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    a { color: var(--accent); }

    .launcher {
      position: fixed; right: 20px; bottom: 20px; z-index: 2147483646;
      width: 52px; height: 52px; border-radius: 50%; border: 0;
      display: grid; place-items: center; padding: 0; cursor: pointer;
      background: linear-gradient(160deg, #ff7b00, #ffa200 55%, #ffd000);
      box-shadow: 0 6px 20px rgba(0,0,0,.3), inset 0 0 0 2px rgba(255,255,255,.35);
      transition: transform .15s ease;
    }
    .launcher:hover { transform: scale(1.08); }
    .launcher:focus-visible { outline: 3px solid #ffd000; outline-offset: 3px; }
    .launcher-cat { width: 34px; height: 34px; margin-top: 2px; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='16 20 96 94'%3E%3Cpath fill='%233d2200' d='M24 30 L50 46 Q64 41 78 46 L104 30 L102 66 Q104 104 64 106 Q24 104 26 66 Z'/%3E%3Cpath fill='%23ffd000' d='M38 70 Q47 58 56 70 Q47 80 38 70 Z M72 70 Q81 58 90 70 Q81 80 72 70 Z'/%3E%3Crect x='45.5' y='62' width='3' height='16' rx='1.5' fill='%233d2200'/%3E%3Crect x='79.5' y='62' width='3' height='16' rx='1.5' fill='%233d2200'/%3E%3Cpath fill='%23ff7b00' d='M58 84 L70 84 L64 91 Z'/%3E%3C/svg%3E") center / contain no-repeat; }
    @media (prefers-reduced-motion: reduce) { .launcher { transition: none; } .launcher:hover { transform: none; } }

    .panel {
      position: fixed; top: 12px; right: 12px; bottom: 12px; z-index: 2147483646;
      width: 410px; max-width: calc(100vw - 24px);
      display: flex; flex-direction: column; overflow: hidden;
      background: var(--bg); border: 1px solid var(--line); border-radius: 16px;
      box-shadow: 0 18px 50px rgba(0,0,0,.3);
    }
    .panel > header { position: relative; display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 16px 18px; margin-bottom: 10px; background: var(--sunset); color: var(--sunset-fg); }
    .panel > header::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 5px; background: var(--strip); }
    .panel > header strong { font: 700 30px/1 var(--head); letter-spacing: .02em; }
    .panel > header .ver { font: 600 11px/1 system-ui, sans-serif; letter-spacing: 0; margin-left: 8px; opacity: .8; vertical-align: middle; }
    .stale { margin: 0 16px 10px; padding: 10px 12px; border-radius: 14px; background: #ffc78f; color: #3d2200; display: flex; gap: 10px; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 600; }
    .stale[hidden] { display: none; }
    .stale .btn.primary { background: #3d2200; border-color: #3d2200; color: #ffedd8; }
    .launcher.stale-dot::after { content: ""; position: absolute; top: 2px; right: 2px; width: 14px; height: 14px; border-radius: 50%; background: #c0392b; border: 2px solid #fff; }
    .brand-cat { display: inline-block; width: 30px; height: 30px; margin-right: 8px; vertical-align: -5px; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='16 20 96 94'%3E%3Cpath fill='%233d2200' d='M24 30 L50 46 Q64 41 78 46 L104 30 L102 66 Q104 104 64 106 Q24 104 26 66 Z'/%3E%3Cpath fill='%23ffd000' d='M38 70 Q47 58 56 70 Q47 80 38 70 Z M72 70 Q81 58 90 70 Q81 80 72 70 Z'/%3E%3Crect x='45.5' y='62' width='3' height='16' rx='1.5' fill='%233d2200'/%3E%3Crect x='79.5' y='62' width='3' height='16' rx='1.5' fill='%233d2200'/%3E%3Cpath fill='%23ff7b00' d='M58 84 L70 84 L64 91 Z'/%3E%3C/svg%3E") center / contain no-repeat; }
    .welcome { margin: 0 16px 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 18px; background: var(--bg-2); display: grid; gap: 8px; }
    .welcome[hidden] { display: none; }
    .welcome > strong { font: 700 24px/1 var(--head); color: var(--head-ink, var(--fg)); }
    .welcome ol { margin: 0; padding-left: 20px; display: grid; gap: 4px; font-size: 13px; }
    .welcome .btn { justify-self: start; }
    .panel > header .icon-btn:hover { background: rgba(255, 255, 255, .25); }
    .icon-btn { border: 0; background: transparent; font-size: 22px; line-height: 1; padding: 4px 8px; border-radius: 8px; }
    .icon-btn:hover { background: var(--bg-2); }

    .modes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 0 16px 10px; }
    .modes button { border: 1px solid var(--line); background: var(--bg); border-radius: 999px; padding: 6px 0; font-weight: 600; color: var(--muted); }
    .modes button[aria-selected="true"] { background: var(--fg); border-color: var(--fg); color: var(--bg); }

    .view { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin: 0 16px; padding: 4px; background: var(--bg-2); border-radius: 10px; }
    .tabs button { border: 0; background: transparent; padding: 7px 0; border-radius: 7px; font-weight: 600; color: var(--muted); }
    .tabs button[aria-selected="true"], .tabs button[aria-pressed="true"] { background: var(--bg); color: var(--fg); box-shadow: 0 1px 3px rgba(0,0,0,.12); }

    .body { flex: 1; overflow-y: auto; padding: 12px 16px 16px; display: flex; flex-direction: column; gap: 14px; }
    .hint { margin: 0; color: var(--muted); font-size: 13px; }
    .small { margin: 0; font-size: 12px; color: var(--muted); }
    .link-btn { border: 0; background: none; padding: 0; font: inherit; font-weight: 600; color: var(--fg); text-decoration: underline; cursor: pointer; }
    .error-text { color: var(--danger); }

    .drop {
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
      min-height: 90px; padding: 16px; text-align: center; cursor: pointer;
      border: 2px dashed var(--line); border-radius: 12px; color: var(--muted);
    }
    .drop strong { color: var(--fg); }
    .drop.over { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, transparent); }
    .drop input { display: none; }

    .items, .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .items:empty, .grid:empty { display: none; }
    .item, .tile { position: relative; aspect-ratio: 1; border-radius: 10px; overflow: hidden; background: var(--bg-2); }
    .item img, .item video, .tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .badge { position: absolute; left: 6px; bottom: 6px; background: rgba(0,0,0,.65); color: #fff; font-size: 11px; padding: 2px 6px; border-radius: 6px; }
    .num { position: absolute; left: 6px; top: 6px; background: var(--accent); color: var(--accent-fg); font-size: 11px; font-weight: 700; min-width: 20px; height: 20px; border-radius: 10px; display: grid; place-items: center; }
    .item .tools { position: absolute; right: 4px; top: 4px; display: flex; gap: 3px; }
    .item .tools button { border: 0; width: 24px; height: 24px; border-radius: 12px; background: rgba(0,0,0,.65); color: #fff; font-size: 13px; line-height: 1; }
    .item .flags { position: absolute; right: 6px; bottom: 6px; display: flex; gap: 3px; }
    .item .flags span { background: var(--accent); color: var(--accent-fg); font-size: 10px; font-weight: 700; padding: 2px 5px; border-radius: 5px; }
    .item.error { outline: 2px solid var(--danger); }
    .item .err { position: absolute; inset: auto 0 0 0; background: var(--danger); color: #fff; font-size: 11px; padding: 4px 6px; }

    .tile .sel { position: absolute; inset: 0; border: 0; background: transparent; padding: 0; }
    .tile .check { position: absolute; right: 6px; top: 6px; width: 22px; height: 22px; border-radius: 50%; border: 2px solid #fff; background: rgba(0,0,0,.35); color: #fff; font-size: 13px; display: grid; place-items: center; }
    .tile.selected .check { background: var(--accent); }
    .tile:not(.selected) img { opacity: .4; }

    .field { display: flex; flex-direction: column; gap: 6px; }
    .field > label, .label { font-weight: 600; display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .count { font-weight: 400; color: var(--muted); font-size: 12px; }
    textarea, input[type="search"], input[type="number"], select {
      width: 100%; background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 9px 11px;
    }
    textarea { min-height: 84px; resize: vertical; }
    .row { display: flex; align-items: center; gap: 8px; }
    .row > input[type="range"] { flex: 1; }
    input[type="range"], input[type="checkbox"] { accent-color: var(--accent); }
    .check { display: flex; align-items: center; gap: 8px; }
    .check input { width: 16px; height: 16px; }
    .carousel-music { margin: 0; padding: 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg-2); gap: 10px; }
    .carousel-music legend { padding: 0 6px; }
    .carousel-music .check { align-items: flex-start; font-size: 13px; line-height: 1.4; }
    .carousel-music .check input { margin-top: 2px; flex: none; }
    .carousel-music .check:has(input:disabled) { opacity: .55; }
    details summary { cursor: pointer; font-weight: 600; }
    details .check { margin-top: 8px; }

    .btn { border: 1px solid var(--line); background: var(--bg-2); border-radius: 10px; padding: 8px 12px; font-weight: 600; white-space: nowrap; }
    .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
    .search { display: flex; gap: 6px; }

    .picker { display: flex; flex-direction: column; gap: 6px; }
    .suggest { list-style: none; margin: 0; padding: 4px; border: 1px solid var(--line); border-radius: 10px; max-height: 210px; overflow-y: auto; background: var(--bg); }
    .suggest:empty { display: none; }
    .user-row { display: flex; gap: 10px; align-items: center; width: 100%; border: 0; background: transparent; padding: 6px 8px; border-radius: 8px; text-align: left; }
    .user-row:hover { background: var(--bg-2); }
    .user-row img, .avatar { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; background: var(--line); flex: none; }
    .u-meta { display: flex; flex-direction: column; min-width: 0; }
    .u-meta strong, .u-meta span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chips:empty { display: none; }
    .chip { display: inline-flex; align-items: center; gap: 2px; background: var(--bg-2); border: 1px solid var(--line); border-radius: 999px; padding: 3px 4px 3px 10px; font-size: 13px; }
    .chip button { border: 0; background: transparent; width: 22px; height: 22px; border-radius: 50%; }
    .chip button:hover { background: var(--line); }

    .music { border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .music-head { display: flex; align-items: center; gap: 8px; }
    .tag { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #8a5a00; background: #fff1cc; padding: 2px 6px; border-radius: 6px; }
    .tracks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow-y: auto; }
    .tracks:empty { display: none; }
    .track { display: grid; grid-template-columns: 40px 1fr auto; gap: 10px; align-items: center; padding: 6px; border-radius: 10px; }
    .track:hover, .track.selected { background: var(--bg-2); }
    .track img, .track .cover { width: 40px; height: 40px; border-radius: 6px; object-fit: cover; background: var(--line); }
    .track .meta { min-width: 0; }
    .track .title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .track .artist { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .track .artist.from { font-size: 11px; opacity: .85; }
    .track .title .orig { font-weight: 400; color: var(--muted); font-size: 11px; }
    .track .actions { display: flex; gap: 4px; }
    .track .actions button, .pill { border: 1px solid var(--line); background: var(--bg); border-radius: 8px; padding: 4px 8px; font-size: 12px; font-weight: 600; }
    .selected-track { display: flex; flex-direction: column; gap: 8px; }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .pill { border-radius: 999px; padding: 4px 10px; }
    .pill[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }

    .profile-head { display: flex; gap: 12px; align-items: center; }
    .profile-head img { width: 48px; height: 48px; border-radius: 50%; object-fit: cover; background: var(--line); }
    .reshare-preview { display: flex; gap: 12px; align-items: flex-start; }
    .reshare-preview img { width: 126px; aspect-ratio: 9 / 16; object-fit: cover; border-radius: 10px; background: var(--bg-2); flex: none; }
    .reshare-meta { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .reshare-meta p { overflow-wrap: anywhere; }

    footer.foot { border-top: 1px solid var(--line); padding: 12px 16px 14px; display: flex; flex-direction: column; gap: 10px; }
    .log { list-style: none; margin: 0; padding: 0; max-height: 120px; overflow-y: auto; font-size: 12.5px; display: flex; flex-direction: column; gap: 3px; }
    .log:empty { display: none; }
    .log li { color: var(--muted); }
    .log li.error { color: var(--danger); }
    .log li.ok { color: var(--ok); font-weight: 600; }
    .progress { height: 4px; background: var(--bg-2); border-radius: 2px; overflow: hidden; }
    .progress div { height: 100%; width: 0; background: var(--accent); transition: width .2s; }
    .publish { width: 100%; border: 0; border-radius: 999px; padding: 11px; background: var(--accent); color: var(--accent-fg); font-weight: 700; font-size: 15px; }

    .modal-backdrop { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.6); display: grid; place-items: center; padding: 16px; }
    .modal { width: min(560px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; background: var(--bg); border-radius: 16px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,.4); }
    .modal > header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; }
    .stage { background: #0b0b0c; display: grid; place-items: center; padding: 12px; min-height: 200px; }
    .stage canvas { max-width: 100%; max-height: 44vh; touch-action: none; cursor: grab; border-radius: 4px; display: block; }
    .stage canvas.people { cursor: crosshair; }
    .modal .tabs { margin: 12px 16px 0; }
    .tool-body { padding: 12px 16px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; min-height: 120px; }
    .modal-foot { display: flex; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--line); }
    .spacer { flex: 1; }
    .modal .tabs { grid-template-columns: repeat(auto-fit, minmax(70px, 1fr)); }

    /* v1.2: planner, insights, tools */
    input[type="text"], input[type="url"], input[type="datetime-local"], input[type="time"] {
      width: 100%; background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 9px 11px; min-width: 0;
    }
    input[type="time"] { width: auto; padding: 6px 8px; }
    .row.wrap { flex-wrap: wrap; }
    .row > input[type="text"], .row > input[type="url"], .row > input[type="datetime-local"], .row > input[type="search"] { flex: 1; }
    .row.actions .publish { flex: 1; width: auto; }
    .subpanel { border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 8px; }
    .subpanel[open] { padding-bottom: 10px; }
    .subpanel summary { display: flex; justify-content: space-between; align-items: baseline; }
    .subpanel[open] > summary { margin-bottom: 8px; }
    .subpanel > * + * { margin-top: 8px; }
    .chip .chip-main { width: auto; height: auto; border-radius: 999px; padding: 0 4px 0 0; font-weight: 600; }
    .schedule-box { border: 1px solid var(--line); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
    .schedule-box label { font-weight: 600; }

    .seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 4px; padding: 4px; background: var(--bg-2); border-radius: 10px; }
    .seg button { border: 0; background: transparent; padding: 6px 0; border-radius: 7px; font-weight: 600; color: var(--muted); }
    .seg button[aria-pressed="true"] { background: var(--bg); color: var(--fg); box-shadow: 0 1px 3px rgba(0,0,0,.12); }

    .cal-head { display: flex; align-items: center; justify-content: space-between; }
    .cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; }
    .cal .dow { text-align: center; font-size: 11px; color: var(--muted); font-weight: 600; }
    .cal .day { position: relative; min-height: 46px; border: 1px solid var(--line); border-radius: 8px; padding: 3px; font-size: 11px; background: var(--bg); text-align: left; display: flex; flex-direction: column; gap: 2px; }
    .cal .day.other { opacity: .4; }
    .cal .day.today { border-color: var(--accent); }
    .cal .day[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 12%, var(--bg)); }
    .cal .dots { display: flex; flex-wrap: wrap; gap: 2px; }
    .cal .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
    .cal .dot.posted { background: var(--ok); }
    .cal .dot.failed, .cal .dot.missed { background: var(--danger); }
    .cal .dot.draft { background: var(--muted); }

    .plist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .plist:empty { display: none; }
    .prow { display: grid; grid-template-columns: 56px 1fr; gap: 10px; border: 1px solid var(--line); border-radius: 10px; padding: 8px; }
    .prow img, .prow .ph { width: 56px; height: 56px; border-radius: 8px; object-fit: cover; background: var(--bg-2); display: block; }
    .prow .pmeta { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .prow .pcap { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .prow .row { flex-wrap: wrap; gap: 6px; }
    .prow .row button { padding: 4px 8px; font-size: 12px; }
    .status { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; }
    .status.scheduled { color: var(--accent); }
    .status.posted { color: var(--ok); }
    .status.failed, .status.missed { color: var(--danger); }
    .status.posting, .status.draft { color: var(--muted); }
    .slots { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }

    .stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .stat { border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; }
    .stat b { display: block; font-size: 18px; }
    .stat span { font-size: 12px; color: var(--muted); }
    .bars { display: flex; flex-direction: column; gap: 4px; }
    .bar { display: grid; grid-template-columns: 74px 1fr 52px; gap: 8px; align-items: center; font-size: 12px; }
    .bar .track-bg { height: 10px; background: var(--bg-2); border-radius: 5px; overflow: hidden; }
    .bar .fill { height: 100%; background: var(--accent); border-radius: 5px; }
    .bar.best .fill { background: var(--ok); }
    .bar .v { text-align: right; color: var(--muted); }
    .ulist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 260px; overflow-y: auto; }
    .ulist li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .ulist a { text-decoration: none; }
    .tpl { border: 1px solid var(--line); border-radius: 10px; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
    .tpl textarea { min-height: 60px; }
    .music-src { display: flex; flex-direction: column; gap: 8px; }
    .file-btn { display: inline-flex; justify-content: center; cursor: pointer; }
    .file-btn input { display: none; }
    .predict { margin: 0; font-size: 13px; padding: 6px 10px; border-radius: 10px; background: var(--bg-2); }
    .pred-row { display: grid; grid-template-columns: 78px 1fr auto; gap: 8px; align-items: baseline; font-size: 12.5px; border: 1px solid var(--line); border-radius: 10px; padding: 6px 8px; }
    .s-resolved, .s-waiting, .s-scheduled, .s-failed { font-size: 10.5px; }
    .radar-row { display: grid; grid-template-columns: 52px 1fr; gap: 8px; align-items: start; border: 1px solid var(--line); border-radius: 10px; padding: 8px; }
    .radar-row > .row { grid-column: 2; }
    .score-pill { font-weight: 800; font-size: 14px; text-align: center; border-radius: 8px; padding: 4px 0; background: var(--bg-2); }
    .score-pill.warm { background: #ffe7a8; color: #5c3a00; }
    .score-pill.hot { background: #ffc78f; color: #6b2a00; }
    .plan { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
    .checks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .checks:empty { display: none; }
    .checks li { display: flex; flex-direction: column; gap: 2px; border-left: 3px solid var(--line); padding-left: 8px; }
    .checks li.ok { border-color: var(--ok); }
    .checks li.warn { border-color: #d49b00; }
    .checks li.fail { border-color: var(--danger); }
    .checks .small { overflow-wrap: anywhere; }
  `;
})();

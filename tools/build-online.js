#!/usr/bin/env node
// Builds web/dashboard.html (the online dashboard) from the same files the extension uses.
// Usage: node tools/build-online.js
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const script = (f) => {
  const code = read(f);
  if (/<\/script/i.test(code)) throw new Error(`${f} contains </script>`);
  return `<script>\n${code}\n</script>`;
};
const extra = `
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.steps { margin: 18px 0; padding-left: 22px; display: grid; gap: 6px; max-width: 46em; font-size: 15.5px; }
.action-col { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.top h1 + .sub { margin-top: 10px; }
.status:empty { display: none; }
`;
const html = `<title>Growth dashboard</title>
<meta name="claude:search" content="A private dashboard for Instagram creators that reads the data file exported by the free Desktop Uploader Chrome extension. Upload the file to see followers over time, view predictions checked against real results, a viral radar of outlier reels and reel breakdowns. Looks like a sports results sheet: a sky-blue band of headline figures over clean charts and tables. Also called a creator analytics page or reel performance tracker.">
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Outfit:wght@600&display=swap">
<style>
${read('dashboard.css')}
${extra}
</style>
<div id="root"></div>
${script('src/growth-core.js')}
${script('src/dashboard-view.js')}
${script('web/online.js')}
`;
fs.writeFileSync(path.join(ROOT, 'web/dashboard.html'), html);
console.log(`web/dashboard.html ${(html.length / 1024).toFixed(1)} KB`);

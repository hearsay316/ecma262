// Package out/i18n/zh.html (or index.html) into a printable A4 PDF with bookmarks and TOC.
//
//   node scripts/i18n/pdf.mjs                        # → out/i18n/ECMA-262-zh.pdf
//   node scripts/i18n/pdf.mjs --mode bi              # → out/i18n/ECMA-262-bilingual.pdf
//   node scripts/i18n/pdf.mjs --engine prince        # use prince-books/prince if installed
//   node scripts/i18n/pdf.mjs --out path/to/out.pdf
//
// Default engine uses locally installed Chrome or Edge via CDP Page.printToPDF with
// transferMode: "ReturnAsStream" (handles 800+ page specs cleanly) and generateDocumentOutline: true.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { JSDOM, VirtualConsole } from 'jsdom';
import { REPO, I18N_DIR } from './lib.mjs';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const flag = n => args.includes(n);

const MODE = opt('--mode', 'zh');
if (MODE !== 'zh' && MODE !== 'bi') {
  console.error('error: --mode must be zh or bi');
  process.exit(2);
}
const ENGINE = opt('--engine', 'chrome');
const IN_DIR = path.resolve(REPO, opt('--in-dir', 'out/i18n'));
const IN_HTML = path.resolve(REPO, opt('--in', path.join(IN_DIR, MODE === 'bi' ? 'index.html' : 'zh.html')));
const OUT_PDF = path.resolve(
  REPO,
  opt('--out', path.join(IN_DIR, MODE === 'bi' ? 'ECMA-262-bilingual.pdf' : 'ECMA-262-zh.pdf'))
);
const KEEP_HTML = flag('--keep-html');
const site = JSON.parse(fs.readFileSync(path.join(I18N_DIR, 'site.json'), 'utf8'));

if (!fs.existsSync(IN_HTML)) {
  console.error(`error: input HTML not found: ${IN_HTML}\nRun "node scripts/i18n/build.mjs" first.`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1. Prepare a clean, fast-loading print HTML with hierarchical headings & TOC
// ---------------------------------------------------------------------------
const PRINT_CSS = `
@page {
  size: A4;
  margin: 18mm 13mm 17mm 14mm;
}
html, body {
  background: #fff !important;
  color: #111 !important;
}
body {
  display: block !important;
  margin: 0 !important;
  padding: 0 !important;
  font-size: 9pt !important;
  line-height: 1.55 !important;
  font-family: 'IBM Plex Sans', 'Noto Sans SC', 'Microsoft YaHei', 'PingFang SC', sans-serif !important;
  hyphens: none;
  line-break: strict;
  word-break: break-word;
}
#spec-container {
  max-width: none !important;
  width: 100% !important;
  padding: 0 !important;
  margin: 0 !important;
  overflow: visible !important;
}
#menu, #menu-toggle, #menu-spacer, #shortcuts-help, #i18n-switch {
  display: none !important;
}
#i18n-notice {
  padding: 6pt 10pt !important;
  font-size: 8.5pt !important;
  margin-bottom: 12pt !important;
}
#ecma-logo {
  width: 220px !important;
  max-width: 100%;
}
#metadata-block {
  margin: 12pt 0 !important;
  padding: 7pt 10pt !important;
  font-size: 8.5pt !important;
}
#print-toc {
  break-before: page;
  page-break-before: always;
  break-after: page;
  page-break-after: always;
}
#print-toc > h2 {
  font-size: 15pt;
  margin: 0 0 10pt;
  padding-bottom: 4pt;
  border-bottom: 1pt solid #ccc;
}
#print-toc-list {
  column-count: 2;
  column-gap: 14pt;
  font-size: 8pt;
  line-height: 1.45;
}
#print-toc-list ol {
  list-style: none;
  padding-left: 10pt;
  margin: 0;
}
#print-toc-list > ol {
  padding-left: 0;
}
#print-toc-list > ol > li {
  margin-top: 4pt;
  font-weight: 600;
  break-inside: avoid;
}
#print-toc-list > ol > li > ol > li {
  font-weight: 400;
}
#print-toc-list a {
  color: #164f7a;
  text-decoration: none;
}

/* Chapter page breaks & heading hierarchy */
#spec-container > emu-clause,
#spec-container > emu-annex {
  break-before: page;
  page-break-before: always;
  margin-top: 0 !important;
}
emu-clause, emu-annex, emu-intro {
  margin-top: 12pt !important;
}
h1.title { font-size: 20pt !important; line-height: 1.25 !important; margin: 6pt 0 !important; }
h1.version { font-size: 11pt !important; margin: 4pt 0 !important; }
emu-clause > h1, emu-annex > h1, emu-intro > h1 { font-size: 15pt !important; line-height: 1.3 !important; margin: 0 0 6pt !important; }
emu-clause > h2, emu-annex > h2, emu-intro > h2 { font-size: 12.5pt !important; line-height: 1.3 !important; margin: 10pt 0 4pt !important; }
emu-clause > h3, emu-annex > h3, emu-intro > h3 { font-size: 10.8pt !important; line-height: 1.3 !important; margin: 8pt 0 3pt !important; }
emu-clause > h4, emu-annex > h4, emu-intro > h4 { font-size: 9.8pt !important; line-height: 1.35 !important; margin: 6pt 0 3pt !important; }
emu-clause > h5, emu-annex > h5, emu-intro > h5,
emu-clause > h6, emu-annex > h6, emu-intro > h6 { font-size: 9.2pt !important; line-height: 1.35 !important; margin: 5pt 0 2pt !important; }

h1, h2, h3, h4, h5, h6 {
  break-after: avoid;
  page-break-after: avoid;
}
p { margin: 4pt 0; orphans: 2; widows: 2; }
emu-note {
  padding: 5pt 8pt !important;
  margin: 6pt 0 !important;
  font-size: 8.5pt !important;
  overflow: visible !important;
}
/* Offline highlight.js light theme colors */
.hljs-comment { color: #6a737d; font-style: italic; }
.hljs-keyword, .hljs-selector-tag { color: #859900; }
.hljs-string, .hljs-regexp { color: #2aa198; }
.hljs-number, .hljs-literal { color: #cb4b16; }
.hljs-title, .hljs-built_in { color: #268bd2; }
figure {
  break-inside: avoid;
  page-break-inside: avoid;
  overflow: visible !important;
  margin: 8pt 0 !important;
}
figure img {
  max-width: 100% !important;
  height: auto !important;
}
table {
  max-width: 100% !important;
  font-size: 8pt !important;
  line-height: 1.4 !important;
}
thead {
  display: table-header-group;
}
tr {
  break-inside: avoid;
  page-break-inside: avoid;
}
emu-table td, emu-table th, table.real-table td, table.real-table th {
  padding: 3pt 4pt !important;
}
pre {
  white-space: pre-wrap !important;
  word-break: break-word !important;
  font-size: 8pt !important;
  line-height: 1.4 !important;
  background: #f6f8fa !important;
  padding: 5pt 7pt !important;
  border-radius: 2pt;
  break-inside: avoid;
}
code {
  white-space: pre-wrap !important;
  word-break: break-word !important;
  font-size: 8.4pt !important;
}
pre code {
  white-space: pre-wrap !important;
}
emu-alg ol {
  padding-left: 16pt !important;
  margin: 2pt 0 !important;
}
emu-rhs {
  padding-left: 24pt !important;
  text-indent: -10pt !important;
}
emu-grammar[type='example'] emu-production,
emu-grammar[type='definition'] emu-production {
  margin-left: 14pt !important;
  margin-top: 4pt !important;
  margin-bottom: 4pt !important;
}
emu-eqn {
  margin-left: 18pt !important;
}
a {
  color: #164f7a !important;
}

/* Bilingual print clarity */
html[data-lang='bi'] #spec-container [lang='zh-CN'].i18n {
  margin: 2pt 0 3pt !important;
  padding-left: 6pt !important;
  border-left: 2pt solid #b8c7d8 !important;
  line-height: 1.5 !important;
}
html[data-lang='bi'] #spec-container h1 > [lang='zh-CN'].i18n.i18n-title,
html[data-lang='bi'] #spec-container h2 > [lang='zh-CN'].i18n.i18n-title,
html[data-lang='bi'] #spec-container h3 > [lang='zh-CN'].i18n.i18n-title,
html[data-lang='bi'] #spec-container h4 > [lang='zh-CN'].i18n.i18n-title,
html[data-lang='bi'] #spec-container h5 > [lang='zh-CN'].i18n.i18n-title,
html[data-lang='bi'] #spec-container h6 > [lang='zh-CN'].i18n.i18n-title {
  display: block;
  border-left: 0 !important;
  padding-left: 0 !important;
  margin: 1.5pt 0 0 !important;
  font-size: 0.78em !important;
  font-weight: 500 !important;
  color: #3a4f66 !important;
}
`;

function preparePrintHtml() {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', e => {
    if (!/Could not parse CSS/.test(e.message)) console.error('jsdom:', e.message);
  });
  const dom = new JSDOM(fs.readFileSync(IN_HTML, 'utf8'), { virtualConsole });
  const doc = dom.window.document;

  if (MODE === 'bi') {
    doc.documentElement.setAttribute('data-lang', 'bi');
    doc.title = `${site.docTitleZh}（双语版）`;
  } else {
    doc.documentElement.setAttribute('lang', 'zh-CN');
    doc.title = site.docTitleZh;
  }

  // Extract a clean 2-level TOC from #menu-toc before removing screen chrome.
  const menuToc = doc.querySelector('#menu-toc > ol.toc');
  let tocSection = null;
  if (menuToc) {
    const buildTocOl = (ol, depth) => {
      const outOl = doc.createElement('ol');
      for (const li of ol.children) {
        if (li.tagName !== 'LI') continue;
        const a = li.querySelector(':scope > a[href^="#"]');
        if (!a) continue;
        const outLi = doc.createElement('li');
        const outA = doc.createElement('a');
        outA.setAttribute('href', a.getAttribute('href'));
        outA.textContent = a.textContent.replace(/\s+/g, ' ').trim();
        outLi.appendChild(outA);
        if (depth < 2) {
          const sub = li.querySelector(':scope > ol');
          if (sub && sub.children.length) outLi.appendChild(buildTocOl(sub, depth + 1));
        }
        outOl.appendChild(outLi);
      }
      return outOl;
    };
    tocSection = doc.createElement('nav');
    tocSection.id = 'print-toc';
    const tocHeading = doc.createElement('h2');
    tocHeading.textContent = MODE === 'bi' ? 'Table of Contents / 目录' : '目录';
    const tocWrap = doc.createElement('div');
    tocWrap.id = 'print-toc-list';
    tocWrap.appendChild(buildTocOl(menuToc, 1));
    tocSection.appendChild(tocHeading);
    tocSection.appendChild(tocWrap);
  }

  // Strip interactive chrome and scripts so Chrome loads and paginates swiftly without JS overhead.
  for (const sel of ['#menu', '#menu-toggle', '#menu-spacer', '#shortcuts-help', '#i18n-switch', 'script']) {
    for (const el of [...doc.querySelectorAll(sel)]) el.remove();
  }
  // Remove ecmarkup's Prince-specific print.css link, inline @page copyright margin boxes
  // (which would collide with our CDP footerTemplate), and external CDN highlight.js @import.
  for (const link of [...doc.querySelectorAll('link[rel="stylesheet"]')]) {
    if (/print\.css/i.test(link.getAttribute('href') || '')) link.remove();
  }
  for (const st of [...doc.querySelectorAll('head > style')]) {
    const txt = st.textContent || '';
    if (/@page\s+:left\b/.test(txt) || /@import\s+url\(["']https?:\/\//.test(txt)) {
      st.remove();
    }
  }

  // Insert printable TOC right after #sec-intro (or #metadata-block).
  const container = doc.getElementById('spec-container');
  if (tocSection && container) {
    const afterEl = container.querySelector('#sec-intro') || container.querySelector('#metadata-block');
    if (afterEl && afterEl.nextSibling) container.insertBefore(tocSection, afterEl.nextSibling);
    else container.prepend(tocSection);
  }

  // Convert nested clause <h1> headings into <h1>..<h6> so Chrome's PDF outline is properly nested!
  const fixHeadings = (parent, depth) => {
    for (const child of [...parent.children]) {
      const tag = child.tagName;
      if (tag === 'EMU-CLAUSE' || tag === 'EMU-ANNEX' || tag === 'EMU-INTRO') {
        const h1 = child.querySelector(':scope > h1');
        const level = Math.min(depth, 6);
        if (h1 && level > 1) {
          const h = doc.createElement(`h${level}`);
          for (const a of h1.attributes) h.setAttribute(a.name, a.value);
          while (h1.firstChild) h.appendChild(h1.firstChild);
          h1.replaceWith(h);
        }
        fixHeadings(child, depth + 1);
      } else {
        fixHeadings(child, depth);
      }
    }
  };
  if (container) fixHeadings(container, 1);

  const printStyle = doc.createElement('style');
  printStyle.id = 'i18n-print-css';
  printStyle.textContent = PRINT_CSS;
  doc.head.appendChild(printStyle);

  const printHtmlPath = path.join(IN_DIR, `.print-${MODE}.html`);
  fs.writeFileSync(printHtmlPath, dom.serialize(), 'utf8');
  return printHtmlPath;
}

// ---------------------------------------------------------------------------
// 2. Render PDF via Chrome/Edge CDP (streamed) or Prince
// ---------------------------------------------------------------------------
async function renderWithChrome(htmlPath, outPdf) {
  const browser = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].find(p => p && fs.existsSync(p));
  if (!browser) throw new Error('no Chrome or Edge executable found');

  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = path.join(REPO, 'out', `.chrome-pdf-${process.pid}`);
  fs.mkdirSync(profile, { recursive: true });
  const fileUrl = 'file:///' + path.resolve(htmlPath).replace(/\\/g, '/');

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const chromeArgs = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    'about:blank',
  ];
  const child = spawn(browser, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  // Keep the tail of the browser's stderr: without it a launch failure on CI is invisible.
  let browserStderr = '';
  child.stderr.on('data', d => {
    browserStderr = (browserStderr + d.toString()).slice(-4000);
  });
  child.on('error', e => {
    browserStderr += ' spawn error: ' + e.message;
  });

  let ws;
  try {
    let target;
    for (let i = 0; i < 150 && !target; i++) {
      await sleep(200);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find(t => t.type === 'page');
      } catch {
        /* wait for DevTools port */
      }
    }
    if (!target) throw new Error(`headless browser did not start (${browser}):
${browserStderr}`);

    ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 128 * 1024 * 1024 });
    await new Promise((res, rej) => {
      ws.on('open', res);
      ws.on('error', rej);
    });

    let seq = 0;
    const pending = new Map();
    let loadFired = false;
    ws.on('message', data => {
      const msg = JSON.parse(data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else res(msg.result);
      } else if (msg.method === 'Page.loadEventFired') {
        loadFired = true;
      }
    });
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const id = ++seq;
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send('Page.enable');
    await send('Page.navigate', { url: fileUrl });
    for (let i = 0; i < 3000 && !loadFired; i++) await sleep(100);
    if (!loadFired) throw new Error('timed out waiting for print HTML to load');
    // Wait for web fonts to finish loading before pagination.
    await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', awaitPromise: true });
    await sleep(300);

    const headerTitle =
      MODE === 'bi'
        ? `${site.shortnameZh} · ${site.docTitleZh}（中英双语版）`
        : `${site.shortnameZh} · ${site.docTitleZh}`;
    const headerTemplate =
      `<div style="width:100%;font-size:7.5pt;color:#666;padding:0 14mm;display:flex;justify-content:space-between;font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;">` +
      `<span>${headerTitle}</span><span>非官方译本，以英文原版为准</span></div>`;
    const footerTemplate =
      `<div style="width:100%;font-size:7.5pt;color:#666;padding:0 14mm;display:flex;justify-content:space-between;font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;">` +
      `<span>© Ecma International</span>` +
      `<span>第 <span class="pageNumber"></span> / <span class="totalPages"></span> 页</span></div>`;

    const pdfRes = await send('Page.printToPDF', {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate,
      footerTemplate,
      generateDocumentOutline: true,
      transferMode: 'ReturnAsStream',
    });

    fs.mkdirSync(path.dirname(outPdf), { recursive: true });
    const outStream = fs.createWriteStream(outPdf);
    if (pdfRes.stream) {
      let eof = false;
      while (!eof) {
        const chunk = await send('IO.read', { handle: pdfRes.stream, size: 1024 * 1024 });
        if (chunk.data) {
          const buf = chunk.base64Encoded ? Buffer.from(chunk.data, 'base64') : Buffer.from(chunk.data, 'utf8');
          if (!outStream.write(buf)) await new Promise(r => outStream.once('drain', r));
        }
        eof = !!chunk.eof;
      }
      await send('IO.close', { handle: pdfRes.stream });
    } else if (pdfRes.data) {
      outStream.write(Buffer.from(pdfRes.data, 'base64'));
    }
    await new Promise((res, rej) => {
      outStream.on('finish', res);
      outStream.on('error', rej);
      outStream.end();
    });
  } catch (e) {
    if (browserStderr) console.error('--- browser stderr ---');
    if (browserStderr) console.error(browserStderr);
    throw e;
  } finally {
    if (ws) try { ws.close(); } catch {}
    try { child.kill(); } catch {}
    await sleep(300);
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

function renderWithPrince(htmlPath, outPdf) {
  const bin = ['prince-books', 'prince'].find(cmd => {
    const r = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
    return r.status === 0;
  });
  if (!bin) throw new Error('prince / prince-books is not installed on PATH');
  fs.mkdirSync(path.dirname(outPdf), { recursive: true });
  const r = spawnSync(bin, [htmlPath, '-o', outPdf], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${bin} exited with code ${r.status}`);
}

const t0 = Date.now();
const printHtml = preparePrintHtml();
try {
  if (ENGINE === 'prince') renderWithPrince(printHtml, OUT_PDF);
  else await renderWithChrome(printHtml, OUT_PDF);
} finally {
  if (!KEEP_HTML) fs.rmSync(printHtml, { force: true });
}

const mb = (fs.statSync(OUT_PDF).size / 1048576).toFixed(2);
const sec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`wrote ${path.relative(REPO, OUT_PDF)} (${mb} MB, ${sec}s, engine=${ENGINE})`);

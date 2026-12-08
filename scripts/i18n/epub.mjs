// Package out/i18n/zh.html (or index.html) into a valid EPUB 3 book.
//
//   node scripts/i18n/epub.mjs                       # → out/i18n/ECMA-262-zh.epub
//   node scripts/i18n/epub.mjs --mode bi             # → out/i18n/ECMA-262-bilingual.epub
//   node scripts/i18n/epub.mjs --out path/to/out.epub
//
// Self-contained: parses the built HTML with jsdom, converts custom <emu-*> elements into
// valid XHTML5 with semantic classes, adaptively splits large chapters (~200 KB per file),
// rewrites every internal cross-reference, generates EPUB 3 nav.xhtml + EPUB 2 toc.ncx + OPF,
// bundles SVGs and IBM Plex fonts, and writes a compliant OCF ZIP archive.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { JSDOM, VirtualConsole } from 'jsdom';
import { REPO, I18N_DIR } from './lib.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const MODE = opt('--mode', 'zh');
if (MODE !== 'zh' && MODE !== 'bi') {
  console.error('error: --mode must be zh or bi');
  process.exit(2);
}
const IN_DIR = path.resolve(REPO, opt('--in-dir', 'out/i18n'));
const IN_HTML = path.resolve(REPO, opt('--in', path.join(IN_DIR, MODE === 'bi' ? 'index.html' : 'zh.html')));
const OUT_EPUB = path.resolve(
  REPO,
  opt('--out', path.join(IN_DIR, MODE === 'bi' ? 'ECMA-262-bilingual.epub' : 'ECMA-262-zh.epub'))
);
const SPLIT_LIMIT = Number(opt('--split-kb', '220')) * 1024;
const site = JSON.parse(fs.readFileSync(path.join(I18N_DIR, 'site.json'), 'utf8'));

if (!fs.existsSync(IN_HTML)) {
  console.error(`error: input HTML not found: ${IN_HTML}\nRun "node scripts/i18n/build.mjs" first.`);
  process.exit(1);
}

function upstreamDate() {
  try {
    const ts = Number(execSync('git log -1 --format=%ct -- spec.html', { cwd: REPO }).toString().trim());
    return Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date();
  } catch {
    return new Date();
  }
}
const BUILD_DATE = upstreamDate();
const MODIFIED_ISO = BUILD_DATE.toISOString().replace(/\.\d{3}Z$/, 'Z');

// ---------------------------------------------------------------------------
// Minimal standards-compliant ZIP writer (OCF requires uncompressed mimetype first)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTimeDate(date) {
  const yr = Math.max(1980, date.getUTCFullYear()) - 1980;
  const dosDate = (yr << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const dosTime = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  return { dosTime, dosDate };
}

function writeZip(entries, outPath) {
  const { dosTime, dosDate } = dosTimeDate(BUILD_DATE);
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const crc = crc32(dataBuf);
    const store = !!entry.store;
    const compBuf = store ? dataBuf : zlib.deflateRawSync(dataBuf, { level: 9 });
    const method = store ? 0 : 8;
    const flags = store && entry.name === 'mimetype' ? 0 : 0x0800; // UTF-8 flag (0 for mimetype)

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    chunks.push(lh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.concat([...chunks, cdBuf, eocd]));
}

// ---------------------------------------------------------------------------
// XML / XHTML helpers
// ---------------------------------------------------------------------------
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const PHRASING_PARENTS = new Set([
  'p', 'span', 'a', 'i', 'em', 'b', 'strong', 'code', 'var', 'sub', 'sup', 'ins', 'del', 'dfn', 'figcaption', 'dt',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label', 'small', 's', 'u', 'mark', 'abbr', 'cite', 'q', 'time',
]);
const GLOBAL_ATTRS = new Set(['id', 'class', 'lang', 'title', 'dir', 'role', 'style']);
const TAG_ATTRS = {
  a: new Set(['href', 'rel', 'target']),
  img: new Set(['src', 'alt', 'width', 'height']),
  td: new Set(['colspan', 'rowspan', 'headers']),
  th: new Set(['colspan', 'rowspan', 'scope', 'headers', 'abbr']),
  ol: new Set(['start', 'reversed', 'type']),
  li: new Set(['value']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
};
const DATA_PRESERVED_EMU_ATTRS = new Set([
  'type', 'collapsed', 'example', 'normative-optional', 'legacy', 'oneof', 'optional', 'normative', 'informative',
  'back-matter',
]);

function escXmlText(s) {
  return s
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escXmlAttr(s) {
  return escXmlText(s).replace(/"/g, '&quot;');
}

function decodeFrag(href) {
  const raw = href.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// ---------------------------------------------------------------------------
// 1. Parse source HTML
// ---------------------------------------------------------------------------
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', e => {
  if (!/Could not parse CSS/.test(e.message)) console.error('jsdom:', e.message);
});
const dom = new JSDOM(fs.readFileSync(IN_HTML, 'utf8'), { virtualConsole });
const doc = dom.window.document;

// Capture TOC hierarchy from #menu-toc before removing #menu.
function parseTocList(ol, depth = 1) {
  if (!ol || depth > 3) return [];
  const items = [];
  for (const li of ol.children) {
    if (li.tagName !== 'LI') continue;
    const a = li.querySelector(':scope > a[href^="#"]');
    if (!a) continue;
    const targetId = decodeFrag(a.getAttribute('href'));
    const label = a.textContent.replace(/\s+/g, ' ').trim();
    const subOl = li.querySelector(':scope > ol');
    items.push({ targetId, label, children: parseTocList(subOl, depth + 1) });
  }
  return items;
}
const tocTree = parseTocList(doc.querySelector('#menu-toc > ol.toc'), 1);

// Collect all referenced IDs so we can drop unused ecmarkup _ref_NNNNN IDs.
const referencedIds = new Set();
for (const a of doc.querySelectorAll('#spec-container a[href^="#"]')) {
  referencedIds.add(decodeFrag(a.getAttribute('href')));
}
(function collectTocIds(items) {
  for (const it of items) {
    referencedIds.add(it.targetId);
    collectTocIds(it.children);
  }
})(tocTree);

// Annotate nesting depth on every emu-clause / emu-annex / emu-intro BEFORE splitting.
const container = doc.getElementById('spec-container');
if (!container) throw new Error('missing #spec-container in ' + IN_HTML);

(function markDepth(el, depth) {
  for (const child of el.children) {
    const tag = child.tagName;
    if (tag === 'EMU-CLAUSE' || tag === 'EMU-ANNEX' || tag === 'EMU-INTRO') {
      child.setAttribute('data-depth', String(Math.min(depth, 6)));
      markDepth(child, depth + 1);
    } else {
      markDepth(child, depth);
    }
  }
})(container, 1);

// ---------------------------------------------------------------------------
// 2. Adaptive splitting into chapters (~<= SPLIT_LIMIT each)
// ---------------------------------------------------------------------------
const chapters = []; // { file, id, title, nodes: Element[] }
let chSeq = 0;
const slug = s =>
  (s || 'part')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'part';

function headingTitle(el) {
  const h1 = el.querySelector(':scope > h1');
  if (h1) return h1.textContent.replace(/\s+/g, ' ').trim();
  return el.getAttribute('id') || 'ECMA-262';
}

function addChapter(baseSlug, title, nodes) {
  const idx = String(chSeq++).padStart(3, '0');
  const file = `text/ch${idx}-${slug(baseSlug)}.xhtml`;
  chapters.push({ file, id: `ch${idx}`, title: title || 'ECMA-262', nodes });
}

function splitSection(sec, depth = 0) {
  const rawSize = sec.outerHTML.length;
  const subSections = [...sec.children].filter(
    c => c.tagName === 'EMU-CLAUSE' || c.tagName === 'EMU-ANNEX'
  );
  if (rawSize <= SPLIT_LIMIT || subSections.length === 0 || depth >= 2) {
    addChapter(sec.getAttribute('id') || 'section', headingTitle(sec), [sec]);
    return;
  }

  // Extract lead content (everything before the first child section) into a clone wrapper
  // preserving the section's id, class, tag, and attributes.
  const leadClone = sec.cloneNode(false);
  const firstSub = subSections[0];
  let cur = sec.firstChild;
  const tailAfterLastSub = [];
  while (cur && cur !== firstSub) {
    const next = cur.nextSibling;
    leadClone.appendChild(cur);
    cur = next;
  }
  // Remaining children: direct subsections (and any interspersed non-section nodes).
  const restNodes = [];
  while (cur) {
    const next = cur.nextSibling;
    if (cur.nodeType === 1 || (cur.nodeType === 3 && cur.nodeValue.trim() !== '')) {
      restNodes.push(cur);
    }
    cur = next;
  }

  // Pack lead + initial small subsections if the lead alone is tiny (< 40 KB) and first sub fits.
  let currentNodes = [leadClone];
  let currentSize = leadClone.outerHTML.length;
  let currentSlug = sec.getAttribute('id') || 'section';
  let currentTitle = headingTitle(leadClone);

  const flush = () => {
    if (!currentNodes.length) return;
    addChapter(currentSlug, currentTitle, currentNodes);
    currentNodes = [];
    currentSize = 0;
  };

  for (const node of restNodes) {
    const isSub = node.nodeType === 1 && (node.tagName === 'EMU-CLAUSE' || node.tagName === 'EMU-ANNEX');
    const nodeSize = node.nodeType === 1 ? node.outerHTML.length : node.nodeValue.length;

    if (isSub && nodeSize > SPLIT_LIMIT && depth < 1) {
      flush();
      splitSection(node, depth + 1);
      continue;
    }

    if (currentNodes.length > 0 && currentSize + nodeSize > SPLIT_LIMIT) {
      flush();
      currentSlug = (node.nodeType === 1 && node.getAttribute('id')) || `${sec.getAttribute('id')}-part`;
      currentTitle = isSub ? headingTitle(node) : headingTitle(leadClone);
    }
    if (currentNodes.length === 0) {
      currentSlug = (node.nodeType === 1 && node.getAttribute('id')) || `${sec.getAttribute('id')}-part`;
      currentTitle = isSub ? headingTitle(node) : headingTitle(leadClone);
    }
    currentNodes.push(node);
    currentSize += nodeSize;
  }
  flush();
}

// Gather front matter (everything before the first emu-clause / emu-annex) into chapter 0.
const frontNodes = [];
const topSections = [];
for (const child of [...container.children]) {
  if (child.tagName === 'EMU-CLAUSE' || child.tagName === 'EMU-ANNEX') {
    topSections.push(child);
  } else {
    frontNodes.push(child);
  }
}
const bookTitle = MODE === 'bi' ? `${site.docTitleZh}（双语版）` : site.docTitleZh;
addChapter('front', bookTitle, frontNodes);
for (const sec of topSections) splitSection(sec, 0);

// ---------------------------------------------------------------------------
// 3. Index every surviving ID -> chapter filename (deduplicating per file & globally)
// ---------------------------------------------------------------------------
const idToFile = new Map();
const usedImages = new Set();

for (const ch of chapters) {
  const seenInFile = new Set();
  for (const root of ch.nodes) {
    if (root.nodeType !== 1) continue;
    const all = [root, ...root.querySelectorAll('*')];
    for (const el of all) {
      const id = el.getAttribute('id');
      if (id) {
        if (/^_ref_/.test(id) && !referencedIds.has(id)) {
          el.removeAttribute('id');
        } else if (seenInFile.has(id)) {
          el.removeAttribute('id');
        } else {
          seenInFile.add(id);
          if (!idToFile.has(id)) idToFile.set(id, ch.file);
        }
      }
      if (el.tagName === 'IMG') {
        const src = el.getAttribute('src');
        if (src) {
          const base = path.basename(src);
          usedImages.add(base);
          el.setAttribute('src', `../images/${base}`);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Rewrite internal links & serialize each chapter to valid XHTML5
// ---------------------------------------------------------------------------
let rewrittenLinks = 0;
let unresolvedLinks = 0;

function mapTag(rawTag, el, inPhrasing) {
  if (!rawTag.startsWith('emu-')) {
    if (inPhrasing && rawTag === 'div') {
      return { tag: 'span', extraClass: 'emu-inline-block', nextPhrasing: true };
    }
    return { tag: rawTag, extraClass: null, nextPhrasing: inPhrasing || PHRASING_PARENTS.has(rawTag) };
  }
  if (rawTag === 'emu-clause' || rawTag === 'emu-annex' || rawTag === 'emu-intro') {
    return { tag: 'section', extraClass: rawTag, nextPhrasing: false };
  }
  if (rawTag === 'emu-note') {
    return { tag: 'aside', extraClass: rawTag, nextPhrasing: false };
  }
  if (rawTag === 'emu-alg' || rawTag === 'emu-table' || rawTag === 'emu-figure' || rawTag === 'emu-internal-method-dfns' || rawTag === 'emu-concrete-method-dfns') {
    return { tag: 'div', extraClass: rawTag, nextPhrasing: false };
  }
  if (rawTag === 'emu-eqn') {
    const inline = inPhrasing || el.classList.contains('inline');
    return { tag: inline ? 'span' : 'div', extraClass: rawTag, nextPhrasing: inline };
  }
  if (rawTag === 'emu-grammar' || rawTag === 'emu-production' || rawTag === 'emu-rhs') {
    const inline = inPhrasing || el.classList.contains('inline');
    return { tag: inline ? 'span' : 'div', extraClass: rawTag, nextPhrasing: inline };
  }
  return { tag: 'span', extraClass: rawTag, nextPhrasing: true };
}

function serializeNode(node, currentFile, inPhrasing = false) {
  if (node.nodeType === 3) return escXmlText(node.nodeValue);
  if (node.nodeType !== 1) return '';

  const rawTag = node.tagName.toLowerCase();
  if (rawTag === 'script' || rawTag === 'style' || rawTag === 'button') return '';
  if (node.classList && node.classList.contains('i18n-downloads')) return '';

  const { tag, extraClass, nextPhrasing } = mapTag(rawTag, node, inPhrasing);
  const attrs = [];
  let classVal = node.getAttribute('class') || '';
  if (extraClass) classVal = classVal ? `${extraClass} ${classVal}` : extraClass;
  if (classVal.trim()) attrs.push(`class="${escXmlAttr(classVal.trim())}"`);

  const allowedSpecific = TAG_ATTRS[tag];
  for (const a of node.attributes) {
    const name = a.name.toLowerCase();
    if (name === 'class') continue;
    if (name === 'href' && tag === 'a') {
      let href = a.value;
      if (href === 'multipage/') {
        href = 'https://tc39.es/ecma262/multipage/';
      } else if (href.startsWith('#')) {
        const targetId = decodeFrag(href);
        const targetFile = idToFile.get(targetId);
        if (targetFile) {
          const frag = encodeURIComponent(targetId);
          href = targetFile === currentFile ? `#${frag}` : `${path.basename(targetFile)}#${frag}`;
          rewrittenLinks++;
        } else {
          unresolvedLinks++;
        }
      }
      attrs.push(`href="${escXmlAttr(href)}"`);
      continue;
    }
    if (name === 'lang') {
      attrs.push(`lang="${escXmlAttr(a.value)}"`);
      attrs.push(`xml:lang="${escXmlAttr(a.value)}"`);
      continue;
    }
    if (GLOBAL_ATTRS.has(name) || name.startsWith('data-') || name.startsWith('aria-') || (allowedSpecific && allowedSpecific.has(name))) {
      attrs.push(`${name}="${escXmlAttr(a.value)}"`);
    } else if (rawTag.startsWith('emu-') && DATA_PRESERVED_EMU_ATTRS.has(name)) {
      attrs.push(`data-${name}="${escXmlAttr(a.value)}"`);
    }
  }

  const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';
  if (VOID_ELEMENTS.has(tag)) return `<${tag}${attrStr}/>`;

  let inner = '';
  for (const child of node.childNodes) {
    inner += serializeNode(child, currentFile, nextPhrasing);
  }
  return `<${tag}${attrStr}>${inner}</${tag}>`;
}

function wrapXhtml(title, bodyHtml, extraHtmlAttrs = '') {
  const dataLangAttr = MODE === 'bi' ? ' data-lang="bi"' : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-CN" xml:lang="zh-CN"${dataLangAttr}${extraHtmlAttrs}>
<head>
  <meta charset="UTF-8"/>
  <title>${escXmlText(title)}</title>
  <link rel="stylesheet" type="text/css" href="../styles/epub.css"/>
</head>
<body>
<main id="spec-container">
${bodyHtml}
</main>
</body>
</html>
`;
}

const xhtmlEntries = [];
for (const ch of chapters) {
  const body = ch.nodes.map(n => serializeNode(n, ch.file, false)).join('\n');
  xhtmlEntries.push({
    name: `OEBPS/${ch.file}`,
    data: wrapXhtml(ch.title, body),
  });
}

// ---------------------------------------------------------------------------
// 5. Build EPUB stylesheet (adapted from ecmarkup.css + i18n.css)
// ---------------------------------------------------------------------------
function buildEpubCss() {
  const ecCss = fs.readFileSync(path.join(IN_DIR, 'assets/css/ecmarkup.css'), 'utf8');
  // Take only the content portion of ecmarkup.css (before /* Menu Styles */)
  const menuCut = ecCss.indexOf('/* Menu Styles */');
  let css = menuCut > 0 ? ecCss.slice(0, menuCut) : ecCss;
  // Drop dark-mode @supports blocks so e-readers control light/dark themes cleanly
  css = css.replace(/@supports \(color-scheme: dark\) \{[\s\S]*?\n\}\n/g, '');
  // Rewrite emu-* element selectors to .emu-* class selectors, and emu attributes to data-*
  css = css.replace(/\b(emu-[a-z-]+)\b/g, '.$1');
  css = css.replace(/\[collapsed\]/g, '[data-collapsed]');
  css = css.replace(/\[type=(['"][^'"]+['"])\]/g, '[data-type=$1]');
  // Remove body { display: flex } which breaks EPUB pagination
  css = css.replace(/\bdisplay:\s*flex;\s*\n(\s*word-wrap:)/g, '$1');
  // Drop :has() / :target animations not needed in EPUB
  css = css.replace(/#spec-container :target:focus-within:not\([^)]*\)\s*\{[^}]*\}/g, '');

  const i18nCss = fs.readFileSync(path.join(REPO, 'scripts/i18n/assets/i18n.css'), 'utf8');
  const epubOverrides = `
/* EPUB 3 reading layout overrides */
body {
  display: block;
  margin: 0;
  padding: 0;
  font-size: 1em;
  line-height: 1.65;
  font-family: 'IBM Plex Sans', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  color: #111;
  background: transparent;
}
#spec-container {
  max-width: none;
  padding: 0.5em 0.6em 1.5em;
  margin: 0;
  overflow: visible;
}
#i18n-notice {
  padding: 8px 12px;
  font-size: 0.9em;
}
section.emu-clause,
section.emu-annex,
section.emu-intro {
  display: block;
  margin-top: 1.8em;
}
section[data-depth='1'] > h1 { font-size: 1.65em; line-height: 1.3; margin: 0.4em 0 0.6em; }
section[data-depth='2'] > h1 { font-size: 1.35em; line-height: 1.35; margin: 0.8em 0 0.4em; }
section[data-depth='3'] > h1 { font-size: 1.18em; line-height: 1.35; margin: 0.7em 0 0.35em; }
section[data-depth='4'] > h1 { font-size: 1.08em; line-height: 1.35; margin: 0.6em 0 0.3em; }
section[data-depth='5'] > h1,
section[data-depth='6'] > h1 { font-size: 1em; line-height: 1.35; margin: 0.5em 0 0.25em; }
h1.title { font-size: 1.8em; line-height: 1.25; margin: 0.3em 0; }
h1.version { font-size: 1.15em; margin: 0.2em 0; }
pre {
  overflow-x: auto;
  padding: 0.6em 0.8em;
  background: #f6f8fa;
  border-radius: 4px;
  font-size: 0.85em;
  line-height: 1.5;
}
code {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 0.92em;
}
pre code {
  white-space: pre;
  word-break: normal;
}
table {
  max-width: 100%;
  font-size: 0.9em;
}
figure {
  margin: 1em 0;
  overflow-x: auto;
}
figure img {
  max-width: 100%;
  height: auto;
}
aside.emu-note {
  display: block;
  padding: 0.6em 0.8em;
}
aside.emu-note > span.note {
  display: inline-block;
  font-weight: bold;
  padding-left: 0;
  margin-right: 0.5em;
  margin-bottom: 0.25em;
}
.emu-rhs {
  padding-left: 2.2em;
  text-indent: -1em;
}
span.emu-grammar,
span.emu-production,
span.emu-rhs {
  display: inline;
  padding-left: 0;
  text-indent: 0;
  margin: 0;
}
.emu-alg ol {
  padding-left: 1.8em;
}
span.emu-inline-block {
  display: block;
}
.hljs-comment { color: #6a737d; font-style: italic; }
.hljs-keyword, .hljs-selector-tag { color: #859900; }
.hljs-string, .hljs-regexp { color: #2aa198; }
.hljs-number, .hljs-literal { color: #cb4b16; }
.hljs-title, .hljs-built_in { color: #268bd2; }
nav#toc ol {
  list-style: none;
  padding-left: 1.2em;
}
nav#toc > ol {
  padding-left: 0;
}
nav#toc li {
  margin: 0.2em 0;
}
`;
  return css + '\n' + i18nCss + '\n' + epubOverrides;
}

// ---------------------------------------------------------------------------
// 6. Generate nav.xhtml (EPUB 3), toc.ncx (EPUB 2), content.opf, container.xml
// ---------------------------------------------------------------------------
function renderNavItems(items) {
  if (!items.length) return '';
  let out = '<ol>\n';
  for (const it of items) {
    const f = idToFile.get(it.targetId);
    if (!f) continue;
    const href = `${f}#${encodeURIComponent(it.targetId)}`;
    out += `<li><a href="${escXmlAttr(href)}">${escXmlText(it.label)}</a>`;
    if (it.children.length) out += '\n' + renderNavItems(it.children);
    out += '</li>\n';
  }
  out += '</ol>\n';
  return out;
}

const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-CN" xml:lang="zh-CN">
<head>
  <meta charset="UTF-8"/>
  <title>目录 — ${escXmlText(bookTitle)}</title>
  <link rel="stylesheet" type="text/css" href="styles/epub.css"/>
</head>
<body>
<nav epub:type="toc" id="toc">
  <h1>目录</h1>
  ${renderNavItems(tocTree)}
</nav>
<nav epub:type="landmarks" id="landmarks" hidden="">
  <h2>导航</h2>
  <ol>
    <li><a epub:type="cover" href="${escXmlAttr(chapters[0].file)}">封面与前言</a></li>
    <li><a epub:type="toc" href="nav.xhtml">目录</a></li>
    <li><a epub:type="bodymatter" href="${escXmlAttr(idToFile.get('sec-scope') || chapters[1].file)}">正文</a></li>
  </ol>
</nav>
</body>
</html>
`;

let playOrder = 0;
function renderNcxPoints(items) {
  let out = '';
  for (const it of items) {
    const f = idToFile.get(it.targetId);
    if (!f) continue;
    playOrder++;
    const npId = `np-${playOrder}`;
    const src = `${f}#${encodeURIComponent(it.targetId)}`;
    out += `<navPoint id="${npId}" playOrder="${playOrder}"><navLabel><text>${escXmlText(it.label)}</text></navLabel><content src="${escXmlAttr(src)}"/>`;
    if (it.children.length) out += '\n' + renderNcxPoints(it.children);
    out += '</navPoint>\n';
  }
  return out;
}

const bookUid = `urn:ecma262:zh-CN:${MODE}:${MODIFIED_ISO.slice(0, 10)}`;
const tocNcx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escXmlAttr(bookUid)}"/>
    <meta name="dtb:depth" content="3"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escXmlText(bookTitle)}</text></docTitle>
  <navMap>
    ${renderNcxPoints(tocTree)}
  </navMap>
</ncx>
`;

const manifestItems = [
  `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
  `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
  `<item id="css" href="styles/epub.css" media-type="text/css"/>`,
];
const spineItems = [];
for (const ch of chapters) {
  manifestItems.push(`<item id="${ch.id}" href="${escXmlAttr(ch.file)}" media-type="application/xhtml+xml"/>`);
  spineItems.push(`<itemref idref="${ch.id}"/>`);
}

// Images
const assetEntries = [];
let imgSeq = 0;
for (const imgName of [...usedImages].sort()) {
  const full = path.join(IN_DIR, 'img', imgName);
  if (!fs.existsSync(full)) continue;
  const ext = path.extname(imgName).toLowerCase();
  const mime =
    ext === '.svg' ? 'image/svg+xml' : ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'application/octet-stream';
  manifestItems.push(`<item id="img${String(++imgSeq).padStart(2, '0')}" href="images/${escXmlAttr(imgName)}" media-type="${mime}"/>`);
  assetEntries.push({ name: `OEBPS/images/${imgName}`, data: fs.readFileSync(full) });
}

// Fonts
const fontsDir = path.join(IN_DIR, 'assets/fonts');
let fontSeq = 0;
if (fs.existsSync(fontsDir)) {
  for (const fName of fs.readdirSync(fontsDir).filter(f => f.endsWith('.woff2')).sort()) {
    manifestItems.push(`<item id="font${String(++fontSeq).padStart(2, '0')}" href="fonts/${escXmlAttr(fName)}" media-type="font/woff2"/>`);
    assetEntries.push({ name: `OEBPS/fonts/${fName}`, data: fs.readFileSync(path.join(fontsDir, fName)) });
  }
}

const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escXmlText(bookUid)}</dc:identifier>
    <dc:title>${escXmlText(bookTitle)}</dc:title>
    <dc:language>zh-CN</dc:language>
    ${MODE === 'bi' ? '<dc:language>en</dc:language>' : ''}
    <dc:creator>Ecma International TC39</dc:creator>
    <dc:description>ECMAScript Language Specification (ECMA-262) 非官方简体中文译本，以英文原版为准。</dc:description>
    <dc:rights>This document includes material copied from or derived from ECMA-262. Copyright © Ecma International.</dc:rights>
    <meta property="dcterms:modified">${MODIFIED_ISO}</meta>
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spineItems.join('\n    ')}
  </spine>
</package>
`;

const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;

// ---------------------------------------------------------------------------
// 7. Write EPUB archive
// ---------------------------------------------------------------------------
const entries = [
  { name: 'mimetype', data: 'application/epub+zip', store: true },
  { name: 'META-INF/container.xml', data: containerXml },
  { name: 'OEBPS/content.opf', data: contentOpf },
  { name: 'OEBPS/nav.xhtml', data: navXhtml },
  { name: 'OEBPS/toc.ncx', data: tocNcx },
  { name: 'OEBPS/styles/epub.css', data: buildEpubCss() },
  ...xhtmlEntries,
  ...assetEntries,
];

writeZip(entries, OUT_EPUB);

const sizes = xhtmlEntries.map(e => Buffer.byteLength(e.data, 'utf8'));
const maxKb = Math.round(Math.max(...sizes) / 1024);
const epubMb = (fs.statSync(OUT_EPUB).size / 1048576).toFixed(2);
console.log(
  `wrote ${path.relative(REPO, OUT_EPUB)} (${epubMb} MB): ${chapters.length} chapters (max ${maxKb} KB), ` +
    `${rewrittenLinks} internal links rewritten (${unresolvedLinks} unresolved), ${imgSeq} images, ${fontSeq} fonts`
);

// Build the bilingual and Chinese-only editions from spec.html + i18n/zh-CN/*.zh.txt.
//
//   node scripts/i18n/build.mjs            # → out/i18n/index.html (bilingual, with a language switch)
//                                          #   out/i18n/zh.html    (Chinese only)
//
// Pipeline: inject translations into a copy of the English source → verify the document
// skeleton is unchanged → ecmarkup → post-process (titles, captions, generated sentences,
// language switch) → derive the Chinese-only document.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { JSDOM, VirtualConsole } from 'jsdom';
import ecmarkup from 'ecmarkup';
import ecmarkdown from 'ecmarkdown';
import {
  REPO,
  I18N_DIR,
  sha,
  readSpec,
  extractUnits,
  loadTranslations,
  restoreNewlines,
  skeleton,
} from './lib.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const OUT = path.resolve(REPO, opt('--out', 'out/i18n'));
const ASSETS = path.join(REPO, 'scripts', 'i18n', 'assets');
const site = JSON.parse(fs.readFileSync(path.join(I18N_DIR, 'site.json'), 'utf8'));
const codeCommentsPath = path.join(I18N_DIR, 'code-comments.json');
const codeComments = fs.existsSync(codeCommentsPath)
  ? JSON.parse(fs.readFileSync(codeCommentsPath, 'utf8'))
  : {};

function upstreamDate() {
  try {
    const ts = Number(execSync('git log -1 --format=%ct -- spec.html', { cwd: REPO }).toString().trim());
    return Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date();
  } catch {
    return new Date();
  }
}
const BUILD_DATE = upstreamDate();
const zhDate = d => `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`;

// ---------------------------------------------------------------------------
// 1. inject translations into a copy of the English source
// ---------------------------------------------------------------------------
const src = readSpec();
const { units } = extractUnits(src);
const tr = loadTranslations();
const zhOf = u => {
  const r = tr.get(u.id);
  return r && !r.keep && r.zh.trim() !== '' ? r.zh.trim() : null;
};

const span = zh => `<span class="i18n" lang="zh-CN">${restoreNewlines(zh)}</span>`;
const inserts = [];
const problems = [];
let injectedUnits = 0;
let keptUnits = 0;
for (const u of units) {
  const rec = tr.get(u.id);
  if (rec && rec.keep) keptUnits++;
  const zh = zhOf(u);
  if (!zh) continue;
  injectedUnits++;
  if (u.insertAt == null) continue; // applied after the build: titles, captions, alt, "for" phrases
  for (const oc of u.occurrences) {
    if (oc.insertAt < 0) {
      problems.push(`no insertion point for ${u.id} (${oc.path}): ${u.text.slice(0, 60)}`);
      continue;
    }
    inserts.push({ pos: oc.insertAt, text: span(zh) });
  }
}
if (problems.length) throw new Error(problems.join('\n'));
inserts.sort((a, b) => b.pos - a.pos);
let bi = src;
for (const ins of inserts) {
  if (src.lastIndexOf('<', ins.pos - 1) > src.lastIndexOf('>', ins.pos - 1)) {
    throw new Error(`insertion point inside a tag at offset ${ins.pos}`);
  }
  bi = bi.slice(0, ins.pos) + ins.text + bi.slice(ins.pos);
}

// ---------------------------------------------------------------------------
// 2. the bilingual source must have exactly the original structure
// ---------------------------------------------------------------------------
const a = skeleton(src, true);
const b = skeleton(bi, true);
if (a.length !== b.length || a.some((x, i) => x !== b[i])) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  console.error('skeleton mismatch at', i, '\n  en:', a[i - 1], a[i], a[i + 1], '\n  bi:', b[i - 1], b[i], b[i + 1]);
  throw new Error('bilingual source is not structurally identical to the English source');
}

// ---------------------------------------------------------------------------
// 3. ecmarkup (the English build is only used as a reference for warnings)
// ---------------------------------------------------------------------------
async function buildEcmarkup(source, outfile) {
  const warnings = [];
  const specPath = path.join(REPO, 'spec.html');
  const spec = await ecmarkup.build(
    specPath,
    async p => (path.resolve(p) === path.resolve(specPath) ? source : fs.readFileSync(p, 'utf8')),
    {
      outfile,
      assets: 'external',
      assetsDir: path.join(OUT, 'assets'),
      minify: false,
      date: BUILD_DATE,
      warn: err => warnings.push(err),
      log: () => {},
    }
  );
  return { files: spec.generatedFiles, warnings };
}

const biOut = path.join(OUT, 'index.html');
const countIn = (html, re) => (html.match(re) || []).length;
const INVARIANTS = [
  ['clauses', /<emu-clause\b/g, false],
  ['algorithms', /<emu-alg\b/g, false],
  ['list items', /<li\b/g, false],
  // English terms inside Chinese text get auto-linked too, so the bilingual build can only have more
  ['xrefs', /<emu-xref\b/g, true],
];
const byRule = ws => ws.reduce((m, w) => m.set(w.ruleId, (m.get(w.ruleId) || 0) + 1), new Map());

const srcHash = sha(src);
const enCachePath = path.join(OUT, '.en-cache.json');
let enRef = null;
if (fs.existsSync(enCachePath)) {
  try {
    const cached = JSON.parse(fs.readFileSync(enCachePath, 'utf8'));
    if (cached && cached.srcHash === srcHash) enRef = cached;
  } catch {}
}
if (!enRef) {
  const en = await buildEcmarkup(src, path.join(OUT, 'en.html'));
  const enHtml = en.files.get(path.resolve(path.join(OUT, 'en.html')));
  enRef = {
    srcHash,
    warningTotal: en.warnings.length,
    warningsByRule: Object.fromEntries(byRule(en.warnings)),
    counts: Object.fromEntries(INVARIANTS.map(([name, re]) => [name, countIn(enHtml, re)])),
  };
}

const biBuild = await buildEcmarkup(bi, biOut);
const enWarn = new Map(Object.entries(enRef.warningsByRule));
const biWarn = byRule(biBuild.warnings);
for (const [rule] of new Set([...enWarn.keys(), ...biWarn.keys()])) {
  if ((enWarn.get(rule) || 0) !== (biWarn.get(rule) || 0)) {
    throw new Error(`ecmarkup warning count differs for ${rule}: en=${enWarn.get(rule) || 0} bi=${biWarn.get(rule) || 0}`);
  }
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(enCachePath, JSON.stringify(enRef, null, 2), 'utf8');
fs.writeFileSync(path.join(OUT, 'spec.bi.html'), bi, 'utf8'); // for debugging only
fs.cpSync(path.join(REPO, 'img'), path.join(OUT, 'img'), { recursive: true });
for (const [file, contents] of biBuild.files) {
  if (path.resolve(file) === path.resolve(biOut)) continue;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}
const biHtml = biBuild.files.get(path.resolve(biOut));

// ---------------------------------------------------------------------------
// 4. post-process the built page
// ---------------------------------------------------------------------------
const emd = s => ecmarkdown.fragment(s);
function plain(h) {
  return h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

const titleByClause = new Map();
const titleByText = new Map();
const captionByOwner = new Map();
const forByText = new Map();
const altBySrc = new Map();
for (const u of units) {
  const zh = zhOf(u);
  if (!zh) continue;
  if (u.kind === 'h1') {
    const zhHtml = emd(zh);
    const zhPlain = plain(zhHtml);
    const enPlain = plain(emd(u.text));
    titleByText.set(enPlain, zhPlain);
    for (const oc of u.occurrences) {
      if (oc.clauseId) titleByClause.set(oc.clauseId, { zh: zhHtml, zhPlain, en: enPlain });
    }
  }
  if (u.kind === 'caption') {
    const zhHtml = emd(zh);
    for (const oc of u.occurrences) if (oc.ownerId) captionByOwner.set(oc.ownerId, zhHtml);
  }
  if (u.kind === 'for') forByText.set(plain(emd(u.text)), emd(zh));
  if (u.kind === 'alt') {
    for (const oc of u.occurrences) if (oc.ownerId) altBySrc.set(oc.ownerId, zh);
  }
}

const LAST_SENTENCES = [
  ['It performs the following steps when called:', '调用时执行以下步骤：'],
  ['It is defined piecewise over the following productions:', '按下列产生式分段定义：'],
];
const KIND_ZH = {
  'abstract operation': '抽象操作',
  'host-defined abstract operation': '宿主定义的抽象操作',
  'implementation-defined abstract operation': '实现定义的抽象操作',
  'syntax-directed operation': '语法导向操作',
  'internal method': '内部方法',
  'abstract method': '抽象方法',
};

// Split "A (x), B and C" at top-level separators, ignoring tags and parenthesised types.
function splitList(html) {
  const items = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < html.length; i++) {
    const c = html[i];
    if (c === '<') {
      const j = html.indexOf('>', i);
      cur += html.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (depth === 0) {
      const m = html.slice(i).match(/^(?:, and | and |, )/);
      if (m) {
        items.push(cur);
        cur = '';
        i += m[0].length - 1;
        continue;
      }
    }
    cur += c;
  }
  items.push(cur);
  return items.map(s => s.trim()).filter(Boolean);
}

function zhTakes(html) {
  if (/^no arguments?$/i.test(plain(html))) return '不接收参数';
  const req = [];
  const opt = [];
  for (const it of splitList(html)) {
    let m;
    if ((m = it.match(/^optional arguments? /))) opt.push(it.slice(m[0].length));
    else if ((m = it.match(/^arguments? /))) req.push(it.slice(m[0].length));
    else if (it) (opt.length ? opt : req).push(it);
  }
  if (!req.length && !opt.length) return '不接收参数';
  const join = list => (list.length <= 1 ? list.join('') : list.slice(0, -1).join('、') + ' 和 ' + list[list.length - 1]);
  return (
    (req.length ? `接收参数 ${join(req)}` : '') +
    (opt.length ? `${req.length ? '以及' : '接收'}可选参数 ${join(opt)}` : '')
  );
}

// The sentence ecmarkup generates for a clause with a structured header or a typed methods table, e.g.
// "The abstract operation ToPrimitive takes argument input (an ECMAScript language value) and returns a String. …"
function parsePreamble(html) {
  let m = html.match(
    /^(The (?:(?:host-defined|implementation-defined) )?abstract operation |The syntax-directed operation |The (?:internal|abstract) (?:<emu-xref[^>]*><a[^>]*>)?method(?:<\/a><\/emu-xref>)? )([\s\S]*?) takes ([\s\S]*?)(?: and returns ([\s\S]*?))?\.(\s|<|$)/
  );
  if (m) {
    return { kind: plain(m[1]).replace(/^The /, '').trim(), name: m[2], takes: m[3], returns: m[4] || null, rest: html.slice(m[0].length - m[5].length) };
  }
  m = html.match(/^(The )([\s\S]*?) (internal|concrete) (?:<emu-xref[^>]*><a[^>]*>)?method(?:<\/a><\/emu-xref>)? of ([\s\S]*?) takes ([\s\S]*?)(?: and returns ([\s\S]*?))?\.(\s|<|$)/);
  if (m) {
    return { kind: m[3] + ' method', name: m[2], for: m[4], takes: m[5], returns: m[6] || null, rest: html.slice(m[0].length - m[7].length) };
  }
  return null;
}

function postProcess(html, mode) {
  // jsdom cannot parse parts of ecmarkup's CSS; that only affects its in-memory CSSOM, not the output
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', e => {
    if (!/Could not parse CSS/.test(e.message)) console.error('jsdom:', e.message);
  });
  const dom = new JSDOM(html, { virtualConsole });
  const { document: doc } = dom.window;
  const zhSpan = (cls, htmlText) => {
    const s = doc.createElement('span');
    s.className = cls ? 'i18n ' + cls : 'i18n';
    s.setAttribute('lang', 'zh-CN');
    s.innerHTML = htmlText;
    return s;
  };
  const idOf = a => {
    const h = a.getAttribute('href').slice(1);
    try {
      return decodeURIComponent(h);
    } catch {
      return h;
    }
  };

  // 4a. preamble sentences generated for abstract operations, methods, and typed method tables
  const preamblePs = [];
  for (const clause of doc.querySelectorAll('emu-clause[type], emu-annex[type]')) {
    const h1 = clause.querySelector(':scope > h1');
    const p = h1 && h1.nextElementSibling;
    if (p && p.tagName === 'P') preamblePs.push(p);
  }
  for (const p of doc.querySelectorAll('emu-table[type] tbody > tr > td:nth-child(2) > p:first-child')) {
    preamblePs.push(p);
  }
  for (const p of preamblePs) {
    const parts = parsePreamble(p.innerHTML.trim());
    if (!parts) continue;
    let rest = parts.rest;
    let last = null;
    for (const [enText, zhText] of LAST_SENTENCES) {
      if (rest.endsWith(enText)) {
        last = zhText;
        rest = rest.slice(0, -enText.length);
      }
    }
    const tmp = doc.createElement('p');
    tmp.innerHTML = rest;
    const descZh = [...tmp.querySelectorAll('span.i18n')].map(s => s.innerHTML).join(' ');
    for (const s of [...tmp.querySelectorAll('span.i18n')]) s.remove();
    const descEn = tmp.innerHTML.trim();
    let head;
    if (parts.for && (parts.kind === 'internal method' || parts.kind === 'concrete method')) {
      const forZh = forByText.get(plain(parts.for));
      const forHtml = forZh || parts.for;
      const gap = /[A-Za-z0-9)\]]$/.test(plain(forHtml)) ? ' ' : '';
      head = `${forHtml}${gap}的 ${parts.name} ${parts.kind === 'internal method' ? '内部方法' : '具体方法'}`;
    } else {
      head = `${KIND_ZH[parts.kind] || parts.kind} ${parts.name}`;
    }
    const headGap = /[A-Za-z0-9)\]]$/.test(plain(head)) ? ' ' : '';
    let zh = head + headGap + zhTakes(parts.takes);
    if (parts.returns) zh += `，并返回 ${parts.returns}`;
    zh += '。';
    if (descZh) zh += /[。.！？]$/.test(descZh) ? descZh : descZh + '。';
    else if (descEn) zh += `<span class="i18n-missing">${descEn}</span>`;
    if (last) zh += last;
    for (const s of p.querySelectorAll('span.i18n')) s.remove();
    p.appendChild(zhSpan('', zh));
  }
  // the closing sentence is sometimes a paragraph of its own
  for (const p of doc.querySelectorAll('p')) {
    const hit = LAST_SENTENCES.find(([enText]) => plain(p.innerHTML) === enText);
    if (hit) p.appendChild(zhSpan('', hit[1]));
  }

  // 4b. table / figure captions
  for (const el of doc.querySelectorAll('emu-table[id], emu-figure[id]')) {
    const zh = captionByOwner.get(el.id);
    const cap = el.querySelector('figcaption');
    if (!zh || !cap) continue;
    const m = cap.textContent.match(/^(Table|Figure) (\d+)/);
    cap.appendChild(zhSpan('', `${m ? (m[1] === 'Table' ? '表' : '图') + ' ' + m[2] : ''}：${zh}`));
  }

  // 4c. headings and the table of contents
  const afterSecnum = el => {
    let start = el.firstChild;
    if (start && start.nodeType === 1 && start.classList.contains('secnum')) {
      start = start.nextSibling;
      if (start && start.nodeType === 3 && /^\s+/.test(start.nodeValue)) {
        const lead = start.nodeValue.match(/^\s+/)[0];
        start.nodeValue = start.nodeValue.slice(lead.length);
        el.insertBefore(doc.createTextNode(lead), start);
      }
    }
    return start;
  };
  for (const clause of doc.querySelectorAll('emu-clause[id], emu-annex[id], emu-intro[id]')) {
    const t = titleByClause.get(clause.id);
    const h1 = clause.querySelector(':scope > h1');
    if (!t || !h1) continue;
    if (mode === 'bi') {
      const start = afterSecnum(h1);
      const enNodes = [];
      for (let n = start; n; n = n.nextSibling) enNodes.push(n);
      if (enNodes.length) {
        const enWrap = doc.createElement('span');
        enWrap.className = 'i18n-en';
        enWrap.setAttribute('lang', 'en');
        h1.insertBefore(enWrap, enNodes[0]);
        for (const n of enNodes) enWrap.appendChild(n);
      }
      h1.appendChild(zhSpan('i18n-title', t.zh));
    } else {
      const sn = h1.querySelector('.secnum');
      for (const n of [...h1.childNodes]) if (!sn || n !== sn) n.remove();
      if (sn) h1.appendChild(doc.createTextNode(' '));
      h1.appendChild(zhSpan('', t.zh));
    }
  }
  for (const a of doc.querySelectorAll('#menu-toc a[href^="#"]')) {
    const t = titleByClause.get(idOf(a));
    if (!t) continue;
    a.appendChild(zhSpan('', t.zh));
    a.setAttribute('title', mode === 'bi' ? `${t.en} / ${t.zhPlain}` : t.zhPlain);
  }
  if (mode === 'zh') {
    // cross references whose link text is the English title of the target clause
    for (const a of doc.querySelectorAll('emu-xref[title] > a[href^="#"]')) {
      const t = titleByClause.get(idOf(a));
      if (t && plain(a.innerHTML) === t.en) a.innerHTML = t.zh;
    }
    for (const img of doc.querySelectorAll('img[alt]')) {
      const zh = altBySrc.get(img.getAttribute('src'));
      if (zh) img.setAttribute('alt', zh);
    }
  }

  // 4d. pair up: everything before a translation span inside the same block is the English text
  // (stop at any preceding block element such as a generated preamble <p> inside a <td>)
  const BLOCK_SIB = new Set(['P', 'UL', 'OL', 'DIV', 'TABLE', 'PRE', 'DL', 'BLOCKQUOTE', 'FIGURE', 'EMU-NOTE', 'EMU-ALG', 'EMU-TABLE', 'EMU-FIGURE']);
  for (const zh of [...doc.querySelectorAll('span.i18n[lang="zh-CN"]')]) {
    if (zh.classList.contains('i18n-title')) continue;
    const parent = zh.parentNode;
    // inside clause headings the English text was already handled; the clause number must survive
    if (parent.tagName === 'H1' && parent.parentNode && /^EMU-(?:CLAUSE|ANNEX|INTRO)$/.test(parent.parentNode.tagName)) {
      continue;
    }
    let start = afterSecnum(parent);
    const before = [];
    for (let n = start; n && n !== zh; n = n.nextSibling) {
      if (n.nodeType === 1 && (BLOCK_SIB.has(n.tagName) || n.classList.contains('i18n') || n.classList.contains('i18n-en'))) {
        before.length = 0;
        continue;
      }
      before.push(n);
    }
    if (!before.some(n => (n.nodeType === 3 ? n.nodeValue.trim() !== '' : true))) continue;
    const enWrap = doc.createElement('span');
    enWrap.className = 'i18n-en';
    enWrap.setAttribute('lang', 'en');
    parent.insertBefore(enWrap, before[0]);
    for (const n of before) enWrap.appendChild(n);
  }

  // 4d-2. code comments inside <pre><code>: JS syntax stays untouched, comments are localized
  for (const el of doc.querySelectorAll('pre > code .hljs-comment')) {
    const enText = el.textContent;
    if (!Object.prototype.hasOwnProperty.call(codeComments, enText)) continue;
    const zh = codeComments[enText];
    if (typeof zh !== 'string' || zh.trim() === '') continue;
    // Measure column of this comment on its line inside <code> so the bilingual line aligns cleanly.
    const code = el.closest('code');
    let beforeText = '';
    if (code) {
      const tw = doc.createTreeWalker(code, 4 /* SHOW_TEXT */);
      let cur;
      while ((cur = tw.nextNode())) {
        if (el.contains(cur)) break;
        beforeText += cur.nodeValue;
      }
    }
    const lastNl = beforeText.lastIndexOf('\n');
    const col = lastNl >= 0 ? beforeText.length - lastNl - 1 : beforeText.length;
    el.textContent = '';
    const enSpan = doc.createElement('span');
    enSpan.className = 'i18n-en';
    enSpan.setAttribute('lang', 'en');
    enSpan.textContent = enText;
    const sep = doc.createElement('span');
    sep.className = 'i18n-bi-only';
    sep.textContent = '\n' + ' '.repeat(col);
    const zhEl = doc.createElement('span');
    zhEl.className = 'i18n i18n-comment';
    zhEl.setAttribute('lang', 'zh-CN');
    zhEl.textContent = zh;
    el.appendChild(enSpan);
    el.appendChild(sep);
    el.appendChild(zhEl);
  }

  // Normalize Windows path separators in generated asset links/scripts so web deploys work cross-platform.
  for (const el of doc.querySelectorAll('link[href], script[src], img[src]')) {
    const attr = el.hasAttribute('href') ? 'href' : 'src';
    const val = el.getAttribute(attr);
    if (val && val.includes('\\') && !/^[a-z]+:/i.test(val)) {
      el.setAttribute(attr, val.replace(/\\/g, '/'));
    }
  }

  // 4e. notice, styles, language switch
  const style = doc.createElement('style');
  style.textContent = fs.readFileSync(path.join(ASSETS, 'i18n.css'), 'utf8');
  doc.head.appendChild(style);
  const notice = doc.createElement('div');
  notice.id = 'i18n-notice';
  notice.setAttribute('lang', 'zh-CN');
  const dlBar =
    mode === 'bi'
      ? '<span class="i18n-downloads">离线版本：<a href="zh.html">纯中文单页</a> · <a href="ECMA-262-zh.epub" download>EPUB（纯中文）</a> · <a href="ECMA-262-bilingual.epub" download>EPUB（双语）</a> · <a href="ECMA-262-zh.pdf" download>PDF（纯中文）</a></span>'
      : '<span class="i18n-downloads">切换：<a href="index.html">双语版</a> · <a href="ECMA-262-zh.epub" download>EPUB（纯中文）</a> · <a href="ECMA-262-zh.pdf" download>PDF（纯中文）</a></span>';
  notice.innerHTML = site.noticeZh + dlBar;
  (doc.getElementById('spec-container') || doc.body).prepend(notice);

  if (mode === 'bi') {
    const script = doc.createElement('script');
    script.textContent = fs.readFileSync(path.join(ASSETS, 'i18n.js'), 'utf8');
    doc.head.appendChild(script);
    const bar = doc.createElement('div');
    bar.id = 'i18n-switch';
    bar.setAttribute('lang', 'zh-CN');
    bar.innerHTML =
      '<button type="button" data-lang="en" lang="en">EN</button><button type="button" data-lang="bi">双语</button><button type="button" data-lang="zh">中</button>';
    doc.body.prepend(bar);
  } else {
    // Preserve semantic anchors (e.g. <dfn id="...">, <emu-eqn id="...">, <span id="...">)
    // that live inside English spans before removing those spans in the Chinese-only edition.
    const referencedIds = new Set();
    for (const a of doc.querySelectorAll('a[href^="#"]')) {
      const h = a.getAttribute('href').slice(1);
      try {
        referencedIds.add(decodeURIComponent(h));
      } catch {
        referencedIds.add(h);
      }
    }
    const survivingIds = new Set();
    for (const el of doc.querySelectorAll('[id]')) {
      if (!el.closest('span.i18n-en')) survivingIds.add(el.getAttribute('id'));
    }
    const preserved = new Set();
    for (const s of [...doc.querySelectorAll('span.i18n-en')]) {
      for (const el of s.querySelectorAll('[id]')) {
        const id = el.getAttribute('id');
        if (!id || preserved.has(id) || survivingIds.has(id)) continue;
        if (/^_ref_/.test(id) && !referencedIds.has(id)) continue;
        preserved.add(id);
        const anchor = doc.createElement('span');
        anchor.setAttribute('id', id);
        anchor.className = 'i18n-anchor';
        s.parentNode.insertBefore(anchor, s);
      }
      s.remove();
    }
    for (const s of [...doc.querySelectorAll('span.i18n-bi-only')]) s.remove();
    for (const s of [...doc.querySelectorAll('span.i18n[lang="zh-CN"]')]) {
      if (!s.classList.contains('i18n-title')) s.replaceWith(...s.childNodes);
    }
    doc.documentElement.setAttribute('lang', 'zh-CN');
    doc.title = site.docTitleZh;
    const title = doc.querySelector('h1.title');
    if (title) title.innerHTML = site.titleZh;
    const ver = doc.querySelector('h1.version');
    if (ver) ver.textContent = `${site.shortnameZh} / ${zhDate(BUILD_DATE)}`;
    localizeLabels(doc);
  }
  return dom.serialize();
}

// English words that ecmarkup itself emits; only for the Chinese-only edition.
function localizeLabels(doc) {
  for (const s of doc.querySelectorAll('emu-note > span.note')) {
    s.innerHTML = s.innerHTML.replace("Editor's Note", '编辑注').replace(/\bNote\b/, '注');
  }
  const KIND = { Table: '表', Figure: '图', Note: '注', Example: '示例' };
  for (const a of doc.querySelectorAll('emu-xref > a[href^="#"]')) {
    const m = a.textContent.match(/^(?:(.*?) )?(Table|Figure|Note|Example) (\d+)$/);
    if (m) a.textContent = `${m[1] ? (titleByText.get(m[1]) || m[1]) + ' ' : ''}${KIND[m[2]]} ${m[3]}`;
  }
  for (const s of doc.querySelectorAll('.secnum')) {
    s.innerHTML = s.innerHTML
      .replace(/^Annex ([A-Z]) <span class="annex-kind">\(normative\)<\/span>/, '附录 $1 <span class="annex-kind">（规范性）</span>')
      .replace(/^Annex ([A-Z]) <span class="annex-kind">\(informative\)<\/span>/, '附录 $1 <span class="annex-kind">（资料性）</span>');
  }
  for (const s of doc.querySelectorAll('.attributes-tag')) {
    s.innerHTML = s.innerHTML
      .replace('Normative Optional', '规范性可选')
      .replace('Legacy', '遗留')
      .replace('Deprecated', '已弃用')
      .replaceAll(', ', '、');
  }
  for (const h of doc.querySelectorAll('#menu .menu-pane-header')) {
    if (h.textContent.trim() === 'Table of Contents') h.textContent = '目录';
    else if (h.textContent.trim() === 'Pinned') h.textContent = '已固定';
  }
  const search = doc.querySelector('#menu-search-box');
  if (search) search.setAttribute('placeholder', '搜索…');
}

const biDoc = postProcess(biHtml, 'bi');
fs.writeFileSync(biOut, biDoc, 'utf8');
const zhDoc = postProcess(biHtml, 'zh');
fs.writeFileSync(path.join(OUT, 'zh.html'), zhDoc, 'utf8');

// ---------------------------------------------------------------------------
// 5. report
// ---------------------------------------------------------------------------
console.log(`translated units: ${injectedUnits} (left in English on purpose: ${keptUnits}) of ${units.length} distinct units`);
console.log(`injected translation spans: ${inserts.length}`);
console.log(`ecmarkup warnings: en=${enRef.warningTotal}, bilingual=${biBuild.warnings.length} (identical by rule)`);
for (const [name, re, atLeast] of INVARIANTS) {
  const x = countIn(biHtml, re);
  const y = enRef.counts[name];
  if (atLeast ? x < y : x !== y) throw new Error(`${name}: bilingual build has ${x}, English build has ${y}`);
  console.log(`${name}: ${x}${x === y ? ' (same as the English build)' : ` (English build: ${y}; +${x - y} from auto-linking inside Chinese text)`}`);
}
const size = s => (Buffer.byteLength(s) / 1048576).toFixed(1) + ' MB';
console.log(`wrote ${path.relative(REPO, biOut)} (${size(biDoc)}) and ${path.relative(REPO, path.join(OUT, 'zh.html'))} (${size(zhDoc)})`);

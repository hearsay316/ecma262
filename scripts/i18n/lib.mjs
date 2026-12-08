// Shared library for the ECMA-262 zh-CN translation pipeline.
//
// Terms:
//   unit  – one translatable block: a paragraph, an algorithm step, a table cell, …
//   top   – the id of the top-level clause a unit lives in ("front" before the first clause);
//           translation files are organised per top.
//   id    – short content hash of the unit's normalised English text. Identical English text
//           anywhere in the document shares one id, so it is translated once.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

export const REPO = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const I18N_DIR = path.join(REPO, 'i18n', 'zh-CN');
export const UNITS_DIR = path.join(I18N_DIR, 'units');

export function readSpec() {
  // The Windows working copy may be CRLF; everything downstream works on LF.
  return fs.readFileSync(path.join(REPO, 'spec.html'), 'utf8').replace(/\r\n/g, '\n');
}

const CLAUSE_TAGS = new Set(['EMU-CLAUSE', 'EMU-ANNEX', 'EMU-INTRO']);
// Children that end a block's "own" inline content.
const BLOCK_CHILDREN = new Set([
  'UL', 'OL', 'EMU-NOTE', 'EMU-ALG', 'EMU-TABLE', 'TABLE', 'PRE', 'DL', 'P',
  'EMU-FIGURE', 'FIGURE', 'BLOCKQUOTE', 'EMU-INTERNAL-METHOD-DFNS', 'EMU-CONCRETE-METHOD-DFNS',
]);
// Elements whose own inline content is a translation unit.
const BLOCK_UNIT_TAGS = new Set(['P', 'LI', 'TD', 'TH', 'DD', 'H2', 'H3', 'EMU-NOTE']);
// Source syntax whose line structure may be significant (grammarkdown) or rendered pre-formatted.
const WS_SENSITIVE = /(<(?:emu-grammar|pre|code)\b[^>]*>[\s\S]*?<\/(?:emu-grammar|pre|code)>)/g;

export const sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

// parse5 reports HTML tag names in lower case.
const up = t => (t ? t.toUpperCase() : t);

const attr = (node, name) => {
  const a = node.attrs && node.attrs.find(x => x.name === name);
  return a ? a.value : null;
};

function collapseWs(s) {
  return s.replace(/\s+/g, ' ');
}

// Collapse formatting whitespace, but keep line breaks inside grammar/code (as a literal \n).
export function normalizeUnitText(raw) {
  const parts = [];
  let last = 0;
  let m;
  WS_SENSITIVE.lastIndex = 0;
  while ((m = WS_SENSITIVE.exec(raw))) {
    parts.push(collapseWs(raw.slice(last, m.index)));
    parts.push(m[1].replace(/\s*\n\s*/g, '\\n'));
    last = m.index + m[0].length;
  }
  parts.push(collapseWs(raw.slice(last)));
  return parts.join('').trim();
}

// The reverse operation, applied to a translation when it is injected.
export function restoreNewlines(text) {
  return text.replace(WS_SENSITIVE, (whole, g1) => g1.replace(/\\n/g, '\n'));
}

// Units that contain nothing but code-like tokens (e.g. a table cell holding `%Foo%`) need no translation.
export function isLiteralOnly(text) {
  let t = text.replace(
    /<(?:emu-grammar|pre|code|emu-const|emu-val|emu-var|emu-prodref|emu-not-ref|var)\b[^>]*>[\s\S]*?<\/[a-z-]+>/g,
    ' '
  );
  t = t.replace(/<[^>]+>/g, ' ').replace(/&[a-zA-Z]+;|&#\d+;/g, ' ');
  t = t.replace(
    /(^|[^A-Za-z0-9_$%])(?:_[A-Za-z][A-Za-z0-9]*_|~[^~\s]+~|\*[^*\s][^*]*\*|`[^`]+`|\[\[[A-Za-z0-9_]+\]\]|%[A-Za-z_$][A-Za-z0-9_$.]*%)/g,
    '$1'
  );
  return !/[A-Za-z]{2,}/.test(t);
}

function ownContent(el, src) {
  // Returns { raw, insertAt } for the element's own inline content, i.e. everything before the
  // first block child. insertAt points just past the last non-blank inline content (-1 if none).
  const loc = el.sourceCodeLocation;
  const open = loc.startTag.endOffset;
  const close = loc.endTag ? loc.endTag.startOffset : loc.endOffset;
  let cut = close;
  let lastInlineEnd = -1;
  for (const child of el.childNodes) {
    if (child.tagName && BLOCK_CHILDREN.has(up(child.tagName))) {
      cut = child.sourceCodeLocation.startOffset;
      break;
    }
    if (child.nodeName === '#text') {
      if (child.value.trim() !== '') lastInlineEnd = child.sourceCodeLocation.endOffset;
    } else if (child.tagName) {
      const cl = child.sourceCodeLocation;
      lastInlineEnd = cl.endTag ? cl.endTag.endOffset : cl.endOffset;
    }
  }
  return { raw: src.slice(open, cut), insertAt: lastInlineEnd };
}

function precedingDtText(node) {
  let lastDt = null;
  for (const c of node.parentNode.childNodes) {
    if (c === node) break;
    if (up(c.tagName) === 'DT') lastDt = c;
  }
  return lastDt
    ? lastDt.childNodes.map(c => (c.nodeName === '#text' ? c.value : '')).join('')
    : '';
}

// Structural description of a document with translated spans removed, for the equivalence check.
export function skeleton(html, skipTranslatedSpans) {
  const doc = parse(html, { sourceCodeLocationInfo: false });
  const out = [];
  (function visit(node) {
    let textBuf = '';
    const flush = () => {
      const s = collapseWs(textBuf).trim();
      if (s !== '') out.push('#' + s);
      textBuf = '';
    };
    for (const child of node.childNodes || []) {
      if (child.tagName) {
        const cls = attr(child, 'class') || '';
        if (
          skipTranslatedSpans &&
          up(child.tagName) === 'SPAN' &&
          child.attrs.length === 2 &&
          cls === 'i18n' &&
          attr(child, 'lang') === 'zh-CN'
        ) {
          continue;
        }
        flush();
        out.push('<' + child.tagName + ' ' + child.attrs.map(a => `${a.name}=${a.value}`).join('|') + '>');
        visit(child);
        out.push('</' + child.tagName + '>');
      } else if (child.nodeName === '#text') {
        textBuf += child.value;
      }
      // comments are dropped: they are not rendered
    }
    flush();
  })(doc);
  return out;
}

function isTypedMethodHeaderTd(node) {
  if (up(node.tagName) !== 'TD') return false;
  const tr = node.parentNode;
  if (!tr || up(tr.tagName) !== 'TR') return false;
  const firstTd = (tr.childNodes || []).find(c => up(c.tagName) === 'TD');
  if (firstTd !== node) return false;
  for (let p = tr.parentNode; p; p = p.parentNode) {
    if (up(p.tagName) === 'EMU-TABLE') {
      const t = attr(p, 'type');
      return t === 'internal methods' || t === 'abstract methods';
    }
  }
  return false;
}

export function extractUnits(src) {
  const doc = parse(src, { sourceCodeLocationInfo: true });
  const units = [];
  const byId = new Map();
  const orphans = [];
  const stack = [];
  const counters = Object.create(null);
  const stepCounters = [];

  const nearest = () => (stack.length ? stack[stack.length - 1] : null);
  const top = () => (stack.length ? stack[0] : 'front');
  const ordinal = t => (counters[t] = (counters[t] || 0) + 1);

  function add(u) {
    const occ = { insertAt: u.insertAt, path: u.path, clauseId: u.clauseId, ownerId: u.ownerId };
    const existing = byId.get(u.id);
    if (existing) {
      existing.occurrences.push(occ);
      existing.tops.add(u.top);
      return existing;
    }
    u.occurrences = [occ];
    u.tops = new Set([u.top]);
    byId.set(u.id, u);
    units.push(u);
    return u;
  }

  function addBlock(el, kind, clauseId) {
    const { raw, insertAt } = ownContent(el, src);
    const text = normalizeUnitText(raw);
    if (text === '' || isLiteralOnly(text)) return null;
    return add({
      id: sha(text),
      kind,
      top: top(),
      path: `${clauseId || 'front'}/${kind}#${ordinal(kind)}`,
      text,
      insertAt,
    });
  }

  function addAlgSteps(algEl, clauseId) {
    const loc = algEl.sourceCodeLocation;
    const base = loc.startTag.endOffset;
    const raw = src.slice(base, loc.endTag.startOffset);
    const blocks = [];
    for (const child of algEl.childNodes) {
      if (child.tagName && /^(TABLE|FIGURE|EMU-TABLE|EMU-FIGURE)$/.test(up(child.tagName))) {
        blocks.push([child.sourceCodeLocation.startOffset, child.sourceCodeLocation.endOffset]);
      }
    }
    const lines = raw.split('\n');
    const lineStart = [];
    let off = 0;
    for (const l of lines) {
      lineStart.push(off);
      off += l.length + 1;
    }
    const items = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(\s*)(\d+\. |\* )(.*)$/);
      if (!m) continue;
      const ls = base + lineStart[i];
      if (blocks.some(([s, e]) => ls >= s && ls < e)) continue;
      const markerEnd = ls + m[1].length + m[2].length;
      const am = m[3].match(/^(\[[^\]]*\] )/); // step attributes such as [id="step-foo"]
      items.push({
        line: i,
        lineStart: ls,
        indent: m[1].length,
        textStart: am ? markerEnd + am[1].length : markerEnd,
      });
    }
    if (items.length === 0) return;
    const indents = [...new Set(items.map(i => i.indent))].sort((a, b) => a - b);
    const algNo = ordinal('alg');
    const nums = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      const level = indents.indexOf(it.indent);
      nums.length = level + 1;
      nums[level] = (nums[level] || 0) + 1;
      let end = k + 1 < items.length ? items[k + 1].lineStart : base + raw.length;
      for (const [s] of blocks) {
        if (s >= it.textStart && s < end) {
          end = s;
          break;
        }
      }
      const own = src.slice(it.textStart, end).trimEnd();
      const text = normalizeUnitText(own);
      if (text === '') continue;
      add({
        id: sha(text),
        kind: 'step',
        top: top(),
        path: `${clauseId || 'front'}/alg#${algNo}/step[${nums.join('.')}]`,
        text,
        insertAt: it.textStart + own.length,
      });
    }
    // Text outside any step (before the first item) is not handled automatically.
    const head = src.slice(base, items[0].lineStart);
    if (head.trim() !== '') {
      orphans.push({ path: `${clauseId || 'front'}/alg#${algNo}`, text: head.trim().slice(0, 120) });
    }
  }

  (function visit(node) {
    const tag = up(node.tagName);
    let pushed = false;
    if (tag && CLAUSE_TAGS.has(tag)) {
      stack.push(attr(node, 'id') || tag.toLowerCase());
      pushed = true;
    }
    if (tag) {
      const clauseId = nearest();
      if (tag === 'EMU-ALG') {
        addAlgSteps(node, clauseId);
      } else if (tag === 'H1') {
        const parent = node.parentNode;
        if (up(parent.tagName) === 'PRE') {
          // "<h1 class=…>" lines of the metadata block are plain text, nothing to do
        } else if (CLAUSE_TAGS.has(up(parent.tagName))) {
          if (attr(parent, 'type') == null) {
            const text = normalizeUnitText(src.slice(
              node.sourceCodeLocation.startTag.endOffset,
              node.sourceCodeLocation.endTag.startOffset
            ));
            if (text !== '') {
              add({ id: sha(text), kind: 'h1', top: top(), path: `${attr(parent, 'id')}/h1`, text, insertAt: null, clauseId: attr(parent, 'id') });
            }
          }
        } else {
          addBlock(node, 'h1', clauseId);
        }
      } else if (tag === 'EMU-TABLE' || tag === 'EMU-FIGURE') {
        const a = node.attrs.find(x => x.name === 'caption');
        if (a) {
          // parse5 6: attrs is a map from attribute name to its location
          const al = node.sourceCodeLocation.attrs && node.sourceCodeLocation.attrs.caption;
          if (!al) throw new Error('no source location for caption attribute of ' + attr(node, 'id'));
          // parse5 6: the location spans the whole attribute (name="value")
          const text = collapseWs(src.slice(al.startOffset, al.endOffset).replace(/^[^=]*="/, '').replace(/"$/, '')).trim();
          add({
            id: sha(text),
            kind: 'caption',
            top: top(),
            path: `${clauseId || 'front'}/caption#${ordinal('caption')}`,
            text,
            insertAt: null,
            ownerId: attr(node, 'id'),
          });
        }
      } else if (tag === 'IMG') {
        const alt = attr(node, 'alt');
        if (alt && alt.trim() !== '' && !isLiteralOnly(alt)) {
          add({
            id: sha(collapseWs(alt).trim()),
            kind: 'alt',
            top: top(),
            path: `${clauseId || 'front'}/alt#${ordinal('alt')}`,
            text: collapseWs(alt).trim(),
            insertAt: null,
            ownerId: attr(node, 'src'),
          });
        }
      } else if (tag === 'DD') {
        const dt = precedingDtText(node).trim().toLowerCase();
        if (dt === 'description') {
          addBlock(node, 'dd', clauseId);
        } else if (dt === 'for') {
          // parsed by ecmarkup; only shown through the generated preamble sentence
          const text = normalizeUnitText(src.slice(
            node.sourceCodeLocation.startTag.endOffset,
            node.sourceCodeLocation.endTag.startOffset
          ));
          if (text !== '') {
            add({ id: sha(text), kind: 'for', top: top(), path: `${clauseId || 'front'}/for#${ordinal('for')}`, text, insertAt: null });
          }
        }
      } else if (BLOCK_UNIT_TAGS.has(tag)) {
        if (!isTypedMethodHeaderTd(node)) addBlock(node, tag.toLowerCase(), clauseId);
      }
    }
    for (const child of node.childNodes || []) visit(child);
    if (pushed) stack.pop();
  })(doc);

  return { units, byId, orphans };
}

// ---------------------------------------------------------------------------
// Catalog files
// ---------------------------------------------------------------------------

// Generated English units, one record per unit:
//   @<id> <kind> <path>[ | <path>…]
//   <english text>
export function parseEnFile(text) {
  const out = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const m = line.match(/^@([0-9a-f]{12}) (\S+) (.*)$/);
    if (m) {
      cur = { id: m[1], kind: m[2], path: m[3], text: '' };
      out.push(cur);
    } else if (cur && line !== '' && !line.startsWith('#')) {
      cur.text += (cur.text ? '\n' : '') + line;
    } else if (line === '') {
      cur = null;
    }
  }
  return out;
}

// Hand-written translations, one record per unit:
//   @<id>            the id line of units/<top>.en.txt
//   <chinese text>
// or `@<id> keep` to mark a unit as intentionally left in English.
export function parseZhFile(text) {
  const out = new Map();
  let cur = null;
  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.replace(/\s+$/, '');
    const m = line.match(/^@([0-9a-f]{12})( keep)?$/);
    if (m) {
      cur = { zh: '', keep: !!m[2], file: '' };
      out.set(m[1], cur);
    } else if (line.startsWith('#') || line === '') {
      cur = null;
    } else if (cur) {
      cur.zh += (cur.zh ? '\n' : '') + line;
    }
  }
  return out;
}

export function loadTranslations(dir = I18N_DIR) {
  const all = new Map();
  if (!fs.existsSync(dir)) return all;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.zh.txt')).sort()) {
    for (const [id, rec] of parseZhFile(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      rec.file = f;
      const prev = all.get(id);
      if (prev && prev.zh !== rec.zh) {
        throw new Error(`conflicting translations for ${id}: ${prev.file} and ${f}`);
      }
      if (!prev) all.set(id, rec);
    }
  }
  return all;
}

// Canonical form of a tag for comparison. <dfn> and the emphasis elements are interchangeable
// (a translation must not repeat a definition, so it writes <i> instead of <dfn>), and id-like
// attributes are dropped because every anchor is defined exactly once, in the English text.
const EMPH_TAGS = new Set(["dfn", "i", "em", "b", "strong"]);
const IGNORED_TAGS = new Set(["emu-not-ref"]); // only an anti-autolink marker in the English source
function canonTag(t) {
  const m = t.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)\/?>$/);
  if (!m) return t;
  const name = m[2].toLowerCase();
  if (IGNORED_TAGS.has(name)) return null;
  const attrs = (m[3].match(/[^\s=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g) || [])
    .filter(x => !/^(id|oldids|variants|aoid)\b/.test(x))
    .map(x => x.replace(/\s+/g, ' '))
    .sort();
  return (m[1] ? '</' : '<') + (EMPH_TAGS.has(name) ? '_' : name) + (attrs.length ? ' ' + attrs.join(' ') : '') + '>';
}

const INLINE_TOKEN =
  /_[A-Za-z][A-Za-z0-9]*_|~[^~\s]+~|\*[^*\s][^*]*\*|`[^`]+`|\[\[[A-Za-z0-9_]+\]\]|%[A-Za-z_$][A-Za-z0-9_$.]*%|\|[^|\s]+\||\\n/g;
const CALL_TOKEN = /[!?] ?[A-Za-z_%][A-Za-z0-9_$.%]*\(/g;

const MONTHS = {
  January: '1', February: '2', March: '3', April: '4', May: '5', June: '6',
  July: '7', August: '8', September: '9', October: '10', November: '11', December: '12',
};

// Protected content that a translation must preserve:
//   tags   – markup, with attributes that matter for linking
//   inline – ecmarkdown code-like markers (_x_, *x*, ~x~, `x`, [[x]], %x%, |x|) and kept newlines
//   numbers– every number (including English "<Month> YYYY" mapped to month digits for "YYYY 年 M 月")
//   calls  – ? Foo( / ! Foo( invocations, where the prefix carries meaning
export function protectedTokens(text) {
  const tags = [];
  const codeInline = [];
  // Strip HTML comments (e.g. ecmarkup lint-workaround comments) and English ordinal suffixes ("5<sup>th</sup>")
  let t = text.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<sup>(?:st|nd|rd|th)<\/sup>/gi, '');
  // Leaf <code>...</code> spans contain literal code (like backticks) and must not have their
  // punctuation (e.g. `*` in `/a*?/`) paired as ecmarkdown markers across surrounding prose.
  t = t.replace(/<code>([^<]*)<\/code>/g, (_, inner) => {
    tags.push('<code>', '</code>');
    codeInline.push('`' + inner + '`');
    return ' ';
  });
  t = t.replace(/<\/?[a-zA-Z][^>]*>/g, whole => {
    const c = canonTag(whole);
    if (c) tags.push(c);
    return ' ';
  });
  const calls = t.match(CALL_TOKEN) || [];
  const inline = [...codeInline, ...(t.match(INLINE_TOKEN) || [])];
  t = t.replace(INLINE_TOKEN, ' ');
  t = t.replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(?=\d{4}\b)/g, (_, m) => MONTHS[m] + ' ');
  const numbers = t.match(/\d+(?:\.\d+)?/g) || [];
  return { tags, inline, numbers, calls };
}

export function compareTokens(en, zh) {
  const a = protectedTokens(en);
  const b = protectedTokens(zh);
  const out = {};
  for (const kind of Object.keys(a)) {
    const c = new Map();
    for (const v of a[kind]) c.set(v, (c.get(v) || 0) + 1);
    for (const v of b[kind]) c.set(v, (c.get(v) || 0) - 1);
    out[kind] = [...c].filter(([, n]) => n !== 0).map(([v, n]) => (n > 0 ? "-" : "+") + v);
  }
  return out;
}

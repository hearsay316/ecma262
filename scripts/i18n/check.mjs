// Validate every translation in i18n/zh-CN/*.zh.txt against its English unit.
//
//   node scripts/i18n/check.mjs        # exit code 1 when a hard rule is violated
//
// Hard rules (errors):  every protected token (markup, code-like markers, numbers, ?/! calls)
//                       appears the same number of times; translations never define ids.
// Soft rules (warnings): half-width punctuation next to Chinese text, missing spaces between
//                       Chinese and Latin text, English words that do not occur in the source.
import fs from 'node:fs';
import path from 'node:path';
import { I18N_DIR, readSpec, extractUnits, loadTranslations, protectedTokens } from './lib.mjs';

const specSrc = readSpec();
const { units, byId } = extractUnits(specSrc);
const tr = loadTranslations();

const strip = t => {
  let s = t.replace(/<[^>]+>/g, ' ');
  const TOKEN =
    /_[A-Za-z][A-Za-z0-9]*_|~[^~\s]+~|\*[^*\s][^*]*\*|`[^`]+`|\[\[[A-Za-z0-9_]+\]\]|%[A-Za-z_$][A-Za-z0-9_$.]*%|\|[^|\s]+\||\\n/g;
  return s.replace(TOKEN, ' ');
};
const diff = (x, y) => {
  const c = new Map();
  for (const v of x) c.set(v, (c.get(v) || 0) + 1);
  for (const v of y) c.set(v, (c.get(v) || 0) - 1);
  return [...c].filter(([, n]) => n !== 0).map(([v, n]) => `${n > 0 ? '缺' : '多'} ${v}`);
};

let errors = 0;
let warnings = 0;
const warnKinds = new Map();
const note = (kind, file, id, detail) => {
  warnings++;
  warnKinds.set(kind, (warnKinds.get(kind) || 0) + 1);
  if (process.argv.includes('--verbose')) console.log(`warning [${kind}] ${file} @${id}: ${detail}`);
};

for (const [id, rec] of tr) {
  const u = byId.get(id);
  if (!u) {
    errors++;
    console.log(`error  ${rec.file} @${id}: no unit with this id (the English text probably changed upstream)`);
    continue;
  }
  if (rec.keep) continue;
  const zh = rec.zh.trim();
  if (!zh) continue;

  const a = protectedTokens(u.text);
  const b = protectedTokens(zh);
  for (const kind of ['tags', 'inline', 'numbers', 'calls']) {
    const d = diff(a[kind], b[kind]);
    if (d.length) {
      errors++;
      console.log(`error  ${rec.file} @${id} (${u.path}) ${kind}: ${d.slice(0, 6).join('; ')}`);
      console.log(`       en: ${u.text.slice(0, 150)}`);
      console.log(`       zh: ${zh.slice(0, 150)}`);
    }
  }
  if (/\s(?:id|oldids|variants|aoid)=/.test(zh)) {
    errors++;
    console.log(`error  ${rec.file} @${id}: a translation must not define ids (anchors are defined by the English text)`);
  }
  if (!/[\u3400-\u9fff]/.test(zh)) note('no-chinese', rec.file, id, zh.slice(0, 80));

  const zhPlain = strip(zh);
  if (/[\u3400-\u9fff][,;:?!()]|[,;:?!()][\u3400-\u9fff]|[\u3400-\u9fff]\.(?!\d)/.test(zhPlain)) {
    note('halfwidth-punctuation', rec.file, id, zhPlain.replace(/\s+/g, ' ').slice(0, 90));
  }
  // Chinese and Latin text/numbers are separated by a space (tags and entities are ignored here).
  if (/[一-鿿][A-Za-z0-9]|[A-Za-z0-9][一-鿿]/.test(zh.replace(/<[^>]+>/g, ' ').replace(/&[a-zA-Z]+;|&#\d+;/g, ' '))) {
    note('cjk-latin-spacing', rec.file, id, zhPlain.replace(/\s+/g, ' ').slice(0, 90));
  }
  // An English gloss right after the Chinese term, e.g. 实现（implementation）, is allowed.
  const enWords = new Set((strip(u.text).match(/[A-Za-z][A-Za-z'-]*/g) || []));
  const zhWords = zhPlain.replace(/（[A-Za-z][^（）]*）/g, ' ');
  const extra = [...new Set(zhWords.match(/[A-Za-z][A-Za-z'-]*/g) || [])].filter(w => w.length > 2 && !enWords.has(w));
  if (extra.length) note('new-latin-words', rec.file, id, extra.slice(0, 8).join(' '));
}

// Validate JS code-example comment translations (i18n/zh-CN/code-comments.json).
const codeCommentsPath = path.join(I18N_DIR, 'code-comments.json');
if (fs.existsSync(codeCommentsPath)) {
  const cc = JSON.parse(fs.readFileSync(codeCommentsPath, 'utf8'));
  const decodeEnt = s =>
    s
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');
  const foundComments = new Set();
  const blockRe = /<pre\b[^>]*>\s*<code\b[^>]*class="javascript"[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/g;
  let bm;
  while ((bm = blockRe.exec(specSrc))) {
    const code = decodeEnt(bm[1]);
    for (const line of code.split('\n')) {
      const cm = line.match(/\/\/.*$/);
      if (cm) foundComments.add(cm[0]);
    }
  }
  for (const en of foundComments) {
    if (!Object.prototype.hasOwnProperty.call(cc, en)) {
      errors++;
      console.log(`error  code-comments.json: missing entry for ${JSON.stringify(en)}`);
    }
  }
  for (const [en, zh] of Object.entries(cc)) {
    if (!foundComments.has(en)) {
      errors++;
      console.log(`error  code-comments.json: stale entry ${JSON.stringify(en)}`);
      continue;
    }
    if (zh === null) continue;
    if (typeof zh !== 'string' || !zh.startsWith('//') || /[\r\n]/.test(zh) || zh.includes('*/')) {
      errors++;
      console.log(`error  code-comments.json: invalid single-line JS comment ${JSON.stringify(zh)}`);
    }
  }
}

let translated = 0;
let kept = 0;
for (const u of units) {
  const r = tr.get(u.id);
  if (!r) continue;
  if (r.keep) kept++;
  else if (r.zh.trim()) translated++;
}
console.log(`checked ${tr.size} translation records: ${translated} translated units, ${kept} kept in English, ${errors} error(s), ${warnings} warning(s)`);
if (warnKinds.size) console.log('warnings by kind: ' + [...warnKinds].map(([k, n]) => `${k}=${n}`).join(', '));
process.exit(errors ? 1 : 0);

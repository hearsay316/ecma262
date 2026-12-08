// Extract translatable units from spec.html into per-chapter English unit files.
//
//   node scripts/i18n/extract.mjs                 # all chapters
//   node scripts/i18n/extract.mjs sec-overview    # only these top-level clauses
//
// Output: i18n/zh-CN/units/<top>.en.txt (generated; never edit by hand).
// Translations go to i18n/zh-CN/<top>.zh.txt (see the record format in lib.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { REPO, UNITS_DIR, readSpec, extractUnits, parseEnFile, loadTranslations, sha } from './lib.mjs';

const only = new Set(process.argv.slice(2));
const src = readSpec();
const { units, byId, orphans } = extractUnits(src);

// group by top-level clause, preserving first-occurrence order
const byTop = new Map();
for (const u of units) {
  for (const t of u.tops) {
    if (!byTop.has(t)) byTop.set(t, []);
    byTop.get(t).push(u);
  }
}
// a filter only limits what is (re)written; other unit files are left alone
const selected = only.size ? [...byTop].filter(([t]) => only.has(t)) : [...byTop];

fs.mkdirSync(UNITS_DIR, { recursive: true });
const tr = loadTranslations();
const stats = [];

for (const [top, list] of selected) {
  const lines = [
    `# ECMA-262 zh-CN translation units – ${top}`,
    '# GENERATED FILE. Do not edit; write translations to i18n/zh-CN/<top>.zh.txt instead.',
    `# ${list.length} units. Record: @<id> <kind> <path>[ | more paths]  then the English text on the next line.`,
    '',
  ];
  let words = 0;
  for (const u of list) {
    const paths = u.occurrences.map(o => o.path).join(' | ');
    lines.push(`@${u.id} ${u.kind} ${paths}`);
    lines.push(u.text, '');
    words += (u.text.replace(/<[^>]+>/g, ' ').match(/[A-Za-z][A-Za-z'’-]*/g) || []).length;
  }
  const file = path.join(UNITS_DIR, `${top}.en.txt`);
  const text = lines.join('\n');
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (old !== text) fs.writeFileSync(file, text);

  let done = 0;
  let keep = 0;
  const missing = [];
  for (const u of list) {
    const r = tr.get(u.id);
    if (!r) {
      missing.push(u);
    } else if (r.keep) {
      keep++;
    } else if (r.zh.trim() !== '') {
      done++;
    } else {
      missing.push(u);
    }
  }
  // drop stale unit files for tops that no longer exist
  stats.push({ top, units: list.length, words, done, keep, missing: missing.length });
}

for (const f of fs.readdirSync(UNITS_DIR)) {
  if (f.endsWith('.en.txt') && !byTop.has(f.slice(0, -'.en.txt'.length))) {
    fs.unlinkSync(path.join(UNITS_DIR, f));
  }
}

const pad = (s, n) => String(s).padStart(n);
console.log(`${'top'.padEnd(62)} ${'units'.padStart(6)} ${'words'.padStart(7)} ${'done'.padStart(6)} ${'keep'.padStart(5)} ${'todo'.padStart(6)}`);
let tot = { units: 0, words: 0, done: 0, keep: 0, missing: 0 };
for (const s of stats) {
  for (const k of Object.keys(tot)) tot[k] += s[k];
  console.log(`${s.top.padEnd(62)} ${pad(s.units, 6)} ${pad(s.words, 7)} ${pad(s.done, 6)} ${pad(s.keep, 5)} ${pad(s.missing, 6)}`);
}
console.log(`${'TOTAL'.padEnd(62)} ${pad(tot.units, 6)} ${pad(tot.words, 7)} ${pad(tot.done, 6)} ${pad(tot.keep, 5)} ${pad(tot.missing, 6)}`);
console.log(`distinct units: ${units.length}; occurrences: ${units.reduce((n, u) => n + u.occurrences.length, 0)}; algorithms with orphan text: ${orphans.length}`);
if (orphans.length) console.log(orphans.slice(0, 10));

// translations that no longer match any unit (stale after an upstream change)
const stale = [...tr].filter(([id]) => !byId.has(id)).map(([id, r]) => `${id} in ${r.file}`);
if (stale.length) console.log(`stale translation records (no matching unit): ${stale.length}\n  ` + stale.slice(0, 10).join('\n  '));

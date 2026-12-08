// Screenshot one part of a built page (development aid for reviewing the translation).
//
//   node scripts/i18n/screenshot.mjs out/i18n/index.html "#sec-conformance" shot.png [--lang bi] [--width 1440] [--max 6000]
//
// Drives the locally installed Chrome or Edge through the DevTools protocol, scrolls to the
// element and captures exactly that element.
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { REPO } from './lib.mjs';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const [page, selector, out] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!page || !selector || !out) {
  console.error('usage: screenshot.mjs <html> <selector> <out.png> [--lang bi|zh|en] [--width 1440] [--max 6000]');
  process.exit(2);
}
const width = Number(opt('--width', 1440));
const max = Number(opt('--max', 6000));
const lang = opt('--lang', '');
const port = 9300 + Math.floor(Math.random() * 500);
const browser = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(p => fs.existsSync(p));
if (!browser) throw new Error('no Chrome or Edge found');
const profile = path.join(REPO, 'out', '.chrome-profile');
const url = 'file:///' + path.resolve(REPO, page).replace(/\\/g, '/') + (lang ? `?lang=${lang}` : '');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(
  browser,
  ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--window-size=1400,900', 'about:blank'],
  { stdio: 'ignore' }
);
let ws;
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find(t => t.type === 'page');
    } catch {
      /* not up yet */
    }
  }
  if (!target) throw new Error('browser did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.on('open', res);
    ws.on('error', rej);
  });
  let seq = 0;
  const pending = new Map();
  const events = [];
  ws.on('message', data => {
    const msg = JSON.parse(data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method) events.push(msg);
  });
  const send = (method, params = {}) =>
    new Promise(res => {
      const id = ++seq;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result.result.value;
  };

  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  for (let i = 0; i < 100 && !events.some(e => e.method === 'Page.loadEventFired'); i++) await sleep(100);
  await sleep(1200); // let ecmarkup's menu script settle
  const rect = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    el.scrollIntoView();
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, vw: innerWidth };
  })()`);
  if (!rect) throw new Error(`no element matches ${selector}`);
  await sleep(300);
  const clip = { x: Math.max(0, rect.x - 8), y: Math.max(0, rect.y - 8), width: Math.min(rect.width + 16, rect.vw - rect.x), height: Math.min(rect.height + 16, max), scale: 1 };
  const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
  fs.writeFileSync(path.resolve(REPO, out), Buffer.from(shot.result.data, 'base64'));
  console.log(`saved ${out} (${Math.round(clip.width)}x${Math.round(clip.height)}${rect.height + 16 > max ? ', truncated' : ''})`);
} finally {
  ws && ws.close();
  child.kill();
}

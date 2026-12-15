import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const target = resolve(process.argv[2]);
const chrome = process.env.CHROME_PATH || 'google-chrome';
const port = 9500 + Math.floor(Math.random() * 300);
const profile = mkdtempSync(join(tmpdir(), 'drag-'));
const proc = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--enable-unsafe-swiftshader', '--hide-scrollbars',
  '--remote-debugging-port=' + port, '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/json/version');
    const j = await res.json();
    if (j.webSocketDebuggerUrl) { wsUrl = j.webSocketDebuggerUrl; break; }
  } catch {}
  await sleep(200);
}
if (!wsUrl) { console.log(JSON.stringify({ ok: false, why: 'no devtools' })); process.exit(2); }

const ws = new WebSocket(wsUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method) events.push(msg);
};
const send = (method, params, sessionId) => new Promise((res) => {
  const mid = ++id;
  pending.set(mid, res);
  ws.send(JSON.stringify({ id: mid, method, params: params || {}, sessionId }));
});

const created = await send('Target.createTarget', { url: 'about:blank' });
const targetId = created.result.targetId;
const attached = await send('Target.attachToTarget', { targetId, flatten: true });
const sid = attached.result.sessionId;
await send('Runtime.enable', {}, sid);
await send('Page.enable', {}, sid);
await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 860, deviceScaleFactor: 1, mobile: false }, sid);
await send('Page.navigate', { url: 'file://' + target }, sid);
await sleep(1500);

const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sid);
  if (r.result && r.result.exceptionDetails) return { error: JSON.stringify(r.result.exceptionDetails) };
  return r.result && r.result.result ? r.result.result.value : null;
};

const mapping = await evalJs(`(() => {
  const c = document.getElementById('c');
  const r = c.getBoundingClientRect();
  const s = Math.min(r.width / 480, r.height / 800);
  const ox = r.left + (r.width - 480 * s) / 2;
  const oy = r.top + (r.height - 800 * s) / 2;
  return { s, ox, oy, dpr: window.devicePixelRatio, w: r.width, h: r.height };
})()`);

const toScreen = (wx, wy) => ({ x: mapping.ox + wx * mapping.s, y: mapping.oy + wy * mapping.s });

async function mouse(type, pt, extra) {
  await send('Input.dispatchMouseEvent', Object.assign({
    type, x: pt.x, y: pt.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1,
  }, extra || {}), sid);
}

// start the run through the overlay button, like a player would
const btn = await evalJs("(() => { const r = document.getElementById('ovBtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
await mouse('mousePressed', btn);
await mouse('mouseReleased', btn);
await sleep(350);

const slot0 = toScreen(86, 720);
const cell = toScreen(19 + 3 * 56 + 25, 196 + 2 * 56 + 25);
await mouse('mouseMoved', slot0);
await mouse('mousePressed', slot0);
for (let i = 1; i <= 6; i++) {
  await mouse('mouseMoved', { x: slot0.x + (cell.x - slot0.x) * i / 6, y: slot0.y + (cell.y - slot0.y) * i / 6 });
  await sleep(40);
}
await mouse('mouseReleased', cell);
await sleep(400);

const hit = await evalJs("(() => { const el = document.elementFromPoint(240, 430); return el ? el.id || el.tagName : 'none'; })()");

const afterDrag = await evalJs('(() => { const s = window.__game.getState(); const st = window.__game.getStats(); return { phase: s.phase, moves: s.moves, score: st.stageScore }; })()');
const boardFilled = await evalJs('(() => { const s = window.__game.getStats(); return s; })()');

// click-to-place: tap tray slot 1, then tap an empty cell
const slot1 = toScreen(86 + 158, 720);
const cell2 = toScreen(19 + 0 * 56 + 25, 196 + 0 * 56 + 25);
await mouse('mousePressed', slot1);
await mouse('mouseReleased', slot1);
await sleep(120);
await mouse('mousePressed', cell2);
await mouse('mouseReleased', cell2);
await sleep(400);
const afterClick = await evalJs('(() => { const s = window.__game.getState(); return { phase: s.phase, moves: s.moves, score: s.score }; })()');

const errors = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.text);
const shots = await send('Page.captureScreenshot', { format: 'png' }, sid);
const outPath = process.argv[3];
if (outPath && shots.result) (await import('node:fs')).writeFileSync(outPath, Buffer.from(shots.result.data, 'base64'));

console.log(JSON.stringify({ mapping, hit, afterDrag, afterClick, errors, shot: outPath || null }, null, 2));
ws.close();
proc.kill();

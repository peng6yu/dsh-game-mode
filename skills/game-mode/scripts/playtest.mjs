#!/usr/bin/env node
/**
 * playtest.mjs - play the game the way a player would, then report.
 *
 * Drives a real headless Chrome over the DevTools protocol (no npm packages,
 * Node >= 22), because "does it work" cannot be answered from a static read:
 *
 *   errors    uncaught exceptions, console errors/warnings, failed requests,
 *             HTTP 4xx/5xx - collected from the browser, not from a regex
 *   frames    a real screenshot per viewport, decoded and measured; a blank or
 *             single-colour canvas fails instead of passing quietly
 *   play      the game is actually started and driven for a few seconds, so
 *             the mid-play frame is what gets captured
 *   tests     window.__game.runSelfTests() must pass, and getState must be sane
 *
 *   node playtest.mjs path/to/index.html
 *   node playtest.mjs game/ --shots 1440x900,390x844,720x1280 --cover
 *   node playtest.mjs game/ --play 4 --json reports/last.json
 *
 * Exit codes: 0 clean, 1 hard failure, 2 the harness could not run.
 */
import { readFile, writeFile, mkdir, stat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer as netServer } from 'node:net';
import { createServer as httpServer } from 'node:http';
import { inflateSync } from 'node:zlib';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/* ------------------------------------------------------------------- args */
function parseArgs(argv) {
  const o = { game: null, shots: ['1440x900', '390x844'], wait: 1200, play: 3,
    cover: false, json: null, out: null, strict: false, chrome: null, quiet: false, keep: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--cover') o.cover = true;
    else if (a === '--strict') o.strict = true;
    else if (a === '--quiet') o.quiet = true;
    else if (a === '--keep') o.keep = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--wait') o.wait = Number(argv[++i]);
    else if (a === '--play') o.play = Number(argv[++i]);
    else if (a === '--shots') o.shots = String(argv[++i]).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--json') o.json = argv[++i];
    else if (a === '--chrome') o.chrome = argv[++i];
    else if (a === '--out') o.out = argv[++i];
    else rest.push(a);
  }
  o.game = o.game || rest[0] || null;
  return o;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help || !opts.game) {
  console.log([
    'playtest.mjs - real browser playtest for a single-file game',
    '',
    'usage: node playtest.mjs <game.html|game-dir> [options]',
    '',
    '  --shots 1440x900,390x844   viewports to capture and check (default two)',
    '  --wait 1200                ms to settle before capturing',
    '  --play 3                   seconds to actually play before capturing (0 = title screen)',
    '  --cover                    also write <game>/cover.png at 1280x720',
    '  --json <file>              write the full report as JSON',
    '  --strict                   a game with under three self-tests is a warning',
    '  --chrome <path>            explicit Chrome/Chromium/Edge binary',
    '',
    'exit: 0 clean, 1 hard failure, 2 harness could not run',
  ].join('\n'));
  process.exit(opts.help ? 0 : 2);
}

/* ---------------------------------------------------------------- browser */
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH, process.env.CHROME_BIN,
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
  '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable',
  '/snap/bin/chromium', '/opt/google/chrome/chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];

function findChrome(explicit) {
  if (explicit) return existsSync(explicit) ? explicit : null;
  return CHROME_CANDIDATES.find((c) => c && existsSync(c)) || null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = netServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'cdp error'));
        else resolve(msg.result);
        return;
      }
      const key = (msg.sessionId || '') + '|' + msg.method;
      const fn = this.handlers.get(key) || this.handlers.get('|' + msg.method);
      if (fn) fn(msg.params, msg.sessionId);
    });
  }
  static connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.addEventListener('open', () => resolve(new Cdp(ws)));
      ws.addEventListener('error', () => reject(new Error('cannot connect to the browser websocket')));
    });
  }
  on(method, fn, sessionId) { this.handlers.set((sessionId || '') + '|' + method, fn); }
  send(method, params, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('cdp timeout: ' + method)); }
      }, 30000);
    });
  }
}

async function launchBrowser(chrome, port, profile) {
  const args = [
    '--headless=new', '--hide-scrollbars', '--mute-audio', '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--disable-dev-shm-usage',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--force-device-scale-factor=1',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + port, 'about:blank',
  ];
  args.push('--enable-unsafe-swiftshader');
  if (process.env.PLAYTEST_GPU) args.push('--use-gl=angle', '--use-angle=' + process.env.PLAYTEST_GPU);
  else args.push('--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader');
  if (process.getuid && process.getuid() === 0) args.push('--no-sandbox');
  const child = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/version');
      if (res.ok) return { child, info: await res.json(), stderr: () => stderr };
    } catch {}
    if (child.exitCode !== null) break;
    await sleep(120);
  }
  try { child.kill('SIGKILL'); } catch {}
  throw new Error('the browser did not expose a DevTools endpoint. stderr tail: ' + stderr.slice(-400));
}

/* --------------------------------------------------------------- png stats
   Chrome writes 8-bit RGB/RGBA PNGs. Decoding them here turns "is the canvas
   blank?" into a measurement: a blank frame has ~1 distinct colour and a
   luminance spread near zero.
------------------------------------------------------------------------- */
function decodePng(buf) {
  if (buf.length < 8) return null;
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) return null;
  let off = 8;
  let width = 0; let height = 0; let bitDepth = 0; let colorType = 0; let interlace = 0;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!width || !height || bitDepth !== 8 || interlace) return { width, height, unsupported: true };
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!channels) return { width, height, unsupported: true };

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const line = raw.subarray(pos, pos + stride);
    pos += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      const v = line[x];
      let val;
      if (filter === 0) val = v;
      else if (filter === 1) val = v + a;
      else if (filter === 2) val = v + b;
      else if (filter === 3) val = v + ((a + b) >> 1);
      else {
        const p = a + b - c;
        const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
        val = v + (pa <= pb && pa <= pc ? a : (pb <= pc ? b : c));
      }
      cur[x] = val & 0xff;
    }
  }
  return { width, height, channels, pixels: out, stride };
}

function statsOf(decoded) {
  if (!decoded || decoded.unsupported || !decoded.pixels) return { ok: false };
  const { width, height, channels, pixels, stride } = decoded;
  const stepX = Math.max(1, Math.floor(width / 240));
  const stepY = Math.max(1, Math.floor(height / 240));
  let n = 0; let sum = 0; let sum2 = 0;
  const buckets = new Set();
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const i = y * stride + x * channels;
      const r = pixels[i]; const g = channels >= 3 ? pixels[i + 1] : r; const b = channels >= 3 ? pixels[i + 2] : r;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sum += luma; sum2 += luma * luma; n++;
      buckets.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }
  }
  const mean = sum / n;
  const sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  return { ok: true, width, height, meanLuma: Number(mean.toFixed(1)), sdLuma: Number(sd.toFixed(1)), distinctColors: buckets.size };
}

/* ------------------------------------------------------- server + probing */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.txt': 'text/plain; charset=utf-8',
};

async function startServer(root) {
  const requests = [];
  const server = httpServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const target = path.join(root, rel);
    requests.push(rel);
    if (!target.startsWith(root)) { res.writeHead(403).end('forbidden'); return; }
    try {
      const buf = await readFile(target);
      res.writeHead(200, { 'content-type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  const port = await freePort();
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { server, port, requests };
}

const PROBE = `(async () => {
  const out = { hasGame: false, phase: null, stats: null, selfTests: null, errors: [], actions: [] };
  const g = window.__game || window.__omGame;
  if (!g) return out;
  out.hasGame = true;
  out.contract = window.__game ? 'game' : (g.getState ? 'omGame' : 'omGame-state');
  const readState = function () { return g.getState ? g.getState() : (g.state ? g.state() : null); };
  try { const st = readState(); out.phase = st ? st.phase : null; } catch (e) { out.errors.push('state read threw: ' + e); }
  try { out.stats = g.getStats ? g.getStats() : null; } catch (e) { out.errors.push('getStats threw: ' + e); }
  if (g.runSelfTests) {
    try { out.selfTests = await g.runSelfTests(); } catch (e) { out.errors.push('runSelfTests threw: ' + (e && e.message || e)); }
  }
  try { const st2 = readState(); out.phaseAfterTests = st2 ? st2.phase : null; } catch (e) {}
  return out;
})()`;

const ACTION_POOL = ['flap', 'jump', 'up', 'fire', 'shoot', 'act', 'drop', 'rotate', 'left', 'right', 'boost'];

/* One input tick: restart when the game is idle or over, otherwise press. The
   harness cannot play well, but it can keep the game in a playing state, which
   is what makes a captured frame show real gameplay. */
function driverExpr(action) {
  const a = action ? JSON.stringify(action) : 'null';
  return '(function(){var g=window.__game||window.__omGame;if(!g)return "no-game";var s=null;try{s=g.getState?g.getState():(g.state?g.state():null);}catch(e){return "state-threw";}' +
    'if(!s)return "no-state";if(s.phase==="ready"||s.phase==="win"||s.phase==="loss"){try{g.sendAction("start");}catch(e){}return "start";}' +
    'if(' + a + '){try{g.sendAction(' + a + ');}catch(e){}return "act";}return "idle";})()';
}

async function drive(cdp, sid, action, ms, tickMs) {
  const end = Date.now() + ms;
  let ticks = 0;
  while (Date.now() < end) {
    await evaluate(cdp, sid, driverExpr(action));
    ticks++;
    await sleep(tickMs || 150);
  }
  return ticks;
}

async function evaluate(cdp, sid, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception && r.exceptionDetails.exception.description || 'evaluate failed');
  return r.result ? r.result.value : undefined;
}

async function main() {
  const target = path.resolve(opts.game);
  if (!existsSync(target)) { console.error('playtest: no such path: ' + target); process.exit(2); }
  const isDir = (await stat(target)).isDirectory();
  const root = isDir ? target : path.dirname(target);
  const hasManifest = existsSync(path.join(root, 'game.json'));
  const isLibraryDir = hasManifest;
  const entry = isDir ? 'index.html' : path.basename(target);
  if (!existsSync(path.join(root, entry))) {
    console.error('playtest: ' + root + ' has no ' + entry + ' - name the game entry index.html, or pass the .html file itself');
    process.exit(2);
  }
  const chrome = findChrome(opts.chrome);
  if (!chrome) {
    console.error('playtest: no Chrome/Chromium/Edge found. Set CHROME_PATH or pass --chrome <path>.');
    process.exit(2);
  }

  const { server, port: httpPort, requests } = await startServer(root);
  const baseUrl = 'http://127.0.0.1:' + httpPort + '/' + encodeURIComponent(entry);
  const outDir = opts.out ? path.resolve(String(opts.out)) : root;
  const shotsDir = path.join(outDir, 'playtests');
  await mkdir(shotsDir, { recursive: true });

  const profile = await mkdtemp(path.join(tmpdir(), 'playtest-profile-'));
  const debugPort = await freePort();
  const { child, info } = await launchBrowser(chrome, debugPort, profile);

  const report = { game: path.relative(process.cwd(), isDir ? root : target), chrome, url: baseUrl,
    startedAt: new Date().toISOString(), viewports: [], errors: [], failedRequests: [], play: null, verdict: 'pass' };

  let cdp;
  try {
    cdp = await Cdp.connect(info.webSocketDebuggerUrl);
    const targetRes = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const attach = await cdp.send('Target.attachToTarget', { targetId: targetRes.targetId, flatten: true });
    const sid = attach.sessionId;

    const latched = { errors: [], cons: [] };
    cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      latched.errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text || 'exception');
    }, sid);
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type !== 'error' && p.type !== 'assert') return;
      latched.cons.push((p.args || []).map((a) => (a.value !== undefined ? a.value : a.description || a.type)).join(' '));
    }, sid);
    cdp.on('Log.entryAdded', (p) => {
      const e = p.entry || {};
      // browsers always request a favicon; a missing one is not a broken asset
      if (e.url && /\/favicon\.ico$/.test(e.url)) return;
      if (e.level === 'error') latched.errors.push(((e.source || '') + ': ' + (e.text || '')).trim());
    }, sid);
    cdp.on('Network.loadingFailed', (p) => {
      if (p.type === 'Image' || p.type === 'Script' || p.type === 'XHR' || p.type === 'Fetch' || p.type === 'Media') {
        latched.errors.push('request failed (' + p.type + '): ' + (p.errorText || '') + (p.requestId ? ' ' + p.requestId : ''));
      }
    }, sid);
    cdp.on('Network.responseReceived', (p) => {
      const r = p.response || {};
      if (r.status < 400) return;
      if (/\/favicon\.ico$/.test(r.url || '')) return;
      report.failedRequests.push({ status: r.status, url: r.url });
    }, sid);

    for (const m of ['Page', 'Runtime', 'Log', 'Network']) await cdp.send(m + '.enable', {}, sid);

    async function visit(width, height) {
      latched.errors.length = 0; latched.cons.length = 0;
      report.failedRequests.length = 0;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 }, sid);
      const loaded = new Promise((resolve) => cdp.on('Page.loadEventFired', () => resolve(), sid));
      await cdp.send('Page.navigate', { url: baseUrl }, sid);
      await Promise.race([loaded, sleep(8000)]);
      await sleep(opts.wait);
    }

    async function capture(file) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sid);
      await writeFile(file, Buffer.from(shot.data, 'base64'));
      return (await readFile(file)).length;
    }

    // A first pass drives the game so the captured frames come from real play.
    if (opts.play > 0) {
      await visit(1440, 900);
      const probe = await evaluate(cdp, sid, PROBE);
      report.probe = probe;
      let action = null;
      if (probe.hasGame) {
        for (const a of ACTION_POOL) {
          try {
            const ok = await evaluate(cdp, sid, '(function(){var g=window.__game||window.__omGame;if(!g||!g.sendAction)return false;try{return g.sendAction(' + JSON.stringify(a) + ')===true;}catch(e){return false;}})()');
            if (ok) { action = a; break; }
          } catch {}
        }
        const hasBot = await evaluate(cdp, sid, 'typeof (window.__game && window.__game.autoplay) === "function"');
        if (hasBot) await evaluate(cdp, sid, 'window.__game.autoplay(' + (opts.play * 1000) + ')');
        const sent = await drive(cdp, sid, hasBot ? null : action, opts.play * 1000, 150);
        const stateAfter = await evaluate(cdp, sid, '(function(){var g=window.__game||window.__omGame;return g?(g.getState?g.getState():(g.state?g.state():null)):null;})()');
        const statsAfter = await evaluate(cdp, sid, '(function(){var g=window.__game||window.__omGame;return g&&g.getStats?g.getStats():null;})()');
        report.play = { action, inputs: sent, bot: !!hasBot, phase: stateAfter && stateAfter.phase, score: statsAfter && statsAfter.score };
      }
      report.errors.push(...latched.errors.map((t) => ({ viewport: 'play', text: String(t).slice(0, 400) })));
      latched.errors.length = 0;
    }

    for (const spec of opts.shots) {
      const mm = String(spec).match(/^(\d+)x(\d+)$/);
      if (!mm) { console.error('playtest: bad --shots entry: ' + spec); continue; }
      const w = Number(mm[1]); const h = Number(mm[2]);
      await visit(w, h);
      if (opts.play > 0) {
        // This is a fresh page, so the bot has to be armed again here; then give
        // it enough time to reach the first gate so the frame shows the loop.
        const bot = !!(report.play && report.play.bot);
        const warm = bot ? Math.max(3400, opts.play * 1000) : Math.min(2200, opts.play * 500);
        if (bot) await evaluate(cdp, sid, 'window.__game.autoplay(' + (warm + 2000) + ')').catch(() => {});
        await drive(cdp, sid, bot ? null : report.play && report.play.action, warm, 140);
        const phase = await evaluate(cdp, sid, '(function(){var g=window.__game||window.__omGame;if(!g)return null;var s=g.getState?g.getState():(g.state?g.state():null);return s?s.phase:null;})()');
        if (phase !== 'playing') {
          await evaluate(cdp, sid, '(function(){var g=window.__game||window.__omGame;if(g&&g.sendAction){try{g.sendAction("start");}catch(e){}}})()').catch(() => {});
          await drive(cdp, sid, bot ? null : report.play && report.play.action, 500, 120);
        }
      }
      const file = path.join(shotsDir, 'shot-' + w + 'x' + h + '.png');
      const bytes = await capture(file);
      const stats = statsOf(decodePng(await readFile(file)));
      const blank = !stats.ok ? true : (stats.distinctColors <= 2 || stats.sdLuma < 4);
      report.viewports.push({ viewport: w + 'x' + h, shot: path.relative(process.cwd(), file), bytes, ...stats, blank });
      for (const t of latched.errors) report.errors.push({ viewport: w + 'x' + h, text: String(t).slice(0, 400) });
      for (const c of latched.cons) report.errors.push({ viewport: w + 'x' + h, text: 'console: ' + String(c).slice(0, 400) });
      for (const f of report.failedRequests) report.errors.push({ viewport: w + 'x' + h, text: 'HTTP ' + f.status + ' ' + f.url });
      latched.errors.length = 0; latched.cons.length = 0;
    }

    if (opts.cover) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }, sid);
      if (opts.play > 0) {
        const bot = !!(report.play && report.play.bot);
        if (bot) await evaluate(cdp, sid, 'window.__game.autoplay(6000)').catch(() => {});
        await drive(cdp, sid, bot ? null : report.play && report.play.action, bot ? 3600 : 1500, 140);
      }
      await sleep(600);
      report.cover = path.relative(process.cwd(), path.join(root, 'cover.png'));
      await capture(path.join(root, 'cover.png'));
    }

    const finalProbe = await evaluate(cdp, sid, PROBE);
    report.tests = finalProbe;
    for (const e of finalProbe.errors || []) report.errors.push({ viewport: 'self-test', text: String(e).slice(0, 400) });
    for (const t of latched.errors) report.errors.push({ viewport: 'self-test', text: String(t).slice(0, 400) });
  } finally {
    server.close();
    try { child.kill('SIGKILL'); } catch {}
    if (!opts.keep) { try { await rm(profile, { recursive: true, force: true }); } catch {} }
  }

  report.requests = requests.length;
  const selfTests = report.tests && report.tests.selfTests ? report.tests.selfTests : null;
  const failedTests = selfTests ? Object.keys(selfTests).filter((k) => !(selfTests[k] && selfTests[k].pass)) : [];
  const blankShots = report.viewports.filter((v) => v.blank).map((v) => v.viewport);
  const noGame = !(report.tests && report.tests.hasGame);
  const contract = (report.tests && report.tests.contract) || (noGame ? null : 'game');
  const libraryBuild = isLibraryDir || String(contract || '').indexOf('omGame') === 0;
  const missingCover = opts.cover && !report.cover;
  const contractMissing = noGame && !hasManifest;
  const hardFail = report.errors.length > 0 || blankShots.length > 0 || failedTests.length > 0 || (!selfTests && !libraryBuild) || contractMissing || missingCover;
  report.summary = {
    contract,
    library: isLibraryDir,
    selfTests: selfTests ? { total: Object.keys(selfTests).length, failed: failedTests } : null,
    blankShots, errorCount: report.errors.length, failedRequests: report.failedRequests.length,
  };
  report.verdict = hardFail ? 'fail' : (opts.strict && selfTests && Object.keys(selfTests).length < 3 ? 'warn' : 'pass');

  const out = ['playtest ' + report.game + '  ->  ' + report.verdict.toUpperCase()];
  for (const v of report.viewports) {
    out.push('  ' + v.viewport.padEnd(10) + (v.blank ? 'BLANK ' : 'drawn ') +
      ' luma ' + (v.meanLuma == null ? '?' : v.meanLuma) + ' sd ' + (v.sdLuma == null ? '?' : v.sdLuma) +
      ' colours ' + (v.distinctColors == null ? '?' : v.distinctColors) +
      '  ' + Math.round((v.bytes || 0) / 1024) + 'kB  -> ' + v.shot);
  }
  if (report.play) out.push('  played ' + opts.play + 's  (' + report.play.inputs + ' inputs, action "' + (report.play.action || 'none accepted') + '")');
  if (contractMissing) out.push('  NO window.__game / __omGame - the runtime contract is missing, so nothing can be verified');
  else if (noGame) out.push('  no runtime contract on this library build - frames and errors are real, but nothing can be driven');
  else if (selfTests) {
    const total = Object.keys(selfTests).length;
    out.push('  self-tests ' + (total - failedTests.length) + '/' + total + ' pass' + (failedTests.length ? '  FAILED: ' + failedTests.join(', ') : ''));
    for (const k of failedTests) out.push('    - ' + k + ': ' + (selfTests[k] && selfTests[k].detail ? selfTests[k].detail : 'no detail'));
  } else if (libraryBuild) {
    out.push('  self-tests none - this is an upstream OpenGame template (window.__omGame); frames and errors are real, the build has no self-test suite');
  } else {
    out.push('  self-tests MISSING - expose window.__game.runSelfTests()');
  }
  if (report.errors.length) {
    out.push('  errors:');
    for (const e of report.errors.slice(0, 10)) out.push('    - ' + String(e.text || '').slice(0, 240));
    if (report.errors.length > 10) out.push('    ... ' + (report.errors.length - 10) + ' more in the JSON report');
  }
  console.log(out.join('\n'));

  const jsonPath = opts.json ? path.resolve(opts.json) : path.join(outDir, '.playtest.json');
  await mkdir(path.dirname(jsonPath), { recursive: true });
  await writeFile(jsonPath, JSON.stringify(report, null, 2));
  console.log('  report -> ' + path.relative(process.cwd(), jsonPath));
  process.exit(report.verdict === 'pass' ? 0 : 1);
}

main().catch((err) => {
  console.error('playtest: ' + (err && err.stack || err));
  process.exit(2);
});

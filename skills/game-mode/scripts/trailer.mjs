#!/usr/bin/env node
/* trailer.mjs - record a real play session and cut a 9:16 playable-ad clip.

   Store pages want a vertical clip of the game actually being played, not a
   mockup. This drives the build in a headless browser through its own
   autoplay hook, captures frames off the live canvas, and hands them to
   ffmpeg. No screen recorder, no ffmpeg filter that fakes gameplay.

     node trailer.mjs game.html
     node trailer.mjs game.html --seconds 12 --out ads/game-9x16.mp4
     node trailer.mjs game.html --size 1080x1920 --fps 15 --cover cover.png

   Requires ffmpeg on PATH. Zero npm dependencies, Node 22+.
*/

import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const HELP = `trailer - record a 9:16 playable-ad clip from a real run

  node trailer.mjs <game.html> [options]

Options
  --seconds <n>   how long to record            (default: 10)
  --fps <n>       capture rate                  (default: 12)
  --size <WxH>    output size                   (default: 720x1280)
  --out <path>    mp4 path                      (default: next to the game)
  --cover <path>  also write a PNG cover frame
  --wait <ms>     warm-up before the first frame (default: 2500)
  --skip <ms>     gameplay to run before recording starts (default: 1200)
  --chrome <path> use a specific Chrome/Chromium binary
  --keep          keep the captured frames and say where they are

The build must expose window.__game.autoplay(ms). Without it the recorder still
runs, but it drives the game with a generic input instead, and the clip will
show whatever that produces - honest, but usually worse.`;

function fail(message) {
  console.error('trailer: ' + message);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { seconds: 10, fps: 15, size: '720x1280', out: null, cover: null, wait: 2500, skip: 1200, chrome: null, keep: false, game: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seconds' || a === '--fps' || a === '--size' || a === '--out' || a === '--cover' || a === '--wait' || a === '--skip' || a === '--chrome') {
      const v = argv[++i];
      if (v === undefined) fail(a + ' needs a value');
      const key = a.slice(2);
      opts[key] = key === 'seconds' || key === 'fps' || key === 'wait' || key === 'skip' ? Number(v) : v;
    } else if (a === '--keep') {
      opts.keep = true;
    } else if (!opts.game) {
      opts.game = a;
    } else {
      fail('unexpected argument: ' + a);
    }
  }
  if (!opts.game) fail('name a game.html to record');
  if (!(opts.seconds > 0)) fail('--seconds must be greater than 0');
  if (!(opts.fps > 0)) fail('--fps must be greater than 0');
  if (!/^\d+x\d+$/.test(opts.size)) fail('--size must look like 720x1280');
  return opts;
}

function findChrome(explicit) {
  const candidates = explicit ? [explicit] : [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (statSync(c).isFile()) return c;
    } catch {}
  }
  fail('no Chrome found. Pass --chrome <path> or set CHROME_PATH.');
}

function serve(root, entry) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    const file = pathname === '/' ? join(root, entry) : join(root, pathname.replace(/^\/+/, ''));
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    let body;
    try {
      body = readFileSync(file);
    } catch {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForPort(port, deadlineMs) {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/version');
      if (res.ok) return await res.json();
    } catch {}
    await sleep(120);
  }
  return null;
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Set();
    this.ready = new Promise((ok, no) => {
      this.ws.addEventListener('open', () => ok());
      this.ws.addEventListener('error', () => no(new Error('cdp socket error')));
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { ok, no } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) no(new Error(msg.error.message));
        else ok(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners) fn(msg);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((ok, no) => {
      this.pending.set(id, { ok, no });
      this.ws.send(JSON.stringify(payload));
    });
  }
  on(fn) {
    this.listeners.add(fn);
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(HELP);
    return;
  }
  const gamePath = resolve(opts.game);
  if (!existsSync(gamePath)) fail('no game at ' + gamePath);

  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch {
    fail('ffmpeg is not on PATH; install it first');
  }

  const root = dirname(gamePath);
  const entry = basename(gamePath);
  const [width, height] = opts.size.split('x').map(Number);
  const server = await serve(root, entry);
  const port = server.address().port;
  const url = 'http://127.0.0.1:' + port + '/' + encodeURIComponent(entry);

  const chrome = findChrome(opts.chrome);
  const profile = mkdtempSync(join(tmpdir(), 'trailer-profile-'));
  const debugPort = 9000 + Math.floor(Math.random() * 900);
  const { spawn } = await import('node:child_process');
  const proc = spawn(chrome, [
    '--headless=new',
    '--remote-debugging-port=' + debugPort,
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--mute-audio',
    '--window-size=' + width + ',' + height,
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=' + (process.env.TRAILER_GPU || 'swiftshader'),
    'about:blank',
  ], { stdio: 'ignore' });

  const framesDir = mkdtempSync(join(tmpdir(), 'trailer-frames-'));
  let cdp = null;
  let exitCode = 0;

  try {
    const version = await waitForPort(debugPort, 15000);
    if (!version) fail('Chrome did not expose a debugging port');

    cdp = new Cdp(version.webSocketDebuggerUrl);
    await cdp.ready;
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: height > width,
    }, sessionId);
    await cdp.send('Page.navigate', { url }, sessionId);
    await sleep(opts.wait);

    const armed = await cdp.send('Runtime.evaluate', {
      expression: 'typeof (window.__game && window.__game.autoplay) === "function"',
      returnByValue: true,
    }, sessionId);
    const hasAutoplay = Boolean(armed.result && armed.result.value);

    if (hasAutoplay) {
      await cdp.send('Runtime.evaluate', {
        expression: 'window.__game.autoplay(' + Math.round((opts.seconds + 3) * 1000) + '); true',
        returnByValue: true,
      }, sessionId);
    }

    if (opts.skip > 0) await sleep(opts.skip);

    const totalFrames = Math.max(2, Math.round(opts.seconds * opts.fps));
    const interval = 1000 / opts.fps;
    const started = Date.now();

    for (let i = 0; i < totalFrames; i++) {
      const target = started + i * interval;
      const wait = target - Date.now();
      if (wait > 0) await sleep(wait);
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }, sessionId);
      writeFileSync(join(framesDir, 'frame-' + String(i).padStart(4, '0') + '.png'), Buffer.from(shot.data, 'base64'));
    }

    const outPath = opts.out ? resolve(opts.out) : join(root, basename(gamePath, '.html') + '-9x16.mp4');
    mkdirSync(dirname(outPath), { recursive: true });

    execFileSync('ffmpeg', [
      '-y',
      '-framerate', String(opts.fps),
      '-i', join(framesDir, 'frame-%04d.png'),
      '-vf', 'scale=' + width + ':' + height + ':force_original_aspect_ratio=decrease,pad=' + width + ':' + height + ':(ow-iw)/2:(oh-ih)/2:color=0x000000,fade=t=out:st=' + Math.max(0, opts.seconds - 0.5) + ':d=0.5,format=yuv420p',
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '18',
      '-movflags', '+faststart',
      '-pix_fmt', 'yuv420p',
      outPath,
    ], { stdio: 'pipe' });

    const frames = totalFrames;
    console.log('trailer -> ' + outPath);
    console.log('  clip     ' + opts.seconds + 's at ' + width + 'x' + height + ', ' + opts.fps + ' fps, ' + frames + ' frames');
    console.log('  source   ' + (hasAutoplay ? 'window.__game.autoplay - a real run' : 'no autoplay hook; frames show the idle build'));
    console.log('  size     ' + (statSync(outPath).size / 1024).toFixed(0) + ' kB');

    if (opts.cover) {
      const coverPath = resolve(opts.cover);
      mkdirSync(dirname(coverPath), { recursive: true });
      const pick = join(framesDir, 'frame-' + String(Math.floor(totalFrames * 0.6)).padStart(4, '0') + '.png');
      execFileSync('ffmpeg', ['-y', '-i', pick, '-frames:v', '1', coverPath], { stdio: 'pipe' });
      console.log('  cover    ' + coverPath);
    }

    if (opts.keep) console.log('  frames   ' + framesDir);
    else rmSync(framesDir, { recursive: true, force: true });
  } catch (err) {
    console.error('trailer: ' + (err && err.message ? err.message : String(err)));
    exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch {}
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }

  process.exit(exitCode);
}

main();


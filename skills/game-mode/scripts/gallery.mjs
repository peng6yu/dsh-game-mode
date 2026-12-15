#!/usr/bin/env node
/* gallery.mjs - the official template library, downloaded and kept local.

   Game Mode builds its own files. This is the other direction: 475 published
   OpenGame templates (Apache-2.0, with a per-file provenance.json) available
   offline, so a build can start from a working game instead of a blank page.

     node gallery.mjs sync                 # download the library (about 210 MB)
     node gallery.mjs sync --from x.tar.gz # or from a tarball you already have
     node gallery.mjs list --query merge
     node gallery.mjs info lantern-hop
     node gallery.mjs serve                # browse covers and play them locally
     node gallery.mjs export lantern-hop ./my-build

   The library lives outside the plugin (default ~/.dsh/game-mode-library) so the
   package stays small and a resync never touches your builds.

   Assets in the upstream repository are stored with Git LFS. sync resolves the
   pointer files through the public LFS batch API, so what lands here is the real
   art, not a 130-byte text stub. That is the difference between a library that
   looks right in a screenshot and one that plays.
*/

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, createWriteStream } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';

const REPO = 'nexu-io/opengame';
const TAR_URL = 'https://codeload.github.com/' + REPO + '/tar.gz/refs/heads/main';
const MEDIA_URL = 'https://media.githubusercontent.com/media/nexu-io/opengame/main/templates/games/';
const LFS_BATCH = 'https://github.com/' + REPO + '.git/info/lfs/objects/batch';

const HELP = [
  'gallery - the official OpenGame template library, kept locally',
  '',
  '  node gallery.mjs sync [--dir <path>] [--from <tar.gz>] [--no-lfs] [--force] [--jobs 6]',
  '  node gallery.mjs list [--query <text>] [--genre <g>] [--json]',
  '  node gallery.mjs info <id>',
  '  node gallery.mjs serve [--port 8100] [--dir <path>]',
  '  node gallery.mjs export <id> <dest>',
  '  node gallery.mjs verify [--dir <path>]',
  '',
  'Default library: ~/.dsh/game-mode-library (override with --dir or GAME_LIBRARY).',
].join('\n');

function fail(message) {
  console.error('gallery: ' + message);
  process.exit(1);
}

function envWithoutProxy() {
  const env = { ...process.env };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'ALL_PROXY', 'all_proxy']) delete env[k];
  return env;
}

function curl(args, opts) {
  const r = spawnSync('curl', args, { env: envWithoutProxy(), maxBuffer: 64 * 1024 * 1024, ...(opts || {}) });
  if (r.error) return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from(String(r.error.message)) };
  return r;
}

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

function reason(r) {
  const e = r && r.stderr ? r.stderr.toString().trim() : '';
  if (e) return e.slice(0, 120);
  return r && r.status !== undefined ? 'exit ' + r.status : 'unknown';
}

function relPath(dir, p) {
  return relative(dir, p);
}

function libraryDir(flag) {
  return resolve(flag || process.env.GAME_LIBRARY || join(homedir(), '.dsh', 'game-mode-library'));
}

function gamesDir(dir) {
  return join(dir, 'games');
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function walk(dir, fn) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, fn);
    else fn(p);
  }
}

function isPointer(file) {
  try {
    if (statSync(file).size > 400) return null;
    const text = readFileSync(file, 'utf8');
    if (!text.startsWith('version https://git-lfs')) return null;
    const oid = (text.match(/^oid sha256:([0-9a-f]{64})$/m) || [])[1];
    const size = Number((text.match(/^size (\d+)$/m) || [])[1]);
    return oid && Number.isFinite(size) ? { oid, size } : null;
  } catch {
    return null;
  }
}

function collectPointers(root) {
  const found = [];
  walk(root, function (p) {
    const ptr = isPointer(p);
    if (ptr) found.push({ path: p, oid: ptr.oid, size: ptr.size });
  });
  return found;
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function extractTar(tarball, dir) {
  mkdirSync(dir, { recursive: true });
  const r = spawnSync('tar', ['-xzf', tarball, '-C', dir, '--strip-components=2', 'opengame-main/templates/games'], {
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.status !== 0) fail('tar failed: ' + (r.stderr ? r.stderr.toString().slice(0, 300) : 'unknown'));
}

async function cmdSync(argv) {
  const opts = parseArgs(argv);
  const dir = libraryDir(opts.dir);
  const dest = gamesDir(dir);
  mkdirSync(dir, { recursive: true });

  if (opts.force && existsSync(dest)) {
    spawnSync('rm', ['-rf', dest]);
  }
  if (!existsSync(dest) || readdirSync(dest).length === 0) {
    const tarball = opts.from ? resolve(String(opts.from)) : join(dir, '.cache', 'opengame.tar.gz');
    if (opts.from && !existsSync(tarball)) fail('no such tarball: ' + tarball);
    if (!opts.from) {
      mkdirSync(join(dir, '.cache'), { recursive: true });
      console.log('gallery: downloading ' + TAR_URL);
      const r = curl(['-sSL', '--fail', '-o', tarball, TAR_URL], { timeout: 1800000 });
      if (r.status !== 0) fail('download failed (network or proxy); pass --from <tarball> instead');
    }
    console.log('gallery: extracting templates/games');
    extractTar(tarball, dir);
    if (!opts.from) spawnSync('rm', ['-f', tarball]);
  } else {
    console.log('gallery: library already extracted, reusing ' + dest);
  }

  const games = readdirSync(dest).filter(function (d) { return statSync(join(dest, d)).isDirectory(); });
  if (opts['no-lfs']) {
    console.log('gallery: skipped LFS (' + games.length + ' games, art may be placeholder stubs)');
    return;
  }

  const pointers = collectPointers(dest);
  if (pointers.length === 0) {
    console.log('gallery: no LFS pointers left (' + games.length + ' games)');
    await fetchCovers(dest, opts);
    writeLibraryJson(dir, games);
    return;
  }
  const totalMiB = (pointers.reduce(function (a, b) { return a + b.size; }, 0) / 1048576).toFixed(1);
  console.log('gallery: resolving ' + pointers.length + ' LFS objects (' + totalMiB + ' MiB)');

  const jobs = Number(opts.jobs) || 8;
  let done = 0;
  let bytes = 0;
  const failed = [];
  let cursor = 0;
  async function worker() {
    while (cursor < pointers.length) {
      const p = pointers[cursor++];
      const rel = relative(dest, p.path);
      const href = MEDIA_URL + rel.split('/').map(encodeURIComponent).join('/');
      const tmp = p.path + '.part';
      let ok = false;
      for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
        const r = curl(['-sS', '--fail', '-4', '--http1.1', '--retry', '2', '-o', tmp, href], { timeout: 180000 });
        if (r.status === 0 && sha256(tmp) === p.oid) { ok = true; break; }
        if (attempt === 4) console.warn('gallery: failed ' + rel + ' (' + reason(r) + ')');
        else await sleep(700 * attempt);
      }
      if (ok) {
        renameSync(tmp, p.path);
        done++;
        bytes += p.size;
        if (done % 25 === 0) console.log('gallery: ' + done + '/' + pointers.length + ' assets, ' + (bytes / 1048576).toFixed(1) + ' MiB');
      } else {
        try { unlinkSync(tmp); } catch {}
        failed.push(rel);
      }
    }
  }
  const workers = [];
  for (let w = 0; w < jobs; w++) workers.push(worker());
  await Promise.all(workers);
  console.log('gallery: ' + done + '/' + pointers.length + ' objects, ' + (bytes / 1048576).toFixed(1) + ' MiB');

  await fetchCovers(dest, opts);

  const left = collectPointers(dest).length;
  writeLibraryJson(dir, games);
  console.log('gallery: ready at ' + dir);
  console.log('  games   ' + games.length);
  console.log('  stubs   ' + left + (left === 0 ? ' (all assets resolved)' : ' still unresolved'));
  if (failed.length) {
    console.log('  failed  ' + failed.length + ' (' + failed.slice(0, 5).join(', ') + (failed.length > 5 ? ', ...' : '') + ')');
    console.log('  rerun sync to retry just the unresolved ones');
  }
}

function loadGame(dir, id) {
  const file = join(gamesDir(dir), id, 'game.json');
  if (!existsSync(file)) fail('no such game in the library: ' + id);
  const meta = JSON.parse(readFileSync(file, 'utf8'));
  return meta;
}

function metaLine(meta) {
  const tags = (meta.tags || []).slice(0, 2).join(',');
  return [meta.id, meta.genre || '-', meta.style || '-', meta.setting || '-', tags].join('  ');
}

function cmdList(argv) {
  const opts = parseArgs(argv);
  const dir = libraryDir(opts.dir);
  const root = gamesDir(dir);
  if (!existsSync(root)) fail('no library at ' + dir + '; run: node gallery.mjs sync');
  const ids = readdirSync(root).filter(function (d) { return existsSync(join(root, d, 'game.json')); }).sort();
  const rows = [];
  for (const id of ids) {
    const meta = JSON.parse(readFileSync(join(root, id, 'game.json'), 'utf8'));
    const text = [meta.id, meta.title, meta.description, meta.genre, meta.style, meta.setting, (meta.tags || []).join(' '), Object.values(meta.i18n || {}).map(function (v) { return v.title + ' ' + v.description; }).join(' ')].join(' ').toLowerCase();
    if (opts.query && !text.includes(String(opts.query).toLowerCase())) continue;
    if (opts.genre && String(meta.genre) !== String(opts.genre)) continue;
    rows.push(meta);
  }
  if (opts.json) { console.log(JSON.stringify(rows, null, 2)); return; }
  console.log(rows.length + ' game(s)');
  for (const m of rows) console.log('  ' + metaLine(m) + '  ' + (m.title || ''));
}

function cmdInfo(argv) {
  const opts = parseArgs(argv);
  const id = opts._[0];
  if (!id) fail('which game? node gallery.mjs info <id>');
  const dir = libraryDir(opts.dir);
  const meta = loadGame(dir, id);
  console.log(meta.title + '  (' + meta.id + ')');
  console.log('  genre     ' + (meta.genre || '-') + ' / ' + (meta.style || '-') + ' / ' + (meta.setting || '-'));
  console.log('  players   ' + (meta.multiplayer ? 'up to ' + meta.maxPlayers : '1'));
  console.log('  entry     ' + (meta.entry || 'index.html'));
  console.log('  cover     ' + (meta.cover || '-'));
  console.log('  controls  ' + (meta.controls || '-'));
  console.log('  desc      ' + (meta.description || '-'));
  console.log('  path      ' + join(gamesDir(dir), id));
}

function cmdExport(argv) {
  const opts = parseArgs(argv);
  const [id, dest] = opts._;
  if (!id || !dest) fail('usage: node gallery.mjs export <id> <dest>');
  const dir = libraryDir(opts.dir);
  const src = join(gamesDir(dir), id);
  if (!existsSync(src)) fail('no such game: ' + id);
  const target = resolve(String(dest));
  mkdirSync(target, { recursive: true });
  const r = spawnSync('cp', ['-R', src + '/.', target], { maxBuffer: 8 * 1024 * 1024 });
  if (r.status !== 0) fail('copy failed');
  console.log('gallery: ' + id + ' -> ' + target);
  console.log('  entry ' + join(target, 'index.html'));
  console.log('  next  node <skill>/scripts/playtest.mjs ' + target);
}

async function fetchCovers(dest, opts) {
  if (opts['no-covers']) return;
    const need = [];
    for (const id of readdirSync(dest)) {
      const dir2 = join(dest, id);
      if (!existsSync(join(dir2, 'game.json')) || existsSync(join(dir2, 'cover.webp'))) continue;
      let meta = {};
      try { meta = JSON.parse(readFileSync(join(dir2, 'game.json'), 'utf8')); } catch { continue; }
      if (typeof meta.cover === 'string' && /^https?:/.test(meta.cover)) need.push({ id, url: meta.cover, dest: join(dir2, 'cover.webp') });
    }
    if (need.length) {
      console.log('gallery: fetching ' + need.length + ' covers the repo keeps remote');
      let ci = 0;
      let got = 0;
      async function coverWorker() {
        while (ci < need.length) {
          const c = need[ci++];
          for (let attempt = 1; attempt <= 3; attempt++) {
            const r = curl(['-sS', '--fail', '-4', '--http1.1', '-L', '-o', c.dest, c.url], { timeout: 60000 });
            if (r.status === 0 && statSync(c.dest).size > 1000) { got++; break; }
            if (attempt === 3) { try { unlinkSync(c.dest); } catch {} }
            else await sleep(400 * attempt);
          }
        }
      }
      const cw = [];
      for (let w = 0; w < 6; w++) cw.push(coverWorker());
      await Promise.all(cw);
      console.log('gallery: ' + got + '/' + need.length + ' covers downloaded');
    }
  }

function writeLibraryJson(dir, games) {
  const root = gamesDir(dir);
  const metas = [];
  for (const id of games) {
    const f = join(root, id, 'game.json');
    if (!existsSync(f)) continue;
    try { metas.push(JSON.parse(readFileSync(f, 'utf8'))); } catch {}
  }
  writeFileSync(join(dir, 'library.json'), JSON.stringify({
    source: 'https://github.com/' + REPO,
    license: 'Apache-2.0 (see LICENSE and each game provenance.json)',
    syncedAt: new Date().toISOString(),
    games: metas.length,
    entries: metas.map(function (m) { return { id: m.id, title: m.title, genre: m.genre, style: m.style, setting: m.setting, tags: m.tags }; }),
  }, null, 2) + '\n');
}

function cmdVerify(argv) {
  const opts = parseArgs(argv);
  const dir = libraryDir(opts.dir);
  const root = gamesDir(dir);
  if (!existsSync(root)) fail('no library at ' + dir);
  const left = collectPointers(root);
  const games = readdirSync(root).filter(function (d) { return existsSync(join(root, d, 'game.json')); }).length;
  console.log('library ' + dir);
  console.log('  games    ' + games);
  console.log('  stubs    ' + left.length);
  if (left.length) for (const p of left.slice(0, 10)) console.log('    ' + p.path);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function cmdServe(argv) {
  const opts = parseArgs(argv);
  const dir = libraryDir(opts.dir);
  const root = gamesDir(dir);
  if (!existsSync(root)) fail('no library at ' + dir + '; run: node gallery.mjs sync');
  const port = Number(opts.port) || 8100;
  const ids = readdirSync(root).filter(function (d) { return existsSync(join(root, d, 'game.json')); }).sort();
  const cards = [];
  for (const id of ids) {
    let meta = {};
    try { meta = JSON.parse(readFileSync(join(root, id, 'game.json'), 'utf8')); } catch {}
    const cover = existsSync(join(root, id, 'cover.webp')) ? '/games/' + id + '/cover.webp' : '';
    cards.push('<a class="card" href="/games/' + id + '/index.html" target="_blank" rel="noopener">' +
      (cover ? '<img src="' + cover + '" alt="" loading="lazy">' :
        '<div class="noimg" style="--h:' + (id.charCodeAt(0) * 7 % 360) + '"><span>' + escapeHtml((meta.title || id).slice(0, 1)) + '</span></div>') +
      '<div class="meta"><b>' + escapeHtml(meta.title || id) + '</b><span>' + escapeHtml([meta.genre, meta.style, meta.setting].filter(Boolean).join(' / ')) + '</span></div></a>');
  }
  const index = '<!doctype html><html lang="en"><meta charset="utf-8"><title>OpenGame library (' + ids.length + ')</title>' +
    '<style>body{margin:0;padding:28px;background:#0f1218;color:#e9eef7;font:14px/1.45 ui-sans-serif,system-ui,sans-serif}' +
    'h1{font-size:15px;letter-spacing:.06em;text-transform:uppercase;color:#9aa8c0;margin:0 0 18px}' +
    '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px}' +
    '.card{display:block;border-radius:12px;overflow:hidden;background:#171c26;text-decoration:none;color:inherit}' +
    'img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover;background:#10151d}' +
    '.noimg{aspect-ratio:3/4;display:flex;align-items:center;justify-content:center;' +
    'background:linear-gradient(160deg,hsl(var(--h) 26% 24%),hsl(var(--h) 30% 12%))}' +
    '.noimg span{font-size:40px;font-weight:800;color:#ffffff2e;letter-spacing:.04em}' +
    '.meta{padding:9px 11px 11px;display:grid;gap:2px}' +
    'b{font-size:13px;font-weight:600}.meta span{font-size:11px;color:#8b9ab5}' +
    'input{width:100%;max-width:340px;margin:0 0 18px;padding:9px 12px;border-radius:9px;border:0;background:#171c26;color:#e9eef7;font:inherit}' +
    '</style><h1>' + ids.length + ' OpenGame templates</h1>' +
    '<input id="q" placeholder="filter by title, genre, tag" autocomplete="off"><div class="grid" id="g">' + cards.join('') + '</div>' +
    '<script>const q=document.getElementById("q"),g=document.getElementById("g");q.oninput=()=>{const v=q.value.toLowerCase();' +
    'for(const c of g.children)c.style.display=c.textContent.toLowerCase().includes(v)?"":"none";};</script></html>';

  const server = createServer(function (req, res) {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(index);
      return;
    }
    const file = join(root, url.replace(/^\/games\//, ''));
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const type = MIME[file.slice(file.lastIndexOf('.'))] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  server.listen(port, '127.0.0.1', function () {
    console.log('gallery: ' + ids.length + ' games at http://127.0.0.1:' + port + '/');
    console.log('  covers and entries are served straight from ' + root);
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h') { console.log(HELP); return; }
  const rest = argv.slice(1);
  if (cmd === 'sync') return cmdSync(rest);
  if (cmd === 'list') return cmdList(rest);
  if (cmd === 'info') return cmdInfo(rest);
  if (cmd === 'serve') return cmdServe(rest);
  if (cmd === 'export') return cmdExport(rest);
  if (cmd === 'verify') return cmdVerify(rest);
  fail('unknown command ' + cmd + '; try --help');
}

main();

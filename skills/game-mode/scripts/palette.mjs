#!/usr/bin/env node
/* palette.mjs - keep a game on its colour contract.

   Every game-mode build keeps twelve colour tokens in one :root block, in
   role order. This script lists the shipped palettes, checks a palette for
   readable contrast, moves a palette into a build, and pulls a palette back
   out of a finished build so it can be reused.

     node palette.mjs list
     node palette.mjs check                     # all shipped palettes
     node palette.mjs check path/to/game.html   # the tokens in a build
     node palette.mjs apply dusk-violet game.html
     node palette.mjs apply palettes/x.css game.html --out reskin.html
     node palette.mjs extract game.html [id]

   Zero dependencies, Node 22+.
*/

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = resolve(HERE, '..');
const PALETTES = join(SKILL, 'palettes');

/* The contract. Colour order matters: each role must be able to sit on the
   one before it, and hero/signal must stay the loudest things on screen. */
const ROLES = ['bg', 'bg-2', 'fg', 'muted', 'ground', 'obstacle', 'hero', 'hero-2', 'signal', 'danger', 'fx', 'glow'];
const FONTS = ['font-display', 'font-body'];

const MIN = {
  'fg/bg': 7.0,
  'muted/bg': 4.0,
  'ground/bg': 1.15,
  'obstacle/bg': 1.9,
  'obstacle/ground': 1.15,
  'hero/bg': 4.0,
  'hero/obstacle': 1.6,
  'signal/bg': 4.0,
  'danger/bg': 3.0,
};

function hexToRgb(hex) {
  let h = String(hex).trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

function luminance(hex) {
  const c = hexToRgb(hex);
  if (!c) return null;
  const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return null;
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function readTokens(text) {
  const block = text.match(/:root\s*\{([\s\S]*?)\}/);
  if (!block) return null;
  const tokens = {};
  const re = /--([a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(block[1]))) tokens[m[1].toLowerCase()] = m[2].trim();
  return { tokens, block, index: block.index, length: block[0].length };
}

function paletteFiles() {
  if (!existsSync(PALETTES)) return [];
  return readdirSync(PALETTES).filter((f) => f.endsWith('.css')).sort().map((f) => join(PALETTES, f));
}

function loadPalettes() {
  return paletteFiles().map((file) => {
    const found = readTokens(readFileSync(file, 'utf8'));
    return { file, id: basename(file, '.css'), tokens: found ? found.tokens : {} };
  });
}

function audit(tokens) {
  const rows = [];
  let ok = true;
  const pair = (name, a, b) => {
    const need = MIN[name];
    if (!tokens[a] || !tokens[b]) { rows.push({ name, ratio: null, need, pass: false, note: 'missing token' }); ok = false; return; }
    const ratio = contrast(tokens[a], tokens[b]);
    const pass = ratio !== null && ratio >= need;
    if (!pass) ok = false;
    rows.push({ name, ratio, need, pass });
  };
  for (const name of Object.keys(MIN)) {
    const [a, b] = name.split('/');
    pair(name, a, b);
  }
  const missing = ROLES.filter((r) => !tokens[r]);
  if (missing.length) { ok = false; rows.push({ name: 'roles', ratio: null, need: 0, pass: false, note: 'missing ' + missing.join(', ') }); }
  return { ok, rows };
}

function fmt(n) { return n === null ? '  n/a' : n.toFixed(2).padStart(5); }

function cmdList() {
  const pals = loadPalettes();
  if (!pals.length) { console.error('palette: no palettes in ' + PALETTES); process.exit(2); }
  console.log(pals.length + ' palettes in palettes/\n');
  for (const p of pals) {
    const t = p.tokens;
    const audit1 = audit(t);
    console.log('  ' + p.id.padEnd(16) + (audit1.ok ? 'ok  ' : 'low ') + (t.bg || '?') + ' -> ' + (t.hero || '?') + '  signal ' + (t.signal || '?') + '  ground ' + (t.ground || '?') + '  obstacle ' + (t.obstacle || '?'));
  }
  console.log('\napply one:  node palette.mjs apply <id> <game.html>');
}

function cmdCheck(targets) {
  const list = targets.length
    ? targets.map((t) => ({
        label: t,
        tokens: (() => { const f = readTokens(readFileSync(t, 'utf8')); return f ? f.tokens : {}; })(),
      }))
    : loadPalettes().map((p) => ({ label: p.id, tokens: p.tokens }));
  let failed = 0;
  for (const item of list) {
    const res = audit(item.tokens);
    console.log((res.ok ? 'PASS ' : 'FAIL ') + item.label);
    for (const r of res.rows) {
      if (r.pass) continue;
      console.log('   ' + r.name.padEnd(16) + fmt(r.ratio) + '  needs ' + r.need.toFixed(2) + (r.note ? '  ' + r.note : ''));
    }
    if (!res.ok) failed++;
  }
  if (failed) { console.log('\n' + failed + ' palette(s) below the readability floor. Fix the tokens, not the check.'); process.exit(1); }
  console.log('\nall ' + list.length + ' palette(s) readable.');
}

function resolvePalette(name) {
  if (existsSync(name)) return { file: resolve(name), id: basename(name, '.css') };
  const file = join(PALETTES, name.replace(/\.css$/, '') + '.css');
  if (existsSync(file)) return { file, id: basename(file, '.css') };
  const known = paletteFiles().map((f) => basename(f, '.css'));
  console.error('palette: unknown palette "' + name + '". Known: ' + known.join(', '));
  process.exit(2);
}

function buildRootBlock(tokens) {
  const order = [...ROLES, ...FONTS].filter((k) => tokens[k]);
  const extra = Object.keys(tokens).filter((k) => !order.includes(k));
  const lines = ['  /* --- palette contract: swap this block to reskin the whole game --- */'];
  for (const k of [...order, ...extra]) lines.push('  --' + k + ': ' + tokens[k] + ';');
  return ':root {\n' + lines.join('\n') + '\n}';
}

function cmdApply(args) {
  /* --out takes a value that does not start with "--", so it has to be read
     from the raw argv, not from the flag list. */
  const outIdx = args.indexOf('--out');
  const out = outIdx >= 0 ? args[outIdx + 1] : null;
  if (outIdx >= 0 && (!out || out.startsWith('--'))) {
    console.error('palette: --out needs a file path');
    process.exit(2);
  }
  const plain = args.filter((a, i) => !a.startsWith('--') && !(outIdx >= 0 && i === outIdx + 1));
  const [name, target] = plain;
  if (!name || !target) { console.error('usage: node palette.mjs apply <palette|palette.css> <game.html> [--out file]'); process.exit(2); }
  const pal = resolvePalette(name);
  const palText = readFileSync(pal.file, 'utf8');
  const palTokens = readTokens(palText);
  if (!palTokens) { console.error('palette: ' + pal.file + ' has no :root block'); process.exit(2); }
  const html = readFileSync(target, 'utf8');
  const host = readTokens(html);
  if (!host) { console.error('palette: ' + target + ' has no :root block to replace'); process.exit(2); }
  const before = html.slice(host.index, host.index + host.length);
  const after = buildRootBlock(palTokens.tokens);
  const next = html.slice(0, host.index) + after + html.slice(host.index + host.length);
  writeFileSync(out || target, next);
  console.log('palette: ' + pal.id + ' -> ' + (out || target));
  const changed = Object.keys(palTokens.tokens).filter((k) => host.tokens[k] !== undefined && host.tokens[k] !== palTokens.tokens[k]);
  console.log('  ' + changed.length + ' token(s) changed: ' + changed.join(', '));
  const res = audit(palTokens.tokens);
  if (!res.ok) console.log('  note: this palette is below the contrast floor (run check)');
}

function cmdExtract(args) {
  const [target, id] = args;
  if (!target) { console.error('usage: node palette.mjs extract <game.html> [id]'); process.exit(2); }
  const found = readTokens(readFileSync(target, 'utf8'));
  if (!found) { console.error('palette: no :root block in ' + target); process.exit(2); }
  const name = (id || basename(target).replace(/\.html?$/, '')).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  if (!existsSync(PALETTES)) mkdirSync(PALETTES, { recursive: true });
  const file = join(PALETTES, name + '.css');
  const lines = ['/* ' + name + ' - extracted from ' + basename(target) + '. */', buildRootBlock(found.tokens), ''];
  writeFileSync(file, lines.join('\n'));
  const res = audit(found.tokens);
  console.log('palette: wrote ' + file + (res.ok ? '' : '  (below the contrast floor - run check) ' + name));
}

function cmdTokens(args) {
  const [target] = args;
  if (!target) { console.error('usage: node palette.mjs tokens <game.html|palette.css>'); process.exit(2); }
  const found = readTokens(readFileSync(target, 'utf8'));
  if (!found) { console.error('palette: no :root block in ' + target); process.exit(2); }
  for (const k of Object.keys(found.tokens)) console.log(('--' + k).padEnd(18) + found.tokens[k]);
}

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case 'list': cmdList(); break;
  case 'check': cmdCheck(rest); break;
  case 'apply': cmdApply(rest); break;
  case 'extract': cmdExtract(rest); break;
  case 'tokens': cmdTokens(rest); break;
  default:
    console.log('palette.mjs - colour contract tool for game-mode builds');
    console.log('');
    console.log('  node palette.mjs list                     list shipped palettes');
    console.log('  node palette.mjs check [file...]          contrast audit');
    console.log('  node palette.mjs apply <id> <game.html>   reskin a build');
    console.log('  node palette.mjs extract <game.html> [id] save a build palette');
    console.log('  node palette.mjs tokens <file>            print tokens');
    process.exit(cmd ? 2 : 0);
}

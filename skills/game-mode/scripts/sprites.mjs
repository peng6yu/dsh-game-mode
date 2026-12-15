#!/usr/bin/env node
/* sprites.mjs - procedural sprites for builds that want art files.

   Every template in this skill draws with canvas calls, which is the cheapest and
   most portable option. Sometimes a build needs actual sprites: a store card, a
   remix with real characters, a build handed to an artist. This generates them
   from a seed and a palette, so the art is reproducible instead of hand-picked.

     node sprites.mjs --palette midnight-arcade --seed 7 --out art/
     node sprites.mjs --palette candy-lab --seed 12 --out art/ --count 8

   Output: one SVG per sprite, an atlas.json, and preview.html showing them all on
   both a dark and a light ground. Vector by design: crisp at any size, a few kB
   each, no binary blobs in the repo.
*/

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const HELP = [
  'sprites - generate reproducible vector sprites from a palette and a seed',
  '',
  '  node sprites.mjs [options]',
  '',
  'Options',
  '  --palette <id>   palette to tint with (default: midnight-arcade)',
  '  --seed <n>       number seed; same seed, same sprites (default: 1)',
  '  --out <dir>      output directory (default: sprites)',
  '  --count <n>      how many sprites, 1-24 (default: 6)',
  '  --size <px>      sprite size in pixels (default: 64)',
  '',
  'Kinds: orb, shard, gem, critter, hazard, ring. Shapes, facets and accents come',
  'from the seed; colours come from the palette roles, not from random RGB.',
].join('\n');

function fail(message) {
  console.error('sprites: ' + message);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { palette: 'midnight-arcade', seed: 1, out: 'sprites', count: 6, size: 64 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--palette' || a === '--seed' || a === '--out' || a === '--count' || a === '--size') {
      const v = argv[++i];
      if (v === undefined) fail(a + ' needs a value');
      const key = a.slice(2);
      opts[key] = key === 'palette' || key === 'out' ? v : Number(v);
    } else {
      fail('unexpected argument: ' + a);
    }
  }
  if (!Number.isFinite(opts.seed)) fail('--seed must be a number');
  if (!(opts.count >= 1 && opts.count <= 24)) fail('--count must be 1-24');
  if (!(opts.size >= 16 && opts.size <= 512)) fail('--size must be 16-512');
  return opts;
}

/* Deterministic RNG: mulberry32. Same seed, same sprites, forever. */
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Palette tokens are the only colour source: no random RGB, so sprites always
   belong to the game they were generated for. */
const PALETTES = {
  'midnight-arcade': { hero: '#ffd166', 'hero-2': '#ff9f43', signal: '#4ecdc4', danger: '#ef476f', bg: '#0e1526', fg: '#f4f7ff' },
  'ember-forge': { hero: '#ffb347', 'hero-2': '#ff7a45', signal: '#7ee0c0', danger: '#ff5964', bg: '#1a1210', fg: '#ffeede' },
  'papercraft-day': { hero: '#c94d28', 'hero-2': '#e8853f', signal: '#228175', danger: '#b23a48', bg: '#f4efe6', fg: '#241f1a' },
  'neon-dojo': { hero: '#ff5fa2', 'hero-2': '#c04bff', signal: '#3ee0ff', danger: '#ff3b5c', bg: '#120d1c', fg: '#f7ecff' },
  'deep-reef': { hero: '#ffd6a5', 'hero-2': '#ffb26b', signal: '#5bd6c6', danger: '#ff6b6b', bg: '#071e26', fg: '#e6fbff' },
  'candy-lab': { hero: '#c74a7e', 'hero-2': '#ff9ec4', signal: '#278772', danger: '#a8385a', bg: '#fff1f6', fg: '#3a1f2b' },
};

function paletteByName(name) {
  return PALETTES[name] || null;
}

function polygon(cx, cy, r, sides, jitter, rand, phase) {
  const points = [];
  for (let i = 0; i < sides; i++) {
    const a = phase + (i / sides) * Math.PI * 2;
    const rr = r * (1 + (rand() * 2 - 1) * jitter);
    points.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return points;
}

function toPath(points, close) {
  let d = 'M' + points[0][0].toFixed(2) + ' ' + points[0][1].toFixed(2);
  for (let i = 1; i < points.length; i++) d += 'L' + points[i][0].toFixed(2) + ' ' + points[i][1].toFixed(2);
  return d + (close === false ? '' : 'Z');
}

function centroid(points) {
  let x = 0, y = 0;
  for (const p of points) { x += p[0]; y += p[1]; }
  return [x / points.length, y / points.length];
}

function shrink(points, k) {
  const [cx, cy] = centroid(points);
  return points.map(function (p) { return [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]; });
}

const KINDS = ['orb', 'shard', 'gem', 'critter', 'hazard', 'ring'];

function makeSprite(kind, pal, rand, size) {
  const c = size / 2;
  const r = size * 0.34;
  const body = pal.hero;
  const accent = pal.signal;
  const danger = pal.danger;
  const dark = pal.bg;

  if (kind === 'orb') {
    const pts = polygon(c, c, r, 10 + Math.floor(rand() * 4), 0.06, rand, rand() * 6.28);
    return {
      body: toPath(pts),
      accent: 'M' + c + ' ' + (c - r * 0.55) + 'a' + (r * 0.55) + ' ' + (r * 0.55) + ' 0 0 1 0 ' + (r * 1.1) + 'a' + (r * 0.55) + ' ' + (r * 0.55) + ' 0 0 1 0 ' + (-r * 1.1) + 'Z',
      accentColor: accent,
      gloss: true,
    };
  }
  if (kind === 'shard') {
    const pts = polygon(c, c, r * 1.02, 3 + Math.floor(rand() * 3), 0.22, rand, rand() * 6.28);
    return { body: toPath(pts), accent: toPath(shrink(pts, 0.46)), accentColor: danger };
  }
  if (kind === 'gem') {
    const sides = 6;
    const pts = polygon(c, c, r, sides, 0.02, rand, 0.4);
    const inner = polygon(c, c, r * 0.52, sides, 0.02, rand, 0.4);
    return { body: toPath(pts), accent: toPath(inner), accentColor: accent, facets: true };
  }
  if (kind === 'critter') {
    const h = r * 0.95;
    const w = r * 1.12;
    const bodyPath = 'M' + (c - w) + ' ' + (c + h * 0.45) +
      'Q' + (c - w) + ' ' + (c - h * 0.55) + ' ' + c + ' ' + (c - h * 0.55) +
      'Q' + (c + w) + ' ' + (c - h * 0.55) + ' ' + (c + w) + ' ' + (c + h * 0.45) +
      'Q' + (c + w * 0.5) + ' ' + (c + h * 0.95) + ' ' + c + ' ' + (c + h * 0.95) +
      'Q' + (c - w * 0.5) + ' ' + (c + h * 0.95) + ' ' + (c - w) + ' ' + (c + h * 0.45) + 'Z';
    const eyeR = Math.max(1.6, size * 0.035);
    return { body: bodyPath, accent: '', accentColor: accent, eyes: [[c - w * 0.34, c - h * 0.06, eyeR], [c + w * 0.34, c - h * 0.06, eyeR]], dark: dark };
  }
  if (kind === 'hazard') {
    const pts = polygon(c, c, r * 1.06, 8, 0.04, rand, 0.2);
    return { body: toPath(pts), accent: toPath(shrink(pts, 0.55)), accentColor: danger, spokes: true };
  }
  /* ring */
  const outer = polygon(c, c, r * 1.08, 22, 0.01, rand, 0);
  const inner = polygon(c, c, r * 0.58, 22, 0.01, rand, 0);
  return { body: toPath(outer) + ' ' + toPath(inner), accent: '', accentColor: accent, rule: 'evenodd' };
}

function spriteSvg(sprite, pal, size) {
  const c = size / 2;
  const r = size * 0.34;
  const parts = [];
  parts.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">');
  parts.push('<path d="' + sprite.body + '" fill="' + (sprite.bodyColor || pal.hero) + '" fill-rule="' + (sprite.rule || 'nonzero') + '" stroke="' + pal.bg + '" stroke-width="' + (size * 0.035).toFixed(2) + '" stroke-opacity="0.55"/>');
  if (sprite.accent) parts.push('<path d="' + sprite.accent + '" fill="' + sprite.accentColor + '" fill-opacity="0.85"/>');
  if (sprite.gloss) {
    parts.push('<ellipse cx="' + (c - r * 0.22) + '" cy="' + (c - r * 0.34) + '" rx="' + (r * 0.3) + '" ry="' + (r * 0.2) + '" fill="' + pal.fg + '" fill-opacity="0.22"/>');
  }
  if (sprite.facets) {
    parts.push('<path d="M' + c + ' ' + (c - r) + 'L' + (c + r * 0.5) + ' ' + (c - r * 0.2) + 'L' + c + ' ' + (c + r) + 'Z" fill="' + pal.fg + '" fill-opacity="0.12"/>');
  }
  if (sprite.eyes) {
    for (const e of sprite.eyes) parts.push('<circle cx="' + e[0].toFixed(2) + '" cy="' + e[1].toFixed(2) + '" r="' + e[2].toFixed(2) + '" fill="' + pal.bg + '"/>');
  }
  if (sprite.spokes) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      parts.push('<rect x="' + (c - size * 0.02) + '" y="' + (c - r * 0.95) + '" width="' + (size * 0.04) + '" height="' + (r * 0.4) + '" fill="' + pal.bg + '" fill-opacity="0.5" transform="rotate(' + (a * 180 / Math.PI).toFixed(1) + ' ' + c + ' ' + c + ')"/>');
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(HELP);
    return;
  }
  const opts = parseArgs(process.argv.slice(2));
  const pal = paletteByName(opts.palette);
  if (!pal) fail('unknown palette ' + opts.palette + '; try one of: ' + Object.keys(PALETTES).join(', '));

  const rand = rng(opts.seed);
  const outDir = resolve(opts.out);
  mkdirSync(outDir, { recursive: true });

  const sprites = [];
  for (let i = 0; i < opts.count; i++) {
    const kind = KINDS[i % KINDS.length];
    const sprite = makeSprite(kind, pal, rand, opts.size);
    const name = kind + '-' + (i + 1);
    const svg = spriteSvg(sprite, pal, opts.size);
    writeFileSync(join(outDir, name + '.svg'), svg);
    sprites.push({ name: name, kind: kind, file: name + '.svg', width: opts.size, height: opts.size, bytes: Buffer.byteLength(svg) });
  }

  writeFileSync(join(outDir, 'atlas.json'), JSON.stringify({
    palette: opts.palette,
    seed: opts.seed,
    size: opts.size,
    generatedAt: new Date().toISOString(),
    generator: 'dsh-game-mode/sprites.mjs',
    sprites: sprites,
  }, null, 2) + '\n');

  const cells = [];
  for (const s of sprites) {
    cells.push('<figure class="cell"><div class="art dark"><img src="' + s.file + '" width="' + opts.size + '" height="' + opts.size + '" alt=""></div><div class="art light"><img src="' + s.file + '" width="' + opts.size + '" height="' + opts.size + '" alt=""></div><figcaption>' + s.name + '</figcaption></figure>');
  }
  const preview = [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8"><title>sprites - ' + opts.palette + ' seed ' + opts.seed + '</title>',
    '<style>',
    '  body { margin: 0; padding: 28px; background: #10131a; color: #e8ecf5; font: 14px/1.5 ui-sans-serif, system-ui, sans-serif; }',
    '  h1 { font-size: 15px; font-weight: 600; margin: 0 0 18px; letter-spacing: .04em; text-transform: uppercase; color: #9aa6bd; }',
    '  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 14px; }',
    '  .cell { margin: 0; border-radius: 12px; overflow: hidden; background: #171b24; }',
    '  .row { display: flex; }',
    '  .art { flex: 1; display: grid; place-items: center; padding: 14px; }',
    '  .dark { background: ' + pal.bg + '; }',
    '  .light { background: #f2f4f8; }',
    '  figcaption { padding: 8px 12px 10px; font-size: 12px; color: #8ea0bd; letter-spacing: .03em; }',
    '</style></head><body>',
    '<h1>' + opts.palette + ' - seed ' + opts.seed + ' - ' + sprites.length + ' sprites</h1>',
    '<div class="grid">',
  ];
  for (const s of sprites) {
    preview.push('<figure class="cell"><div class="row"><div class="art dark"><img src="' + s.file + '" width="' + opts.size + '" height="' + opts.size + '" alt=""></div><div class="art light"><img src="' + s.file + '" width="' + opts.size + '" height="' + opts.size + '" alt=""></div></div><figcaption>' + s.name + '</figcaption></figure>');
  }
  preview.push('</div></body></html>');
  writeFileSync(join(outDir, 'preview.html'), preview.join('\n'));

  console.log('sprites -> ' + outDir);
  console.log('  palette   ' + opts.palette + ', seed ' + opts.seed);
  console.log('  files     ' + sprites.length + ' svg, atlas.json, preview.html');
  console.log('  kinds     ' + sprites.map(function (s) { return s.kind; }).join(', '));
  console.log('  usage     drawImage(new Image() on the svg, or inline the path data');
}

main();

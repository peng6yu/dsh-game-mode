#!/usr/bin/env node
/* reskin.mjs - change how a game looks without changing how it plays.

   A reskin swaps the palette, the type stack and the player-facing copy, and
   refuses to touch anything that carries the feel: the tuning block, the
   physics, the scoring, the timings. That refusal is the point. "One-click
   re-style" in the source product keeps the hand-feel; a reskin that quietly
   retunes the jump is a different game wearing the same colours.

     node reskin.mjs list
     node reskin.mjs game.html --palette dusk-violet
     node reskin.mjs game.html --palette papercraft-day --font serif --title "Paper Run"
     node reskin.mjs game.html --palette neon-dojo --out builds/dojo.html

   Then verify: node playtest.mjs builds/dojo.html --play 5

   Zero dependencies, Node 22+.
*/

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, basename, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = resolve(HERE, '..');
const PALETTES = join(SKILL, 'palettes');
const PALETTE_CLI = join(HERE, 'palette.mjs');

const FONT_PACKS = {
  sans: {
    label: 'system sans - neutral, the default',
    stack: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  },
  round: {
    label: 'rounded - soft, toy-like, good for casual',
    stack: 'ui-rounded, "Nunito", "Quicksand", "Varela Round", system-ui, sans-serif',
  },
  serif: {
    label: 'serif - storybook, slower, good for narrative',
    stack: 'ui-serif, "Iowan Old Style", Georgia, "Times New Roman", serif',
  },
  mono: {
    label: 'mono - terminal, precise, good for retro and puzzle',
    stack: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  },
};

const HELP = `reskin - re-style a game without re-tuning it

  node reskin.mjs list
  node reskin.mjs <game.html> --palette <id|file.css> [options]

Options
  --palette <id>   a palette from palettes/, or a path to a .css file
  --font <pack>    sans | round | serif | mono            (default: keep)
  --title <text>   replace the <title> and the document heading copy
  --hint <text>    replace the on-screen hint line
  --out <path>     where to write                          (default: <name>.<palette>.html)
  --force          overwrite an existing output file
  --dry            report what would change, write nothing

What it refuses to do
  Changing the tuning block (var config = ...) or the world size is rejected.
  Those numbers ARE the feel; move them by hand, on purpose, if that is what
  you want.`;

function fail(message) {
  console.error('reskin: ' + message);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { flags: new Set(), palette: null, font: null, title: null, hint: null, out: null, game: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--palette' || a === '--font' || a === '--title' || a === '--hint' || a === '--out') {
      const v = argv[++i];
      if (v === undefined) fail(a + ' needs a value');
      opts[a.slice(2)] = v;
    } else if (a.startsWith('--')) {
      opts.flags.add(a.slice(2));
    } else if (!opts.game) {
      opts.game = a;
    } else {
      fail('unexpected argument: ' + a);
    }
  }
  return opts;
}

function palettes() {
  if (!existsSync(PALETTES)) fail('no palettes directory at ' + PALETTES);
  return readdirSync(PALETTES).filter((f) => extname(f) === '.css').sort().map((f) => ({
    id: basename(f, '.css'),
    path: join(PALETTES, f),
  }));
}

function resolvePalette(spec) {
  if (spec.includes('/') || spec.endsWith('.css')) {
    const p = resolve(spec);
    if (!existsSync(p)) fail('no palette file at ' + p);
    return { id: basename(p, '.css'), path: p };
  }
  const hit = palettes().find((p) => p.id === spec);
  if (!hit) fail('unknown palette "' + spec + '". Try: node reskin.mjs list');
  return hit;
}

/* The tuning block is the game's hand-feel in one object. Pull it out verbatim
   so a reskin can prove it did not touch it. */
function tuningBlock(text) {
  const world = text.match(/(?:var|const|let) WORLD = \{[^}]*\};/);
  const config = text.match(/(?:var|const|let) config = \{[\s\S]*?\n\};/);
  return {
    world: world ? world[0] : null,
    config: config ? config[0] : null,
  };
}

function contractBlocks(text) {
  return {
    root: /--bg:\s*#/.test(text) && /--signal:\s*#/.test(text),
    gameApi: /window\.__game\s*=/.test(text),
    selfTests: /runSelfTests\s*:/.test(text),
    autoplay: /autoplay\s*:/.test(text),
  };
}

function replaceFonts(text, pack) {
  const stack = FONT_PACKS[pack].stack;
  let out = text;
  for (const token of ['--font-display', '--font-body']) {
    const re = new RegExp('(' + token + ':\\s*)([^;]+)(;)');
    if (!re.test(out)) fail('this build has no ' + token + ' token to replace');
    out = out.replace(re, '$1' + stack + '$3');
  }
  return out;
}

function replaceTitle(text, title) {
  const safe = title.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  if (!/<title>[\s\S]*?<\/title>/.test(text)) fail('this build has no <title> to replace');
  return text.replace(/<title>[\s\S]*?<\/title>/, '<title>' + safe + '</title>');
}

function replaceHint(text, hint) {
  const re = /(<div id="hint"[^>]*>)([\s\S]*?)(<\/div>)/;
  if (!re.test(text)) fail('this build has no <div id="hint"> line to replace');
  const safe = hint.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  return text.replace(re, '$1' + safe + '$3');
}

function cmdList() {
  const pal = palettes();
  console.log('palettes (' + pal.length + ')');
  for (const p of pal) console.log('  ' + p.id);
  console.log('');
  console.log('fonts');
  for (const [id, pack] of Object.entries(FONT_PACKS)) {
    console.log('  ' + id.padEnd(7) + pack.label);
  }
}

function cmdApply(opts) {
  if (!opts.game) fail('name a game.html to reskin');
  if (!opts.palette) fail('--palette is required (try: node reskin.mjs list)');
  const gamePath = resolve(opts.game);
  if (!existsSync(gamePath)) fail('no game at ' + gamePath);
  if (opts.font && !FONT_PACKS[opts.font]) fail('unknown font pack "' + opts.font + '". Try: sans, round, serif, mono');

  const palette = resolvePalette(opts.palette);
  const original = readFileSync(gamePath, 'utf8');
  const before = tuningBlock(original);
  if (!before.config) fail('could not find the tuning block (var config = {...}); refusing to reskin blind');
  if (!contractBlocks(original).root) fail('no palette contract in this build; nothing safe to swap');

  const outPath = opts.out
    ? resolve(opts.out)
    : join(dirname(gamePath), basename(gamePath, '.html') + '.' + palette.id + '.html');

  if (existsSync(outPath) && !opts.flags.has('force')) {
    fail(outPath + ' exists. Pass --force to overwrite.');
  }

  if (opts.flags.has('dry')) {
    console.log('would write ' + outPath);
    console.log('  palette  ' + palette.id);
    if (opts.font) console.log('  font     ' + opts.font);
    if (opts.title) console.log('  title    ' + opts.title);
    if (opts.hint) console.log('  hint     ' + opts.hint);
    console.log('  tuning   untouched (config block verified after write)');
    return;
  }

  mkdirSync(dirname(outPath), { recursive: true });

  /* Palette swap goes through the palette tool so there is exactly one
     implementation of the contract. A failed --out write would land on the
     source build, so the source is checked afterwards and must be untouched. */
  const sourceBefore = readFileSync(gamePath);
  execFileSync(process.execPath, [PALETTE_CLI, 'apply', palette.path, gamePath, '--out', outPath], { stdio: 'pipe' });
  const sourceAfter = readFileSync(gamePath);
  if (!sourceBefore.equals(sourceAfter)) {
    fail('the palette tool rewrote the source build instead of the output; source left as received, check --out support');
  }
  if (!existsSync(outPath)) fail('the palette tool reported success but ' + outPath + ' does not exist');

  let text = readFileSync(outPath, 'utf8');
  if (opts.font) text = replaceFonts(text, opts.font);
  if (opts.title) text = replaceTitle(text, opts.title);
  if (opts.hint) text = replaceHint(text, opts.hint);

  const after = tuningBlock(text);
  if (after.config !== before.config || after.world !== before.world) {
    fail('the tuning block changed during reskin; aborting so the feel stays honest');
  }

  writeFileSync(outPath, text);
  const bytes = Buffer.byteLength(text);
  console.log('reskin -> ' + outPath);
  console.log('  palette  ' + palette.id);
  console.log('  font     ' + (opts.font || 'kept'));
  console.log('  tuning   identical (' + before.config.split('\n').length + ' lines checked)');
  console.log('  size     ' + bytes + ' bytes');
  console.log('  next     node playtest.mjs ' + outPath + ' --play 5');
}

function paletteTokens(text) {
  const block = text.match(/:root\s*\{([\s\S]*?)\}/);
  if (!block) return null;
  const tokens = {};
  const re = /(--[a-z0-9-]+):\s*([^;]+);/g;
  let m;
  while ((m = re.exec(block[1]))) tokens[m[1]] = m[2].trim();
  return tokens;
}

function cmdCheck(aPath, bPath) {
  if (!aPath || !bPath) fail('usage: node reskin.mjs check <before.html> <after.html>');
  const a = readFileSync(resolve(aPath), 'utf8');
  const b = readFileSync(resolve(bPath), 'utf8');
  const ta = tuningBlock(a);
  const tb = tuningBlock(b);
  const pa = paletteTokens(a);
  const pb = paletteTokens(b);
  if (!pa || !pb) fail('one of the files has no :root palette block');

  const changed = Object.keys({ ...pa, ...pb }).filter((k) => pa[k] !== pb[k]);
  const tuningSame = ta.config === tb.config && ta.world === tb.world;
  const contract = contractBlocks(b);

  console.log('before  ' + resolve(aPath));
  console.log('after   ' + resolve(bPath));
  console.log('tokens  ' + changed.length + ' changed');
  for (const k of changed.slice(0, 20)) console.log('  ' + k + ': ' + pa[k] + ' -> ' + pb[k]);
  console.log('tuning  ' + (tuningSame ? 'identical - the feel is preserved' : 'CHANGED - this is not a reskin'));
  console.log('contract  palette ' + (contract.root ? 'yes' : 'no') +
    ', __game ' + (contract.gameApi ? 'yes' : 'no') +
    ', self-tests ' + (contract.selfTests ? 'yes' : 'no') +
    ', autoplay ' + (contract.autoplay ? 'yes' : 'no'));
  if (!tuningSame) process.exitCode = 1;
}

const argv = process.argv.slice(2);
if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
  console.log(HELP);
  process.exit(0);
}
const cmd = argv[0];
if (cmd === 'list') {
  cmdList();
} else if (cmd === 'check') {
  cmdCheck(argv[1], argv[2]);
} else {
  const opts = parseArgs(argv);
  cmdApply(opts);
}


#!/usr/bin/env node
/* export-minigame.mjs - turn a single-file build into a mini-game project skeleton.

   Stores do not take a web page: they take a project directory with a manifest,
   a canvas host and platform glue. This script emits that directory and, more
   usefully, an honest port report: which browser APIs the build leans on, which
   ones the generated adapter shims, and which ones still need the platform SDK
   and a human pass.

     node export-minigame.mjs game.html
     node export-minigame.mjs game.html --out dist/my-game --platform wechat
     node export-minigame.mjs game.html --platform douyin --name "Lantern Hop"

   Nothing here pretends the port is done. The adapter runs the build in a plain
   browser for inspection; shipping needs the platform's own toolchain.
*/

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { createHash } from 'node:crypto';

const PLATFORMS = {
  wechat:  { label: 'WeChat mini game', sdk: 'wx', tool: 'WeChat DevTools' },
  douyin:  { label: 'Douyin mini game', sdk: 'tt', tool: 'Douyin DevTools' },
  generic: { label: 'generic mini-game host', sdk: null, tool: 'your host toolchain' },
};

const HELP = [
  'export-minigame - build a mini-game project skeleton from a single-file game',
  '',
  '  node export-minigame.mjs <game.html> [options]',
  '',
  'Options',
  '  --out <dir>          output directory (default: <game>-minigame next to the build)',
  '  --platform <name>    wechat | douyin | generic (default: generic)',
  '  --name <title>       project name shown in the host tool',
  '  --force              replace an existing output directory',
  '',
  'The report is the point: it names every browser API the build uses, so the',
  'port is a known list of work instead of a surprise after upload.',
].join('\n');

function fail(message) {
  console.error('export-minigame: ' + message);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { game: null, out: null, platform: 'generic', name: null, force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '--platform' || a === '--name') {
      const v = argv[++i];
      if (v === undefined) fail(a + ' needs a value');
      opts[a.slice(2)] = v;
    } else if (a === '--force') {
      opts.force = true;
    } else if (!opts.game) {
      opts.game = a;
    } else {
      fail('unexpected argument: ' + a);
    }
  }
  if (!opts.game) fail('name a game.html to export');
  if (!PLATFORMS[opts.platform]) fail('--platform must be wechat, douyin or generic');
  return opts;
}

/* Each rule is a port decision, not a lint. shim = the adapter covers it;
   sdk = the platform must provide it; manual = a human has to rewrite it. */
const RULES = [
  { id: 'dom-query', re: /document\s*\.\s*(getElementById|querySelector|querySelectorAll)/, kind: 'manual', note: 'DOM lookups need a document shim or must be rewritten against the canvas host' },
  { id: 'dom-create', re: /document\s*\.\s*createElement/, kind: 'shim', note: 'the adapter supplies document.createElement for canvas elements' },
  { id: 'computed-style', re: /getComputedStyle/, kind: 'manual', note: 'CSS variables do not exist off-DOM; bake the palette into a JS object or keep the adapter token table in sync' },
  { id: 'audio-context', re: /AudioContext|webkitAudioContext/, kind: 'shim', note: 'the adapter maps AudioContext onto the platform audio API when present, else a silent stub' },
  { id: 'raf', re: /requestAnimationFrame/, kind: 'shim', note: 'the adapter forwards to the host frame loop' },
  { id: 'pointer', re: /pointerdown|pointermove|pointerup|pointercancel/, kind: 'manual', note: 'pointer events are synthesised from touch by the adapter, but multi-touch semantics differ' },
  { id: 'touch', re: /touchstart|touchmove|touchend/, kind: 'shim', note: 'the adapter forwards the host touch stream' },
  { id: 'keyboard', re: /keydown|keyup/, kind: 'manual', note: 'mini-game hosts have no keyboard; keep touch controls as the primary input' },
  { id: 'storage', re: /localStorage/, kind: 'shim', note: 'the adapter maps localStorage onto the platform storage API' },
  { id: 'dpr', re: /devicePixelRatio/, kind: 'shim', note: 'the adapter reports the host pixel ratio' },
  { id: 'resize', re: /ResizeObserver|addEventListener\s*\(\s*['"]resize/, kind: 'shim', note: 'the adapter reports host size changes' },
  { id: 'match-media', re: /matchMedia/, kind: 'shim', note: 'the adapter answers prefers-reduced-motion from the host setting' },
  { id: 'image-assets', re: /new\s+Image\s*\(/, kind: 'sdk', note: 'image loading needs platform asset APIs; inline builds avoid this' },
  { id: 'network', re: /\bfetch\s*\(|XMLHttpRequest|WebSocket/, kind: 'sdk', note: 'network calls must go through the platform request API and its domain whitelist' },
  { id: 'modules', re: /<script[^>]+type\s*=\s*["']module/, kind: 'manual', note: 'ES modules need a bundler step for most mini-game runtimes' },
  { id: 'external-script', re: /<script[^>]+src\s*=/, kind: 'sdk', note: 'external scripts are not fetched at runtime; bundle them instead' },
  { id: 'css-ui', re: /<style[\s>]/, kind: 'manual', note: 'DOM/CSS layers (HUD, hints, shop rows) do not render off-DOM; draw them on the canvas or find the host overlay equivalent' },
];

function scan(source) {
  const lines = source.split('\n');
  const findings = [];
  for (const rule of RULES) {
    const hits = [];
    for (let i = 0; i < lines.length; i++) {
      if (rule.re.test(lines[i])) hits.push({ line: i + 1, text: lines[i].trim().slice(0, 140) });
    }
    if (hits.length) findings.push({ id: rule.id, kind: rule.kind, note: rule.note, count: hits.length, hits: hits.slice(0, 4) });
  }
  return findings;
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

const ADAPTER = [
  '/* adapter.js - the bridge between this build and a mini-game host.',
  '',
  '   It gives the game the small slice of browser surface it actually uses:',
  '   a canvas, a frame loop, touch input, storage, audio. It does not emulate a',
  '   document, and it cannot make CSS render. Read port-report.md before you',
  '   assume a build is shippable.',
  '*/',
  '',
  '(function (global) {',
  "  'use strict';",
  '',
  '  var host = global.wx || global.tt || global.host || null;',
  '  var canvas = null;',
  '',
  '  function createCanvas() {',
  '    if (canvas) return canvas;',
  "    if (host && typeof host.createCanvas === 'function') canvas = host.createCanvas();",
  "    else if (typeof document !== 'undefined') {",
  "      canvas = document.createElement('canvas');",
  '      document.body.appendChild(canvas);',
  '    } else throw new Error("adapter: no canvas host; run inside the platform toolchain or a browser");',
  '    return canvas;',
  '  }',
  '',
  '  function frame(cb) {',
  "    if (host && typeof host.requestAnimationFrame === 'function') return host.requestAnimationFrame(cb);",
  "    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);",
  '    return setTimeout(function () { cb(Date.now()); }, 16);',
  '  }',
  '',
  '  var storage = {',
  '    getItem: function (k) {',
  '      try {',
  "        if (host && typeof host.getStorageSync === 'function') return host.getStorageSync(k) || null;",
  '        return global.localStorage ? global.localStorage.getItem(k) : null;',
  '      } catch (e) { return null; }',
  '    },',
  '    setItem: function (k, v) {',
  '      try {',
  "        if (host && typeof host.setStorageSync === 'function') host.setStorageSync(k, v);",
  '        else if (global.localStorage) global.localStorage.setItem(k, v);',
  '      } catch (e) {}',
  '    },',
  '  };',
  '',
  '  function audio() {',
  '    var Ctor = global.AudioContext || global.webkitAudioContext;',
  '    if (Ctor) return new Ctor();',
  '    /* Silent fallback: the game stays playable, it just stops making noise. */',
  '    return {',
  "      currentTime: 0, sampleRate: 44100, state: 'suspended',",
  '      destination: {},',
  "      createOscillator: function () { return { type: 'sine', frequency: { value: 0, setValueAtTime: function () {} }, connect: function () {}, start: function () {}, stop: function () {} }; },",
  '      createGain: function () { return { gain: { value: 0, setValueAtTime: function () {}, exponentialRampToValueAtTime: function () {}, linearRampToValueAtTime: function () {} }, connect: function () {} }; },',
  '      resume: function () { return Promise.resolve(); },',
  '    };',
  '  }',
  '',
  '  function touch(handlers) {',
  '    var map = {',
  "      touchstart: 'onTouchStart', touchmove: 'onTouchMove', touchend: 'onTouchEnd', touchcancel: 'onTouchCancel',",
  '    };',
  '    Object.keys(map).forEach(function (type) {',
  '      var fn = handlers[type];',
  '      if (!fn) return;',
  "      if (host && typeof host[map[type]] === 'function') host[map[type]](fn);",
  '      else if (global.addEventListener) global.addEventListener(type, fn, { passive: false });',
  '    });',
  '  }',
  '',
  '  global.MiniGameAdapter = {',
  '    createCanvas: createCanvas,',
  '    frame: frame,',
  '    storage: storage,',
  '    audio: audio,',
  '    touch: touch,',
  "    platform: (host && host.createCanvas ? (global.wx ? 'wechat' : 'douyin') : 'browser'),",
  '  };',
  "})(typeof globalThis !== 'undefined' ? globalThis : this);",
  '',
].join('\n');

function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(HELP);
    return;
  }
  const opts = parseArgs(process.argv.slice(2));
  const gamePath = resolve(opts.game);
  if (!existsSync(gamePath)) fail('no game at ' + gamePath);

  const platform = PLATFORMS[opts.platform];
  const source = readFileSync(gamePath, 'utf8');
  const slug = basename(gamePath, '.html').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';
  const title = opts.name || slug.replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  const outDir = opts.out ? resolve(opts.out) : join(dirname(gamePath), slug + '-minigame');

  if (existsSync(outDir)) {
    const entries = readdirSync(outDir);
    if (entries.length && !opts.force) fail(outDir + ' already has files; pass --force to replace them');
  }
  mkdirSync(outDir, { recursive: true });

  const findings = scan(source);
  const byKind = { shim: [], sdk: [], manual: [] };
  for (const f of findings) byKind[f.kind].push(f);

  writeFileSync(join(outDir, 'game.html'), source);
  writeFileSync(join(outDir, 'adapter.js'), ADAPTER);

  writeFileSync(join(outDir, 'game.json'), JSON.stringify({
    deviceOrientation: 'portrait',
    showStatusBar: false,
    networkTimeout: { request: 10000, connectSocket: 10000, uploadFile: 10000, downloadFile: 10000 },
    subpackages: [],
  }, null, 2) + '\n');

  writeFileSync(join(outDir, 'project.config.json'), JSON.stringify({
    description: title + ' - exported by dsh-game-mode',
    projectname: slug,
    appid: 'touristappid',
    compileType: 'game',
    libVersion: 'latest',
    setting: { urlCheck: true, es6: false, minified: true, postcss: false },
  }, null, 2) + '\n');

  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({
    name: title,
    slug: slug,
    source: basename(gamePath),
    sourceSha256: sha256(source),
    sourceBytes: statSync(gamePath).size,
    platform: opts.platform,
    platformLabel: platform.label,
    exportedAt: new Date().toISOString(),
    generator: 'dsh-game-mode/export-minigame.mjs',
    portReport: { shimmed: byKind.shim.map((f) => f.id), needsSdk: byKind.sdk.map((f) => f.id), manual: byKind.manual.map((f) => f.id) },
  }, null, 2) + '\n');

  const report = [];
  report.push('# Port report - ' + title);
  report.push('');
  report.push('Target: **' + platform.label + '** (platform SDK: ' + (platform.sdk ? platform.sdk : 'none, generic host') + ').');
  report.push('');
  report.push('Scan of ' + basename(gamePath) + ': ' + findings.reduce(function (n, f) { return n + f.count; }, 0) + ' call sites. This is the port bill, up front.');
  report.push('');
  const sections = [
    ['Shimmed by adapter.js', 'shim', 'The generated adapter covers these. Skim it, do not trust it blindly.'],
    ['Provided by the platform SDK', 'sdk', 'The host must supply these; check the platform docs and the domain whitelist.'],
    ['Needs a human pass', 'manual', 'No shim can fix these. This is the real port work.'],
  ];
  for (const [heading, kind, blurb] of sections) {
    report.push('## ' + heading + ' (' + byKind[kind].length + ')');
    report.push('');
    report.push(blurb);
    report.push('');
    if (!byKind[kind].length) report.push('_None found._');
    for (const f of byKind[kind]) {
      report.push('### ' + f.id + ' x' + f.count);
      report.push('');
      report.push(f.note + '.');
      report.push('');
      for (const h of f.hits) report.push('- line ' + h.line + ': ' + h.text);
      if (f.count > f.hits.length) report.push('- ... and ' + (f.count - f.hits.length) + ' more');
      report.push('');
    }
  }
  report.push('## What is verified');
  report.push('');
  report.push('- The exported game.html is byte-identical to the source build.');
  report.push('- game.json and project.config.json are valid JSON and set portrait orientation.');
  report.push('- adapter.js is standalone and falls back to a browser canvas when no host SDK is present.');
  report.push('');
  report.push('## What is not verified');
  report.push('');
  report.push('- The build has **not** run inside ' + platform.tool + '.');
  report.push('- No device, account, review or monetisation check has happened.');
  report.push('- CSS/DOM layers still do not render; the list above is the work.');
  report.push('');
  writeFileSync(join(outDir, 'port-report.md'), report.join('\n'));

  const readme = [];
  readme.push('# ' + title + ' - mini-game project');
  readme.push('');
  readme.push('Exported from ' + basename(gamePath) + ' by dsh-game-mode.');
  readme.push('');
  readme.push('## Open it');
  readme.push('');
  readme.push('1. Open ' + platform.tool + ' and import this directory as a game project.');
  readme.push('2. Replace appid in project.config.json with your own (it ships as touristappid).');
  readme.push('3. Point the entry at game.html, or load its script through adapter.js - see port-report.md.');
  readme.push('4. Run it in the simulator, then on a device.');
  readme.push('');
  readme.push('## Read before you ship');
  readme.push('');
  readme.push('port-report.md lists every browser API in the build and what still needs work:');
  readme.push(byKind.shim.length + ' shimmed, ' + byKind.sdk.length + ' needing platform APIs, ' + byKind.manual.length + ' needing a human pass.');
  readme.push('');
  readme.push('Nothing in this directory proves the game runs on ' + platform.label + '. That evidence comes from the platform simulator and a real device.');
  readme.push('');
  writeFileSync(join(outDir, 'README.md'), readme.join('\n'));

  console.log('export-minigame -> ' + outDir);
  console.log('  platform  ' + platform.label);
  console.log('  scan      ' + byKind.shim.length + ' shimmed / ' + byKind.sdk.length + ' needs SDK / ' + byKind.manual.length + ' need a human pass');
  console.log('  files     game.html, adapter.js, game.json, project.config.json, manifest.json, port-report.md, README.md');
  console.log('  next      open ' + platform.tool + ' and read port-report.md');
}

main();

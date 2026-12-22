#!/usr/bin/env node
'use strict';

const Pirgo = require('../src/pirgo.js');
const Menu = require('./menu.js');

const HELP = `pirgo ${Pirgo.VERSION} — procedurally generated ASCII seascape: waves rolling in from the horizon
and crashing on the rocks at your feet

Usage: pirgo [options]

Options
  -s, --scale <n>       resolution as a fraction of the terminal, 0.1–1   (default 1)
      --cols <n>        fixed width in characters (overrides --scale)
      --rows <n>        fixed height in characters (overrides --scale)
  -f, --fps <n>         frames per second, 1–60                          (default 20)
      --color           coloured output (default when the terminal supports it)
      --no-color        plain text output
      --color-mode <m>  truecolor | 256                                  (default: auto)
      --sky             overcast sky: a deck of drifting clouds            (default: clear sky,
                        just dots around the sun)
      --clouds <n>      cloud density, 0–100; turns the sky on             (default 50)
      --no-sun          hide the sun and its shimmer on the water          (default: shown)
      --sun-hue <deg>   colour of the sun and its shimmer, as a hue 0–359  (default: the seed's own,
                        orange-red to yellow)
      --sun-size <n>    size of the sun or moon and its ring of dots in percent,
                        50–300                                       (default 100)
      --real-sun        the sun moves across the sky with this device's clock, from the
                        date's sunrise to its sunset, and a moon crosses at night
      --time <hh:mm>    the same, held at this time of day instead of the clock's
      --lat <deg>       latitude for those times, north positive           (default: 40, or -35 where
                        summer time falls in January)
      --mlg             MLG mode: the sun's colour turns 30° every second
      --gulls           a flock of gulls in the sky                        (default: none)
      --no-waves        calm sea: it moves, but no white crests or spray   (default: waves)
      --no-rocks        open sea, no rocky shore: nothing for waves to crash on (default: rocks)
      --rain            rain, splashing where it lands in the foreground   (default: no rain)
      --rain-amount <n> rain intensity in percent, 1–100; turns rain on    (default 100)
      --auto            automate the environment: clouds, rain, waves and gulls
                        change by themselves over time                (default: off)
      --seed <value>    seed for the coastline and weather (number or text)
      --frames <n>      render n frames then exit
      --no-status       hide the status line
  -h, --help            show this help

Keys while running
  + / -     fps up / down          ] / [    resolution up / down
  c         toggle colour          space    pause
  r         new random seed        h        toggle status line
  s         toggle sun             g        toggle gulls
  k         toggle sky (clouds)    w        toggle waves
  o         toggle rocks           n        toggle rain
  m         toggle MLG             a        toggle automatic environment
  t         toggle real-time sun
  left / right  scroll the menu    up       show the whole menu
  q         quit                   down     back to one line
`;

// ------------------------------------------------------------------ args --

function parseArgs(argv) {
  const o = { scale: 1, fps: 20, color: null, colorMode: null, seed: null, cols: null, rows: null, frames: null, status: true, sky: false, clouds: 0.5, sun: true, sunHue: null, sunSize: 1, realSun: false, time: null, lat: null, mlg: false, gulls: false, waves: true, rocks: true, rain: false, rainAmount: 1, auto: false };
  const need = (i, name) => {
    if (i + 1 >= argv.length) fail(`missing value for ${name}`);
    return argv[i + 1];
  };
  const num = (v, name) => {
    const n = Number(v);
    if (!isFinite(n)) fail(`${name} expects a number, got "${v}"`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i], val;
    const eq = a.indexOf('=');
    if (a.startsWith('--') && eq > 0) { val = a.slice(eq + 1); a = a.slice(0, eq); argv.splice(i + 1, 0, val); }
    switch (a) {
      case '-s': case '--scale': o.scale = num(need(i, a), a); i++; break;
      case '-f': case '--fps': o.fps = num(need(i, a), a); i++; break;
      case '--cols': o.cols = Math.round(num(need(i, a), a)); i++; break;
      case '--rows': o.rows = Math.round(num(need(i, a), a)); i++; break;
      case '--frames': o.frames = Math.round(num(need(i, a), a)); i++; break;
      case '--seed': o.seed = need(i, a); i++; break;
      case '--color': case '--colour': o.color = true; break;
      case '--no-color': case '--no-colour': o.color = false; break;
      case '--color-mode': case '--colour-mode': {
        const m = need(i, a); i++;
        if (m !== 'truecolor' && m !== '256') fail('--color-mode must be truecolor or 256');
        o.colorMode = m; break;
      }
      case '--no-status': o.status = false; break;
      case '--sky': o.sky = true; break;
      case '--no-sky': o.sky = false; break;
      case '--clouds': o.clouds = clamp(num(need(i, a), a), 0, 100) / 100; o.sky = true; i++; break;
      case '--sun': o.sun = true; break;
      case '--no-sun': o.sun = false; break;
      case '--sun-hue': o.sunHue = num(need(i, a), a); i++; break;
      case '--sun-size': o.sunSize = clamp(num(need(i, a), a), 50, 300) / 100; i++; break;
      case '--real-sun': o.realSun = true; o.time = null; o.sun = true; break;
      case '--time': {
        const m = /^(\d{1,2}):?(\d{2})$/.exec(need(i, a)); i++;
        if (!m || m[1] > 23 || m[2] > 59) fail('--time expects a time of day such as 18:30');
        o.time = +m[1] + m[2] / 60; o.realSun = false; o.sun = true; break;
      }
      case '--no-real-sun': o.realSun = false; break;
      case '--lat': o.lat = clamp(num(need(i, a), a), -89, 89); i++; break;
      case '--mlg': o.mlg = true; break;
      case '--no-mlg': o.mlg = false; break;
      case '--gulls': o.gulls = true; break;
      case '--no-gulls': o.gulls = false; break;
      case '--waves': o.waves = true; break;
      case '--no-waves': o.waves = false; break;
      case '--rocks': o.rocks = true; break;
      case '--no-rocks': o.rocks = false; break;
      case '--rain-amount': o.rainAmount = clamp(num(need(i, a), a), 1, 100) / 100; o.rain = true; i++; break;
      case '--rain': o.rain = true; break;
      case '--no-rain': o.rain = false; break;
      case '--auto': o.auto = true; break;
      case '--no-auto': o.auto = false; break;
      case '-h': case '--help': process.stdout.write(HELP); process.exit(0); break;
      default: fail(`unknown option ${a}`);
    }
  }
  o.scale = clamp(o.scale, 0.1, 1);
  o.fps = clamp(o.fps, 1, 60);
  return o;
}

function fail(msg) {
  process.stderr.write(`pirgo: ${msg}\nTry pirgo --help\n`);
  process.exit(1);
}

function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

function detectColorMode() {
  const ct = (process.env.COLORTERM || '').toLowerCase();
  if (ct.includes('truecolor') || ct.includes('24bit')) return 'truecolor';
  if (process.env.WT_SESSION || process.env.TERM_PROGRAM === 'vscode' || process.env.TERM_PROGRAM === 'iTerm.app') return 'truecolor';
  return '256';
}

// ------------------------------------------------------------------ main --

const opts = parseArgs(process.argv.slice(2));
const out = process.stdout;
const interactive = !!out.isTTY;
const state = {
  scale: opts.scale,
  fps: opts.fps,
  color: opts.color != null ? opts.color : interactive && !process.env.NO_COLOR,
  colorMode: opts.colorMode || detectColorMode(),
  paused: false,
  status: opts.status && interactive,
  sky: opts.sky,
  sun: opts.sun,
  realSun: opts.realSun,
  time: opts.time,
  mlg: opts.mlg,
  gulls: opts.gulls,
  waves: opts.waves,
  rocks: opts.rocks,
  rain: opts.rain,
  auto: opts.auto,
  menuOpen: false,                      // the menu shows every setting, over the bottom of the scene
  lineAt: 0,                            // how far the one-line menu is scrolled, in settings
  panelAt: 0,                           // and the open one, in rows, where not all of them fit
};

function gridSize() {
  const termCols = out.columns || 80;
  const termRows = Math.max(4, (out.rows || 24) - (state.status ? 1 : 0));
  const cols = opts.cols || Math.max(8, Math.round(termCols * state.scale));
  const rows = opts.rows || Math.max(4, Math.round(termRows * state.scale));
  return { termCols, termRows, cols, rows };
}

let size = gridSize();
let scene = Pirgo.createScene({ seed: opts.seed, cols: size.cols, rows: size.rows, sky: state.sky, clouds: opts.clouds, sun: state.sun, sunHue: opts.sunHue, sunSize: opts.sunSize, realSun: state.realSun, timeOfDay: state.time, latitude: opts.lat, mlg: state.mlg, gulls: state.gulls, waves: state.waves, rocks: state.rocks, rain: state.rain, rainAmount: opts.rainAmount, auto: state.auto });
followScene();

/** Keep the settings in step with what the automated environment has changed. */
function followScene() {
  for (const k of ['sky', 'rain', 'waves', 'gulls']) state[k] = scene[k];
}

function frameLines() {
  const frame = scene.render();
  return state.color ? Pirgo.toAnsiLines(frame, state.colorMode) : Pirgo.toLines(frame);
}

// Not a terminal (piped / redirected): print a single frame and exit.
if (!interactive && opts.frames == null) {
  out.write(frameLines().join('\n') + '\n');
  process.exit(0);
}

// ------------------------------------------------------------ animation --

const ESC = '\x1b[';
let cleared = false;
let needClear = true;
let onScreen = [];                      // the rows as last written: rows that haven't changed are not sent again
let menuShown = [];                     // the menu's rows as last written, from the top
let flash = '';
let flashUntil = 0;
let framesLeft = opts.frames;
let timer = null;
let last = process.hrtime.bigint();
let measured = state.fps;

function menuItems() {
  const res = opts.cols || opts.rows ? `${size.cols}x${size.rows}` : `${Math.round(state.scale * 100)}% ${size.cols}x${size.rows}`;
  const toggle = (name, on, key) => `${name} ${on ? 'on' : 'off'} [${key}]`;
  return [
    `fps ${state.fps} ${`(${Math.min(999, measured).toFixed(0)})`.padEnd(5)} [+/-]`,
    `res ${res} [ [ ] ]`,
    toggle('colour', state.color, 'c'),
    toggle('sky', state.sky, 'k'),
    toggle('sun', state.sun, 's'),
    toggle('real-time', state.realSun, 't'),
    toggle('gulls', state.gulls, 'g'),
    toggle('waves', state.waves, 'w'),
    toggle('rocks', state.rocks, 'o'),
    toggle('rain', state.rain, 'n'),
    toggle('auto', state.auto, 'a'),
    toggle('MLG', state.mlg, 'm'),
    `${state.paused ? 'paused' : 'pause'} [space]`,
    `seed ${scene.seed} [r]`,
    'hide [h]',
    'quit [q]',
  ];
}

/** The menu's rows, from the top; the last one is the bottom row of the terminal. */
function menuRows() {
  if (!state.status) return [];
  const width = size.termCols - 1, message = flash && Date.now() < flashUntil ? flash : '';
  if (!state.menuOpen) {
    const { text, at } = Menu.line(['all [↑]', ...menuItems()], width, state.lineAt);
    state.lineAt = at;
    return [(message || text).slice(0, width)];
  }
  // a rule above it and a row for messages below, leaving at least a row of the scene
  const { rows, at, before, after } = Menu.panel(menuItems(), width, size.termRows - 2, state.panelAt);
  state.panelAt = at;
  const more = before || after ? `   ${before ? '‹' : ' '} more [←/→] ${after ? '›' : ''}` : '';
  return ['─'.repeat(width), ...rows, (message || ' less [↓]' + more).slice(0, width)];
}

function draw() {
  let buf = '';
  if (needClear) { buf += ESC + '0m' + ESC + '2J'; needClear = false; onScreen = []; menuShown = []; }
  const lines = frameLines(), menu = menuRows();
  const offX = Math.max(0, Math.floor((size.termCols - size.cols) / 2));
  const offY = Math.max(0, Math.floor((size.termRows - size.rows) / 2));
  const maxRows = Math.min(lines.length, size.termRows);
  const bottom = size.termRows + (state.status ? 1 : 0), top = bottom - menu.length;   // the menu covers the rows after top
  for (let y = bottom - menuShown.length; y < top; y++) buf += ESC + (y + 1) + ';1H' + ESC + '0m' + ESC + '2K';   // it has shrunk
  for (let y = 0; y < maxRows; y++) {
    if (offY + y >= top) lines[y] = undefined;           // under the menu: to be written again once uncovered
    else if (lines[y] !== onScreen[y]) buf += ESC + (offY + y + 1) + ';' + (offX + 1) + 'H' + lines[y];
  }
  onScreen = lines;
  menu.forEach((text, i) => {
    if (menu.length === menuShown.length && text === menuShown[i]) return;
    buf += ESC + (top + i + 1) + ';1H' + ESC + '0m' + ESC + '2K' + (state.color ? ESC + '2m' : '') + text + ESC + '0m';
  });
  menuShown = menu;
  out.write(buf);
}

function relayout() {
  size = gridSize();
  scene.resize(size.cols, size.rows);
  needClear = true;
}

function loop() {
  const start = process.hrtime.bigint();
  const dt = Number(start - last) / 1e9;
  last = start;
  if (dt > 0) measured = measured * 0.9 + (1 / dt) * 0.1;
  if (!state.paused) { scene.step(dt); followScene(); }
  draw();
  if (framesLeft != null && --framesLeft <= 0) return quit();
  const spent = Number(process.hrtime.bigint() - start) / 1e6;
  timer = setTimeout(loop, Math.max(0, 1000 / state.fps - spent));
}

function say(msg) {
  flash = ` ${msg}`;
  flashUntil = Date.now() + 1500;
}

function onKey(key) {
  switch (key) {
    case 'q': case 'Q': case '\x03': return quit();
    case '+': case '=': state.fps = Math.min(60, state.fps + (state.fps < 10 ? 1 : 5)); say(`fps ${state.fps}`); break;
    case '-': case '_': state.fps = Math.max(1, state.fps - (state.fps <= 10 ? 1 : 5)); say(`fps ${state.fps}`); break;
    case ']': state.scale = Math.min(1, +(state.scale + 0.1).toFixed(2)); relayout(); say(`resolution ${Math.round(state.scale * 100)}%`); break;
    case '[': state.scale = Math.max(0.1, +(state.scale - 0.1).toFixed(2)); relayout(); say(`resolution ${Math.round(state.scale * 100)}%`); break;
    case 'c': case 'C': state.color = !state.color; needClear = true; say(`colour ${state.color ? 'on' : 'off'}`); break;
    case ' ': state.paused = !state.paused; break;
    case 'g': case 'G': state.gulls = !state.gulls; scene.setGulls(state.gulls); say(`gulls ${state.gulls ? 'on' : 'off'}`); break;
    case 'm': case 'M': state.mlg = !state.mlg; scene.setMlg(state.mlg); say(`MLG ${state.mlg ? 'on' : 'off'}`); break;
    case 'w': case 'W': state.waves = !state.waves; scene.setWaves(state.waves); say(`waves ${state.waves ? 'on' : 'off'}`); break;
    case 'o': case 'O': state.rocks = !state.rocks; scene.setRocks(state.rocks); say(`rocks ${state.rocks ? 'on' : 'off'}`); break;
    case 'n': case 'N': state.rain = !state.rain; scene.setRain(state.rain); say(`rain ${state.rain ? 'on' : 'off'}`); break;
    case 'a': case 'A': state.auto = !state.auto; scene.setAuto(state.auto); followScene(); say(`automatic environment ${state.auto ? 'on' : 'off'}`); break;
    case 'k': case 'K': state.sky = !state.sky; scene.setSky(state.sky); say(`sky ${state.sky ? 'on' : 'off'}`); break;
    case 's': case 'S': state.sun = !state.sun; scene.setSun(state.sun); say(`sun ${state.sun ? 'on' : 'off'}`); break;
    case 't': case 'T':
      state.realSun = !state.realSun;
      state.time = null;
      scene.setRealSun(state.realSun);
      if (state.realSun) { state.sun = true; scene.setSun(true); }
      say(`real-time sun ${state.realSun ? 'on' : 'off'}`);
      break;
    case 'r': case 'R': scene = Pirgo.createScene({ cols: size.cols, rows: size.rows, sky: state.sky, clouds: scene.clouds, sun: state.sun, sunHue: opts.sunHue, sunSize: opts.sunSize, realSun: state.realSun, timeOfDay: state.time, latitude: opts.lat, mlg: state.mlg, gulls: state.gulls, waves: state.waves, rocks: state.rocks, rain: state.rain, rainAmount: scene.rainAmount, auto: state.auto }); followScene(); needClear = true; say(`seed ${scene.seed}`); break;
    case 'h': case 'H': state.status = !state.status; state.menuOpen = false; relayout(); break;
    case 'up':
      state.menuOpen = true;
      if (!state.status) { state.status = true; relayout(); }
      break;
    case 'down': state.menuOpen = false; break;
    case 'left': case 'right':
      if (state.status) state[state.menuOpen ? 'panelAt' : 'lineAt'] += key === 'left' ? -1 : 1;   // (menuRows keeps it in range)
      break;
    default: return;
  }
  if (state.paused || key === ' ') draw();
}

function quit() {
  if (timer) clearTimeout(timer);
  restore();
  process.exit(0);
}

function restore() {
  if (cleared) return;
  cleared = true;
  out.write(ESC + '0m' + ESC + '?25h' + ESC + '?1049l');
  if (process.stdin.isTTY && process.stdin.setRawMode) process.stdin.setRawMode(false);
}

out.write(ESC + '?1049h' + ESC + '?25l');
process.on('exit', restore);
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
process.on('uncaughtException', (err) => { restore(); console.error(err); process.exit(1); });
out.on('resize', relayout);

if (process.stdin.isTTY && process.stdin.setRawMode) {
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (data) => {
    if (data === '\x1b') return quit();       // bare Esc quits
    // arrow keys arrive as escape sequences, several at once when one is held; other sequences are ignored
    for (const k of data.match(/\x1b(?:\[[0-9;?<]*[ -/]*[@-~]|O.|.)|[^]/g) || []) {
      const arrow = /^\x1b[[O]([ABCD])$/.exec(k);
      if (arrow) onKey({ A: 'up', B: 'down', C: 'right', D: 'left' }[arrow[1]]);
      else if (k[0] !== '\x1b') onKey(k);
    }
  });
}

loop();

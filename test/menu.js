'use strict';
const assert = require('assert');
const { fork } = require('child_process');
const Menu = require('../bin/menu.js');

// Run as a child, this is the terminal version itself in a pretend terminal: the parent sends keys and
// sizes, and gets back what is on the screen.
if (process.argv[2] === 'terminal') {
  const [cols, rows, ...args] = process.argv.slice(3);
  const { stdout, stdin } = process;
  let screen = [], x = 0, y = 0, overflow = false;
  const clear = () => { screen = Array.from({ length: stdout.rows }, () => Array(stdout.columns).fill(' ')); };
  const set = (o, k, value) => Object.defineProperty(o, k, { value, writable: true, configurable: true });
  set(stdout, 'isTTY', true); set(stdout, 'columns', +cols); set(stdout, 'rows', +rows);
  set(stdin, 'isTTY', true); set(stdin, 'setRawMode', () => {});
  let onData;
  stdin.on = (event, f) => { if (event === 'data') onData = f; return stdin; };
  clear();
  stdout.write = (text) => {
    for (const s of text.match(/\x1b\[[0-9;?]*[A-Za-z]|[^]/g) || []) {
      const m = /^\x1b\[([0-9;?]*)([A-Za-z])$/.exec(s);
      if (!m) {
        if (y >= stdout.rows || x >= stdout.columns) overflow = true;
        else screen[y][x] = s;
        x++;
      } else if (m[2] === 'H') [y, x] = m[1].split(';').map((n) => n - 1);
      else if (m[2] === 'J') clear();
      else if (m[2] === 'K') screen[y].fill(' ');
    }
    return true;
  };
  process.on('message', ({ keys, size }) => {
    if (size) { [stdout.columns, stdout.rows] = size; clear(); stdout.emit('resize'); }
    if (keys) onData(keys);
    setTimeout(() => process.send({ screen: screen.map((r) => r.join('').replace(/(fps \d+) \(\d+\) */, '$1 (measured) ')), overflow }), 80);
  });
  process.argv = [process.argv[0], 'pirgo', '--fps', '60', '--seed', '9', ...args];
  require('../bin/pirgo.js');
  return;
}

const items = ['fps 20 (20) [+/-]', 'res 100% 120x30 [ [ ] ]', ...'abcdefghij'.split('').map((k) => `setting ${k} off [${k}]`), 'quit [q]'];

// one line: every item can be scrolled to, whole, with markers only where there is more
for (let width = 30; width <= 300; width++) {
  const seen = new Set();
  let at = 0;
  for (let step = 0; step < 40; step++) {
    const r = Menu.line(items, width, at);
    assert.ok(r.text.length <= width, `${r.text.length} in ${width}`);
    const shown = items.filter((s) => r.text.includes(s));
    shown.forEach((s) => seen.add(s));
    assert.strictEqual(r.text.startsWith('‹'), !shown.includes(items[0]));
    assert.strictEqual(r.text.endsWith('›'), !shown.includes(items[items.length - 1]));
    at = r.at + 1;
  }
  assert.strictEqual(seen.size, items.length, 'everything can be reached at width ' + width);
  assert.strictEqual(Menu.line(items, width, 99).at, Menu.line(items, width, at).at, 'it stops at the end');
  assert.strictEqual(Menu.line(items, width, -5).at, 0, 'and at the start');
}

// the panel: everything at once where there is room, otherwise by scrolling
for (let width = 30; width <= 300; width += 3) {
  const all = Menu.panel(items, width, 50, 0);
  assert.ok(items.every((s) => all.rows.some((r) => r.includes(s))) && !all.before && !all.after);
  assert.ok(all.rows.every((r) => r.length <= width));
  const seen = new Set();
  for (let at = 0; at < 20; at++) {
    const p = Menu.panel(items, width, 2, at);
    assert.ok(p.rows.length <= 2);
    p.rows.forEach((r) => items.forEach((s) => { if (r.includes(s)) seen.add(s); }));
  }
  assert.strictEqual(seen.size, items.length);
}
for (const width of [1, 5, 12]) assert.ok(Menu.line(items, width, 3).text.length <= width && Menu.panel(items, width, 3, 1).rows.every((r) => r.length <= width), 'tiny terminals');

// ---- the real program in a pretend terminal

const UP = '\x1b[A', DOWN = '\x1b[B', RIGHT = '\x1b[C', LEFT = '\x1b[D';
const NAMES = ['fps', 'res', 'colour', 'sky', 'sun', 'real-time', 'gulls', 'waves', 'rocks', 'rain', 'auto', 'MLG', 'pause', 'seed', 'hide', 'quit'];

function terminal(cols, rows, ...args) {
  const child = fork(__filename, ['terminal', cols, rows, ...args]);
  const exited = new Promise((resolve) => child.on('exit', resolve));
  const send = (message) => new Promise((resolve, reject) => {
    child.once('message', (m) => { assert.ok(!m.overflow, 'nothing is written past the edges'); resolve(m.screen); });
    exited.then(() => reject(new Error('it quit')));
    child.send(message);
  });
  return { press: (keys) => send({ keys }), resize: (...size) => send({ size }), child, exited };
}

async function session(cols, rows, ...args) {
  const t = terminal(cols, rows, ...args), last = (s) => s[s.length - 1];
  const open = (s) => s.some((r) => /^─+ ?$/.test(r));
  await t.press(' ');                                   // paused, so that only the menu changes
  await new Promise((r) => setTimeout(r, 100));
  const before = await t.press('');

  // up shows everything, over the bottom of the scene; down restores the scene exactly
  let s = await t.press(UP);
  const top = s.findIndex((r) => /^─+ ?$/.test(r));
  assert.ok(top > 0, 'the menu is open');
  assert.deepStrictEqual(s.slice(0, top), before.slice(0, top), 'the scene above it has not moved');
  const seen = new Set(), look = () => NAMES.forEach((n) => { if (s.slice(top).some((r) => r.includes(n + ' ') || r.includes(n + 'd '))) seen.add(n); });
  look();
  if (/more/.test(last(s))) for (let i = 0; i < 16; i++) { s = await t.press(RIGHT); look(); }
  assert.deepStrictEqual(NAMES.filter((n) => !seen.has(n)), [], 'every setting shows');
  assert.deepStrictEqual(await t.press(DOWN), before, 'closing it restores the scene and the line');

  // left and right scroll the line; a held key sends several at once; the other form of the sequences works
  s = await t.press(RIGHT.repeat(30));
  if (cols < 200) assert.ok(last(s).startsWith('‹') && last(s).includes('quit [q]') && !last(s).includes('›'), last(s));
  assert.deepStrictEqual(await t.press(LEFT.repeat(30)), before);
  assert.ok(open(await t.press('\x1bOA')) && !open(await t.press('\x1bOB')));
  assert.deepStrictEqual(await t.press('\x1b[1;5C\x1b[5~\x1bq'), before, 'other sequences do nothing');

  // hidden: only up brings it back, open
  const hidden = await t.press('h');
  assert.deepStrictEqual(await t.press(RIGHT + DOWN + LEFT), hidden);
  assert.ok(open(await t.press(UP)));

  // settings still work while it is open, and it follows the terminal's size
  s = await t.press('g');
  assert.ok(s.some((r) => r.includes('gulls on [g]')) || cols < 60);
  s = await t.resize(cols + 20, rows + 6);
  assert.ok(open(s) && s.length === rows + 6);
  assert.ok(!open(await t.press(DOWN)));
  t.child.send({ keys: cols % 2 ? 'q' : '\x1b' });
  assert.strictEqual(await t.exited, 0, 'q and Esc still quit');
}

const timer = setTimeout(() => { console.error('the menu test took too long'); process.exit(1); }, 40000);
Promise.all([session(80, 24), session(121, 30, '--scale', '0.5'), session(45, 9, '--no-color'), session(300, 50)])
  .then(() => { clearTimeout(timer); console.log('ok — menu'); }, (err) => { console.error(err); process.exit(1); });

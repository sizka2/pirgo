'use strict';
// Minimal checks: the engine runs, is deterministic per seed, never repeats,
// survives resizing, and every output format produces the right shape.
const assert = require('assert');
const Pirgo = require('../src/pirgo.js');

const text = (s) => Pirgo.toLines(s.render()).join('\n');

// determinism: same seed + same steps → same picture
const a = Pirgo.createScene({ seed: 7, cols: 90, rows: 30 });
const b = Pirgo.createScene({ seed: 7, cols: 90, rows: 30 });
for (let i = 0; i < 60; i++) { a.step(1 / 30); b.step(1 / 30); }
assert.strictEqual(text(a), text(b), 'same seed should give the same frames');

// different seeds → different coastlines
assert.notStrictEqual(text(Pirgo.createScene({ seed: 1 })), text(Pirgo.createScene({ seed: 2 })));

// frames keep changing (no loop over a long run)
const seen = new Set();
for (let i = 0; i < 600; i++) { a.step(1 / 10); seen.add(text(a)); }
assert.strictEqual(seen.size, 600, 'every frame over 60 s should be distinct');

// resize keeps running and outputs match the grid
for (const [c, r] of [[40, 12], [200, 60], [8, 4], [123, 41]]) {
  a.resize(c, r);
  a.step(0.5);
  const f = a.render();
  assert.strictEqual(f.chars.length, c * r);
  const lines = Pirgo.toLines(f);
  assert.strictEqual(lines.length, r);
  lines.forEach((l) => assert.strictEqual(l.length, c));
  assert.strictEqual(Pirgo.toAnsiLines(f, 'truecolor').length, r);
  assert.strictEqual(Pirgo.toAnsiLines(f, '256').length, r);
  const html = Pirgo.toHTML(f, true);
  assert.strictEqual(html.split('\n').length, r);
  assert.ok(!/[<>&](?!(amp|lt|gt);|\/?span)/.test(html.replace(/<\/?span[^>]*>/g, '')), 'html is escaped');
}

// frame-rate independence: 1 fps and 60 fps cover the same simulated time
const slow = Pirgo.createScene({ seed: 3, warmup: 0 }), fast = Pirgo.createScene({ seed: 3, warmup: 0 });
slow.step(1);
for (let i = 0; i < 60; i++) fast.step(1 / 60);
assert.ok(Math.abs(slow.t - fast.t) < 1e-6);

// impressionist style: no hard outline glyphs anywhere, across seeds and sizes
for (const seed of [1, 7, 42, 'cliffs']) {
  const sc = Pirgo.createScene({ seed, cols: 100, rows: 32 });
  sc.step(1.5);
  const lines = Pirgo.toLines(sc.render());
  lines.forEach((l, y) => assert.ok(!(y === sc.hRow ? /[\/\\|]/ : /[\/\\|_]/).test(l), `seed ${seed} drew an outline glyph`));
}

// waves roll in from the horizon toward the viewer
const v = Pirgo.createScene({ seed: 11, warmup: 0 });
const before = v.swells.map((s) => s.z);
v.step(1);
v.swells.slice(0, before.length).forEach((s, i) => assert.ok(s.z < before[i], 'swells should approach the shore'));

// waves must slide under the rocks, never vanish while part of the crest is still on screen
for (const seed of [1, 42, 'cliffs']) {
  const sc = Pirgo.createScene({ seed, cols: 100, rows: 30 });
  const bottomRow = sc.rows - 1;
  for (let f = 0; f < 1500; f++) {
    const before = sc.swells.slice();
    sc.step(1 / 30);
    for (const sw of before) {
      if (sc.swells.includes(sw)) continue;
      for (let x = 0; x < sc.cols; x++) {
        const X = ((x + 0.5) / sc.cols - 0.5) * sc.zMid[bottomRow] * 1.6;
        assert.ok(sc.zNear[bottomRow] - sc._crestZ(sw, X) >= 3 * sw.L * 1.3, `seed ${seed}: a wave was removed while still visible`);
      }
    }
  }
}

// the horizon stays on one row, unbroken; its glyph (~ = _) follows the incoming waves
for (const seed of [1, 42, 'cliffs']) {
  const sc = Pirgo.createScene({ seed, cols: 90, rows: 28 });
  const seen = new Set();
  for (let f = 0; f < 200; f++) {
    sc.step(0.25);
    const row = Pirgo.toLines(sc.render())[sc.hRow];
    assert.ok(/^[=~_]+$/.test(row), 'horizon row must be a continuous line: ' + row);
    for (const ch of row) seen.add(ch);
  }
  assert.ok(seen.has('~') && seen.has('='), 'the horizon should respond to incoming waves');
}

// the sun is optional: off by default, and turning it on adds a disc and glints without breaking anything
{
  const off = Pirgo.createScene({ seed: 42, cols: 90, rows: 28 });
  const on = Pirgo.createScene({ seed: 42, cols: 90, rows: 28, sun: true });
  assert.strictEqual(off.sun, false);
  let glints = 0;
  for (let f = 0; f < 60; f++) {
    off.step(0.1); on.step(0.1);
    const a = off.render(), lines = Pirgo.toLines(a), b = on.render();
    assert.ok(/^[=~_]+$/.test(Pirgo.toLines(b)[on.hRow]), 'horizon stays intact with the sun on');
    for (let i = (on.hRow + 1) * 90; i < b.colors.length; i++) if (b.colors[i] !== a.colors[i]) glints++;
    void lines;
  }
  assert.ok(glints > 0, 'the sun should put shimmer on the water');
  on.setSun(false);
  off.step(0.1); on.step(0.1);
  assert.deepStrictEqual(Pirgo.toLines(on.render()), Pirgo.toLines(off.render()), 'turning the sun off restores the scene');
}

// gulls: optional, stay in the sky, keep flying, and never draw over the horizon or the sea
{
  const sc = Pirgo.createScene({ seed: 'cliffs', cols: 100, rows: 30, gulls: true });
  const plain = Pirgo.createScene({ seed: 'cliffs', cols: 100, rows: 30 });
  assert.strictEqual(plain.gulls, false);
  let seen = 0;
  const start = sc.flock.map((b) => b.x);
  for (let f = 0; f < 600; f++) {
    sc.step(0.1); plain.step(0.1);
    const a = Pirgo.toLines(sc.render()), b = Pirgo.toLines(plain.render());
    for (let y = sc.hRow - 1; y < sc.rows; y++) assert.strictEqual(a[y], b[y], 'gulls must stay above the horizon');
    for (let y = 0; y < sc.hRow - 1; y++) if (a[y] !== b[y]) seen++;
    for (const g of sc.flock) assert.ok(g.x > -0.3 && g.x < 1.3 && g.y > -0.3 && g.y < 1, 'a gull flew away');
  }
  assert.ok(seen > 300, 'gulls should be visible most of the time');
  assert.ok(sc.flock.some((g, i) => Math.abs(g.x - start[i]) > 0.05), 'gulls should move');
}

// text seeds work
assert.strictEqual(Pirgo.seedFrom('cliffs'), Pirgo.seedFrom('cliffs'));

console.log('ok — all smoke tests passed');

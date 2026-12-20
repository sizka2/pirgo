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

// sun hue: recolours the disc and its shimmer, and changes nothing else
{
  const a = Pirgo.createScene({ seed: 42, cols: 90, rows: 28, sun: true, sunHue: 34 });
  const b = Pirgo.createScene({ seed: 42, cols: 90, rows: 28, sun: true, sunHue: 214 });
  assert.strictEqual(a.sunCol, 0xffc478, 'hue 34 is the original orange');
  assert.strictEqual(b.sunHue, 214);
  const blue = (c) => (c & 255) > (c >> 16);
  assert.ok(blue(b.sunCol) && blue(b.sunCoreCol) && blue(b.glintCol), 'hue 214 should give a blue sun and shimmer');
  let changedSea = 0;
  for (let f = 0; f < 40; f++) {
    a.step(0.1); b.step(0.1);
    const fa = a.render(), la = Pirgo.toLines(fa), ca = Array.from(fa.colors);
    const fb = b.render();
    assert.deepStrictEqual(Pirgo.toLines(fb), la, 'hue must not change any characters');
    for (let i = (b.hRow + 1) * 90; i < ca.length; i++) if (fb.colors[i] !== ca[i]) changedSea++;
  }
  assert.ok(changedSea > 0, 'the reflection on the water should take the new hue');
  b.setSunHue(34);
  a.step(0.1); b.step(0.1);
  const ca = Array.from(a.render().colors);
  assert.deepStrictEqual(Array.from(b.render().colors), ca, 'setting the hue back restores the original colours');
  b.setSunHue(-10); assert.strictEqual(b.sunHue, 350, 'hue wraps around');
}

// each seed picks its own sun hue, from pinkish red (350°) round to yellow (45°), without moving anything else
{
  const hues = new Set();
  for (let seed = 0; seed < 300; seed++) {
    const sc = Pirgo.createScene({ seed, cols: 20, rows: 10, warmup: 0 });
    assert.ok(sc.sunHue >= 350 || sc.sunHue <= 45, 'seed hue out of range: ' + sc.sunHue);
    assert.strictEqual(sc.sunHue, sc.defaultSunHue);
    assert.strictEqual(Pirgo.createScene({ seed, cols: 20, rows: 10, warmup: 0 }).sunHue, sc.sunHue, 'same seed, same hue');
    hues.add(sc.sunHue);
  }
  assert.ok(hues.size > 30, 'seeds should give a spread of hues');
  const sc = Pirgo.createScene({ seed: 7, cols: 20, rows: 10, warmup: 0, sunHue: 200 });
  sc.setSunHue();
  assert.strictEqual(sc.sunHue, sc.defaultSunHue, 'setSunHue() with no hue returns to the seed\'s own');
}

// MLG: the hue turns 30° a second, whatever the frame rate, and stops when turned off
{
  const a = Pirgo.createScene({ seed: 3, cols: 60, rows: 20, sun: true, sunHue: 0, mlg: true });
  const b = Pirgo.createScene({ seed: 3, cols: 60, rows: 20, sun: true, sunHue: 0 });
  for (let f = 0; f < 60; f++) a.step(1 / 60);
  assert.ok(Math.abs(a.sunHue - 30) < 1e-6, 'one second of MLG should add 30°, got ' + a.sunHue);
  b.setMlg(true);
  for (let f = 0; f < 5; f++) b.step(0.2);
  assert.ok(Math.abs(b.sunHue - 30) < 1e-6, 'MLG speed should not depend on frame rate');
  for (let f = 0; f < 11; f++) a.step(1);
  assert.ok(Math.abs(a.sunHue) < 1e-6 || Math.abs(a.sunHue - 360) < 1e-6, 'hue wraps after a full turn');
  a.setMlg(false);
  const h = a.sunHue;
  a.step(1);
  assert.strictEqual(a.sunHue, h, 'MLG off stops the spin');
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

// sky: on by default; off clears the clouds, leaving only sun-coloured dots around the sun
{
  const cloudy = Pirgo.createScene({ seed: 42, cols: 100, rows: 30, sun: true });
  const clear = Pirgo.createScene({ seed: 42, cols: 100, rows: 30, sun: true, sky: false, sunHue: 214 });
  assert.strictEqual(cloudy.sky, true);
  cloudy.step(0.5); clear.step(0.5);
  const fc = clear.render(), sky = Pirgo.toLines(fc).slice(0, clear.hRow).join('');
  assert.ok(/^[ .o@]+$/.test(sky), 'a clear sky holds only the sun and dots');
  const sunX = clear.sunU * 100, sunY = clear.hRow * (1 - clear.sunUp), sunR = Math.max(1.6, 100 * 0.022);
  let dots = 0;
  for (let i = 0; i < clear.hRow * 100; i++) {
    if (fc.chars[i] !== 46) continue;
    dots++;
    const x = i % 100, y = (i / 100) | 0, dx = x + 0.5 - sunX, dy = (y + 0.5 - sunY) * 2;
    assert.ok(Math.sqrt(dx * dx + dy * dy) / sunR < 6, 'dots stay around the sun');
    assert.ok((fc.colors[i] & 255) > (fc.colors[i] >> 16), 'dots take the sun\'s colour');
  }
  assert.ok(dots > 5, 'a clear sky should show dots around the sun');
  clear.setSun(false);
  assert.ok(/^ +$/.test(Pirgo.toLines(clear.render()).slice(0, clear.hRow).join('')), 'no sun, no clouds: an empty sky');
  clear.setSky(true); clear.setSun(true); clear.setSunHue(cloudy.sunHue);
  cloudy.step(0.1); clear.step(0.1);
  assert.deepStrictEqual(Pirgo.toLines(clear.render()), Pirgo.toLines(cloudy.render()), 'turning the sky back on restores the clouds');
}

// waves off: the sea keeps moving but never whitens, breaks or throws spray
{
  const foamIn = (sc) => {
    const f = sc.render();
    let n = 0;
    for (let i = (sc.hRow + 1) * f.cols; i < f.chars.length; i++) if (/[o@:*]/.test(String.fromCharCode(f.chars[i]))) n++;
    return n;
  };
  const calm = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, waves: false });
  const seenCalm = new Set();
  for (let i = 0; i < 400; i++) {
    calm.step(0.1);
    seenCalm.add(text(calm));
    assert.strictEqual(foamIn(calm), 0, 'a calm sea has no foam');
    assert.strictEqual(calm.particles.length, 0, 'a calm sea throws no spray');
  }
  assert.strictEqual(seenCalm.size, 400, 'a calm sea still moves');
  // turning waves off mid-run: the surf dies down within a few seconds
  const rough = Pirgo.createScene({ seed: 7, cols: 100, rows: 34 });
  let foamed = 0;
  for (let i = 0; i < 300; i++) { rough.step(0.1); foamed += foamIn(rough); }
  assert.ok(foamed > 0, 'waves on: crests break into foam');
  rough.setWaves(false);
  for (let i = 0; i < 50; i++) rough.step(0.1);
  for (let i = 0; i < 300; i++) { rough.step(0.1); assert.strictEqual(foamIn(rough), 0, 'the surf has died down'); }
}

// rocks off: open sea, no stone, and nothing crashes (no spray, no wash) even with big waves
{
  const open = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, rocks: false });
  for (let i = 0; i < 400; i++) {
    open.step(0.1);
    assert.ok(!/[#%]/.test(Pirgo.toLines(open.render()).slice(open.hRow + 1).join('')), 'no rocks drawn');
    assert.strictEqual(open.particles.length, 0, 'no rocks: no spray');
  }
  const shore = Pirgo.createScene({ seed: 7, cols: 100, rows: 34 });
  for (let i = 0; i < 300; i++) shore.step(0.1);
  shore.setRocks(false);
  assert.strictEqual(shore.particles.length, 0, 'hiding the rocks clears their spray');
  for (let i = 0; i < 100; i++) { shore.step(0.1); assert.strictEqual(shore.particles.length, 0); }
  shore.setRocks(true);
  shore.step(0.1);
  assert.ok(shore.particles.length < 50, 'showing the rocks again does not set off a burst of old splashes');
  assert.ok(/#/.test(Pirgo.toLines(shore.render()).slice(shore.hRow + 1).join('')), 'the rocks come back');
}

// text seeds work
assert.strictEqual(Pirgo.seedFrom('cliffs'), Pirgo.seedFrom('cliffs'));

console.log('ok — all smoke tests passed');

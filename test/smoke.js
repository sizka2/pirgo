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

// each seed picks its own sun hue, from orange-red (10°) to yellow (50°), without moving anything else
{
  const hues = new Set();
  for (let seed = 0; seed < 300; seed++) {
    const sc = Pirgo.createScene({ seed, cols: 20, rows: 10, warmup: 0 });
    assert.ok(sc.sunHue >= 10 && sc.sunHue <= 50, 'seed hue out of range: ' + sc.sunHue);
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

// the dots around the sun show with the sky on too, wherever the cloud is thin or missing
{
  const o = { seed: 42, cols: 100, rows: 34, sun: true };
  const clear = Pirgo.createScene({ ...o, sky: false }).render();
  const dots = (clouds) => {
    const f = Pirgo.createScene({ ...o, clouds }).render();
    let all = 0, shown = 0;
    clear.chars.subarray(0, 12 * 100).forEach((ch, i) => { if (ch === 46) { all++; if (f.chars[i] === 46 && f.colors[i] === clear.colors[i]) shown++; } });
    return shown / all;
  };
  assert.ok(dots(0) > 0.9, 'hardly any cloud: the whole ring shows');
  assert.ok(dots(1) < dots(0), 'thick cloud hides the dots');
}

// sun size: a bigger sun, with its dots reaching further out
{
  const measure = (sunSize) => {
    const sc = Pirgo.createScene({ seed: 7, cols: 200, rows: 60, sun: true, sky: false, warmup: 0, sunSize });
    const f = sc.render(), cx = sc.sunU * 200, cy = sc.hRow * (1 - sc.sunUp);
    let disc = 0, reach = 0;
    for (let i = 0; i < sc.hRow * 200; i++) {
      const ch = String.fromCharCode(f.chars[i]);
      if (ch === 'o' || ch === '@') disc++;
      if (ch === '.') reach = Math.max(reach, Math.hypot((i % 200) + 0.5 - cx, (Math.floor(i / 200) + 0.5 - cy) * 2));
    }
    return { disc, reach, size: sc.sunSize };
  };
  const small = measure(0.5), normal = measure(1), big = measure(2);
  assert.deepStrictEqual(measure(undefined), normal, 'the default is the normal size');
  assert.ok(small.disc > 0 && small.disc < normal.disc && normal.disc < big.disc, 'the disc grows');
  assert.ok(small.reach < normal.reach && big.reach > normal.reach * 1.4, 'the dots reach further');
  assert.strictEqual(measure(99).size, 3, 'size is clamped');
}

// real-time sun: sunrise and sunset follow the date and latitude
{
  const day = (m, d, lat) => { const s = Pirgo.sunAt(new Date(2026, m, d, 12), lat); return s.sunset - s.sunrise; };
  assert.ok(Math.abs(day(5, 21, 40) - 15) < 0.2, 'about 15 h of daylight at 40° N in June: ' + day(5, 21, 40));
  assert.ok(Math.abs(day(11, 21, 40) - 9.33) < 0.2, 'about 9 h 20 in December: ' + day(11, 21, 40));
  assert.ok(Math.abs(day(2, 20, 40) - 12.1) < 0.2, 'about 12 h at the equinox');
  assert.ok(day(11, 21, -35) > 14 && day(5, 21, -35) < 10.2, 'the seasons turn round in the south');
  assert.strictEqual(day(5, 21, 80), 24, 'midnight sun');
  assert.strictEqual(day(11, 21, 80), 0, 'polar night');

  let now = new Date(2026, 2, 20, 12);
  const make = (o) => Pirgo.createScene({ seed: 7, cols: 140, rows: 40, sky: false, warmup: 0, clock: () => now, latitude: 40, ...o });
  const sc = make({ sun: true, realSun: true }), none = make({});
  const times = sc.sunNow(), noon = (times.sunrise + times.sunset) / 2, half = (times.sunset - times.sunrise) / 2;
  const look = (h) => {                                 // the disc, and how much light there is on the water
    now = new Date(2026, 2, 20, 0, 0, Math.round(h * 3600));
    let x = 0, y = 0, n = 0, water = 0;
    for (let k = 0; k < 10; k++) {
      sc.step(0.2); none.step(0.2);
      const f = sc.render(), g = none.render();
      for (let i = 0; i < f.chars.length; i++) {
        if (i < sc.hRow * 140) { if (/[o@]/.test(String.fromCharCode(f.chars[i]))) { x += i % 140; y += Math.floor(i / 140); n++; } }
        else if (i >= (sc.hRow + 1) * 140) water += Math.abs((f.colors[i] >> 16) - (g.colors[i] >> 16));
      }
    }
    return { x: x / n, y: y / n, n, water };
  };
  const morning = look(noon - half * 0.75), midday = look(noon), evening = look(noon + half * 0.75);
  assert.ok(morning.x < midday.x && midday.x < evening.x, 'it crosses from left to right');
  assert.ok(midday.y < morning.y && midday.y < evening.y, 'highest at midday');
  assert.ok(morning.water > midday.water * 1.5 && evening.water > midday.water * 1.5, `a low sun reflects more: ${morning.water}, ${midday.water}, ${evening.water}`);
  for (const h of [times.sunrise - 0.1, times.sunset + 0.1]) {
    const night = look(h);
    assert.ok(night.n === 0 && night.water === 0, 'no sun or reflection at night');
  }
  assert.ok(look(times.sunrise + 0.6).n > 0, 'it shows soon after sunrise');
  now = new Date(2026, 2, 20, 23);
  sc.setRealSun(false);
  assert.ok(/@/.test(Pirgo.toLines(sc.render()).slice(0, sc.hRow).join('')), 'turned off, the sun is back in its own place');
}

// the sun's arc climbs well up the sky at midday in every season, highest in summer, and fits on the screen
{
  const noonUp = (month, lat) => {
    const sc = Pirgo.createScene({ seed: 7, cols: 140, rows: 40, warmup: 0, sun: true, timeOfDay: 12, latitude: lat, clock: () => new Date(2026, month, 21) });
    const t = sc.sunNow(); sc.setTimeOfDay((t.sunrise + t.sunset) / 2);
    const l = sc._light();
    assert.ok(sc.hRow * (1 - l.up) - l.r / 2 >= -0.5, 'the disc is not cut off at the top');
    return l.up;
  };
  for (const lat of [25, 40, 52]) {
    const winter = noonUp(11, lat), summer = noonUp(5, lat);
    assert.ok(winter > 0.6 && summer > winter && summer < 0.95, `midday height at ${lat}°: ${winter}, ${summer}`);
  }
}

// a sun that moves with the time loses up to 20° of hue on its way down to the horizon; the chosen hue stays as it was
{
  const hueOf = (c) => {                                // for colours between red and yellow, or just short of red
    const r = c >> 16, g = c >> 8 & 255, b = c & 255;
    return 60 * (g - b) / (r - Math.min(g, b));
  };
  for (const sunHue of [10, 34, 50]) {
    const sc = Pirgo.createScene({ seed: 7, cols: 140, rows: 40, warmup: 0, sun: true, sunHue, timeOfDay: 12, latitude: 40, clock: () => new Date(2026, 5, 21) });
    const { sunrise, sunset } = sc.sunNow(), noon = (sunrise + sunset) / 2, drops = [];
    for (let k = 0; k <= 20; k++) {
      sc.setTimeOfDay(noon + (sunset - 0.02 - noon) * k / 20);
      const l = sc._light();
      drops.push(sunHue - hueOf(l.col));
      for (const [c, base] of [[l.core, sc.sunCoreCol], [l.glint, sc.glintCol]]) assert.ok(Math.abs(hueOf(base) - hueOf(c) - drops[k]) < 2, 'the centre and the reflection shift with the disc');
    }
    assert.ok(Math.abs(drops[0]) < 1, 'no shift high in the sky: ' + drops[0]);
    assert.ok(Math.abs(drops[20] - 20) < 1, '20° at the horizon: ' + drops[20]);
    for (let k = 1; k <= 20; k++) assert.ok(drops[k] > drops[k - 1] - 0.8, 'the lower, the redder: ' + drops);
    assert.strictEqual(sc.sunHue, sunHue);
  }
}

// time of day: the sun crosses by day and the moon by night, with a short empty gap at each change-over
for (const [month, lat] of [[2, 40], [5, 52], [11, 52], [11, -35]]) {
  const sc = Pirgo.createScene({ seed: 7, cols: 140, rows: 40, sky: false, warmup: 0, sun: true, realSun: true, latitude: lat, clock: () => new Date(2026, month, 20, 12) });
  const runs = [];                                      // what is up, minute by minute from noon, as runs
  for (let m = 0; m < 1440; m++) {
    sc.setTimeOfDay(((720 + m) % 1440) / 60);
    if (m === 0) assert.strictEqual(sc.realSun, false, 'setting a time stops following the clock');
    const l = sc._light(), what = !l.shining ? 'none' : l.col === sc.moonCol ? 'moon' : 'sun';
    let run = runs[runs.length - 1];
    if (!run || run.what !== what) runs.push(run = { what, n: 0, u: [], up: [], water: [] });
    run.n++; run.u.push(l.u); run.up.push(l.up); run.water.push(l.water);
  }
  assert.deepStrictEqual(runs.map((r) => r.what), ['sun', 'none', 'moon', 'none', 'sun'], 'sun, gap, moon, gap, sun');
  assert.ok(runs[1].n >= 15 && runs[1].n <= 25 && runs[3].n >= 15 && runs[3].n <= 25, 'brief gaps: ' + runs[1].n + ', ' + runs[3].n);
  const moon = runs[2], mid = moon.n >> 1;
  assert.ok(moon.u.every((u, i) => !i || u > moon.u[i - 1]) && moon.u[0] < 0.1 && moon.u[moon.n - 1] > 0.9, 'the moon goes from left to right');
  assert.ok(moon.up[0] < 0.02 && moon.up[mid] > 0.6 && moon.up[moon.n - 1] < 0.02, 'it rises and sets');
  assert.ok(moon.water[5] > moon.water[mid] * 1.5, 'and reflects most near the horizon');
  sc.setTimeOfDay(0.5); sc.step(0.2);
  assert.ok(/@/.test(Pirgo.toLines(sc.render()).slice(0, sc.hRow).join('')), 'the moon is drawn');
  sc.setRealSun(true);
  assert.ok(sc.timeOfDay === null && sc.sunNow().up, 'back to the clock');
}

// the disc is bright all the way across, sun or moon, with clouds or without
for (const [which, timeOfDay] of [['sun', 12], ['moon', 0]]) for (const sky of [false, true]) {
  const sc = Pirgo.createScene({ seed: 'cliffs', cols: 140, rows: 40, sky, clouds: 0.4, sun: true, timeOfDay, latitude: 40, sunSize: 2 }), f = sc.render();
  let core = 0;
  for (let i = 0; i < sc.hRow * 140; i++) {
    const ch = String.fromCharCode(f.chars[i]);
    if (ch !== '@' && ch !== 'o') continue;
    if (ch === '@') core++;
    assert.ok((f.colors[i] >> 8 & 255) > 110, `${which}, sky ${sky}: a dark cell in the disc`);
  }
  assert.ok(core > 5, 'the disc has a centre');
}

// the night's moon is pale, with a faint cast of the sun's colour, and grows with the sun's size
{
  const make = (o) => Pirgo.createScene({ seed: 7, cols: 140, rows: 40, sky: false, sun: true, latitude: 40, timeOfDay: 1, ...o });
  const disc = (sc) => { const f = sc.render(), out = []; for (let i = 0; i < sc.hRow * 140; i++) if (f.chars[i] === 64) out.push(f.colors[i]); return out; };
  const red = disc(make({ sunHue: 0 })), blue = disc(make({ sunHue: 220 }));
  const warmth = (c) => (c >> 16) - (c & 255);
  assert.ok(red.length > 0 && red.length === blue.length);
  red.forEach((c, i) => {
    assert.ok(warmth(c) > warmth(blue[i]) + 5, 'the moon takes a cast of the sun\'s colour');
    for (const x of [c, blue[i]]) assert.ok(Math.abs(warmth(x)) < 60 && Math.min(x >> 16, x >> 8 & 255, x & 255) > 150, 'but stays pale');
  });
  assert.ok(disc(make({ sunSize: 2 })).length > red.length, 'and scales with the size setting');
}

// cloud density: more cloud as it rises, sea untouched, and never brighter than a light grey
{
  const covers = [], seas = [];
  for (const clouds of [0, 0.25, 0.5, 0.75, 1]) {
    let cover = 0, sea = '';
    for (const seed of [1, 7, 42]) {
      const sc = Pirgo.createScene({ seed, cols: 100, rows: 34, clouds });
      const f = sc.render(), n = sc.hRow * 100;
      for (let i = 0; i < n; i++) {
        if (f.chars[i] === 32) continue;
        cover += 1 / (n * 3);
        assert.ok((f.colors[i] >> 16) <= 170, 'clouds stay dimmer than white');
      }
      if (clouds === 1) assert.ok(/[^ ]/.test(Pirgo.toLines(f)[sc.hRow - 1]), 'clouds reach down to the horizon');
      sea += Pirgo.toLines(f).slice(sc.hRow).join('');
    }
    covers.push(cover); seas.push(sea);
  }
  for (let i = 1; i < covers.length; i++) assert.ok(covers[i] > covers[i - 1], 'denser setting, more cloud: ' + covers);
  assert.ok(covers[0] < 0.1 && covers[4] > 0.85, 'from almost clear to overcast: ' + covers);
  assert.ok(seas.every((x) => x === seas[0]), 'cloud density leaves the sea alone');
  const sc = Pirgo.createScene({ seed: 7 });
  assert.strictEqual(sc.clouds, 0.5);
  sc.setClouds(3); assert.strictEqual(sc.clouds, 1, 'density is clamped');
  sc.setClouds(); assert.strictEqual(sc.clouds, 0.5, 'back to the default');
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

// rain: falls from the top, lands in the foreground, and only some drops splash
{
  const wet = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, warmup: 0 });
  const dry = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, warmup: 0 });
  wet.setRain(true);
  let landed = 0, splashes = 0, before = new Set();
  for (let i = 0; i < 300; i++) {
    const drips = new Set(wet.drips);
    wet.step(1 / 30); dry.step(1 / 30);
    if (i === 0) assert.ok(wet.drops.length && wet.drops.every((d) => d.v < 0.1), 'drops start at the top');
    const now = new Set(wet.drops);
    for (const d of before) if (!now.has(d)) { landed++; assert.ok(d.land > 0.6 && d.land <= 1, 'lands in the foreground'); }
    splashes += new Set(wet.drips.filter((p) => !drips.has(p)).map((p) => p.floor)).size;
    before = now;
    const lines = Pirgo.toLines(wet.render());
    assert.ok(!lines[wet.hRow].includes('|'), 'rain never breaks the horizon');
    if (i === 60) assert.ok(/\|/.test(lines.join('')) && /,/.test(lines.join('')), 'rain is drawn, near and far');
    assert.ok(wet.farDrops.length < 100 && wet.farDrops.every((d) => d.land < 0.7), 'background drops land further out, and stay limited in number');
  }
  assert.ok(splashes > landed * 0.2 && splashes < landed * 0.5, `some drops splash (${splashes} of ${landed})`);
  wet.setRain(false);
  for (let i = 0; i < 120; i++) { wet.step(1 / 30); dry.step(1 / 30); }
  assert.strictEqual(wet.drops.length + wet.farDrops.length + wet.drips.length, 0, 'the rain stops');
  assert.deepStrictEqual(Pirgo.toLines(wet.render()), Pirgo.toLines(dry.render()), 'rain changes nothing else');
}

// rain intensity: near and far rain both scale with it, and 1 is the default
{
  const inAir = (rainAmount) => {
    const sc = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, rain: true, rainAmount });
    let near = 0, far = 0;
    for (let i = 0; i < 100; i++) { sc.step(0.1); near += sc.drops.length; far += sc.farDrops.length; }
    return [near, far];
  };
  const base = inAir(1), half = inAir(0.5), tenth = inAir(0.1);
  assert.deepStrictEqual(inAir(undefined), base, 'the default is the normal amount');
  for (const k of [0, 1]) {
    assert.ok(Math.abs(half[k] / base[k] - 0.5) < 0.1, 'half the rain: ' + half[k] / base[k]);
    assert.ok(Math.abs(tenth[k] / base[k] - 0.1) < 0.04, 'a tenth of the rain: ' + tenth[k] / base[k]);
  }
  const sc = Pirgo.createScene({ seed: 7 });
  sc.setRainAmount(9); assert.strictEqual(sc.rainAmount, 1, 'intensity is clamped');
  sc.setRainAmount(0); assert.strictEqual(sc.rainAmount, 0.01, 'at both ends');
  sc.setRainAmount(0.05); assert.strictEqual(sc.rainAmount, 0.05, 'low settings are kept');
  sc.setRainAmount(); assert.strictEqual(sc.rainAmount, 1, 'back to the default');
}

// rain blends with the clouds: it tints them but keeps their characters, and shows in full in the gaps
{
  const wet = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, clouds: 0.8, rain: true });
  const dry = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, clouds: 0.8 });
  let tinted = 0, inGaps = 0;
  const tint = { '.': [0, 0], '-': [0, 0], '=': [0, 0], '#': [0, 0] };   // thin → thick: total colour change, cells
  for (let i = 0; i < 40; i++) {
    wet.step(0.1); dry.step(0.1);
    const w = wet.render(), d = dry.render();
    for (let j = 0; j < wet.hRow * 100; j++) {
      if (d.chars[j] === 32) { if (w.chars[j] !== 32) inGaps++; continue; }
      assert.strictEqual(w.chars[j], d.chars[j], 'a raindrop must not replace a cloud character');
      if (w.colors[j] === d.colors[j]) continue;
      tinted++;
      const k = tint[String.fromCharCode(d.chars[j])], a = w.colors[j], b = d.colors[j];
      k[0] += Math.abs((a >> 16) - (b >> 16)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255));
      k[1]++;
    }
  }
  const mean = Object.values(tint).map(([sum, n]) => sum / n);
  assert.ok(Object.values(tint).every(([, n]) => n > 20), 'every thickness of cloud gets rained on');
  for (let i = 1; i < 4; i++) assert.ok(mean[i] < mean[i - 1], 'the thicker the cloud, the weaker the tint: ' + mean);
  assert.ok(tinted > 0 && inGaps > 0, `rain tints clouds (${tinted}) and shows in the gaps (${inGaps})`);
}

// rain dims the sun, its glow in the sky and its reflection on the water, with clouds or without
for (const sky of [false, true]) {
  const wet = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, sun: true, sky, rain: true });
  const dry = Pirgo.createScene({ seed: 7, cols: 100, rows: 34, sun: true, sky });
  // total red light above and below the horizon, leaving out the raindrops themselves
  const light = (sc) => {
    sc.drops.length = sc.farDrops.length = sc.drips.length = 0;
    const { colors, chars, cols } = sc.render(), sum = [0, 0];
    for (let i = 0; i < colors.length; i++) if (chars[i] !== 32) sum[i < sc.hRow * cols ? 0 : 1] += colors[i] >> 16;
    return sum;
  };
  const w = [0, 0], d = [0, 0];
  for (let i = 0; i < 40; i++) {
    wet.step(0.1); dry.step(0.1);
    light(wet).forEach((v, k) => { w[k] += v; });
    light(dry).forEach((v, k) => { d[k] += v; });
  }
  assert.ok(w[0] < d[0], 'dimmer sun and sky');
  assert.ok(w[1] < d[1], 'weaker reflection on the water');
  wet.setRain(false);
  for (let i = 0; i < 80; i++) { wet.step(0.1); dry.step(0.1); }
  light(wet); light(dry);
  assert.deepStrictEqual(wet.frame.colors, dry.frame.colors, 'full sunshine returns after the rain');
}

// gulls leave by the sides before they are gone, and come back in from them
{
  const sc = Pirgo.createScene({ seed: 'cliffs', cols: 100, rows: 30, gulls: true });
  const visible = () => sc.flock.filter((b) => b.x >= 0 && b.x < 1).length;
  for (let k = 0; k < 20; k++) {
    sc.setGulls(false);
    assert.strictEqual(sc.gulls, false);
    let secs = 0, before = sc.flock.map((b) => b.x);
    while (sc.flockLeaving) {
      sc.step(0.1); secs += 0.1;
      sc.flock.forEach((b, i) => assert.ok(Math.abs(b.x - before[i]) < 0.02, 'no gull jumps'));
      before = sc.flock.map((b) => b.x);
      assert.ok(secs < 60, 'the gulls should leave within a minute');
    }
    assert.strictEqual(visible(), 0, 'all out of sight when they stop flying');
    sc.setGulls(true);
    assert.strictEqual(visible(), 0, 'they start beyond the sides');
    for (let f = 0; f < 100; f++) sc.step(0.1);
    assert.strictEqual(visible(), sc.flock.length, 'and fly in');
    for (let f = 0; f < k * 15; f++) sc.step(0.1);
  }
  sc.setGulls(false); sc.step(1); sc.setGulls(true);
  assert.ok(sc.gulls && !sc.flockLeaving && visible() > 0, 'called back while still leaving');
}

// automated environment: the weather drifts by itself, without jumps
{
  const make = (o) => Pirgo.createScene({ cols: 20, rows: 10, warmup: 0, sky: false, auto: true, ...o });
  const DT = 0.5;
  const tick = (sc) => { sc._changeWeather(DT); if (sc.gulls || sc.flockLeaving) for (let k = 0; k < 5; k++) sc._flyFlock(DT / 5); };
  let sum = 0, n = 0, clear = 0, cloudy = 0, wetTime = 0, calm = 0, starts = 0, hardest = 0, came = 0;
  for (let seed = 0; seed < 12; seed++) {
    const sc = make({ seed });
    assert.ok(sc.sky && sc.clouds === 0, 'it starts from a clear sky');
    let was = { clouds: 0, rain: false, amount: 1, gulls: false };
    for (let i = 0; i < 20 * 3600 / DT; i++) {
      tick(sc);
      const c = sc.clouds, a = sc.rainAmount;
      sum += c; n++;
      if (c < 0.1) clear++;
      if (c > 0.6) cloudy++;
      assert.ok(c >= 0 && c <= 1 && Math.abs(c - was.clouds) <= 0.2 * DT / 60 + 1e-9, 'density never jumps');
      if (sc.rain) {
        wetTime++;
        hardest = Math.max(hardest, a);
        assert.ok(a <= Math.max(0.01, Math.pow(c, 1.5)) + 0.01, `rain ${a} too hard for density ${c}`);
        if (!was.rain) { starts++; assert.ok(c > 0.3 && a === 0.01, 'rain starts under cloud, at 1%'); }
        else assert.ok(Math.abs(a - was.amount) < 0.03, 'its intensity never jumps');
        assert.ok(sc.waves, 'no calm sea in the rain');
      } else if (was.rain) assert.ok(was.amount < 0.03, 'it fades out before it stops: ' + was.amount);
      if (!sc.waves) calm++;
      if (sc.gulls !== was.gulls) {
        came++;
        assert.ok(sc.flock.every((b) => b.x < 0.04 || b.x > 0.96), 'gulls come and go out of sight');
      }
      was = { clouds: c, rain: sc.rain, amount: a, gulls: sc.gulls };
    }
  }
  assert.ok(Math.abs(sum / n - 0.35) < 0.03, 'average density: ' + sum / n);
  assert.ok(clear / n > 0.1 && cloudy / n > 0.1, `clear ${clear / n}, cloudy ${cloudy / n}`);
  assert.ok(starts > 50 && wetTime / n > 0.05 && wetTime / n < 0.5 && hardest > 0.6, `rain: ${starts} times, ${wetTime / n} of the time, up to ${hardest}`);
  assert.ok(calm / n > 0.02 && calm / n < 0.3, 'calm spells: ' + calm / n);
  assert.ok(came > 100, 'gulls come and go: ' + came);
  if (process.env.SHOW) console.log({ mean: sum / n, clear: clear / n, cloudy: cloudy / n, wet: wetTime / n, starts, hardest, calm: calm / n, came });

  // the same seed brings the same weather
  const a = make({ seed: 5 }), b = make({ seed: 5 });
  for (let i = 0; i < 7200; i++) { tick(a); tick(b); }
  assert.deepStrictEqual([a.clouds, a.rain, a.rainAmount, a.waves, a.gulls], [b.clouds, b.rain, b.rainAmount, b.waves, b.gulls]);

  // changes by hand hold for a while, then the weather moves on from them
  a.setClouds(0.9); a.setRainAmount(0.8); a.setRain(true); a.setWaves(false); a.setGulls(true);
  for (let i = 0; i < 80 / DT; i++) tick(a);
  assert.deepStrictEqual([a.clouds, a.rain, a.rainAmount, a.waves, a.gulls], [0.9, true, 0.8, false, true]);
  let wavesBack = false;
  for (let i = 0; i < 1800 / DT; i++) { tick(a); wavesBack = wavesBack || a.waves; }
  assert.ok(a.clouds !== 0.9 && wavesBack, 'it moves on');
  a.setSky(false);
  for (let i = 0; i < 80 / DT; i++) tick(a);
  assert.strictEqual(a.sky, false);
  for (let i = 0; i < 480 / DT; i++) tick(a);
  assert.strictEqual(a.sky, true, 'the clouds come back');

  // turned off, everything stays put, but rain that was ending still ends, and rain by hand is back to full
  const c = make({ seed: 1 });
  while (!c.weather.rainFade) tick(c);
  c.setAuto(false);
  const density = c.clouds;
  for (let i = 0; i < 1200 / DT; i++) tick(c);
  assert.ok(!c.rain && c.clouds === density && c.rainAmount === 1);
}

// text seeds work
assert.strictEqual(Pirgo.seedFrom('cliffs'), Pirgo.seedFrom('cliffs'));

console.log('ok — all smoke tests passed');

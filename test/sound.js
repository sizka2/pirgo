'use strict';
const assert = require('assert');
const Pirgo = require('../src/pirgo.js');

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

const listen = (sc) => { const heard = []; sc.onSound = (e) => heard.push(e); return heard; };
const run = (sc, seconds) => { for (let i = 0; i < seconds * 10; i++) sc.step(0.1); };

// crashes: sized by the wave, once on each stretch of shore, with spray only from waves that crash
{
  const sizes = { small: [], big: [] };
  for (const seed of [1, 2, 3]) {
    const sc = Pirgo.createScene({ seed, cols: 100, rows: 34 }), quiet = Pirgo.createScene({ seed, cols: 100, rows: 34 });
    const heard = listen(sc), height = new Map();
    for (let i = 0; i < 1500; i++) {
      for (const sw of sc.swells) height.set(sw.id, sw.A);
      sc.step(0.1); quiet.step(0.1);
    }
    assert.deepStrictEqual(Pirgo.toLines(sc.render()), Pirgo.toLines(quiet.render()), 'listening changes nothing in the picture');
    const crashes = heard.filter((e) => e.type === 'crash'), once = new Set(), crashed = new Set();
    assert.ok(crashes.length > 30, 'waves crash: ' + crashes.length);
    for (const e of heard) {
      assert.ok(e.size > 0 && e.size <= 1 && e.u >= 0 && e.u < 1);
      if (e.type === 'spray') assert.ok(crashed.has(e.swell), 'spray follows a crash');
      if (e.type !== 'crash') continue;
      crashed.add(e.swell);
      const key = e.swell + ':' + sc.hitGroup[Math.floor(e.u * 100)];
      assert.ok(!once.has(key), 'one crash per stretch or small rock');
      once.add(key);
      if (!e.small) (height.get(e.swell) > 0.7 ? sizes.big : height.get(e.swell) < 0.4 ? sizes.small : []).push(e.size);
    }
    assert.ok(heard.some((e) => e.type === 'spray') && !heard.some((e) => e.type === 'break' || e.type === 'gull'));
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(sizes.big.length > 3 && mean(sizes.big) > mean(sizes.small) * 1.7, `bigger waves crash harder: ${mean(sizes.big)}, ${mean(sizes.small)}`);
}

// smaller rocks: a softer crash with less and lower spray, without taking the shore's own crash
{
  const small = [], shore = [];                         // each hit: the wave's power against what it did
  const rocks = [];                                     // each small rock's size and force
  let rockFirst = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const sc = Pirgo.createScene({ seed, cols: 160, rows: 50 }), heard = listen(sc);
    sc.shore.boulders.forEach((b, j) => {
      const x = sc.hitGroup.indexOf(4 + j);
      if (x >= 0) rocks.push([b.w / 0.06 + b.h / 0.075, sc.hitForce[x]]);
    });
    const splash = sc._splash;
    sc._splash = function (x, sw) {
      const from = this.particles.length, wave = sw.A * (sw.z < sw.breakZ ? 1 : 0.6);
      splash.call(this, x, sw);
      const up = this.particles.slice(from).map((p) => -p.vv);
      if (wave > 0.5) (this.hitGroup[x] >= 4 ? small : this.hitForce[x] > 0.95 ? shore : []).push({ n: up.length / (wave * wave), up: Math.max(0, ...up) });
    };
    run(sc, 60);
    const bySwell = new Map();
    for (const e of heard) if (e.type === 'crash') bySwell.set(e.swell, (bySwell.get(e.swell) || []).concat(e));
    for (const hits of bySwell.values()) {
      const main = hits.filter((e) => !e.small);
      if (!hits[0].small || !main.length) continue;
      rockFirst++;
      assert.ok(Math.max(...main.map((e) => e.size)) > hits[0].size, 'the shore still gets its own, bigger crash');
    }
  }
  const mean = (a, f) => a.reduce((s, v) => s + f(v), 0) / a.length;
  assert.ok(small.length > 50 && shore.length > 50 && rockFirst > 10, `${small.length}, ${shore.length}, ${rockFirst}`);
  assert.ok(mean(small, (h) => h.n) < 0.4 * mean(shore, (h) => h.n), 'less spray on small rocks');
  assert.ok(mean(small, (h) => h.up) < 0.7 * mean(shore, (h) => h.up), 'and it flies lower');
  rocks.sort((a, b) => a[0] - b[0]);
  const third = Math.floor(rocks.length / 3), force = (r) => r[1];
  assert.ok(rocks.every((r) => r[1] >= 0.25 && r[1] <= 0.6), 'softer than the shore');
  assert.ok(mean(rocks.slice(0, third), force) < mean(rocks.slice(-third), force) - 0.08, 'the smaller the rock, the softer');
  if (process.env.SHOW) console.log(mean(small, (h) => h.n), mean(shore, (h) => h.n), mean(small, (h) => h.up), mean(shore, (h) => h.up), rockFirst);
}

// open sea: waves break further out instead; a calm sea makes neither sound
{
  const open = Pirgo.createScene({ seed: 4, cols: 80, rows: 30, rocks: false }), heard = listen(open);
  run(open, 90);
  assert.ok(heard.length > 5 && heard.every((e) => e.type === 'break'), 'only breaking waves');
  assert.strictEqual(new Set(heard.map((e) => e.swell)).size, heard.length, 'each breaks once');
  for (const rocks of [true, false]) {
    const calm = Pirgo.createScene({ seed: 4, cols: 80, rows: 30, rocks, waves: false });
    const sounds = listen(calm);
    run(calm, 90);
    assert.strictEqual(sounds.length, 0, 'a calm sea does not crash');
    assert.ok(calm.soundLevels().sea < open.soundLevels().sea, 'and is quieter');
  }
}

// gulls call only while they are in view
{
  const sc = Pirgo.createScene({ seed: 'cliffs', cols: 60, rows: 24, gulls: true, rocks: false, waves: false }), heard = listen(sc);
  run(sc, 120);
  assert.ok(heard.length >= 8 && heard.length <= 40 && heard.every((e) => e.type === 'gull'), 'calls in two minutes: ' + heard.length);
  sc.setGulls(false);
  while (sc.flockLeaving) sc.step(0.1);
  heard.length = 0;
  run(sc, 60);
  assert.strictEqual(heard.length, 0, 'silent once they have gone');
}

// wind: smooth, stronger under cloud, in the seed's direction; it slants the rain and carries clouds and spray
{
  const mean = (o) => {
    const sc = Pirgo.createScene({ seed: 6, cols: 40, rows: 20, ...o });
    let sum = 0, was = sc.wind, lo = 1, hi = 0, shift = sc.cloudShift;
    for (let i = 0; i < 3000; i++) {
      sc.step(0.1);
      assert.ok(Math.abs(sc.wind - was) < 0.05, 'no sudden change in the wind');
      assert.ok(Math.abs(sc.cloudShift - shift) < 0.005, 'the clouds never jump');
      assert.strictEqual(Math.sign(sc.wind), sc.windDir);
      was = sc.wind; shift = sc.cloudShift;
      sum += Math.abs(was); lo = Math.min(lo, Math.abs(was)); hi = Math.max(hi, Math.abs(was));
    }
    assert.ok(hi > lo * 1.7 && hi <= 1, `gusts: ${lo}–${hi}`);
    return sum / 3000;
  };
  const clear = mean({ sky: false }), some = mean({ clouds: 0.4 }), overcast = mean({ clouds: 1 });
  assert.ok(clear < some && some < overcast && clear > 0.05 && overcast < 0.9, `${clear}, ${some}, ${overcast}`);
  const a = Pirgo.createScene({ seed: 9, cols: 40, rows: 20 }), b = Pirgo.createScene({ seed: 9, cols: 40, rows: 20 });
  run(a, 20); run(b, 20);
  assert.strictEqual(a.wind, b.wind, 'the same seed blows the same');

  // rain leans with the wind and still covers the whole width, both ways
  const directions = new Set();
  for (let seed = 1; seed < 9; seed++) {
    const sc = Pirgo.createScene({ seed, cols: 100, rows: 34, clouds: 1, sky: true, rain: true, rocks: false, waves: false });
    const third = [0, 0, 0], drawn = new Set();
    for (let i = 0; i < 300; i++) {
      const before = sc.drops.map((d) => [d, d.u]);
      sc.step(0.1);
      for (const [d, u] of before) assert.ok((d.u - u) * sc.windDir >= 0, 'drops blow downwind');
      for (const d of sc.drops) if (d.v > 0.5 && d.u >= 0 && d.u < 1) third[Math.floor(d.u * 3)]++;
      if (i % 10 === 0) for (const ch of Pirgo.toLines(sc.render()).slice(sc.hRow + 1).join('')) if ('/\\'.includes(ch)) drawn.add(ch);
    }
    directions.add(sc.windDir);
    assert.ok(Math.min(...third) > 0.8 * Math.max(...third), 'even across the screen: ' + third);
    assert.deepStrictEqual([...drawn], [sc.windDir > 0 ? '\\' : '/'], 'slanting the way it blows');
  }
  assert.strictEqual(directions.size, 2, 'seeds blow either way');
}

console.log('ok — sound and wind');

'use strict';
const assert = require('assert');
const Pirgo = require('../src/pirgo.js');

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

console.log('ok — weather');

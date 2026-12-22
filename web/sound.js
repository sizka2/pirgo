/* pirgo — sound for the browser front-end: plays recordings to match what the scene does.
 * The scene reports what happens (scene.onSound) and how strong the steady sounds are (scene.soundLevels). */
(function (root) {
  'use strict';

  // crashes by size, from small to large; the other sounds are takes to choose between
  const CRASHES = [
    ['crash-s1', 'crash-s2', 'crash-s3', 'crash-s4', 'crash-s5'],
    ['crash-m1', 'crash-m2', 'crash-m3'],
    ['crash-m3', 'crash-l1', 'crash-l2', 'crash-l3', 'crash-l4'],
  ];
  const SPRAY = ['spray-1', 'spray-2', 'spray-3'];
  const GULLS = ['gull-1', 'gull-2', 'gull-3', 'gull-4', 'gull-5'];
  const LOOPS = { waves: ['waves'], wind: ['wind'], rain: ['rain-light', 'rain-heavy'] };
  const OVERLAP = 3;                                  // seconds at a loop's end that fade into its start
  const MAX_VOICES = 8;                               // crashes and spray playing at once
  const SMOOTH = 0.25;                                // seconds that changes in level take

  /**
   * @param {string} o.base       where the recordings are
   * @param {object} o.volumes    master, crash, spray, waves, wind, rain and gulls, in percent
   * @param {BaseAudioContext} [o.context]   where to play, by default a new AudioContext
   */
  function create(o) {
    const volumes = Object.assign({}, o.volumes), buffers = {}, lastTake = {};
    let ctx = null, master = null, bus = {}, loops = {}, windTone = null, loading = null, ready = false;
    let on = false, running = true, scene = null, voices = [], sleep = 0;

    // hearing is roughly logarithmic: squaring makes the slider feel even
    const gainOf = (k) => Math.pow(volumes[k] / 100, 2);
    const ease = (param, value, seconds) => param.setTargetAtTime(value, ctx.currentTime, seconds == null ? SMOOTH : seconds);

    function build() {
      ctx = o.context || new (window.AudioContext || window.webkitAudioContext)();
      const limiter = ctx.createDynamicsCompressor();  // so that several crashes at once don't distort
      limiter.threshold.value = -8; limiter.knee.value = 4; limiter.ratio.value = 20;
      limiter.attack.value = 0.002; limiter.release.value = 0.2;
      const trim = ctx.createGain();
      trim.gain.value = 1;                              // overall level: just short of clipping with every slider at 100%
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(limiter); limiter.connect(trim); trim.connect(ctx.destination);
      for (const k in volumes) {
        if (k === 'master') continue;
        bus[k] = ctx.createGain();
        bus[k].gain.value = gainOf(k);
        bus[k].connect(master);
      }
    }

    async function load(name, loop) {
      if (buffers[name]) return;
      const res = await fetch(o.base + name + '.mp3');
      if (!res.ok) throw new Error(name + ': ' + res.status);
      const b = await ctx.decodeAudioData(await res.arrayBuffer());
      buffers[name] = loop ? seamless(b) : b;
    }

    /** Fade the end of a recording into its start, so that it loops without a seam. */
    function seamless(b) {
      const x = Math.floor(OVERLAP * b.sampleRate), n = b.length - x, out = ctx.createBuffer(b.numberOfChannels, n, b.sampleRate);
      for (let c = 0; c < b.numberOfChannels; c++) {
        const from = b.getChannelData(c), to = out.getChannelData(c);
        to.set(from.subarray(0, n));
        for (let i = 0; i < x; i++) {
          const a = i / x * Math.PI / 2;
          to[i] = from[i] * Math.sin(a) + from[n + i] * Math.cos(a);
        }
      }
      return out;
    }

    function loadAll() {
      const loopNames = [].concat(...Object.values(LOOPS));
      const single = new Set([].concat(...CRASHES, SPRAY, GULLS));
      return Promise.all(loopNames.map((n) => load(n, true)).concat([...single].map((n) => load(n)))).then(() => {
        for (const k in LOOPS) for (const name of LOOPS[k]) {
          const src = ctx.createBufferSource(), gain = ctx.createGain();
          src.buffer = buffers[name];
          src.loop = true;
          gain.gain.value = 0;
          src.connect(gain);
          if (k === 'wind') {                           // gusts are brighter as well as louder
            windTone = ctx.createBiquadFilter();
            windTone.type = 'lowpass';
            windTone.frequency.value = 500;
            gain.connect(windTone); windTone.connect(bus[k]);
          } else gain.connect(bus[k]);
          src.start();
          loops[name] = gain;
        }
        ready = true;
        update();
      });
    }

    /** Fade everything in or out, and let the audio hardware rest while it is silent. */
    function apply() {
      if (!ctx) return;
      const live = on && running;
      clearTimeout(sleep);
      if (live && !o.context && ctx.state === 'suspended') ctx.resume();
      ease(master.gain, live ? gainOf('master') : 0, live ? SMOOTH : 0.08);
      if (!live && !o.context) sleep = setTimeout(() => ctx.suspend(), 600);
    }

    /** Resolves once the sounds are loaded; rejects if they can't be. */
    function setOn(value) {
      on = !!value;
      try {
        if (on && !ctx) build();
        apply();
      } catch (err) { return Promise.reject(err); }
      if (!on || ready) return Promise.resolve();
      if (!loading) loading = loadAll().catch((err) => { loading = null; throw err; });
      return loading;
    }

    function setRunning(value) { running = value; apply(); }

    function setVolume(k, percent) {
      volumes[k] = percent;
      if (!ctx) return;
      if (k === 'master') apply();
      else ease(bus[k].gain, gainOf(k), 0.05);
    }

    /** Bring the steady sounds to the scene's present levels. Call it after each step. */
    function update() {
      if (!ready || !on || !scene) return;
      const { rain, wind, sea } = scene.soundLevels();
      ease(loops.waves.gain, sea);
      ease(loops.wind.gain, Math.pow(wind, 0.9) * 1.1);
      ease(windTone.frequency, 350 + 3200 * wind);
      // light rain gives way to heavy as it comes down harder
      const heavy = Math.min(1, Math.max(0, (rain - 0.25) / 0.5)), loud = Math.pow(rain, 0.6);
      ease(loops['rain-light'].gain, loud * Math.cos(heavy * Math.PI / 2), 0.5);
      ease(loops['rain-heavy'].gain, loud * Math.sin(heavy * Math.PI / 2), 0.5);
    }

    /** Any of the takes but the one played last. */
    function take(names, set) {
      const others = names.filter((n) => n !== lastTake[set]);
      return lastTake[set] = others[Math.floor(Math.random() * others.length)];
    }

    function play(name, k, level, u, rate, tone) {
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buffers[name];
      src.playbackRate.value = rate;
      gain.gain.value = level;
      let end = src;
      if (tone) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = tone;
        end.connect(f); end = f;
      }
      end.connect(gain); end = gain;
      if (ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = (u - 0.5) * 1.2;
        end.connect(pan); end = pan;
      }
      end.connect(bus[k]);
      src.start();
      return { src, gain, level };
    }

    /** Play a crash or spray, making room by fading out the quietest if too many are playing. */
    function voice(...args) {
      if (voices.length >= MAX_VOICES) {
        const v = voices.reduce((a, b) => (b.level < a.level ? b : a));
        if (v.level > args[2]) return;                  // this one would be the quietest
        voices.splice(voices.indexOf(v), 1);
        ease(v.gain.gain, 0, 0.06);
        v.src.stop(ctx.currentTime + 0.4);
      }
      const v = play(...args);
      voices.push(v);
      v.src.onended = () => { voices = voices.filter((w) => w !== v); };
    }

    const crashed = new Map();                          // swells heard lately, and the biggest crash of each

    function hear(e) {
      if (!ready || !on || !running) return;
      const rate = 0.94 + 0.12 * Math.random();
      if (e.type === 'crash') {
        // the rest of the shore follows more softly, unless what came before was only a small rock
        const before = crashed.get(e.swell) || 0, full = e.size > before * 1.2;
        crashed.set(e.swell, Math.max(before, e.size));
        if (crashed.size > 20) crashed.delete(crashed.keys().next().value);
        const set = e.size < 0.4 ? 0 : e.size < 0.65 ? 1 : 2;
        voice(take(CRASHES[set], 'crash'), 'crash', (0.2 + 0.8 * e.size) * (full ? 1 : 0.5), e.u, rate);
      } else if (e.type === 'break') {
        voice(take(CRASHES[e.size < 0.5 ? 0 : 1], 'crash'), 'crash', 0.1 + 0.35 * e.size, e.u, rate * 0.92, 1400);   // further off, so duller
      } else if (e.type === 'spray') {
        voice(take(SPRAY, 'spray'), 'spray', 0.15 + 0.85 * e.size, e.u, rate);
      } else if (e.type === 'gull') play(take(GULLS, 'gull'), 'gulls', 0.7 * e.size, e.u, rate);
    }

    /** Play the sounds of this scene from now on. */
    function follow(next) {
      if (scene) scene.onSound = null;
      scene = next;
      crashed.clear();
      scene.onSound = hear;
      update();
    }

    return { setOn, setRunning, setVolume, update, follow, voices: () => voices.length };
  }

  root.PirgoSound = { create };
})(window);

/* pirgo — browser front-end. Needs src/pirgo.js loaded first (window.Pirgo). */
(function () {
  'use strict';

  const BASE_FONT_PX = 14;   // font size at resolution ×1
  const LINE_HEIGHT = 1.18;  // line height relative to font size
  const FONT = 'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';
  const PAGE_BG = '#070b12', PLAIN_INK = '#b9c7d6';     // page colour, and the ink for plain text

  const $ = (id) => document.getElementById(id);
  const screen = $('screen'), ctx = screen.getContext('2d', { alpha: false }), panel = $('panel'), showBtn = $('show');
  const scaleIn = $('scale'), fpsIn = $('fps'), colorIn = $('color'), sunIn = $('sun'), skyIn = $('sky'), gullsIn = $('gulls'), seedIn = $('seed');
  const rocksIn = $('rocks'), wavesIn = $('waves'), sunHueIn = $('sunHue'), sunHueOut = $('sunHueOut'), mlgIn = $('mlg'), rainIn = $('rain'), cloudsIn = $('clouds'), cloudsOut = $('cloudsOut');
  const sunSizeIn = $('sunSize'), sunSizeOut = $('sunSizeOut');
  const realSunIn = $('realSun'), sunTimesOut = $('sunTimes'), timeIn = $('time'), timeOut = $('timeOut');
  const rainAmountIn = $('rainAmount'), rainAmountOut = $('rainAmountOut'), autoIn = $('auto');
  const scaleOut = $('scaleOut'), fpsOut = $('fpsOut'), pauseBtn = $('pause');

  // the volume sliders, with their defaults in percent. In the URL and the ids they are volMaster, volCrash...
  const VOLUMES = { master: 70, crash: 80, spray: 80, waves: 60, wind: 50, rain: 70, gulls: 70 };
  const volId = (k) => 'vol' + k[0].toUpperCase() + k.slice(1);

  // ---- settings: defaults, overridable from the URL (?scale=1.5&fps=30&color=0&seed=abc)
  const params = new URLSearchParams(location.search);
  const num = (k, d, lo, hi) => {
    const v = parseFloat(params.get(k));
    return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  };
  const timeParam = /^(\d{1,2}):?(\d{2})$/.exec(params.get('time') || '');  // 18:30 or 1830
  const state = {
    scale: num('scale', 1, 0.25, 3),
    fps: Math.round(num('fps', 24, 1, 60)),
    color: params.get('color') !== '0' && params.get('color') !== 'false',
    sky: params.get('sky') === '1' || params.get('sky') === 'true',         // clouds: off unless the URL turns them on
    clouds: Math.round(num('clouds', 50, 0, 100)),                           // cloud density, in percent
    sun: params.get('sun') !== '0' && params.get('sun') !== 'false',        // on unless the URL turns it off
    sunHue: params.has('sunHue') ? Math.round(num('sunHue', 0, 0, 359)) : null,   // null: the seed's own hue
    sunSize: Math.round(num('sunSize', 100, 50, 300)),                       // in percent
    realSun: params.get('realSun') === '1' || params.get('realSun') === 'true',
    time: timeParam ? Math.min(1439, timeParam[1] * 60 + +timeParam[2]) : null,   // simulated time of day, in minutes
    lat: params.has('lat') ? num('lat', null, -89, 89) : null,               // latitude for sunrise and sunset; null: a typical one
    mlg: params.get('mlg') === '1' || params.get('mlg') === 'true',
    gulls: params.get('gulls') === '1' || params.get('gulls') === 'true',     // off unless the URL turns them on
    waves: params.get('waves') !== '0' && params.get('waves') !== 'false',   // on unless the URL turns them off
    rocks: params.get('rocks') !== '0' && params.get('rocks') !== 'false',
    rain: params.get('rain') === '1' || params.get('rain') === 'true',       // off unless the URL turns it on
    rainAmount: Math.round(num('rainAmount', 100, 1, 100)),                 // rain intensity, in percent
    auto: params.get('auto') === '1' || params.get('auto') === 'true',       // off unless the URL turns it on
    volumes: Object.keys(VOLUMES).reduce((o, k) => { o[k] = Math.round(num(volId(k), VOLUMES[k], 0, 100)); return o; }, {}),
    sound: false,                                                            // always starts muted
    // respect reduced-motion: start on a still frame, the play button starts it
    paused: !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches),
    seed: params.get('seed') || '',
  };

  if (state.time != null) state.realSun = false;

  const sound = PirgoSound.create({ base: 'web/audio/', volumes: state.volumes });
  const soundIn = $('sound'), soundNote = $('soundNote');

  let scene = null;
  let cols = 0, rows = 0, lineH = 0, cw = 0, fontPx = 0, ox = 0, oy = 0;
  let last = 0, nextDue = 0, measured = state.fps;

  // ---- glyph renderer
  // Filling pixels is the slowest part of showing a frame, above all without a fast GPU, so this only
  // touches those that change. Each character is drawn once at the start, and its inked pixels are
  // kept as a list: where they are in a cell, and how strong. A copy of the screen is kept in memory;
  // when a cell's character or colour changes, just its inked pixels are rewritten there, and then
  // the rows that changed are copied to the canvas.
  function createGlyphRenderer(canvas, font) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
    const pack = littleEndian ? (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0 : (r, g, b) => ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
    const hex = (css) => parseInt(css.slice(1), 16);       // '#rrggbb' → 0xRRGGBB
    let cols = 0, rows = 0, showCols = 0, showRows = 0, cellW = 0, cellH = 0, gx = 0, gy = 0;
    let glyphs = null, shown = null, shownCol = null, img = null, px = null, bg = 0, bgPx = 0;

    /** Sizes are in CSS pixels; the renderer works in device pixels. A cell should be whole device pixels. bg: page colour. */
    function setup(o) {
      cols = o.cols; rows = o.rows;
      cellW = Math.max(1, Math.round(o.cw * o.dpr)); cellH = Math.max(1, Math.round(o.lineH * o.dpr));
      gx = Math.round(o.ox * o.dpr); gy = Math.round(o.oy * o.dpr);
      const W = canvas.width, H = canvas.height;
      showCols = Math.min(cols, Math.floor((W - gx) / cellW)); showRows = Math.min(rows, Math.floor((H - gy) / cellH));
      bg = hex(o.bg);
      bgPx = pack(bg >> 16, (bg >> 8) & 255, bg & 255);
      glyphs = readGlyphs(o.fontPx * o.dpr, W);
      shown = new Uint8Array(cols * rows).fill(32);         // what is on the screen: blank
      shownCol = new Uint32Array(cols * rows);
      img = ctx.createImageData(W, H);
      px = new Uint32Array(img.data.buffer).fill(bgPx);
      ctx.putImageData(img, 0, 0);
    }

    /** The inked pixels of each printable character: their offsets from the cell's corner in an image W wide, and alphas. */
    function readGlyphs(size, W) {
      const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), out = [];
      c.width = cellW; c.height = cellH;                   // the canvas's edge keeps a glyph in its cell
      g.font = size + 'px ' + font;
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      for (let ch = 0; ch < 128; ch++) {
        const at = [], alpha = [];
        if (ch > 32 && ch < 127) {
          g.clearRect(0, 0, cellW, cellH);
          g.fillText(String.fromCharCode(ch), 0, cellH / 2);
          const d = g.getImageData(0, 0, cellW, cellH).data;
          for (let i = 0; i < cellW * cellH; i++) if (d[i * 4 + 3]) { at.push(Math.floor(i / cellW) * W + i % cellW); alpha.push(d[i * 4 + 3]); }
        }
        out.push({ at: Int32Array.from(at), alpha: Uint8Array.from(alpha) });
      }
      return out;
    }

    /** Draw character ch in colour c with its cell's corner at pixel p, blended with the page colour. */
    function ink(p, ch, c) {
      const { at, alpha } = glyphs[ch], r = c >> 16, g = (c >> 8) & 255, b = c & 255, full = pack(r, g, b);
      const br = bg >> 16, bgG = (bg >> 8) & 255, bb = bg & 255;
      for (let k = 0; k < at.length; k++) {
        const a = alpha[k], n = 255 - a;
        px[p + at[k]] = a === 255 ? full
          : pack(((r * a + br * n) / 255 + 0.5) | 0, ((g * a + bgG * n) / 255 + 0.5) | 0, ((b * a + bb * n) / 255 + 0.5) | 0);
      }
    }

    /** Draw a frame. plain: a CSS colour for every glyph, or null to use the frame's colours. */
    function draw(chars, colors, plain) {
      const W = canvas.width, one = plain ? hex(plain) : 0;
      const copy = (y0, y1) => ctx.putImageData(img, 0, 0, gx, gy + y0 * cellH, showCols * cellW, (y1 - y0) * cellH);
      let from = -1;                                        // start of the current run of changed rows
      for (let y = 0; y < showRows; y++) {
        let changed = false;
        for (let x = 0, i = y * cols, p = (gy + y * cellH) * W + gx; x < showCols; x++, i++, p += cellW) {
          const ch = chars[i], was = shown[i], c = plain ? one : colors[i];
          if (ch === was && (ch === 32 || c === shownCol[i])) continue;   // (the colour of a blank can't be seen)
          if (ch !== was) {
            const { at } = glyphs[was];
            for (let k = 0; k < at.length; k++) px[p + at[k]] = bgPx;
          }
          ink(p, ch, c);
          shown[i] = ch;
          shownCol[i] = c;
          changed = true;
        }
        if (changed && from < 0) from = y;
        if (!changed && from >= 0) { copy(from, y); from = -1; }
      }
      if (from >= 0) copy(from, showRows);
    }

    return { setup, draw };
  }
  // ---- end glyph renderer

  const renderer = createGlyphRenderer(screen, FONT);

  // ---- layout: resolution works by changing the font size, so more characters fit the window.
  function layout() {
    const W = window.innerWidth, H = window.innerHeight, dpr = window.devicePixelRatio || 1;
    screen.width = Math.round(W * dpr);
    screen.height = Math.round(H * dpr);
    fontPx = BASE_FONT_PX / state.scale;
    lineH = fontPx * LINE_HEIGHT;
    ctx.font = fontPx + 'px ' + FONT;
    cw = ctx.measureText('M'.repeat(100)).width / 100 || fontPx * 0.6;
    // cells are whole device pixels, so every glyph is copied to an exact pixel, evenly spaced
    cw = Math.max(1, Math.round(cw * dpr)) / dpr;
    lineH = Math.max(1, Math.round(lineH * dpr)) / dpr;
    cols = Math.max(8, Math.floor(W / cw));
    rows = Math.max(4, Math.floor(H / lineH));
    ox = Math.round(Math.max(0, (W - cols * cw) / 2) * dpr) / dpr;   // centre the grid in the window
    oy = Math.round(Math.max(0, (H - rows * lineH) / 2) * dpr) / dpr;
    renderer.setup({ cols, rows, cw, lineH, ox, oy, fontPx, dpr, bg: PAGE_BG });
    if (scene) scene.resize(cols, rows);
    updateLabels();
  }

  // a new seed brings its own sun colour, unless a hue was given (from the URL, at start)
  function newScene(seed, sunHue) {
    scene = Pirgo.createScene({ seed: seed === '' ? undefined : seed, cols, rows, sky: state.sky, clouds: state.clouds / 100, sun: state.sun, sunHue: sunHue, sunSize: state.sunSize / 100, realSun: state.realSun, timeOfDay: state.time == null ? null : state.time / 60, latitude: state.lat, mlg: state.mlg, gulls: state.gulls, waves: state.waves, rocks: state.rocks, rain: state.rain, rainAmount: state.rainAmount / 100, auto: state.auto });
    sound.follow(scene);
    followScene();
    sunHueIn.value = Math.round(scene.sunHue) % 360;
    updateLabels();
    state.seed = seed === '' ? String(scene.seed) : seed;
    seedIn.value = state.seed;
  }

  const styleCache = new Map();
  const cssColor = (c) => {
    let s = styleCache.get(c);
    if (!s) { s = '#' + (0x1000000 + c).toString(16).slice(1); styleCache.set(c, s); }
    return s;
  };

  function draw() {
    const frame = scene.render();
    renderer.draw(frame.chars, frame.colors, state.color ? null : PLAIN_INK);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (now < nextDue) return;
    const interval = 1000 / state.fps;
    // stay on the fps grid without drifting, but don't try to catch up after a stall
    nextDue = Math.max(nextDue + interval, now + interval * 0.5);
    const dt = last ? (now - last) / 1000 : 0;
    last = now;
    if (dt > 0) measured = measured * 0.9 + (1 / dt) * 0.1;
    if (state.paused) return;
    scene.step(dt);
    sound.update();
    followScene();
    if (state.mlg) { sunHueIn.value = Math.round(scene.sunHue) % 360; updateLabels(); }
    draw();
  }

  // ---- controls
  function updateLabels() {
    scaleOut.textContent = '×' + state.scale.toFixed(2) + ' · ' + cols + '×' + rows;
    fpsOut.textContent = state.fps;
    sunSizeOut.textContent = state.sunSize + '%';
    cloudsOut.textContent = state.clouds + '%';
    rainAmountOut.textContent = state.rainAmount + '%';
    for (const k in state.volumes) $(volId(k) + 'Out').textContent = state.volumes[k] + '%';
    if (scene) {
      sunHueOut.textContent = (Math.round(scene.sunHue) % 360) + '°';
      sunHueIn.style.setProperty('--thumb', cssColor(scene.sunCol));
    }
    pauseBtn.textContent = state.paused ? 'play' : 'pause';
  }

  /** Show the settings as the automated environment has changed them. */
  function followScene() {
    let changed = false;
    const follow = (key, value, input) => {
      if (state[key] === value) return;
      state[key] = value;
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
      changed = true;
    };
    follow('sky', scene.sky, skyIn);
    follow('clouds', Math.round(scene.clouds * 100), cloudsIn);
    follow('rain', scene.rain, rainIn);
    follow('rainAmount', Math.round(scene.rainAmount * 100), rainAmountIn);
    follow('waves', scene.waves, wavesIn);
    follow('gulls', scene.gulls, gullsIn);
    if (changed) updateLabels();
  }

  function setAuto(on) {
    state.auto = on;
    autoIn.checked = on;
    scene.setAuto(on);
    followScene();
    draw();
  }

  function setScale(v) {
    state.scale = Math.min(3, Math.max(0.25, Math.round(v * 20) / 20));
    scaleIn.value = state.scale;
    layout();
    draw();
  }

  function setFps(v) {
    state.fps = Math.min(60, Math.max(1, Math.round(v)));
    fpsIn.value = state.fps;
    nextDue = 0;
    updateLabels();
  }

  function setColor(on) {
    state.color = on;
    colorIn.checked = on;
    draw();
  }

  function setSky(on) {
    state.sky = on;
    skyIn.checked = on;
    scene.setSky(on);
    draw();
  }

  function setClouds(v) {
    state.clouds = v;
    scene.setClouds(v / 100);
    updateLabels();
    if (!state.sky) setSky(true);                      // the density of hidden clouds would change nothing
    else draw();
  }

  function setSun(on) {
    state.sun = on;
    sunIn.checked = on;
    scene.setSun(on);
    draw();
  }

  function setSunHue(v) {
    scene.setSunHue(v);
    sunHueIn.value = scene.sunHue;
    updateLabels();
    if (!state.sun) setSun(true);                      // picking a colour for a hidden sun would do nothing
    else draw();
  }

  function setSunSize(v) {
    state.sunSize = v;
    scene.setSunSize(v / 100);
    updateLabels();
    if (!state.sun) setSun(true);                      // as with the colour
    else draw();
  }

  function setRealSun(on) {
    state.realSun = on;
    state.time = null;
    realSunIn.checked = on;
    scene.setRealSun(on);
    if (on && !state.sun) setSun(true);
    else draw();
    showSunTimes();
  }

  /** Simulate a time of day (minutes after midnight) instead of following the clock. */
  function setTime(v) {
    state.realSun = false;
    realSunIn.checked = false;
    state.time = v;
    scene.setTimeOfDay(v / 60);
    if (!state.sun) setSun(true);
    else draw();
    showSunTimes();
  }

  /** The time slider, which follows the clock until it is moved, and today's sunrise and sunset below it. */
  function showSunTimes() {
    const timed = state.realSun || state.time != null, clock = new Date();
    const minutes = state.time != null ? state.time : clock.getHours() * 60 + clock.getMinutes();
    timeIn.value = minutes;
    sunTimesOut.hidden = !timed;
    const hm = (h) => {
      const m = ((Math.round(h * 60) % 1440) + 1440) % 1440;
      return new Date(2000, 0, 1, Math.floor(m / 60), m % 60).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    };
    timeOut.textContent = timed ? hm(minutes / 60) : 'off';
    if (!timed) return;
    const s = scene.sunNow(), day = s.sunset - s.sunrise;
    sunTimesOut.textContent = day <= 0 ? 'the sun does not rise today' : day >= 24 ? 'the sun does not set today'
      : 'sunrise ' + hm(s.sunrise) + ' · sunset ' + hm(s.sunset);
  }

  function setMlg(on) {
    state.mlg = on;
    mlgIn.checked = on;
    scene.setMlg(on);
    if (on && !state.sun) setSun(true);               // a spinning hue on a hidden sun would do nothing
  }

  function setRocks(on) {
    state.rocks = on;
    rocksIn.checked = on;
    scene.setRocks(on);
    draw();
  }

  function setWaves(on) {
    state.waves = on;
    wavesIn.checked = on;
    scene.setWaves(on);
  }

  function setRain(on) {
    state.rain = on;
    rainIn.checked = on;
    scene.setRain(on);
  }

  function setRainAmount(v) {
    state.rainAmount = v;
    scene.setRainAmount(v / 100);
    updateLabels();
    if (!state.rain) setRain(true);                    // as with the clouds: show what is being set
  }

  function setGulls(on) {
    state.gulls = on;
    gullsIn.checked = on;
    scene.setGulls(on);
    draw();
  }

  /** Turn the sound on or off. The recordings are only fetched the first time it is turned on. */
  function setSound(on) {
    state.sound = on;
    soundIn.checked = on;
    soundNote.hidden = true;
    sound.setOn(on).catch((err) => {
      state.sound = soundIn.checked = false;
      sound.setOn(false);
      soundNote.textContent = location.protocol === 'file:'
        ? 'Browsers block sound files on a page opened straight from disk. Run "npm run serve" and open it from there.'
        : 'The sounds could not be loaded.';
      soundNote.hidden = false;
      if (location.protocol !== 'file:') console.warn(err);
    });
  }

  function setVolume(k, v) {
    state.volumes[k] = v;
    sound.setVolume(k, v);
    updateLabels();
  }

  /** The sound stops while the picture does. */
  function runSound() { sound.setRunning(!state.paused && !document.hidden); }

  function togglePause() {
    state.paused = !state.paused;
    runSound();
    last = 0;
    updateLabels();
  }

  function togglePanel() {
    const hide = !panel.hidden;
    panel.hidden = hide;
    showBtn.hidden = !hide;
  }

  function shareUrl() {
    const p = new URLSearchParams({ scale: state.scale, fps: state.fps, color: state.color ? 1 : 0, sky: state.sky ? 1 : 0, clouds: state.clouds, sun: state.sun ? 1 : 0, sunSize: state.sunSize, realSun: state.realSun ? 1 : 0, gulls: state.gulls ? 1 : 0, waves: state.waves ? 1 : 0, rocks: state.rocks ? 1 : 0, rain: state.rain ? 1 : 0, rainAmount: state.rainAmount, auto: state.auto ? 1 : 0, mlg: state.mlg ? 1 : 0, seed: state.seed });
    if (state.time != null) p.set('time', String(Math.floor(state.time / 60) * 100 + state.time % 60).padStart(4, '0'));
    if (state.lat != null) p.set('lat', state.lat);
    for (const k in VOLUMES) if (state.volumes[k] !== VOLUMES[k]) p.set(volId(k), state.volumes[k]);
    const hue = Math.round(scene.sunHue) % 360;
    if (hue !== scene.defaultSunHue) p.set('sunHue', hue);   // only when it differs from the seed's own
    return location.href.split(/[?#]/)[0] + '?' + p.toString();
  }

  scaleIn.addEventListener('input', () => setScale(parseFloat(scaleIn.value)));
  fpsIn.addEventListener('input', () => setFps(parseFloat(fpsIn.value)));
  colorIn.addEventListener('change', () => setColor(colorIn.checked));
  skyIn.addEventListener('change', () => setSky(skyIn.checked));
  cloudsIn.addEventListener('input', () => setClouds(parseFloat(cloudsIn.value)));
  sunIn.addEventListener('change', () => setSun(sunIn.checked));
  sunHueIn.addEventListener('input', () => setSunHue(parseFloat(sunHueIn.value)));
  sunSizeIn.addEventListener('input', () => setSunSize(parseFloat(sunSizeIn.value)));
  realSunIn.addEventListener('change', () => setRealSun(realSunIn.checked));
  timeIn.addEventListener('input', () => setTime(parseFloat(timeIn.value)));
  mlgIn.addEventListener('change', () => setMlg(mlgIn.checked));
  gullsIn.addEventListener('change', () => setGulls(gullsIn.checked));
  autoIn.addEventListener('change', () => setAuto(autoIn.checked));
  wavesIn.addEventListener('change', () => setWaves(wavesIn.checked));
  rocksIn.addEventListener('change', () => setRocks(rocksIn.checked));
  rainIn.addEventListener('change', () => setRain(rainIn.checked));
  rainAmountIn.addEventListener('input', () => setRainAmount(parseFloat(rainAmountIn.value)));
  soundIn.addEventListener('change', () => setSound(soundIn.checked));
  for (const k in VOLUMES) $(volId(k)).addEventListener('input', (e) => setVolume(k, parseFloat(e.target.value)));
  document.addEventListener('visibilitychange', runSound);
  seedIn.addEventListener('change', () => { newScene(seedIn.value.trim()); draw(); });
  $('reseed').addEventListener('click', () => { newScene(''); draw(); });
  pauseBtn.addEventListener('click', togglePause);
  $('hide').addEventListener('click', togglePanel);
  showBtn.addEventListener('click', togglePanel);
  $('share').addEventListener('click', (e) => {
    const btn = e.currentTarget, url = shareUrl();
    const done = (msg) => { btn.textContent = msg; setTimeout(() => { btn.textContent = 'copy link'; }, 1400); };
    try {
      navigator.clipboard.writeText(url).then(() => done('copied'), () => done('copy blocked'));
    } catch (err) {
      done('copy blocked');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.target === seedIn || e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case '+': case '=': setFps(state.fps + (state.fps < 10 ? 1 : 5)); break;
      case '-': case '_': setFps(state.fps - (state.fps <= 10 ? 1 : 5)); break;
      case ']': setScale(state.scale + 0.1); break;
      case '[': setScale(state.scale - 0.1); break;
      case 'c': case 'C': setColor(!state.color); break;
      case 'a': case 'A': setAuto(!state.auto); break;
      case 'u': case 'U': setSound(!state.sound); break;
      case 'k': case 'K': setSky(!state.sky); break;
      case 's': case 'S': setSun(!state.sun); break;
      case 't': case 'T': setRealSun(!state.realSun); break;
      case 'g': case 'G': setGulls(!state.gulls); break;
      case 'w': case 'W': setWaves(!state.waves); break;
      case 'o': case 'O': setRocks(!state.rocks); break;
      case 'n': case 'N': setRain(!state.rain); break;
      case 'm': case 'M': setMlg(!state.mlg); break;
      case ' ': if (e.target.tagName === 'BUTTON') return; togglePause(); break;
      case 'r': case 'R': newScene(''); draw(); break;
      case 'h': case 'H': togglePanel(); break;
      default: return;
    }
    e.preventDefault();
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { layout(); draw(); }, 80);
  });

  // ---- start
  scaleIn.value = state.scale;
  fpsIn.value = state.fps;
  colorIn.checked = state.color;
  skyIn.checked = state.sky;
  cloudsIn.value = state.clouds;
  sunIn.checked = state.sun;
  sunSizeIn.value = state.sunSize;
  realSunIn.checked = state.realSun;
  mlgIn.checked = state.mlg;
  gullsIn.checked = state.gulls;
  wavesIn.checked = state.waves;
  rocksIn.checked = state.rocks;
  for (const k in VOLUMES) $(volId(k)).value = state.volumes[k];
  runSound();
  autoIn.checked = state.auto;
  rainIn.checked = state.rain;
  rainAmountIn.value = state.rainAmount;
  layout();
  newScene(state.seed, state.sunHue);
  showSunTimes();
  setInterval(showSunTimes, 60000);
  updateLabels();
  draw();
  requestAnimationFrame(frame);
})();

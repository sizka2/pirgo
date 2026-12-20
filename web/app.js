/* pirgo — browser front-end. Needs src/pirgo.js loaded first (window.Pirgo). */
(function () {
  'use strict';

  const BASE_FONT_PX = 14;   // font size at resolution ×1
  const LINE_HEIGHT = 1.18;  // line height relative to font size
  const FONT = 'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';
  const THEMES = {                                       // page colour, and the ink for plain text
    dark: { bg: '#070b12', plain: '#b9c7d6' },
    light: { bg: '#dcdfe3', plain: '#2a3440' },          // light grey; the frame is recoloured to suit
  };

  const $ = (id) => document.getElementById(id);
  const screen = $('screen'), ctx = screen.getContext('2d'), panel = $('panel'), showBtn = $('show');
  const scaleIn = $('scale'), fpsIn = $('fps'), colorIn = $('color'), sunIn = $('sun'), skyIn = $('sky'), gullsIn = $('gulls'), seedIn = $('seed');
  const rocksIn = $('rocks'), wavesIn = $('waves'), lightIn = $('light'), sunHueIn = $('sunHue'), sunHueOut = $('sunHueOut'), mlgIn = $('mlg');
  const scaleOut = $('scaleOut'), fpsOut = $('fpsOut'), pauseBtn = $('pause');

  // ---- settings: defaults, overridable from the URL (?scale=1.5&fps=30&color=0&seed=abc)
  const params = new URLSearchParams(location.search);
  const num = (k, d, lo, hi) => {
    const v = parseFloat(params.get(k));
    return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  };
  const state = {
    scale: num('scale', 1, 0.25, 3),
    fps: Math.round(num('fps', 24, 1, 60)),
    color: params.get('color') !== '0' && params.get('color') !== 'false',
    sky: params.get('sky') === '1' || params.get('sky') === 'true',         // clouds: off unless the URL turns them on
    sun: params.get('sun') !== '0' && params.get('sun') !== 'false',        // on unless the URL turns it off
    sunHue: params.has('sunHue') ? Math.round(num('sunHue', 0, 0, 359)) : null,   // null: the seed's own hue
    mlg: params.get('mlg') === '1' || params.get('mlg') === 'true',
    gulls: params.get('gulls') !== '0' && params.get('gulls') !== 'false',
    waves: params.get('waves') !== '0' && params.get('waves') !== 'false',   // on unless the URL turns them off
    rocks: params.get('rocks') !== '0' && params.get('rocks') !== 'false',
    // respect reduced-motion: start on a still frame, the play button starts it
    paused: !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches),
    seed: params.get('seed') || '',
    light: params.get('bg') === 'light',           // (see "follow the host's theme" below)
  };

  // ---- follow the host's theme: embedded in another site (an iframe), pirgo is light on a light
  // site and dark on a dark one, unless the URL says ?bg=light or ?bg=dark. Inside an iframe the
  // prefers-color-scheme query answers for the host page's color-scheme; where a browser or site
  // gives none, it falls back to the visitor's own light/dark setting. A site that switches theme
  // with script alone can tell the embed: iframe.contentWindow.postMessage({ pirgo: { bg: 'light' } }, '*')
  const embedded = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  const lightQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
  let followHost = embedded && !/^(light|dark)$/.test(params.get('bg') || '');
  if (followHost && lightQuery) state.light = lightQuery.matches;

  let scene = null;
  let cols = 0, rows = 0, lineH = 0, cw = 0, fontPx = 0, ox = 0, oy = 0;
  let last = 0, nextDue = 0, measured = state.fps;

  // ---- glyph renderer
  // Each printable character is drawn once, in white, into an atlas. The glyphs of the current
  // frame live on an offscreen "mask" canvas that is kept between frames: only cells whose
  // character changed are redrawn there (a few dozen a frame at 60 fps), as cheap image copies.
  // Colour goes on in one step: the frame's colours become a tiny image, one pixel per cell,
  // stretched over the grid and kept only where there is ink ('source-in').
  function createGlyphRenderer(canvas, font) {
    const ctx = canvas.getContext('2d');
    const atlas = document.createElement('canvas'), actx = atlas.getContext('2d');
    const mask = document.createElement('canvas'), mctx = mask.getContext('2d');
    const tint = document.createElement('canvas'), tctx = tint.getContext('2d');
    const srcX = new Int32Array(128), srcY = new Int32Array(128);
    const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
    let cols = 0, rows = 0, cellW = 0, cellH = 0, gx = 0, gy = 0;
    let colX = null, rowY = null, shown = null, img = null, px = null;

    /** Sizes are in CSS pixels; the renderer works in device pixels. A cell should be whole device pixels. */
    function setup(o) {
      cols = o.cols; rows = o.rows;
      cellW = Math.max(1, Math.round(o.cw * o.dpr)); cellH = Math.max(1, Math.round(o.lineH * o.dpr));
      gx = Math.round(o.ox * o.dpr); gy = Math.round(o.oy * o.dpr);
      atlas.width = cellW * 16; atlas.height = cellH * 6;    // printable ASCII, 16 to a row
      actx.font = o.fontPx * o.dpr + 'px ' + font;
      actx.textBaseline = 'middle';
      actx.fillStyle = '#fff';
      for (let c = 33; c < 127; c++) {
        const k = c - 33;
        srcX[c] = (k % 16) * cellW; srcY[c] = Math.floor(k / 16) * cellH;
        actx.save();
        actx.beginPath(); actx.rect(srcX[c], srcY[c], cellW, cellH); actx.clip();   // a glyph stays in its cell
        actx.fillText(String.fromCharCode(c), srcX[c], srcY[c] + cellH / 2);
        actx.restore();
      }
      colX = new Int32Array(cols); rowY = new Int32Array(rows);
      for (let x = 0; x < cols; x++) colX[x] = gx + x * cellW;
      for (let y = 0; y < rows; y++) rowY[y] = gy + y * cellH;
      mask.width = canvas.width; mask.height = canvas.height; // (also clears it)
      shown = new Uint8Array(cols * rows).fill(32);         // what the mask holds: blank
      tint.width = cols; tint.height = rows;
      img = tctx.createImageData(cols, rows);
      px = new Uint32Array(img.data.buffer);
    }

    /** Draw a frame. plain: a CSS colour for every glyph, or null to use the frame's colours. bg: page colour. */
    function draw(chars, colors, plain, bg) {
      // 1. bring the mask up to date, cell by cell, where the character changed
      for (let y = 0, i = 0; y < rows; y++) {
        const dy = rowY[y];
        for (let x = 0; x < cols; x++, i++) {
          const ch = chars[i];
          if (ch === shown[i]) continue;
          shown[i] = ch;
          mctx.clearRect(colX[x], dy, cellW, cellH);
          if (ch > 32 && ch < 127) mctx.drawImage(atlas, srcX[ch], srcY[ch], cellW, cellH, colX[x], dy, cellW, cellH);
        }
      }
      // 2. glyphs → screen, 3. colour them, 4. background behind
      const W = canvas.width, H = canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(mask, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      if (plain) {
        ctx.fillStyle = plain;
        ctx.fillRect(0, 0, W, H);
      } else {
        const n = cols * rows;
        if (littleEndian) for (let i = 0; i < n; i++) { const c = colors[i]; px[i] = 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | (c >>> 16); }
        else for (let i = 0; i < n; i++) px[i] = ((colors[i] << 8) | 255) >>> 0;
        tctx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = false;             // hard edges: one colour per cell
        ctx.drawImage(tint, 0, 0, cols, rows, gx, gy, cols * cellW, rows * cellH);
      }
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }

    return { setup, draw };
  }
  // ---- end glyph renderer

  const renderer = createGlyphRenderer(screen, FONT);
  let inked = new Uint32Array(0);                       // the frame's colours, recoloured for a light page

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
    renderer.setup({ cols, rows, cw, lineH, ox, oy, fontPx, dpr });
    if (scene) scene.resize(cols, rows);
    updateLabels();
  }

  // a new seed brings its own sun colour, unless a hue was given (from the URL, at start)
  function newScene(seed, sunHue) {
    scene = Pirgo.createScene({ seed: seed === '' ? undefined : seed, cols, rows, sky: state.sky, sun: state.sun, sunHue: sunHue, mlg: state.mlg, gulls: state.gulls, waves: state.waves, rocks: state.rocks });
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
    const frame = scene.render(), theme = THEMES[state.light ? 'light' : 'dark'];
    let colors = frame.colors;
    if (state.light && state.color) {
      if (inked.length !== colors.length) inked = new Uint32Array(colors.length);
      colors = Pirgo.toLightInk(frame, inked);
    }
    renderer.draw(frame.chars, colors, state.color ? null : theme.plain, theme.bg);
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
    if (state.mlg) { sunHueIn.value = Math.round(scene.sunHue) % 360; updateLabels(); }
    draw();
  }

  // ---- controls
  function updateLabels() {
    scaleOut.textContent = '×' + state.scale.toFixed(2) + ' · ' + cols + '×' + rows;
    fpsOut.textContent = state.fps;
    if (scene) {
      sunHueOut.textContent = (Math.round(scene.sunHue) % 360) + '°';
      sunHueIn.style.setProperty('--thumb', cssColor(scene.sunCol));
    }
    pauseBtn.textContent = state.paused ? 'play' : 'pause';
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

  /** byHand: the visitor chose (checkbox or key), so stop following the host's theme. */
  function setLight(on, byHand) {
    if (byHand) followHost = false;
    state.light = on;
    lightIn.checked = on;
    document.documentElement.classList.toggle('light', on);
    draw();
  }

  function setSky(on) {
    state.sky = on;
    skyIn.checked = on;
    scene.setSky(on);
    draw();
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

  function setGulls(on) {
    state.gulls = on;
    gullsIn.checked = on;
    scene.setGulls(on);
    draw();
  }

  function togglePause() {
    state.paused = !state.paused;
    last = 0;
    updateLabels();
  }

  function togglePanel() {
    const hide = !panel.hidden;
    panel.hidden = hide;
    showBtn.hidden = !hide;
  }

  function shareUrl() {
    const p = new URLSearchParams({ scale: state.scale, fps: state.fps, color: state.color ? 1 : 0, sky: state.sky ? 1 : 0, sun: state.sun ? 1 : 0, gulls: state.gulls ? 1 : 0, waves: state.waves ? 1 : 0, rocks: state.rocks ? 1 : 0, mlg: state.mlg ? 1 : 0, seed: state.seed });
    if (!followHost && state.light) p.set('bg', 'light');   // an embed that follows its host keeps doing so
    const hue = Math.round(scene.sunHue) % 360;
    if (hue !== scene.defaultSunHue) p.set('sunHue', hue);   // only when it differs from the seed's own
    return location.href.split(/[?#]/)[0] + '?' + p.toString();
  }

  scaleIn.addEventListener('input', () => setScale(parseFloat(scaleIn.value)));
  fpsIn.addEventListener('input', () => setFps(parseFloat(fpsIn.value)));
  colorIn.addEventListener('change', () => setColor(colorIn.checked));
  lightIn.addEventListener('change', () => setLight(lightIn.checked, true));
  if (lightQuery) {
    const onScheme = () => { if (followHost) setLight(lightQuery.matches); };
    if (lightQuery.addEventListener) lightQuery.addEventListener('change', onScheme);
    else if (lightQuery.addListener) lightQuery.addListener(onScheme);     // older Safari
  }
  window.addEventListener('message', (e) => {
    const bg = e.data && e.data.pirgo && e.data.pirgo.bg;
    if (!embedded || e.source !== window.parent || (bg !== 'light' && bg !== 'dark')) return;
    followHost = false;                                // the host says so from now on
    setLight(bg === 'light');
  });
  skyIn.addEventListener('change', () => setSky(skyIn.checked));
  sunIn.addEventListener('change', () => setSun(sunIn.checked));
  sunHueIn.addEventListener('input', () => setSunHue(parseFloat(sunHueIn.value)));
  mlgIn.addEventListener('change', () => setMlg(mlgIn.checked));
  gullsIn.addEventListener('change', () => setGulls(gullsIn.checked));
  wavesIn.addEventListener('change', () => setWaves(wavesIn.checked));
  rocksIn.addEventListener('change', () => setRocks(rocksIn.checked));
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
      case 'k': case 'K': setSky(!state.sky); break;
      case 'l': case 'L': setLight(!state.light, true); break;
      case 's': case 'S': setSun(!state.sun); break;
      case 'g': case 'G': setGulls(!state.gulls); break;
      case 'w': case 'W': setWaves(!state.waves); break;
      case 'o': case 'O': setRocks(!state.rocks); break;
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
  lightIn.checked = state.light;
  document.documentElement.classList.toggle('light', state.light);
  skyIn.checked = state.sky;
  sunIn.checked = state.sun;
  mlgIn.checked = state.mlg;
  gullsIn.checked = state.gulls;
  wavesIn.checked = state.waves;
  rocksIn.checked = state.rocks;
  layout();
  newScene(state.seed, state.sunHue);
  updateLabels();
  draw();
  requestAnimationFrame(frame);
})();

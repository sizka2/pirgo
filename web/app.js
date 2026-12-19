/* pirgo — browser front-end. Needs src/pirgo.js loaded first (window.Pirgo). */
(function () {
  'use strict';

  const BASE_FONT_PX = 14;   // font size at resolution ×1
  const LINE_HEIGHT = 1.18;  // line height relative to font size
  const FONT = 'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';
  const BG = '#070b12', PLAIN = '#b9c7d6';

  const $ = (id) => document.getElementById(id);
  const screen = $('screen'), ctx = screen.getContext('2d'), panel = $('panel'), showBtn = $('show');
  const scaleIn = $('scale'), fpsIn = $('fps'), colorIn = $('color'), sunIn = $('sun'), gullsIn = $('gulls'), seedIn = $('seed');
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
    sun: params.get('sun') === '1' || params.get('sun') === 'true',
    gulls: params.get('gulls') === '1' || params.get('gulls') === 'true',
    // respect reduced-motion: start on a still frame, the play button starts it
    paused: !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches),
    seed: params.get('seed') || '',
  };

  let scene = null;
  let cols = 0, rows = 0, lineH = 0, cw = 0, fontPx = 0, ox = 0, oy = 0;
  let last = 0, nextDue = 0, measured = state.fps;

  // ---- layout: resolution works by changing the font size, so more characters fit the window.
  // Frames are drawn on a canvas: far cheaper than rebuilding thousands of coloured spans.
  function setFont() {
    ctx.font = fontPx + 'px ' + FONT;
    ctx.textBaseline = 'middle';
  }

  function layout() {
    const W = window.innerWidth, H = window.innerHeight, dpr = window.devicePixelRatio || 1;
    screen.width = Math.round(W * dpr);
    screen.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fontPx = BASE_FONT_PX / state.scale;
    lineH = fontPx * LINE_HEIGHT;
    setFont();
    cw = ctx.measureText('M'.repeat(100)).width / 100 || fontPx * 0.6;
    cols = Math.max(8, Math.floor(W / cw));
    rows = Math.max(4, Math.floor(H / lineH));
    ox = Math.max(0, (W - cols * cw) / 2);             // centre the grid in the window
    oy = Math.max(0, (H - rows * lineH) / 2);
    if (scene) scene.resize(cols, rows);
    updateLabels();
  }

  function newScene(seed) {
    scene = Pirgo.createScene({ seed: seed === '' ? undefined : seed, cols, rows, sun: state.sun, gulls: state.gulls });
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
    const { chars, colors } = scene.render();
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, screen.width, screen.height);
    if (!state.color) ctx.fillStyle = PLAIN;
    let style = '';
    for (let y = 0; y < rows; y++) {
      const row = y * cols, cy = oy + (y + 0.5) * lineH;
      let x = 0;
      while (x < cols) {
        if (chars[row + x] === 32) { x++; continue; }
        // one run: nearby cells of (nearly) the same colour, spaces included
        const x0 = x, c0 = colors[row + x];
        let end = x + 1;
        for (x++; x < cols; x++) {
          const ch = chars[row + x];
          if (ch === 32) continue;
          if (state.color && !Pirgo.similarColor(colors[row + x], c0)) break;
          end = x + 1;
        }
        x = end;
        if (state.color) {
          const s = cssColor(c0);
          if (s !== style) { ctx.fillStyle = s; style = s; }
        }
        ctx.fillText(String.fromCharCode.apply(null, chars.subarray(row + x0, row + end)), ox + x0 * cw, cy);
      }
    }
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
    draw();
  }

  // ---- controls
  function updateLabels() {
    scaleOut.textContent = '×' + state.scale.toFixed(2) + ' · ' + cols + '×' + rows;
    fpsOut.textContent = state.fps;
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

  function setSun(on) {
    state.sun = on;
    sunIn.checked = on;
    scene.setSun(on);
    draw();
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
    const p = new URLSearchParams({ scale: state.scale, fps: state.fps, color: state.color ? 1 : 0, sun: state.sun ? 1 : 0, gulls: state.gulls ? 1 : 0, seed: state.seed });
    return location.href.split(/[?#]/)[0] + '?' + p.toString();
  }

  scaleIn.addEventListener('input', () => setScale(parseFloat(scaleIn.value)));
  fpsIn.addEventListener('input', () => setFps(parseFloat(fpsIn.value)));
  colorIn.addEventListener('change', () => setColor(colorIn.checked));
  sunIn.addEventListener('change', () => setSun(sunIn.checked));
  gullsIn.addEventListener('change', () => setGulls(gullsIn.checked));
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
      case 's': case 'S': setSun(!state.sun); break;
      case 'g': case 'G': setGulls(!state.gulls); break;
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
  sunIn.checked = state.sun;
  gullsIn.checked = state.gulls;
  layout();
  newScene(state.seed);
  updateLabels();
  draw();
  requestAnimationFrame(frame);
})();

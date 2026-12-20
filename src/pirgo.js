/*!
 * pirgo — procedurally generated ASCII waves rolling in from the horizon and
 * breaking on the rocks at your feet.
 *
 * One small engine shared by the CLI (Node) and the browser. Nothing loops:
 * swells, foam, spray and clouds come from a seeded random stream and
 * time-varying noise, so the scene never repeats.
 *
 * The model is deliberately simple. Each screen row below the horizon stands
 * for a distance out to sea (perspective). Swells are crest lines that travel
 * toward the viewer; a crest is drawn crisply in whichever row it falls in.
 * Rocks are a silhouette fixed to the bottom of the screen. When a crest
 * reaches the rocks it throws up spray (2D particles) and leaves foam.
 *
 * The two most important lines are always drawn crisply: the horizon (sky vs
 * sea) and the shoreline (sea vs stone).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pirgo = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '0.5.0';
  const TAU = Math.PI * 2;

  const HORIZON = 0.36;   // horizon height as a fraction of the screen (from the top)
  const Z_NEAR = 6;       // distance (m) of the bottom row

  // ---------------------------------------------------------------- math ---

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash3(s, x, y, z) {
    let h = s ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x1b873593);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  function noise1(s, x) {
    const xi = Math.floor(x), f = x - xi, u = f * f * (3 - 2 * f);
    const a = hash3(s, xi, 0, 0), b = hash3(s, xi + 1, 0, 0);
    return a + (b - a) * u;
  }

  function noise3(s, x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    const c000 = hash3(s, xi, yi, zi), c100 = hash3(s, xi + 1, yi, zi);
    const c010 = hash3(s, xi, yi + 1, zi), c110 = hash3(s, xi + 1, yi + 1, zi);
    const c001 = hash3(s, xi, yi, zi + 1), c101 = hash3(s, xi + 1, yi, zi + 1);
    const c011 = hash3(s, xi, yi + 1, zi + 1), c111 = hash3(s, xi + 1, yi + 1, zi + 1);
    const x00 = c000 + (c100 - c000) * u, x10 = c010 + (c110 - c010) * u;
    const x01 = c001 + (c101 - c001) * u, x11 = c011 + (c111 - c011) * u;
    const y0 = x00 + (x10 - x00) * v, y1 = x01 + (x11 - x01) * v;
    return y0 + (y1 - y0) * w;
  }

  // noise3 is a blend between two planes of z. Where x and y stay fixed for a screen cell and
  // only z moves with time, each cell keeps its two planes and they are rehashed only when z
  // crosses a whole number (every few seconds), not every frame. Same arithmetic, same result.
  function noisePlane(s, x, y, zi) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const c0 = hash3(s, xi, yi, zi), c1 = hash3(s, xi + 1, yi, zi);
    const c2 = hash3(s, xi, yi + 1, zi), c3 = hash3(s, xi + 1, yi + 1, zi);
    const x0 = c0 + (c1 - c0) * u, x1 = c2 + (c3 - c2) * u;
    return x0 + (x1 - x0) * v;
  }

  /** A per-cell cache for noise3 whose x and y are fixed for each cell. */
  function noiseCache(n) {
    return { z: new Float64Array(n).fill(NaN), a: new Float64Array(n), b: new Float64Array(n) };
  }

  /** noise3(s, x, y, z) for cell i, where x and y must be the same for that cell every time. */
  function noise3c(c, i, s, x, y, z) {
    const zi = Math.floor(z), zf = z - zi, w = zf * zf * (3 - 2 * zf);
    const k = c.z[i];
    if (k !== zi) {
      if (k === zi - 1) c.a[i] = c.b[i];                 // time moved on by one plane: reuse it
      else c.a[i] = noisePlane(s, x, y, zi);
      c.b[i] = noisePlane(s, x, y, zi + 1);
      c.z[i] = zi;
    }
    const y0 = c.a[i];
    return y0 + (c.b[i] - y0) * w;
  }

  function fbm1(s, x, oct) {
    let a = 0.5, f = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) { sum += a * noise1(s + i * 1013, x * f); norm += a; a *= 0.5; f *= 2; }
    return sum / norm;
  }

  function fbm3(s, x, y, z, oct) {
    let a = 0.5, f = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) { sum += a * noise3(s + i * 1013, x * f, y * f, z * f); norm += a; a *= 0.5; f *= 2; }
    return sum / norm;
  }

  function seedFrom(value) {
    if (value == null || value === '') return (Math.random() * 4294967296) >>> 0;
    if (typeof value === 'number' && isFinite(value)) return value >>> 0;
    const str = String(value);
    if (/^\d+$/.test(str)) return Number(str) >>> 0;
    let h = 0x811c9dc5;                                   // FNV-1a for text seeds
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }

  // ------------------------------------------------------------- palette ---
  // A handful of fixed tones, each with its own glyph: few levels, strong contrast.

  const rgb = (r, g, b) => (r << 16) | (g << 8) | b;
  const tone = (ch, col) => ({ ch: ch.charCodeAt(0), col });

  // Smooth colour gradients. Glyphs stay few (the minimal look); colour varies
  // continuously within each glyph, so neighbouring tones blend instead of jumping.
  function gradient(stops, n) {
    const out = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const p = (i / (n - 1)) * (stops.length - 1), j = Math.min(stops.length - 2, Math.floor(p)), f = p - j;
      const a = stops[j], b = stops[j + 1];
      out[i] = rgb(Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f));
    }
    return out;
  }
  const shade = (ramp, t) => ramp[Math.round(clamp(t, 0, 1) * (ramp.length - 1))];
  function mixRgb(a, b, t) {
    t = clamp(t, 0, 1);
    const ar = a >> 16, ag = (a >> 8) & 255, ab = a & 255;
    return rgb(Math.round(ar + ((b >> 16) - ar) * t), Math.round(ag + (((b >> 8) & 255) - ag) * t), Math.round(ab + ((b & 255) - ab) * t));
  }

  const SKY_RAMP = gradient([                      // dark overcast → lit cloud → highlight
    [44, 47, 55], [58, 62, 71], [74, 78, 88], [92, 96, 106], [112, 116, 125],
    [134, 138, 146], [158, 162, 169], [184, 187, 192], [210, 212, 216], [232, 234, 237],
  ], 48);
  const SEA_RAMP = gradient([                      // trough → crest
    [16, 56, 84], [18, 76, 110], [20, 98, 134], [26, 122, 156], [44, 150, 176], [84, 184, 202], [150, 220, 230],
  ], 40);
  const FAR_RAMP = gradient([[28, 84, 114], [36, 110, 142], [52, 136, 164]], 16);
  const FOAM_RAMP = gradient([[136, 190, 204], [184, 216, 224], [220, 236, 240], [246, 249, 250]], 24);
  const WHITECAP = rgb(236, 244, 246);
  const SUN_COL = rgb(255, 196, 120);                 // warm orange: a low sun behind thin cloud
  const SUN_CORE_COL = rgb(255, 222, 160);            // the brighter centre of the disc
  const GLINT_COL = rgb(250, 206, 140);
  const SUN_HUE = 34;                                 // the hue (degrees) of the three sun colours above
  const SUN_HUE_FROM = 350, SUN_HUE_SPAN = 55;        // a seed's own sun: pinkish red (350°) round to yellow (45°)
  const MLG_SPIN = 30;
  const CALM_A_MIN = 0.15, CALM_A_MAX = 0.4;          // swell sizes with waves off (normally 0.3–1)                                // MLG mode: degrees of hue per second

  /** Rotate a colour's hue by `deg` degrees, keeping its saturation and lightness. */
  function rotateHue(c, deg) {
    const r = (c >> 16) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d === 0) return c;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (((h * 60 + deg) % 360) + 360) % 360;
    // same lightness and chroma, new hue
    const x = d * (1 - Math.abs(((h / 60) % 2) - 1)), m = (max + min) / 2 - d / 2;
    const [r1, g1, b1] = h < 60 ? [d, x, 0] : h < 120 ? [x, d, 0] : h < 180 ? [0, d, x] : h < 240 ? [0, x, d] : h < 300 ? [x, 0, d] : [d, 0, x];
    return rgb(Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255));
  }
  const ROCK_RAMP = gradient([[42, 40, 39], [56, 53, 51], [70, 66, 62], [86, 81, 76]], 24);
  const SHORE_RAMP = gradient([[132, 124, 114], [156, 147, 135], [180, 171, 158]], 16);
  const SPRAY_RAMP = gradient([[150, 168, 178], [190, 204, 212], [222, 230, 234], [248, 250, 251]], 24);

  const SKY = [                                      // overcast: gaps → thick cloud
    tone(' ', 0),
    tone('.', rgb(64, 68, 76)),
    tone('-', rgb(92, 96, 104)),
    tone('=', rgb(128, 132, 140)),
    tone('#', rgb(236, 238, 240)),                  // highlights: the only bright white in the sky
  ];
  const SEA = [                                      // trough → crest
    tone(' ', 0),
    tone('.', rgb(18, 76, 110)),
    tone('-', rgb(20, 104, 140)),
    tone('~', rgb(36, 140, 170)),
    tone('~', rgb(110, 200, 216)),                  // bright crest ('=' is kept for the horizon)
  ];
  // the horizon always stays on one row; its glyph shows the sea rising and falling there
  const HORIZON_LINE = tone('=', rgb(64, 168, 196));  // level
  const HORIZON_HIGH = tone('~', rgb(92, 192, 214));  // an incoming crest standing up
  const HORIZON_LOW = tone('_', rgb(44, 140, 172));   // a lull between swells
  const FAR_SEA = tone('.', rgb(36, 110, 142));       // faint crests far out
  const FAR_CREST = tone('-', rgb(52, 136, 164));     // a crest just emerging from the horizon
  const GULL_UP = tone('v', 0);                       // wings raised (and gliding)
  const GULL_DOWN = tone('^', 0);                     // wings at the bottom of a flap
  const SUN_CORE = tone('@', 0);
  const SUN_RIM = tone('o', 0);
  const FLECK = tone(':', rgb(150, 204, 216));        // first flecks of white on a crest that is starting to break
  const FOAM = [tone('o', rgb(214, 224, 228)), tone('@', rgb(248, 250, 250))];
  const ROCK = [tone('#', rgb(56, 54, 52)), tone('%', rgb(78, 74, 70))];
  const SHORE = tone('#', rgb(168, 158, 144));         // lit top edge of the stone
  const SPRAY = [tone('.', rgb(200, 212, 218)), tone(':', rgb(222, 230, 234)), tone('*', rgb(244, 247, 248)), tone('@', rgb(255, 255, 255))];

  // --------------------------------------------------------------- scene ---

  class Scene {
    /**
     * @param {object} [opts]
     * @param {number|string} [opts.seed]   same seed → same shoreline and weather
     * @param {number} [opts.cols=80]
     * @param {number} [opts.rows=24]
     * @param {number} [opts.warmup=3]      seconds simulated up front so the sea starts busy
     * @param {boolean} [opts.sun=false]    a faint sun in the sky, with shimmer on the water below it
     * @param {number}  [opts.sunHue]       hue of the sun and its reflection, in degrees (0–359);
     *                                      by default the seed picks one from pinkish red to yellow (350°–45°)
     * @param {boolean} [opts.mlg=false]    MLG mode: the sun's hue turns 30° every second
     * @param {boolean} [opts.gulls=false]  a small flock of gulls wheeling over the sea
     * @param {boolean} [opts.sky=true]     the overcast cloud deck; off leaves a clear sky, with
     *                                      a scatter of sun-coloured dots around the sun
     * @param {boolean} [opts.waves=true]   breaking waves; off keeps the sea calm: it still moves,
     *                                      but swells stay low and never whiten, break or throw spray
     * @param {boolean} [opts.rocks=true]   the rocky shore; off leaves open sea down to the bottom of
     *                                      the screen, where swells roll on without crashing
     */
    constructor(opts) {
      opts = opts || {};
      this.seed = seedFrom(opts.seed);
      this.sun = !!opts.sun;
      // where the sun sits: its own random stream, so turning it on changes nothing else
      const sr = mulberry32(this.seed ^ 0x5e11);
      this.sunU = 0.25 + 0.5 * sr();                      // across the screen
      this.sunUp = 0.35 + 0.3 * sr();                     // height above the horizon, as a share of the sky
      this.sunVis = 1;
      this.defaultSunHue = Math.round(SUN_HUE_FROM + SUN_HUE_SPAN * sr()) % 360;   // after the position: those stay put
      this.setSunHue(opts.sunHue);
      this.mlg = !!opts.mlg;
      this.gulls = !!opts.gulls;
      this.sky = opts.sky == null ? true : !!opts.sky;
      this.waves = opts.waves == null ? true : !!opts.waves;
      this.rocks = opts.rocks == null ? true : !!opts.rocks;
      this.surf = this.waves ? 1 : 0;                     // eases to 0 when waves go off: whitecaps, foam, spray
      this._initFlock();
      this.rng = mulberry32(this.seed ^ 0x9e3779b9);
      this.t = 0;
      this.cols = 0;
      this.rows = 0;
      this.swells = [];
      this.particles = [];
      this.nextSwell = 0;
      this._genShore();
      this.resize(opts.cols || 80, opts.rows || 24);
      for (let z = 15; z < this.spawnZ; z += 25 + this.rng() * 35) this._spawnSwell(z);
      const warm = opts.warmup == null ? 3 : opts.warmup;
      for (let i = 0, n = Math.round(warm * 30); i < n; i++) this._tick(1 / 30);
    }

    // ------------------------------------------------------------ shore ---

    _genShore() {
      const r = this.rng;
      this.shore = {
        base: 0.05 + r() * 0.05,          // typical rock height (fraction of screen)
        left: r() * 0.16,                 // extra height at the left edge
        right: r() * 0.16,                // extra height at the right edge
        boulders: [],
      };
      const n = Math.floor(r() * 4);
      for (let i = 0; i < n; i++) {
        // small rocks just off the shore, low on the screen
        this.shore.boulders.push({ u: 0.1 + r() * 0.8, v: 0.7 + r() * 0.12, w: 0.02 + r() * 0.04, h: 0.025 + r() * 0.05 });
      }
    }

    /** Height of the shore rocks at u, as a fraction of screen height (from the bottom). */
    _rockHeight(u) {
      const sh = this.shore, s = this.seed;
      let h = sh.base + 0.09 * (fbm1(s + 1, u * 6, 3) - 0.35);
      h += sh.left * smoothstep(0.3, 0, u) + sh.right * smoothstep(0.7, 1, u);
      h *= 1 - 0.85 * smoothstep(0.62, 0.78, noise1(s + 2, u * 5 + 0.5));   // inlets
      return clamp(h, 0, 0.3);
    }

    // ----------------------------------------------------------- resize ---

    resize(cols, rows) {
      cols = Math.max(8, cols | 0);
      rows = Math.max(4, rows | 0);
      if (cols === this.cols && rows === this.rows) return;
      this.cols = cols;
      this.rows = rows;
      const N = cols * rows, s = this.seed;
      const hRow = this.hRow = Math.max(1, Math.round(HORIZON * rows));

      // distance covered by each sea row (near and far edge), and its centre
      this.zNear = new Float32Array(rows);
      this.zFar = new Float32Array(rows);
      this.zMid = new Float32Array(rows);
      const zAt = (y) => Z_NEAR / Math.max(0.004, (y - hRow) / (rows - hRow));
      // the horizon row holds everything beyond the first sea row; swells are born
      // a little further out, so they show first as a rise in the horizon line
      this.zHorizon = zAt(hRow + 1);
      this.spawnZ = this.zHorizon * 1.6;
      this.hy = new Int32Array(cols);
      this.hcap = new Float32Array(cols);
      for (let y = hRow; y < rows; y++) {
        this.zNear[y] = zAt(y + 1);
        this.zFar[y] = zAt(y);
        this.zMid[y] = zAt(y + 0.5);
      }

      // rock mask, the first rock row in each column, and where a crest meets it
      this.rock = new Uint8Array(N);
      this.rockTop = new Int32Array(cols).fill(rows);
      this.hitZ = new Float32Array(cols);
      for (let x = 0; x < cols; x++) {
        const u = (x + 0.5) / cols;
        const top = Math.round(rows * (1 - this._rockHeight(u)));
        for (let y = Math.max(top, hRow + 2); y < rows; y++) this.rock[y * cols + x] = 1;
        for (const b of this.shore.boulders) {
          const du = (u - b.u) / b.w;
          if (Math.abs(du) >= 1) continue;
          const bh = b.h * Math.sqrt(1 - du * du) * (0.8 + 0.4 * noise1(s + 5, u * 40));
          const y0 = Math.round((b.v - bh) * rows), y1 = Math.round(b.v * rows);
          for (let y = Math.max(y0, hRow + 2); y <= y1 && y < rows; y++) this.rock[y * cols + x] = 1;
        }
        for (let y = hRow + 2; y < rows; y++) {
          if (this.rock[y * cols + x]) { this.rockTop[x] = y; break; }
        }
        if (this.rockTop[x] < rows) this.hitZ[x] = this.zMid[this.rockTop[x] - 1];
      }

      this.wash = new Float32Array(cols);          // foam at the foot of the rocks
      this.washTarget = new Float32Array(cols);
      this.dens = new Uint16Array(N);
      this.skyCh = new Uint8Array(N);
      this.skyCol = new Uint32Array(N);
      this.skyT = NaN;
      // time-varying noise at fixed cell positions (see noise3c)
      this.nGrain = noiseCache(N);                         // sky grain
      this.nRipple = noiseCache(N);                        // background ripple on the sea
      this.nFoam = noiseCache(N);                          // foam texture
      this.nGlint = noiseCache(N);                         // sun glints
      this.nTwinkle = noiseCache(N);                       // dots around the sun in a clear sky
      this.rockTone = new Uint8Array(N);                  // rock glyph/colour never change: cache them
      this.rockCol = new Int32Array(N);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (!this.rock[i]) continue;
        const rn = noise3(this.seed + 7, x * 0.35, y * 0.7, 0);
        const edge = y === 0 || !this.rock[i - cols];
        this.rockTone[i] = edge ? 2 : rn > 0.55 ? 1 : 0;
        this.rockCol[i] = edge ? shade(SHORE_RAMP, rn) : shade(ROCK_RAMP, (rn - 0.2) / 0.6 - (y - this.rockTop[x]) * 0.03);
      }
      this.density = clamp(N / (110 * 34), 0.15, 8);
      this.frame = { cols, rows, chars: new Uint8Array(N), colors: new Uint32Array(N) };
      for (const sw of this.swells) sw.prev = null;
    }

    // ------------------------------------------------------------ swells ---

    _setEnergy() {
      // slow noise in time → lulls alternate with sets of bigger waves
      return clamp((fbm1(this.seed + 80, this.t * 0.03, 3) - 0.3) / 0.4, 0, 1);
    }

    _spawnSwell(z) {
      const r = this.rng, e = this._setEnergy();
      // mostly small and medium swells; big ones are rare, and mostly come in sets
      let A = 0.3 + 0.7 * Math.pow(r(), 3.4 - 1.4 * e);
      if (!this.waves) A = CALM_A_MIN + (CALM_A_MAX - CALM_A_MIN) * (A - 0.3) / 0.7;   // calm: low swells only
      this.swells.push({
        z: z == null ? this.spawnZ : z,
        A,
        L: 1.4 + r() * 1.6,                         // crest thickness (m)
        breakZ: 9 + A * 16 * (0.6 + 0.6 * r()),     // bigger waves break further out
        b: 2 + r() * 6, k: TAU / (40 + r() * 80), p: r() * TAU, tilt: (r() - 0.5) * 0.08,
        prev: null,
      });
      this.nextSwell = (2.5 + r() * 4) * (1.3 - 0.5 * e);
    }

    /**
     * Whitecap strength (0..1) on a big swell's crest at X, where the crest is zc metres out.
     * Far out only the strongest spots show, as short broken flecks; as the wave comes in
     * the threshold drops, so the flecks grow, whiten and join up into a line.
     */
    _whitecap(sw, X, zc) {
      if (sw.A < 0.55) return 0;
      const near = smoothstep(this.spawnZ, 25, zc);          // 0 at the horizon → 1 close in
      const s = this.seed, drift = this.t * 0.08;
      const patch = 0.7 * noise1(s + 70, X * 0.04 + sw.p * 9 + drift) + 0.3 * noise1(s + 71, X * 0.2 + sw.p * 3 - drift);
      const lo = 0.72 - 0.42 * near;                         // far: only peaks; near: almost the whole crest
      return smoothstep(0.55, 0.9, sw.A) * smoothstep(lo, lo + 0.12, patch) * (0.45 + 0.55 * near) * this.surf;
    }

    _crestZ(sw, X) { return sw.z + sw.b * Math.sin(X * sw.k + sw.p) + sw.tilt * X; }

    /** True once the crest, wherever it is furthest out, is beyond the reach of the bottom row. */
    _passed(sw) {
      const xMax = 0.5 * Z_NEAR * 1.6;                     // half-width of the sea at the bottom row
      const furthest = sw.z + sw.b + Math.abs(sw.tilt) * xMax;
      return furthest < Z_NEAR - 4 * sw.L;               // past the drawing reach of its trailing side
    }

    // ------------------------------------------------------------ step ---

    /** Advance the simulation by dt seconds of real time (frame-rate independent). */
    step(dt) {
      if (!(dt > 0)) return;
      dt = Math.min(dt, 2);
      const n = Math.ceil(dt / (1 / 30));
      for (let i = 0; i < n; i++) this._tick(dt / n);
      if (this.mlg) this._hue(this.sunHue + MLG_SPIN * dt);   // the sky catches up at its next redraw, within 0.1 s
    }

    _tick(dt) {
      const cols = this.cols;
      this.t += dt;
      if (this.gulls) this._flyFlock(dt);

      this.nextSwell -= dt;
      if (this.nextSwell <= 0) this._spawnSwell();

      // waves off: the surf dies down over a couple of seconds, and swells already out there settle
      const calm = Math.min(1, dt * 0.8);
      this.surf += ((this.waves ? 1 : 0) - this.surf) * calm;
      if (!this.waves) for (const sw of this.swells) if (sw.A > CALM_A_MAX) sw.A += (CALM_A_MAX - sw.A) * calm;

      // swells roll in, slowing as they near the shore
      for (let i = this.swells.length - 1; i >= 0; i--) {
        const sw = this.swells[i];
        sw.z -= clamp(2.5 + sw.z * 0.05, 2.5, 12) * dt;
        // only retire a swell once every part of its (wavy) crest has rolled past the
        // bottom row, so it slides under the rocks instead of vanishing on contact
        if (this._passed(sw)) { this.swells.splice(i, 1); continue; }

        // a crest crossing a column's rock line throws spray there
        const prev = sw.prev || (sw.prev = new Float32Array(cols).fill(NaN));
        for (let x = 0; x < cols; x++) {
          const hz = this.hitZ[x];
          if (!hz) continue;
          const zc = this._crestZ(sw, ((x + 0.5) / cols - 0.5) * hz * 1.6);
          if (this.rocks && prev[x] > hz && zc <= hz) this._splash(x, sw);   // (no rocks: nothing to crash on)
          prev[x] = zc;
        }
      }

      // spray particles (screen space: u across, v down)
      const ps = this.particles;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.vv += 0.9 * dt;
        p.vu *= 1 - 0.6 * dt;
        p.u += p.vu * dt;
        p.v += p.vv * dt;
        p.life -= dt;
        if (p.life <= 0 || p.v > 1 || p.u < 0 || p.u >= 1 || (p.vv > 0 && p.v > p.floor)) {
          ps[i] = ps[ps.length - 1];
          ps.pop();
        }
      }

      const fade = Math.exp(-1.4 * dt), rise = Math.min(1, dt * 5);
      for (let x = 0; x < cols; x++) {
        this.washTarget[x] *= fade;
        this.wash[x] += (this.washTarget[x] - this.wash[x]) * rise;
      }
    }

    _splash(x, sw) {
      const r = this.rng, { cols, rows } = this;
      const power = sw.A * (sw.z < sw.breakZ ? 1 : 0.6) * this.surf;
      if (power < 0.05) return;                              // a calm sea just laps at the rocks
      this.washTarget[x] = Math.min(1.5, this.washTarget[x] + power);
      const top = this.rockTop[x] / rows;
      // spray grows with the square of the wave's power, so small waves throw little
      const n = Math.floor(power * power * 6 * this.density * (rows / 34) + r());
      const cap = Math.min(1500, 0.25 * cols * rows);       // hard budget, scaled to the screen
      for (let i = 0; i < n && this.particles.length < cap; i++) {
        if (r() < 0.22) {
          // a stray droplet: flung off at a random angle, often well to the side, and lands lower down
          const ang = -Math.PI / 2 + (r() - 0.5) * 2.6;      // within ~75° of straight up
          const sp = (0.25 + r() * 0.45) * (0.5 + power);
          this.particles.push({
            u: (x + r()) / cols, v: top,
            vu: Math.cos(ang) * sp * 0.55 * (rows / cols) * 2.2, vv: Math.sin(ang) * sp,
            life: 1 + r() * 1.6, floor: top + 0.02 + r() * 0.12,
          });
          continue;
        }
        this.particles.push({
          u: (x + r()) / cols,
          v: top,
          vu: (r() - 0.5) * 0.06,
          vv: -(0.15 + r() * 0.55) * (0.5 + power),
          life: 0.8 + r() * 1.4,
          floor: top + 0.01,
        });
      }
    }

    // ------------------------------------------------------------ gulls ---
    // A simple boid flock. Positions: x across the screen (0..1), y down the sky
    // (0 = top of the screen, 1 = the horizon). Distances are measured with the
    // sky's real proportions, so the flock doesn't squash when the window does.

    _initFlock() {
      // each gull keeps its own shade of purple: hue from violet to magenta, never too dark
      const gullPurple = (r) => {
        const h = 265 + r() * 45, sat = 0.45 + r() * 0.35, l = 0.6 + r() * 0.2;
        const c = (1 - Math.abs(2 * l - 1)) * sat, hp = h / 60, xx = c * (1 - Math.abs((hp % 2) - 1)), m = l - c / 2;
        const [r1, g1, b1] = hp < 5 ? [xx, 0, c] : [c, 0, xx];    // hues 240–360: blue→magenta
        return rgb(Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255));
      };
      const r = this.grng = mulberry32(this.seed ^ 0x6011);   // own stream: gulls change nothing else
      const n = 4 + Math.floor(r() * 5);
      const cx = 0.2 + 0.6 * r(), cy = 0.3 + 0.3 * r(), head = r() < 0.5 ? -1 : 1;
      this.flock = [];
      for (let i = 0; i < n; i++) {
        this.flock.push({
          x: cx + (r() - 0.5) * 0.15, y: cy + (r() - 0.5) * 0.25,
          vx: head * (0.04 + r() * 0.02), vy: (r() - 0.5) * 0.005,   // screen widths per second
          flap: 0, phase: r() * TAU, rest: r() * 4,        // seconds of gliding left
          col: gullPurple(r),
          social: 0.35 + r() * 0.65,                        // how strongly it keeps company
          solo: r() < 0.3 ? 4 + r() * 10 : 0,               // seconds left flying on its own
          follow: 0,                                        // how settled it is with its neighbours (0..1)
          heading: r() * TAU,                               // where it heads while on its own
        });
      }
    }

    _flyFlock(dt) {
      // all steering is done in screen-width units: x 0..1, and height y·aspect
      const birds = this.flock, s = this.seed, t = this.t;
      const aspect = Math.max(0.15, (this.hRow * 2) / Math.max(1, this.cols));   // sky height in screen widths
      const R = 0.11, SEP = 0.06, MAXV = 0.075, MINV = 0.03;
      const r = this.grng;
      const top = 0.12 * aspect, bottom = 0.7 * aspect;
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i], by = b.y * aspect;
        let cx = 0, cy = 0, ax = 0, ay = 0, sx = 0, sy = 0, n = 0;
        for (let j = 0; j < birds.length; j++) {
          if (j === i) continue;
          const o = birds[j], dx = o.x - b.x, dy = o.y * aspect - by, d = Math.sqrt(dx * dx + dy * dy);
          if (d > R) continue;
          n++;
          cx += dx; cy += dy;                               // cohesion: toward neighbours
          ax += o.vx; ay += o.vy;                           // alignment: match their heading
          if (d < SEP && d > 1e-6) { sx -= dx / d * (SEP - d); sy -= dy / d * (SEP - d); }   // separation
        }
        let fx = sx * 12, fy = sy * 12;                     // everyone keeps their distance
        // breaking away: now and then a gull leaves and flies its own way for a while
        if (b.solo > 0) {
          b.solo -= dt;
          b.follow = 0;
          fx += (Math.cos(b.heading) * MAXV - b.vx) * 0.5;
          fy += (Math.sin(b.heading) * MAXV * 0.3 - b.vy) * 0.5;
          b.heading += (noise1(s + 160 + i, t * 0.2) - 0.5) * 0.6 * dt;
        } else {
          if (r() < dt / 22) {
            b.solo = 6 + r() * 12;
            b.heading = Math.atan2(b.vy, b.vx) + (r() - 0.5) * 2.4;   // veer off from the flock's course
          }
          // joining is hesitant: a gull only gradually starts following the neighbours it meets
          b.follow = n ? Math.min(1, b.follow + dt * 0.25 * r() * 2) : Math.max(0, b.follow - dt * 0.5);
          if (n) {
            const w = b.social * b.follow;
            fx += ((cx / n) * 0.12 + (ax / n - b.vx) * 0.25) * w;
            fy += ((cy / n) * 0.12 + (ay / n - b.vy) * 0.25) * w;
          }
        }
        // wander: slow noise per bird, so the flock drifts and wheels instead of flying straight
        fx += (noise1(s + 120 + i, t * 0.12) - 0.5) * 0.06;
        fy += (noise1(s + 140 + i, t * 0.12) - 0.5) * 0.03;
        fy -= b.vy * 0.6;                                   // gulls prefer level flight
        // soft walls: turn back before the top of the screen, the horizon and the sides
        if (by < top) fy += (top - by) * 4;
        if (by > bottom) fy -= (by - bottom) * 4;
        if (b.x < 0.06) fx += (0.06 - b.x) * 1.5;
        if (b.x > 0.94) fx -= (b.x - 0.94) * 1.5;
        if (b.solo > 0 && ((b.x < 0.04 && Math.cos(b.heading) < 0) || (b.x > 0.96 && Math.cos(b.heading) > 0))) b.heading = Math.PI - b.heading;
        if (b.solo > 0 && ((by < top && Math.sin(b.heading) < 0) || (by > bottom && Math.sin(b.heading) > 0))) b.heading = -b.heading;
        b.vx += fx * dt;
        b.vy += fy * dt;
        // keep a gull-like speed: never hovering, never darting
        const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        const k = sp > MAXV ? MAXV / sp : sp < MINV ? MINV / Math.max(sp, 1e-6) : 1;
        b.vx *= k; b.vy *= k;
        // wings: mostly gliding, with short bursts of flapping (more when climbing)
        if (b.flap > 0) { b.flap -= dt; b.phase += dt * 9; if (b.flap <= 0) b.rest = 1.5 + this.grng() * 4; }
        else { b.rest -= dt * (b.vy < 0 ? 2 : 1); if (b.rest <= 0) b.flap = 0.6 + this.grng() * 1.2; }
      }
      for (const b of birds) { b.x += b.vx * dt; b.y += (b.vy / aspect) * dt; }
    }

    /** Show the rocky shore (on), or open sea to the bottom of the screen with nothing to crash on (off). */
    setRocks(on) {
      this.rocks = !!on;
      if (this.rocks) return;
      this.particles.length = 0;                          // no rocks, no spray or foam at their foot
      this.wash.fill(0);
      this.washTarget.fill(0);
    }

    /** Breaking waves (on), or a calm sea that still moves but never forms white crests (off). */
    setWaves(on) { this.waves = !!on; }

    /** Show or hide the flock of gulls. */
    setGulls(on) { this.gulls = !!on; }

    /** Show or hide the sun (and its shimmer on the water). */
    setSun(on) {
      this.sun = !!on;
      this.skyT = NaN;                                    // redraw the sky now
    }

    /** Show the clouds (on), or clear the sky, leaving a scatter of sun-coloured dots around the sun (off). */
    setSky(on) {
      this.sky = !!on;
      this.skyT = NaN;                                    // redraw the sky now
    }

    /** MLG mode: while on, the sun's hue turns 30° every second. */
    setMlg(on) { this.mlg = !!on; }

    /**
     * Set the hue (degrees, 0–359) of the sun and its reflection on the water.
     * Leave it out to go back to this seed's own hue (scene.defaultSunHue).
     */
    setSunHue(deg) {
      deg = deg == null || deg === '' ? NaN : Number(deg);
      this._hue(isFinite(deg) ? Math.round(deg) : this.defaultSunHue);
      this.skyT = NaN;                                    // redraw the sky now
    }

    _hue(deg) {
      this.sunHue = ((deg % 360) + 360) % 360;
      const shift = this.sunHue - SUN_HUE;
      this.sunCol = rotateHue(SUN_COL, shift);
      this.sunCoreCol = rotateHue(SUN_CORE_COL, shift);
      this.glintCol = rotateHue(GLINT_COL, shift);
    }

    // ----------------------------------------------------------- render ---

    /**
     * One sky cell with the clouds off: the sun's disc, unclouded, and around it a scatter of
     * dots in the sun's colour, dense next to the disc and thinning out, the way the clouds
     * there catch its light. The dots twinkle slowly.
     */
    _clearSkyCell(i, x, y, sunX, sunY, sunR, put) {
      const dx = x + 0.5 - sunX, dy = (y + 0.5 - sunY) * 2;  // cells are about twice as tall as wide
      const d = Math.sqrt(dx * dx + dy * dy) / sunR;
      if (d < 1) { put(i, d < 0.55 ? SUN_CORE : SUN_RIM, d < 0.55 ? this.sunCoreCol : this.sunCol); return; }
      if (d < 6) {
        const glow = Math.exp(-(d - 1) * (d - 1) / 4);     // the same falloff as the glow on the clouds
        const twinkle = noise3c(this.nTwinkle, i, this.seed + 96, x * 0.9, y * 1.7, this.t * 0.25);
        if (hash3(this.seed + 97, x, y, 0) < 0.7 * glow && twinkle > 0.3) {
          put(i, SKY[1], mixRgb(SKY_RAMP[0], this.sunCol, 0.35 + 0.6 * glow));
          return;
        }
      }
      put(i, SKY[0]);
    }

    /** Rasterise the current state. Returns {cols, rows, chars, colors} (reused between calls). */
    render() {
      const { cols, rows, hRow, rock, rockTop, wash, dens, swells, rocks } = this;
      const active = this._active || (this._active = []);
      const sunCol = this.sunU * cols;
      const { sunCol: SUN_COL, sunCoreCol: SUN_CORE_COL, glintCol: GLINT_COL } = this;   // hued by setSunHue
      if (!this._rot || this._rot[0].length < swells.length) {
        const m = Math.max(64, swells.length * 2);
        this._rot = [new Float64Array(m), new Float64Array(m), new Float64Array(m), new Float64Array(m)];
      }
      const [sn, cs, sd, cd] = this._rot;
      const { chars, colors } = this.frame;
      const s = this.seed, t = this.t;
      const put = (i, tn, col) => { chars[i] = tn.ch; colors[i] = col === undefined ? tn.col : col; };

      // the horizon's shape: high (+1) where an incoming crest stands up, low (-1) in some
      // of the lulls between swells, level (0) otherwise. It never changes row.
      const hy = this.hy, zh = this.zHorizon, zs = this.spawnZ, zmidH = (zh + zs) / 2;
      const bandZ = zh * 1.2, bandW = (zs - zh) * 0.12;
      const hcap = this.hcap;                               // whitecap strength along the horizon
      hcap.fill(0);
      for (let x = 0; x < cols; x++) {
        const X = ((x + 0.5) / cols - 0.5) * zmidH * 1.6;
        let H = 0;
        for (let j = 0; j < swells.length; j++) {
          const sw = swells[j], zc = this._crestZ(sw, X);
          // a narrow band just beyond the horizon, so the crest's wavy shape shows along the line
          const q = (zc - bandZ) / bandW;
          if (q > 3 || q < -3) continue;
          const e = Math.exp(-q * q);
          H = Math.max(H, sw.A * e * (0.45 + 0.9 * noise1(s + 61, X * 0.03 + sw.p * 5)));
          hcap[x] = Math.max(hcap[x], this._whitecap(sw, X, zc) * e);
        }
        hy[x] = H > 0.55 ? 1 : H < 0.15 && noise1(s + 60, X * 0.012 + t * 0.05) < 0.18 ? -1 : 0;
      }
      for (let x = 1; x < cols - 1; x++) {                 // no single-character spikes
        if (hy[x] !== hy[x - 1] && hy[x] !== hy[x + 1]) hy[x] = hy[x - 1];
      }

      for (let x = 0; x < cols; x++) {
        const tn = hy[x] > 0 ? HORIZON_HIGH : hy[x] < 0 ? HORIZON_LOW : HORIZON_LINE;
        let hc = hy[x] > 0 ? mixRgb(tn.col, WHITECAP, hcap[x] * 1.3) : tn.col;
        if (this.sun) {
          const dx = (x + 0.5 - this.sunU * cols) / Math.max(2, cols * 0.03);
          hc = mixRgb(hc, GLINT_COL, 0.45 * Math.exp(-dx * dx) * this.sunVis);
        }
        put(hRow * cols + x, tn, hc);
      }

      // sky: an overcast cloud deck that bunches up toward the horizon. It drifts very
      // slowly, so it is only recomputed ten times a second and copied in between.
      const nSky = hRow * cols;
      if (!(Math.abs(t - this.skyT) < 0.1)) {
        this.skyT = t;
        const sunX = this.sunU * cols, sunY = hRow * (1 - this.sunUp);
        const sunR = Math.max(1.6, cols * 0.022);           // disc radius, in columns
        let visSum = 0, visN = 0;
        for (let y = 0; y < hRow; y++) {
          const up = (hRow - y - 0.5) / hRow;               // 0 at horizon → 1 at top
          const depth = 1 / (up + 0.2);
          for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            if (y === hRow - 1) { put(i, SKY[0]); continue; } // keep a clear row above the horizon
            if (!this.sky) {                                 // clear sky: only the sun, ringed with dots
              if (this.sun) this._clearSkyCell(i, x, y, sunX, sunY, sunR, put);
              else put(i, SKY[0]);
              continue;
            }
            const u = (x + 0.5) / cols;
            const n = fbm3(s + 90, (u - 0.5) * depth * 1.4 - t * 0.02, depth * 1.1, t * 0.02, 3);
            // an S-curve keeps cloud edges defined; a fine grain breaks up flat areas
            const grain = noise3c(this.nGrain, i, s + 95, x * 0.9, y * 1.7, t * 0.08) - 0.5;
            const lit = smoothstep(0.42, 0.72, n) + grain * 0.24;
            const tn = SKY[n < 0.36 ? 0 : n < 0.45 ? 1 : n < 0.56 ? 2 : n < 0.7 ? 3 : 4];
            let col = shade(SKY_RAMP, lit * 0.94);
            if (this.sun) {
              const dx = x + 0.5 - sunX, dy = (y + 0.5 - sunY) * 2;   // cells are about twice as tall as wide
              const d = Math.sqrt(dx * dx + dy * dy) / sunR;
              if (d < 6) {
                const thin = 1 - 0.75 * smoothstep(0.45, 0.8, n);   // thick cloud hides it
                if (d < 1.6) { visSum += thin; visN++; }
                if (d < 1) {
                  put(i, d < 0.55 ? SUN_CORE : SUN_RIM, mixRgb(col, d < 0.55 ? SUN_CORE_COL : SUN_COL, 0.85 * thin));
                  continue;
                }
                col = mixRgb(col, SUN_COL, 0.45 * Math.exp(-(d - 1) * (d - 1) / 4) * thin);
              }
            }
            put(i, tn, col);
          }
        }
        this.sunVis = visN ? visSum / visN : 1;
        this.skyCh.set(chars.subarray(0, nSky));
        this.skyCol.set(colors.subarray(0, nSky));
      } else {
        chars.set(this.skyCh.subarray(0, nSky));
        colors.set(this.skyCol.subarray(0, nSky));
      }

      // gulls: one character each, in the bird's own shade of purple
      if (this.gulls) {
        for (const b of this.flock) {
          const x = Math.floor(b.x * cols), y = Math.floor(b.y * hRow);
          if (x < 0 || x >= cols || y < 0 || y > hRow - 2) continue;
          const down = b.flap > 0 && Math.sin(b.phase) < 0;
          put(y * cols + x, down ? GULL_DOWN : GULL_UP, b.col);
        }
      }

      // sea and rocks
      for (let y = hRow + 1; y < rows; y++) {
        const zn = this.zNear[y], zf = this.zFar[y], zm = this.zMid[y];
        const far = zm > 35;                                // distant sea: dim strokes, so nothing outshines the horizon
        const fade = 1 / (1 + zm / 90);                     // distant crests are fainter
        const xMaxRow = 0.5 * zm * 1.6;
        let na = 0;
        for (let j = 0; j < swells.length; j++) {
          const sw = swells[j], spread = sw.b + Math.abs(sw.tilt) * xMaxRow, reach = 3 * sw.L * 1.3;
          if (sw.z - spread - reach <= zf && sw.z + spread + reach >= zn) {
            // sin(X·k + p) is stepped along the row by rotation instead of calling Math.sin per cell
            const a0 = -xMaxRow * (1 - 1 / cols) * sw.k + sw.p, da = (2 * xMaxRow / cols) * sw.k;
            sn[na] = Math.sin(a0); cs[na] = Math.cos(a0); sd[na] = Math.sin(da); cd[na] = Math.cos(da);
            active[na++] = sw;
          }
        }
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          if (x > 0) for (let j = 0; j < na; j++) {
            const a = sn[j], b = cs[j];
            sn[j] = a * cd[j] + b * sd[j]; cs[j] = b * cd[j] - a * sd[j];
          }
          if (rocks && rock[i]) {
            // the shoreline: the top edge of every rock is drawn bright
            const rt = this.rockTone[i];
            put(i, rt === 2 ? SHORE : ROCK[rt], this.rockCol[i]);
            continue;
          }
          const X = ((x + 0.5) / cols - 0.5) * zm * 1.6;
          let val = 0.3 * noise3c(this.nRipple, i, s + 20, X * 0.12, zm * 0.25, t * 0.6);   // background ripple
          // near the horizon one row spans a lot of sea; a crest only covers part of it
          const cover = Math.min(1, Math.sqrt(16 / (zf - zn)));
          let foam = 0, cap = 0;
          for (let j = 0; j < na; j++) {
            const sw = active[j];
            const zc = sw.z + sw.b * sn[j] + sw.tilt * X;    // = this._crestZ(sw, X)
            // distance from the crest to this row's slice of sea (0 if the crest is inside it)
            const d = zc < zn ? zn - zc : zc > zf ? zc - zf : 0;
            const behind = zm > zc;                           // row lies seaward of the crest
            const q = d / (sw.L * (behind ? 1.3 : 0.7));
            if (q > 3) continue;
            const g = Math.exp(-q * q);
            val = Math.max(val, g * sw.A * (0.6 + 0.4 * fade) * cover + 0.05);
            if (g > 0.35) cap = Math.max(cap, this._whitecap(sw, X, zc) * g);
            // breaking builds up over ~8 m of travel, and starts in patches along the crest
            let brk = smoothstep(sw.breakZ + 2, sw.breakZ - 8, zc);
            if (brk > 0) {
              brk *= 0.55 + 0.9 * noise1(s + 40, X * 0.15 + sw.p * 7);
              const trail = behind ? Math.exp(-(zm - zc) / (sw.L * 1.2)) : 0;
              foam = Math.max(foam, Math.min(1, brk) * this.surf * (g * sw.A + trail * 0.5 * sw.A));
            }
          }
          // foam washing at the foot of the rocks: one row, so the shoreline stays crisp
          const wv = wash[x];
          if (rocks && y === rockTop[x] - 1 && wv > 0.2) {
            put(i, wv > 0.8 ? FOAM[1] : wv > 0.45 ? FOAM[0] : FLECK, shade(FOAM_RAMP, (wv - 0.2) / 1.0));
            continue;
          }
          let white = -1;                                   // how far this cell is into foam
          if (foam > 0.05) white = foam * 0.6 - noise3c(this.nFoam, i, s + 30, X * 0.5, zm * 0.7, t * 0.4) + 0.3;
          if (white > 0.55 && foam > 0.8) { put(i, FOAM[1], shade(FOAM_RAMP, 0.85 + (white - 0.55))); continue; }
          if (white > 0.32) { put(i, FOAM[0], shade(FOAM_RAMP, 0.25 + (white - 0.32) * 2)); continue; }
          if (white > 0.2) { put(i, FLECK, shade(FOAM_RAMP, (white - 0.2) * 2)); continue; }
          let k = val < 0.18 ? 0 : val < 0.32 ? 1 : val < 0.5 ? 2 : val < 0.72 ? 3 : 4;
          // sun shimmer: a path of twinkling glints below the sun, widening toward the viewer
          let glint = 0;
          if (this.sun) {
            const dx = (x + 0.5 - sunCol) / (cols * (0.012 + 0.07 * (y - hRow) / (rows - hRow)));
            if (dx * dx < 6) {
              const tw = noise3c(this.nGlint, i, s + 110, X * 0.8, zm * 1.4, t * 2.4);     // fast flicker
              glint = smoothstep(0.56, 0.82, tw + 0.25 * val) * Math.exp(-dx * dx) * this.sunVis;
              if (glint > 0.15 && k < 2) k = 2;                // a glint shows even on flat water
            }
          }
          if (far) {
            const fc = mixRgb(shade(FAR_RAMP, (val - 0.32) / 0.4), WHITECAP, cap * 1.3);   // same glyph, white if capped
            put(i, k >= 3 ? FAR_CREST : k >= 2 ? FAR_SEA : SEA[0], glint > 0 ? mixRgb(fc, GLINT_COL, glint * 0.8) : fc);
            continue;
          }
          let col = shade(SEA_RAMP, (val - 0.12) / 0.75);
          if (cap > 0) col = mixRgb(col, WHITECAP, cap * 1.3);
          if (white > 0.06) col = mixRgb(col, FOAM_RAMP[0], (white - 0.06) / 0.14);   // crest starting to whiten
          if (glint > 0) col = mixRgb(col, GLINT_COL, glint * 0.8);
          put(i, SEA[Math.max(k, white > 0.06 ? 3 : 0)], col);
        }
      }

      // spray on top of everything
      dens.fill(0);
      for (const p of this.particles) {
        const x = Math.floor(p.u * cols), y = Math.floor(p.v * rows);
        if (x >= 0 && x < cols && y >= 0 && y < rows) dens[y * cols + x]++;
      }
      for (let i = 0; i < dens.length; i++) {
        const d = dens[i];
        if (d > 0 && (i / cols | 0) !== hRow) put(i, SPRAY[d < 2 ? 0 : d < 3 ? 1 : d < 5 ? 2 : 3], shade(SPRAY_RAMP, (d - 1) / 6));
      }
      return this.frame;
    }

    stats() {
      return { t: this.t, swells: this.swells.length, particles: this.particles.length, seed: this.seed };
    }
  }

  // ---------------------------------------------------------- outputs ---

  const SP = 32;
  const CHAR_STR = [];
  for (let i = 0; i < 128; i++) CHAR_STR[i] = String.fromCharCode(i);

  /** Plain text, one string per row. */
  function toLines(frame) {
    const { cols, rows, chars } = frame, out = new Array(rows);
    for (let y = 0; y < rows; y++) {
      let line = '';
      for (let x = 0; x < cols; x++) line += CHAR_STR[chars[y * cols + x]];
      out[y] = line;
    }
    return out;
  }

  function rgbTo256(c) {
    const r = c >> 16, g = (c >> 8) & 255, b = c & 255;
    if (Math.max(r, g, b) - Math.min(r, g, b) < 12) {       // greys: use the finer grey ramp
      const v = (r + g + b) / 3;
      if (v < 8) return 16;
      if (v > 238) return 231;
      return 232 + Math.round((v - 8) / 10);
    }
    const q = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.floor((v - 35) / 40)));
    return 16 + 36 * q(r) + 6 * q(g) + q(b);
  }

  /** ANSI-coloured rows. mode: 'truecolor' (24-bit) or '256'. */
  function toAnsiLines(frame, mode) {
    const { cols, rows, chars, colors } = frame, out = new Array(rows);
    const use256 = mode === '256';
    for (let y = 0; y < rows; y++) {
      let line = '', last = -1;
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x, ch = chars[i];
        if (ch !== SP) {
          const c = use256 ? rgbTo256(colors[i]) : colors[i];
          if (c !== last) {
            line += use256 ? '\x1b[38;5;' + c + 'm' : '\x1b[38;2;' + (c >> 16) + ';' + ((c >> 8) & 255) + ';' + (c & 255) + 'm';
            last = c;
          }
        }
        line += CHAR_STR[ch];
      }
      out[y] = line + '\x1b[0m';
    }
    return out;
  }

  // ------------------------------------------------- light backgrounds ---
  // The palette is built for a dark background: the brighter a colour, the more it stands out
  // (whitecaps, foam, spray, cloud highlights). On a light background that order has to turn
  // round, or the most important marks vanish. lightInk() keeps each colour's hue but flips its
  // perceptual lightness (OKLab L) so its contrast against a light page matches its contrast
  // against the dark one: white foam becomes dark ink, dim overcast becomes a faint grey.
  // Strongly coloured tones (the sun, its glints, the gulls, the sea) are pulled toward mid
  // lightness, where there is room for their colour, so they keep reading as orange, blue...

  const srgbToLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const linToSrgb = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  function toOklab(c) {
    const r = srgbToLin((c >> 16) / 255), g = srgbToLin(((c >> 8) & 255) / 255), b = srgbToLin((c & 255) / 255);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  function oklabToLinRgb(L, a, b) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  }
  /** OKLab → packed sRGB, reducing chroma (keeping hue and lightness) until it fits the gamut. */
  function fromOklab(L, a, b) {
    let lo = 0, hi = 1, rgbLin = oklabToLinRgb(L, a, b);
    const inGamut = (v) => v[0] >= -1e-4 && v[0] <= 1.0001 && v[1] >= -1e-4 && v[1] <= 1.0001 && v[2] >= -1e-4 && v[2] <= 1.0001;
    if (!inGamut(rgbLin)) {
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2, v = oklabToLinRgb(L, a * mid, b * mid);
        if (inGamut(v)) lo = mid; else hi = mid;
      }
      rgbLin = oklabToLinRgb(L, a * lo, b * lo);
    }
    const ch = (v) => Math.round(clamp(linToSrgb(clamp(v, 0, 1)), 0, 1) * 255);
    return rgb(ch(rgbLin[0]), ch(rgbLin[1]), ch(rgbLin[2]));
  }

  const ROCK_CHROMA = 0.085;              // OKLab chroma the stone is given on a light page
  const ROCK_HUE = 65 * Math.PI / 180;    // ...in one hue, an ochre brown
  const DARK_BG_L = 0.16;                 // OKLab lightness of the dark page the palette was made for
  const lightInkCache = new Map();
  /**
   * The colour to draw `c` in on a light background (OKLab lightness `bgL`, default 0.90) so it
   * stands out as much as it does on the dark one. Results are cached.
   */
  function lightInk(c, bgL) {
    bgL = bgL === undefined ? 0.90 : bgL;
    const key = c * 128 + Math.round(bgL * 100);
    let out = lightInkCache.get(key);
    if (out !== undefined) return out;
    const [L, a, b] = toOklab(c);
    const C = Math.hypot(a, b);
    let L2 = bgL - (L - DARK_BG_L) * 0.92;                 // same contrast, other direction
    const w = smoothstep(0.03, 0.13, C);                    // how strongly coloured it is
    L2 += (Math.max(L2, 0.64) - L2) * w;                    // colourful tones: lift to where colour has room
    L2 = clamp(L2, 0.2, bgL - 0.06);                        // darkest: a soft ink, not pure black
    let boost = 1 + 0.35 * w;                               // and keep their colour vivid
    // the stone: warm greys (hue 35°–100°, nearly no colour) become a strong earthy brown
    const hue = Math.atan2(b, a) * 180 / Math.PI;
    if (C > 0.002 && C < 0.04 && hue > 35 && hue < 100) {
      out = fromOklab(L2, ROCK_CHROMA * Math.cos(ROCK_HUE), ROCK_CHROMA * Math.sin(ROCK_HUE));
    } else {
      out = fromOklab(L2, a * boost, b * boost);
    }
    if (lightInkCache.size > 20000) lightInkCache.clear();
    lightInkCache.set(key, out);
    return out;
  }

  /** A frame recoloured for a light background (in place, or into `out` if given). */
  function toLightInk(frame, out, bgL) {
    const src = frame.colors, dst = out || src;
    for (let i = 0; i < src.length; i++) dst[i] = lightInk(src[i], bgL);
    return dst;
  }

  const HTML_ESC = { 38: '&amp;', 60: '&lt;', 62: '&gt;' };

  /** HTML for a <pre>. With color=false returns escaped plain text. */
  /** True if two packed colours are close enough to share one run of text (saves DOM / draw calls). */
  function similarColor(a, b) {
    return Math.abs((a >> 16) - (b >> 16)) <= 10 && Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) <= 10 &&
      Math.abs((a & 255) - (b & 255)) <= 10;
  }

  function toHTML(frame, color) {
    const { cols, rows, chars, colors } = frame;
    let html = '';
    for (let y = 0; y < rows; y++) {
      let last = -1, open = false;
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x, ch = chars[i];
        if (color && ch !== SP && (last < 0 || !similarColor(colors[i], last))) {
          if (open) html += '</span>';
          html += '<span style="color:#' + (0x1000000 + colors[i]).toString(16).slice(1) + '">';
          open = true;
          last = colors[i];
        }
        html += HTML_ESC[ch] || CHAR_STR[ch];
      }
      if (open) html += '</span>';
      if (y < rows - 1) html += '\n';
    }
    return html;
  }

  return {
    VERSION,
    Scene,
    createScene: (opts) => new Scene(opts),
    similarColor,
    toLines,
    toAnsiLines,
    toHTML,
    rgbTo256,
    seedFrom,
    lightInk,
    toLightInk,
  };
});

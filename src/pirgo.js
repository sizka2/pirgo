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

  // The sea needs exp(-q²), the profile of a wave, for every swell in every cell. Reading it from a
  // table, blended between entries, is faster than Math.exp and within 0.00001 of it.
  const BELL_STEPS = 256, BELL_MAX = 3;
  const BELL = Float64Array.from({ length: BELL_MAX * BELL_STEPS + 2 }, (_, i) => Math.exp(-((i / BELL_STEPS) ** 2)));

  /** exp(-q²) for q from 0 to BELL_MAX. */
  function bell(q) {
    const f = q * BELL_STEPS, i = f | 0, a = BELL[i];
    return a + (BELL[i + 1] - a) * (f - i);
  }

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

  /** The two planes either side of z, and how far to blend between them: the same for every cell at one moment. */
  function zSlice(z) {
    const i = Math.floor(z), f = z - i;
    return { i, w: f * f * (3 - 2 * f) };
  }

  /** noise3(s, x, y, z) for cell i, where x and y must be the same for that cell every time, and slice = zSlice(z). */
  function noise3c(c, i, s, x, y, slice) {
    const zi = slice.i, k = c.z[i];
    if (k !== zi) {
      if (k === zi - 1) c.a[i] = c.b[i];                 // time moved on by one plane: reuse it
      else c.a[i] = noisePlane(s, x, y, zi);
      c.b[i] = noisePlane(s, x, y, zi + 1);
      c.z[i] = zi;
    }
    const y0 = c.a[i];
    return y0 + (c.b[i] - y0) * slice.w;
  }

  function fbm1(s, x, oct) {
    let a = 0.5, f = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) { sum += a * noise1(s + i * 1013, x * f); norm += a; a *= 0.5; f *= 2; }
    return sum / norm;
  }

  /**
   * Fractal noise (octaves of noise3) along a row, where y and z are fixed and only x changes. The
   * noise is hashed once per whole step of x, then only blended for each cell in between: far
   * fewer hashes than 8 per octave per cell.
   */
  class FbmRow {
    constructor(oct) {
      this.oct = oct;
      this.lattice = Array.from({ length: oct }, () => new Float64Array(64));
      this.first = new Int32Array(oct);
    }

    /** Prepare a row that runs from x0 to x1. */
    start(s, y, z, x0, x1) {
      for (let o = 0, f = 1; o < this.oct; o++, f *= 2) {
        const so = s + o * 1013, yi = Math.floor(y * f), zi = Math.floor(z * f), yf = y * f - yi, zf = z * f - zi;
        const v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
        const first = this.first[o] = Math.floor(x0 * f), n = Math.floor(x1 * f) - first + 2;
        if (this.lattice[o].length < n) this.lattice[o] = new Float64Array(n * 2);
        for (let k = 0, lat = this.lattice[o]; k < n; k++) {
          const xi = first + k;
          const a = hash3(so, xi, yi, zi), b = hash3(so, xi, yi + 1, zi), c = hash3(so, xi, yi, zi + 1), d = hash3(so, xi, yi + 1, zi + 1);
          const near = a + (b - a) * v, next = c + (d - c) * v;
          lat[k] = near + (next - near) * w;
        }
      }
    }

    at(x) {
      let a = 0.5, f = 1, sum = 0, norm = 0;
      for (let o = 0; o < this.oct; o++) {
        const xi = Math.floor(x * f), xf = x * f - xi, lat = this.lattice[o], k = xi - this.first[o];
        sum += a * (lat[k] + (lat[k + 1] - lat[k]) * xf * xf * (3 - 2 * xf));
        norm += a; a *= 0.5; f *= 2;
      }
      return sum / norm;
    }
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

  // ------------------------------------------------------- the real sun ---
  // Where the sun is for a date and local clock time, from the standard approximations (good to a
  // few minutes). Only the clock is known, not the place: the longitude is taken to be the middle of
  // the time zone, and the latitude, unless given, a typical one for the hemisphere.

  const SUN_EDGE = -0.833;                             // altitude (degrees) at sunrise and sunset, by convention

  const MOON_GAP = 1 / 3;                              // hours of empty sky between sunset and moonrise, and moonset and sunrise

  /** Minutes the clock is behind UTC in January and July: the two differ where there is summer time. */
  function zoneOffsets(date) {
    const y = date.getFullYear();
    return [new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset()];
  }

  /** A typical latitude: 40° N, or 35° S where summer time falls in January. */
  function guessLatitude(date) {
    const [jan, jul] = zoneOffsets(date);
    return jan < jul ? -35 : 40;
  }

  /**
   * The sun on `date` (local time) at `latitude` degrees north. Returns { altitude and noonAltitude (degrees), progress
   * (0 at sunrise → 1 at sunset), sunrise, sunset (hours on the local clock), up, latitude, moon }.
   * moon is how far the moon is through its own crossing, which fills the night (0 → 1), or -1 when it's
   * down: by day, and for a short gap at either end of the night. (It's a stand-in, not the real moon.)
   * When it stays up all day, sunrise and sunset are 24 hours apart; when it never rises, they're equal.
   */
  function sunAt(date, latitude) {
    const given = latitude != null && latitude !== '' && isFinite(Number(latitude));
    const lat = given ? clamp(Number(latitude), -89, 89) : guessLatitude(date), RAD = Math.PI / 180;
    const day = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 864e5);
    const decl = 23.44 * RAD * Math.sin(TAU * (284 + day) / 365);
    const B = TAU * (day - 81) / 364;
    const eqTime = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);   // sundial minus clock, minutes
    const summer = Math.max(...zoneOffsets(date)) - date.getTimezoneOffset();          // summer time, minutes
    const noon = 12 + (summer - eqTime) / 60;
    const ss = Math.sin(lat * RAD) * Math.sin(decl), cc = Math.cos(lat * RAD) * Math.cos(decl);
    const half = Math.acos(clamp((Math.sin(SUN_EDGE * RAD) - ss) / cc, -1, 1)) / RAD / 15;   // half the day, hours
    const now = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
    const altitude = Math.asin(clamp(ss + cc * Math.cos((now - noon) * 15 * RAD), -1, 1)) / RAD;
    const sunrise = noon - half, sunset = noon + half;
    const since = (h) => (((now - h) % 24) + 24) % 24;    // hours since h o'clock
    const up = altitude > SUN_EDGE, night = 24 - 2 * half, gap = Math.min(MOON_GAP, night * 0.15);
    const m = up || night <= 0 ? -1 : (since(sunset) - gap) / (night - 2 * gap);
    return {
      altitude, noonAltitude: 90 - Math.abs(lat - decl / RAD), progress: half > 0 ? since(sunrise) / (2 * half) : 0.5, sunrise, sunset, up, latitude: lat,
      moon: m >= 0 && m <= 1 ? m : -1,
    };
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

  const SKY_RAMP = gradient([                      // dark overcast → lit cloud → light grey highlight
    [44, 47, 55], [56, 60, 69], [69, 73, 82], [83, 87, 96], [97, 101, 110],
    [111, 115, 123], [125, 129, 137], [139, 143, 150], [152, 156, 162], [164, 167, 173],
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
  const MOON_COL = rgb(196, 206, 224);                // the moon: pale, cool silver
  const MOON_CORE_COL = rgb(228, 233, 242);
  const MOON_GLINT_COL = rgb(188, 204, 226);
  const MOON_TINT = 0.18;                             // how much of the sun's colour the moon takes on
  const SUN_HUE = 34;                                 // the hue (degrees) of the three sun colours above
  const SUN_HUE_FROM = 10, SUN_HUE_SPAN = 40;         // a seed's own sun: orange-red (10°) to yellow (50°)
  const SUN_LOW_HUE = 20;                             // a moving sun reddens as it sinks: degrees of hue lost at the horizon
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

  /** The sun's three colours at a hue: its disc, the disc's centre and the glints on the water. */
  function sunColours(hue) {
    const shift = hue - SUN_HUE;
    return { col: rotateHue(SUN_COL, shift), core: rotateHue(SUN_CORE_COL, shift), glint: rotateHue(GLINT_COL, shift) };
  }

  const ROCK_RAMP = gradient([[42, 40, 39], [56, 53, 51], [70, 66, 62], [86, 81, 76]], 24);
  const SHORE_RAMP = gradient([[132, 124, 114], [156, 147, 135], [180, 171, 158]], 16);
  const SPRAY_RAMP = gradient([[150, 168, 178], [190, 204, 212], [222, 230, 234], [248, 250, 251]], 24);

  const HAZE = rgb(7, 11, 18);                        // what the clouds fade into toward the horizon: the page's dark
  const HAZE_LEAST = 0.1;                             // how much of a cloud's colour is left just above the horizon
  const HAZE_TOP = 0.7;                               // the share of the sky, from the horizon up, that fades

  const SKY = [                                      // overcast: gaps → thick cloud
    tone(' ', 0),
    tone('.', rgb(64, 68, 76)),
    tone('-', rgb(92, 96, 104)),
    tone('=', rgb(128, 132, 140)),
    tone('#', rgb(164, 167, 173)),                  // highlights: a light grey, never white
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
  const RAIN = tone('|', 0);                           // a falling drop, shaded by how near it is
  const RAIN_LEFT = tone('/', 0), RAIN_RIGHT = tone('\\', 0);   // the same, slanting in a strong wind
  const RAIN_SLANT = 1.1;                              // columns a drop is blown sideways per row in a full wind
  const SPRAY_DRIFT = 0.07;                            // screen widths per second that a full wind blows the spray
  const CLOUD_DRIFT = 0.02;                            // how fast the clouds drift in a middling wind
  const STRETCHES = 4;                                 // a wave crashes on each of these stretches of shore in turn
  const RAIN_FAR = [tone('.', 0), tone(',', 0)];       // tiny drops in the background
  const RAIN_DRIP = tone('.', rgb(196, 214, 228));     // a droplet thrown up where one lands
  const RAIN_RAMP = gradient([[70, 90, 112], [104, 128, 152], [150, 174, 196]], 16);
  const RAIN_RATE = 110;                               // drops per second on a 110×34 screen
  const RAIN_FAR_RATE = 90;                            // background drops per second, likewise
  // how much a drop tints the cloud it falls through: strongly where it's thin, barely where it's thick
  const RAIN_IN_CLOUD = new Float32Array(128).fill(0.3);   // (the default is for the sun and the gulls)
  [['.', 0.9], ['-', 0.65], ['=', 0.4], ['#', 0.18]].forEach(([ch, k]) => { RAIN_IN_CLOUD[ch.charCodeAt(0)] = k; });
  const RAIN_SUN_DIM = 0.25;                           // how much rain dims the sun's disc...
  const RAIN_GLOW_DIM = 0.5;                           // ...and its light on the sky and the water
  const RAIN_SPLASH = 0.35;                            // the chance that a drop splashes where it lands
  const RAIN_START = 0.3, RAIN_STOP = 0.25;            // automatic rain starts above one cloud density, and ends below the other
  const RAIN_LOW = 0.01;                               // the intensity it fades in from and out to
  const GULL_SPEED = 0.075;                            // a gull's top speed, in screen widths per second
  const RAIN_FROM = 0.68;                              // drops land from here (share of the screen height) down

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
     *                                      by default the seed picks one from orange-red to yellow (10°–50°).
     *                                      A sun that moves with the time loses up to 20° near the horizon
     * @param {number}  [opts.sunSize=1]    size of the sun or moon and its ring of dots, 0.5–3 times the normal size
     * @param {boolean} [opts.realSun=false] while the sun is on, move it across the sky with the device's clock,
     *                                      from the date's sunrise to its sunset; at night a moon crosses instead
     * @param {number}  [opts.timeOfDay]    the same, but held at this time of day (hours, 0–24) instead of the
     *                                      clock's; it takes the place of realSun
     * @param {number}  [opts.latitude]     degrees north, for those times; by default a typical one (see sunAt)
     * @param {function} [opts.clock]       returns the Date to use, by default the current one
     * @param {boolean} [opts.mlg=false]    MLG mode: the sun's hue turns 30° every second
     * @param {boolean} [opts.gulls=false]  a small flock of gulls wheeling over the sea
     * @param {boolean} [opts.sky=true]     the overcast cloud deck; off leaves a clear sky,
     *                                      just the sun and its ring of dots
     * @param {number}  [opts.clouds=0.5]   how much of the sky the clouds cover, from 0 (almost none) to 1
     * @param {boolean} [opts.waves=true]   breaking waves; off keeps the sea calm: it still moves,
     *                                      but swells stay low and never whiten, break or throw spray
     * @param {boolean} [opts.rocks=true]   the rocky shore; off leaves open sea down to the bottom of
     *                                      the screen, where swells roll on without crashing
     * @param {boolean} [opts.rain=false]   rain falling from the top of the screen into the foreground,
     *                                      where some of the drops throw up a tiny splash
     * @param {number}  [opts.rainAmount=1] how hard it rains, from 0.01 to 1 (full rain)
     * @param {boolean} [opts.auto=false]   change the clouds, rain, waves and gulls at random over time (see setAuto)
     */
    constructor(opts) {
      opts = opts || {};
      this.seed = seedFrom(opts.seed);
      this.auto = false;
      this.weather = { rng: mulberry32(this.seed ^ 0x3ea7), rainFade: 0 };   // own stream: see setAuto
      this.sun = !!opts.sun;
      // where the sun sits: its own random stream, so turning it on changes nothing else
      const sr = mulberry32(this.seed ^ 0x5e11);
      this.sunU = 0.25 + 0.5 * sr();                      // across the screen
      this.sunUp = 0.35 + 0.3 * sr();                     // height above the horizon, as a share of the sky
      this.sunVis = 1;
      this.defaultSunHue = Math.round(SUN_HUE_FROM + SUN_HUE_SPAN * sr());   // after the position: those stay put
      this.setSunHue(opts.sunHue);
      this.setSunSize(opts.sunSize);
      this.latitude = opts.latitude;
      this.clock = opts.clock || (() => new Date());
      this.setRealSun(opts.realSun);
      if (opts.timeOfDay != null) this.setTimeOfDay(opts.timeOfDay);
      this.mlg = !!opts.mlg;
      this.gulls = !!opts.gulls;
      this.flockLeaving = false;                          // the gulls are on their way off the screen
      this.sky = opts.sky == null ? true : !!opts.sky;
      this.setClouds(opts.clouds);
      this.waves = opts.waves == null ? true : !!opts.waves;
      this.rocks = opts.rocks == null ? true : !!opts.rocks;
      this.surf = this.waves ? 1 : 0;                     // eases to 0 when waves go off: whitecaps, foam, spray
      this.rain = !!opts.rain;
      this.setRainAmount(opts.rainAmount);
      this.gloom = this.rain ? 1 : 0;                     // eases to 1 in rain: dims the sun and its reflection
      this.rrng = mulberry32(this.seed ^ 0x7a19);         // own stream: rain changes nothing else
      this.drops = [];                                    // falling
      this.farDrops = [];                                 // falling in the background
      this.farDue = 0;
      this.drips = [];                                    // splash droplets
      this.rainDue = 0;                                   // drops owed, carried over between ticks
      this._initFlock();
      this.rng = mulberry32(this.seed ^ 0x9e3779b9);
      this.t = 0;
      this.windDir = hash3(this.seed + 180, 0, 0, 0) < 0.5 ? -1 : 1;
      this.windBase = this._windFor();
      this.wind = this.windDir * this.windBase;           // signed: + blows to the right; 1 is a full wind
      this.cloudShift = 0;                                // how far the wind has moved the clouds
      this.slant = 0;                                     // of the rain: columns to the right per row down
      this.onSound = null;                                // called with each thing that makes a sound (see _emit)
      this.srng = mulberry32(this.seed ^ 0x50d5);         // own stream: when the gulls call
      this.nextCall = 2 + 6 * this.srng();
      this.swellId = 0;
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
      if (opts.auto) this.setAuto(true);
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
      this.hitForce = new Float32Array(cols);             // how hard waves crash on it: less on smaller rocks
      this.hitGroup = new Uint8Array(cols);               // its stretch of shore, or after those, which small rock
      for (let x = 0; x < cols; x++) {
        const u = (x + 0.5) / cols;
        const height = this._rockHeight(u), top = Math.round(rows * (1 - height));
        let highest = Math.max(top, hRow + 2);
        this.hitForce[x] = 0.6 + 0.4 * smoothstep(0.02, 0.1, height);
        this.hitGroup[x] = Math.floor(x / cols * STRETCHES);
        for (let y = Math.max(top, hRow + 2); y < rows; y++) this.rock[y * cols + x] = 1;
        this.shore.boulders.forEach((b, j) => {
          const du = (u - b.u) / b.w;
          if (Math.abs(du) >= 1) return;
          const bh = b.h * Math.sqrt(1 - du * du) * (0.8 + 0.4 * noise1(s + 5, u * 40));
          const y0 = Math.round((b.v - bh) * rows), y1 = Math.round(b.v * rows);
          for (let y = Math.max(y0, hRow + 2); y <= y1 && y < rows; y++) this.rock[y * cols + x] = 1;
          if (Math.max(y0, hRow + 2) >= highest) return;    // a wave meets something else first here
          highest = Math.max(y0, hRow + 2);
          this.hitForce[x] = 0.25 + 0.35 * clamp(((b.w - 0.02) / 0.04 + (b.h - 0.025) / 0.05) / 2, 0, 1);   // by its width and height
          this.hitGroup[x] = STRETCHES + j;
        });
        for (let y = hRow + 2; y < rows; y++) {
          if (this.rock[y * cols + x]) { this.rockTop[x] = y; break; }
        }
        if (this.rockTop[x] < rows) this.hitZ[x] = this.zMid[this.rockTop[x] - 1];
      }
      this.hitMax = this.hitZ.reduce((a, b) => Math.max(a, b), 0);
      this.hitMin = this.hitZ.reduce((a, b) => (b ? Math.min(a, b) : a), Infinity);

      this.wash = new Float32Array(cols);          // foam at the foot of the rocks
      this.washTarget = new Float32Array(cols);
      this.dens = new Uint16Array(N);
      this.skyCh = new Uint8Array(hRow * cols);
      this.skyCol = new Uint32Array(hRow * cols);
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
        id: this.swellId++, broke: false,
        shore: Array.from({ length: STRETCHES + this.shore.boulders.length }, () => null),   // how it has crashed on each hitGroup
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
      this._changeWeather(dt);
      const n = Math.ceil(dt / (1 / 30));
      for (let i = 0; i < n; i++) this._tick(dt / n);
      if (this.mlg) this._hue(this.sunHue + MLG_SPIN * dt);   // the sky catches up at its next redraw, within 0.1 s
    }

    _tick(dt) {
      const cols = this.cols;
      this.t += dt;
      this._blow(dt);
      if (this.gulls || this.flockLeaving) {
        this._flyFlock(dt);
        this._callOut(dt);
      }
      this._fallRain(dt);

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

        // a crest crossing a column's rock line throws spray there. Only swells close to the rocks can
        // (a tick moves them less than half a metre), and a crest's shape never changes, just its distance
        if (!this.rocks && !sw.broke && sw.z < sw.breakZ) {
          // nothing to crash on: the sound of it breaking out at sea
          sw.broke = true;
          if (sw.A * this.surf > 0.05) this._emit('break', sw.A * this.surf, 0.2 + 0.6 * (sw.p / TAU), sw.id);
        }
        const spread = sw.b + Math.abs(sw.tilt) * 0.8 * this.hitMax;
        if (!this.rocks || sw.z - spread > this.hitMax + 1 || sw.z + spread < this.hitMin - 1) { sw.prev = null; continue; }
        if (!sw.prev) {
          sw.prev = new Float32Array(cols).fill(NaN);
          sw.shape = Float64Array.from(this.hitZ, (hz, x) => sw.b * Math.sin(((x + 0.5) / cols - 0.5) * hz * 1.6 * sw.k + sw.p) + sw.tilt * ((x + 0.5) / cols - 0.5) * hz * 1.6);
        }
        const { prev, shape } = sw, hitZ = this.hitZ;
        for (let x = 0; x < cols; x++) {
          const hz = hitZ[x], zc = sw.z + shape[x];
          if (hz && prev[x] > hz && zc <= hz) this._splash(x, sw);
          prev[x] = zc;
        }
        for (const c of sw.shore) {                         // its spray, once enough has gone up to tell how much
          if (!c || c.wait <= 0 || (c.wait -= dt) > 0) continue;
          const size = c.thrown / (c.columns * 6 * this.density * (this.rows / 34));
          if (size > 0.02) this._emit('spray', size, c.u, sw.id, c.small);
        }
      }

      // spray particles (screen space: u across, v down)
      const ps = this.particles;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.vv += 0.9 * dt;
        p.vu *= 1 - 0.6 * dt;
        p.u += (p.vu + this.wind * SPRAY_DRIFT) * dt;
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
      const power = sw.A * (sw.z < sw.breakZ ? 1 : 0.6) * this.surf * this.hitForce[x];
      if (power < 0.05) return;                              // a calm sea just laps at the rocks
      this.washTarget[x] = Math.min(1.5, this.washTarget[x] + power);
      const top = this.rockTop[x] / rows;
      // spray grows with the square of the wave's power, so small waves throw little
      const n = Math.floor(power * power * 6 * this.density * (rows / 34) + r());
      const cap = Math.min(1500, 0.25 * cols * rows);       // hard budget, scaled to the screen
      const k = this.hitGroup[x], small = k >= STRETCHES;
      if (!sw.shore[k]) {
        sw.shore[k] = { u: (x + 0.5) / cols, wait: 0.3, columns: 0, thrown: 0, small };
        this._emit('crash', power, (x + 0.5) / cols, sw.id, small);
      }
      sw.shore[k].columns++;
      sw.shore[k].thrown += Math.min(n, Math.max(0, cap - this.particles.length));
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

    // ------------------------------------------------------------- wind ---
    // A light breeze under a clear sky, stronger the more cloud there is, with slow gusts. It carries
    // the clouds and the spray and slants the rain.

    /** The wind's steady strength in this weather, 0 to 1. */
    _windFor() { return 0.18 + 0.5 * (this.sky ? this.clouds : 0); }

    _blow(dt) {
      const s = this.seed, t = this.t;
      this.windBase += (this._windFor() - this.windBase) * Math.min(1, dt * 0.4);
      const gust = 0.7 * noise1(s + 181, t * 0.09) + 0.3 * noise1(s + 182, t * 0.37);
      this.wind = this.windDir * Math.min(1, this.windBase * (0.4 + 1.2 * gust));
      this.cloudShift += CLOUD_DRIFT * (this.windDir * 0.4 + 1.4 * this.wind) * dt;
      // heavy rain comes with a bit more wind. (Only the rain shows it: rain changes nothing else in the scene)
      this.slant = RAIN_SLANT * this.wind * (1 + 0.5 * (this.rain ? this.rainAmount : 0));
    }

    // ------------------------------------------------------------ sound ---
    // The engine makes no sound itself: it tells onSound what happens, and soundLevels says how loud
    // the steady sounds are.

    /**
     * Report a sound: type 'crash' (a wave on a stretch of the shore), 'spray' (thrown up by it), 'break' (a wave
     * breaking at sea, with the rocks off) or 'gull'; size 0–1; u, where it is across the screen (0–1); which swell; and small,
     * true on one of the small rocks off the shore.
     */
    _emit(type, size, u, swell, small) { if (this.onSound) this.onSound({ type, size: Math.min(1, size), u, swell, small: !!small }); }

    /** How strong the steady sounds are now, each 0 to 1: the rain, the wind and the sea. */
    soundLevels() {
      const rain = this.rain ? this.rainAmount : 0, n = this.swells.length;
      const mean = n ? this.swells.reduce((sum, sw) => sum + sw.A, 0) / n : 0;
      return {
        rain,
        wind: Math.min(1, Math.abs(this.wind) * (1 + 0.5 * rain)),
        sea: Math.min(1, (0.35 + 0.35 * this.surf) * (0.7 + mean)),
      };
    }

    /** Now and then one of the gulls in view calls. */
    _callOut(dt) {
      this.nextCall -= dt;
      if (this.nextCall > 0) return;
      const r = this.srng, seen = this.flock.filter((b) => b.x >= 0 && b.x < 1);
      this.nextCall = 3 + 12 * r();
      if (seen.length) this._emit('gull', 0.4 + 0.6 * r(), seen[Math.floor(r() * seen.length)].x);
    }

    // ------------------------------------------------------------- rain ---
    // Screen space, like the spray. Each drop has its own landing height in the foreground;
    // the lower it lands, the nearer it is, so the faster it falls and the brighter it's drawn.
    // Many tiny drops fall slowly in the background too, and vanish into the sea further out.

    _fallRain(dt) {
      const r = this.rrng, { drops, drips } = this;
      // automatic rain dims the sun gradually as it builds up
      const gloom = !this.rain ? 0 : this.auto || this.weather.rainFade ? Math.min(1, this.rainAmount * 2) : 1;
      this.gloom += (gloom - this.gloom) * Math.min(1, dt * 1.5);
      if (Math.abs(gloom - this.gloom) < 0.001) this.gloom = gloom;
      // the wind blows the drops sideways, so they start from far enough upwind to reach the whole screen
      const blown = this.slant * this.rows / this.cols, reach = Math.abs(blown), from = blown > 0 ? -reach : 0;
      const start = () => from + r() * (1 + reach), more = this.density * (1 + reach);
      if (this.rain) {
        for (this.rainDue += RAIN_RATE * this.rainAmount * more * dt; this.rainDue >= 1; this.rainDue--) {
          const near = r(), speed = 1.3 + 0.7 * near;
          drops.push({ u: start(), v: -r() * speed * dt, speed, near, land: RAIN_FROM + (1 - RAIN_FROM) * near });
        }
        for (this.farDue += RAIN_FAR_RATE * this.rainAmount * more * dt; this.farDue >= 1; this.farDue--) {
          const near = r(), speed = 0.6 + 0.3 * near;
          this.farDrops.push({
            u: start(), v: -r() * speed * dt, speed, near, tn: RAIN_FAR[r() < 0.5 ? 0 : 1],
            land: HORIZON + 0.04 + (RAIN_FROM - HORIZON - 0.04) * near,
          });
        }
      }
      const fd = this.farDrops;
      for (let i = fd.length - 1; i >= 0; i--) {
        fd[i].v += fd[i].speed * dt;
        fd[i].u += fd[i].speed * blown * dt;
        if (fd[i].v >= fd[i].land) { fd[i] = fd[fd.length - 1]; fd.pop(); }
      }
      for (let i = drips.length - 1; i >= 0; i--) {
        const p = drips[i];
        p.vv += 2 * dt;
        p.u += p.vu * dt;
        p.v += p.vv * dt;
        if (p.v > p.floor) { drips[i] = drips[drips.length - 1]; drips.pop(); }
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.v += d.speed * dt;
        d.u += d.speed * blown * dt;
        if (d.v < d.land) continue;
        drops[i] = drops[drops.length - 1];
        drops.pop();
        if (r() >= RAIN_SPLASH) continue;
        for (let k = 2 + Math.floor(r() * 3); k > 0; k--) {   // 2–4 droplets, up a row or two and down again
          drips.push({
            u: d.u, v: d.land, floor: d.land,
            vu: (r() - 0.5) * 0.6 * (this.rows / this.cols), vv: -(0.2 + r() * 0.2) * (0.7 + 0.5 * d.near),
          });
        }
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
      const R = 0.11, SEP = 0.06, MAXV = GULL_SPEED, MINV = 0.03;
      const r = this.grng;
      const top = 0.12 * aspect, bottom = 0.7 * aspect, leaving = this.flockLeaving;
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
        if (leaving) {                                      // straight for the side, whatever the others do
          fx = sx * 12 + (b.exit * MAXV - b.vx) * 1.2;
          fy = sy * 12 - b.vy * 0.6;
        }
        // soft walls: turn back before the top of the screen, the horizon and the sides
        if (by < top) fy += (top - by) * 4;
        if (by > bottom) fy -= (by - bottom) * 4;
        if (!leaving && b.x < 0.06) fx += (0.06 - b.x) * 1.5;
        if (!leaving && b.x > 0.94) fx -= (b.x - 0.94) * 1.5;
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
      if (leaving && birds.every((b) => b.x < 0 || b.x >= 1)) {   // the last one is out of sight
        this.flockLeaving = false;
        this.gulls = false;
        this.weather.gulls = this._minutes(3, 10);
      }
    }

    /** Send the gulls off the screen, each by its nearest side. */
    _sendFlockOff() {
      this.flockLeaving = true;
      for (const b of this.flock) b.exit = b.x < 0.5 ? -1 : 1;
    }

    /** Bring the gulls in from beyond the sides of the screen, or call them back if they are still leaving. */
    _bringFlockIn() {
      if (!this.gulls && !this.flockLeaving) {
        const r = this.grng;
        for (const b of this.flock) {
          const side = r() < 0.5 ? -1 : 1, out = 0.02 + r() * 0.25;
          b.x = side < 0 ? -out : 1 + out;
          b.y = 0.2 + r() * 0.4;
          b.vx = -side * (0.045 + r() * 0.03);
          b.vy = (r() - 0.5) * 0.005;
          b.solo = b.follow = 0;
        }
      }
      this.gulls = true;
      this.flockLeaving = false;
    }

    // ---------------------------------------------------------- weather ---
    // The automated environment: the clouds, rain, waves and gulls change by themselves over minutes.
    // Each has its own timer, in seconds. The setters call _hold, so a setting changed by hand stays
    // for a while before the weather moves on from it.

    /** A random number of minutes between two limits, in seconds. */
    _minutes(from, to) { return 60 * (from + (to - from) * this.weather.rng()); }

    /**
     * Automate the environment (on): cloud density holds, climbs and falls at random, averaging about 0.35;
     * rain fades in and out while it is cloudy, harder under thicker cloud; the waves have calm spells in fair
     * weather; and the gulls come and go. Off leaves everything as it is.
     */
    setAuto(on) {
      on = !!on;
      if (on === this.auto) return;
      this.auto = on;
      if (!on) return;
      const w = this.weather;
      if (!this.sky) { this.sky = true; this.clouds = 0; }   // from a clear sky
      w.clouds = this._minutes(0.5, 2);                   // until the density next starts to change
      w.target = null;                                    // the density it is changing to, or null while it holds
      w.rainKeep = w.wavesKeep = w.gullsKeep = 0;         // how long to leave a setting changed by hand alone
      w.waves = this._minutes(8, 20);                     // until the waves next switch
      w.gulls = this._minutes(1, 6);                      // until the gulls next come or go
      this._planRain(0);
      if (this.rain) w.rain = this._minutes(3, 10);
      this.skyT = NaN;                                    // redraw the sky now
    }

    /** A dry spell of at least this many seconds. After it rain comes sooner the cloudier it is. */
    _planRain(dry) {
      const w = this.weather;
      w.dry = dry;
      w.chance = -Math.log(1 - w.rng());                  // rain starts once the risk adds up to this
      w.rain = 0;                                         // how much longer it rains
      w.share = 0.3 + 0.7 * w.rng();                      // its intensity, as a share of the most these clouds allow
      w.shareFor = this._minutes(1, 3);
    }

    /** Leave a setting that was just changed by hand as it is for a while. */
    _hold(what) {
      if (!this.auto) return;
      const w = this.weather;
      if (what === 'clouds') { w.clouds = this._minutes(1.5, 8); w.target = null; }
      else if (what === 'rain') {
        if (!this.rain) this._planRain(this._minutes(2, 6));
        else { w.rainKeep = this._minutes(1.5, 4); w.rain = w.rainKeep + this._minutes(1, 6); }
      } else if (what === 'waves') { w.wavesKeep = this._minutes(2, 5); w.waves = this.waves ? this._minutes(8, 20) : w.wavesKeep; }
      else if (what === 'gulls') { w.gullsKeep = this._minutes(2, 5); w.gulls = this._minutes(4, 10); }
    }

    _changeWeather(dt) {
      const w = this.weather;
      if (w.rainFade) {                                   // rain that is ending does so even if this is turned off
        // faster if the clouds are thinning too quickly for it
        const over = this.auto && this.rainAmount > Math.pow(this.sky ? this.clouds : 0, 1.5);
        this.rainAmount = Math.max(RAIN_LOW, this.rainAmount - (over ? Math.max(w.rainFade, 0.5 / 60) : w.rainFade) * dt);
        if (this.rainAmount === RAIN_LOW) {
          this.rain = false;
          w.rainFade = 0;
          this.rainAmount = w.chosen;                     // for the next time rain is turned on by hand
          if (this.auto) this._planRain(this._minutes(2, 6));
        }
      }
      if (!this.auto) return;
      const r = w.rng;

      if (w.target == null) {
        w.clouds -= dt;
        if (w.clouds <= 0) {
          if (!this.sky) { this.sky = true; this.clouds = 0; }
          // the skew makes the average 0.35 over time (measured, as near targets are skipped): clear skies are common, a heavy overcast is rarer
          do w.target = Math.pow(r(), 2.7); while (Math.abs(w.target - this.clouds) < 0.1);
          w.rate = (0.05 + 0.15 * r()) / 60;
        }
      } else {
        const d = w.target - this.clouds, most = w.rate * dt;
        if (Math.abs(d) > most) this.clouds += Math.sign(d) * most;
        else { this.clouds = w.target; w.target = null; w.clouds = this._minutes(1.5, 8); }
      }
      const density = this.sky ? this.clouds : 0;

      w.rainKeep -= dt;
      if (!this.rain) {
        w.dry -= dt;
        if (w.dry <= 0 && density > RAIN_START) w.chance -= (0.05 + 0.6 * (density - RAIN_START)) * dt / 60;
        if (w.chance <= 0) {
          this.rain = true;
          this.rainAmount = RAIN_LOW;
          w.rain = this._minutes(3, 10);
          w.chance = 1;
        }
      } else if (!w.rainFade && w.rainKeep <= 0) {
        w.rain -= dt;
        w.shareFor -= dt;
        if (w.shareFor <= 0) { w.share = 0.3 + 0.7 * r(); w.shareFor = this._minutes(1, 3); }
        if (w.rain <= 0 || density < RAIN_STOP) w.rainFade = Math.max(0.0001, this.rainAmount - RAIN_LOW) / this._minutes(0.5, 1.5);
        else {
          // it can ease faster than the clouds can thin, so it keeps within what they allow
          const d = Math.max(RAIN_LOW, w.share * Math.pow(density, 1.5)) - this.rainAmount;
          this.rainAmount += clamp(d, -0.5 * dt / 60, 0.3 * dt / 60);
        }
      }

      w.waves -= dt;
      w.wavesKeep -= dt;
      const fair = density < RAIN_START && !this.rain;
      if (this.waves ? w.waves <= 0 && fair : w.wavesKeep <= 0 && (w.waves <= 0 || !fair)) {
        this.waves = !this.waves;
        w.waves = this.waves ? this._minutes(8, 20) : this._minutes(2, 5);
      }

      w.gullsKeep -= dt;
      if (!this.flockLeaving) {
        const wet = this.rain && this.rainAmount > 0.3;
        w.gulls -= dt;
        if (this.gulls) { if (w.gulls <= 0 || (wet && w.gullsKeep <= 0)) this._sendFlockOff(); }
        else if (w.gulls <= 0 && !wet) { this._bringFlockIn(); w.gulls = this._minutes(4, 10); }
      }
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
    setWaves(on) {
      this.waves = !!on;
      this._hold('waves');
    }

    /** Start the rain, or stop it: drops already in the air still land. */
    setRain(on) {
      if (this.rain && !on && this.auto) this.rainAmount = this.weather.chosen;   // not whatever it had drifted to
      this.rain = !!on;
      this.weather.rainFade = 0;
      this._hold('rain');
    }

    /** How hard it rains, near and far: 0.01 to 1 (full rain). Leave it out for the default, 1. */
    setRainAmount(amount) {
      amount = amount == null || amount === '' ? NaN : Number(amount);
      this.rainAmount = this.weather.chosen = isFinite(amount) ? clamp(amount, 0.01, 1) : 1;
      this.weather.rainFade = 0;
      if (this.rain) this._hold('rain');
    }

    /** Show the flock of gulls, which flies in from the sides, or send it off: it leaves by the sides. */
    setGulls(on) {
      if (on) this._bringFlockIn();
      else {
        if (this.gulls && !this.flockLeaving) this._sendFlockOff();
        this.gulls = false;
      }
      this._hold('gulls');
    }

    /** Show or hide the sun (and its shimmer on the water). */
    setSun(on) {
      this.sun = !!on;
      this.skyT = NaN;                                    // redraw the sky now
    }

    /**
     * Move the sun with the device's clock, and a moon through the night (on), or keep the sun at the
     * seed's own place in the sky (off). Either way this ends a time set with setTimeOfDay.
     */
    setRealSun(on) {
      this.realSun = !!on;
      this.timeOfDay = null;
      this.skyT = NaN;                                    // redraw the sky now
    }

    /** Hold the sun (or the night's moon) where it is at this time of day, in hours (0–24); null ends it. */
    setTimeOfDay(hours) {
      hours = hours == null || hours === '' ? NaN : Number(hours);
      this.timeOfDay = isFinite(hours) ? ((hours % 24) + 24) % 24 : null;
      if (this.timeOfDay != null) this.realSun = false;
      this.skyT = NaN;                                    // redraw the sky now
    }

    /** The sun now, or at the time of day that was set: its altitude, today's sunrise and sunset... (see sunAt). */
    sunNow() {
      const date = new Date(this.clock());
      if (this.timeOfDay != null) date.setHours(0, 0, Math.round(this.timeOfDay * 3600), 0);
      return sunAt(date, this.latitude);
    }

    /** Show the clouds (on), or clear the sky, leaving a scatter of sun-coloured dots around the sun (off). */
    setSky(on) {
      this.sky = !!on;
      this._hold('clouds');
      this.skyT = NaN;                                    // redraw the sky now
    }

    /** Cloud density while the sky is on: 0 (almost none) to 1 (overcast). Leave it out for the default, 0.5. */
    setClouds(density) {
      density = density == null || density === '' ? NaN : Number(density);
      this.clouds = isFinite(density) ? clamp(density, 0, 1) : 0.5;
      this._hold('clouds');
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

    /**
     * Size of the sun and the moon, 0.5 to 3 times the normal size; the reach of the dots and glow grows with it.
     * Leave it out for the default, 1.
     */
    setSunSize(size) {
      size = size == null || size === '' ? NaN : Number(size);
      this.sunSize = isFinite(size) ? clamp(size, 0.5, 3) : 1;
      this.skyT = NaN;                                    // redraw the sky now
    }

    _hue(deg) {
      this.sunHue = ((deg % 360) + 360) % 360;
      const c = sunColours(this.sunHue);
      this.sunCol = c.col;
      this.sunCoreCol = c.core;
      this.glintCol = c.glint;
      // the moon stays pale, with a faint cast of the same colour
      this.moonCol = mixRgb(MOON_COL, this.sunCol, MOON_TINT);
      this.moonCoreCol = mixRgb(MOON_CORE_COL, this.sunCoreCol, MOON_TINT);
      this.moonGlintCol = mixRgb(MOON_GLINT_COL, this.glintCol, MOON_TINT);
    }

    // ----------------------------------------------------------- render ---

    /**
     * Whichever of the sun and moon is up: its colours, how strongly it lights its surroundings (power,
     * 0–1), where it is (u across the screen, up = height as a share of the sky), its radius r in columns,
     * and low: 0 normally, → 1 as it nears the horizon when it moves with the time: its reflection is strongest there,
     * and the sun's hue is up to 20° lower (redder, for a sun of the usual colours).
     */
    _light() {
      const { cols, hRow, sunU: u, sunUp: up } = this;
      const r = Math.max(1.6, Math.max(1.6, cols * 0.022) * this.sunSize);
      const moonlight = { shining: true, col: this.moonCol, core: this.moonCoreCol, glint: this.moonGlintCol, power: 0.95, water: 1, low: 0, u, up, r };
      const sunlight = { shining: this.sun, col: this.sunCol, core: this.sunCoreCol, glint: this.glintCol, power: 1, water: 1, low: 0, u, up, r };
      if (!this.sun || !(this.realSun || this.timeOfDay != null)) return sunlight;
      const now = this.sunNow(), night = now.moon >= 0, light = night ? moonlight : sunlight;
      light.shining = night || now.up;
      light.u = 0.08 + 0.84 * clamp(night ? now.moon : now.progress, 0, 1);
      // as they rise and set the disc is just hidden below the horizon. The sun's path keeps its true shape,
      // but is stretched to climb well up the sky all year: about 3/4 of the way in winter, near the top in
      // summer. The moon's path is a plain arc
      const hidden = -r / 2 / hRow;                        // (cells are about twice as tall as wide)
      const height = night ? 0.8 * Math.sin(Math.PI * now.moon) : (0.7 + 0.25 * clamp(now.noonAltitude / 75, 0, 1)) * clamp((now.altitude - SUN_EDGE) / (now.noonAltitude - SUN_EDGE), 0, 1);
      light.up = hidden + (0.9 - hidden) * height;
      light.power *= smoothstep(hidden, hidden * 0.2, light.up);   // brightens as the disc comes into view
      light.low = 1 - smoothstep(0, 0.65, light.up);
      light.water = 0.6 + 1.1 * light.low;
      if (!night) Object.assign(light, sunColours(this.sunHue - SUN_LOW_HUE * light.low));
      return light;
    }

    /**
     * The scatter of dots around the sun or moon, in its colour: dense next to the disc and thinning out,
     * twinkling slowly. Returns the dot's colour for a cell d disc radii away, or -1 for none.
     */
    _sunDot(i, x, y, d) {
      if (d >= 6 || y === this.hRow - 1) return -1;        // none touching the horizon
      const glow = Math.exp(-(d - 1) * (d - 1) / 4) * (1 - RAIN_GLOW_DIM * this.gloom) * this.lit.power;   // the same falloff as the glow on the clouds
      const twinkle = noise3c(this.nTwinkle, i, this.seed + 96, x * 0.9, y * 1.7, this.twinkle);
      if (hash3(this.seed + 97, x, y, 0) < 0.7 * glow && twinkle > 0.3) return mixRgb(SKY_RAMP[0], this.lit.col, 0.35 + 0.6 * glow);
      return -1;
    }

    // Each part of the picture has its own method, drawing over what came before it.

    /** Rasterise the current state. Returns {cols, rows, chars, colors} (reused between calls). */
    render() {
      this.lit = this._light();
      // rain dims the sun and moon: their light on the sky and water
      this.glow = (1 - RAIN_GLOW_DIM * this.gloom) * this.lit.power;
      this._drawHorizon();
      this._drawSky();
      if (this.gulls || this.flockLeaving) this._drawGulls();
      this._drawSea();
      this._drawRain();
      this._drawSpray();
      return this.frame;
    }

    _put(i, tn, col) {
      this.frame.chars[i] = tn.ch;
      this.frame.colors[i] = col === undefined ? tn.col : col;
    }

    /**
     * The horizon's shape: high (+1) where an incoming crest stands up, low (-1) in some
     * of the lulls between swells, level (0) otherwise. It never changes row.
     */
    _drawHorizon() {
      const { cols, hRow, swells, hy, hcap, lit, seed: s, t } = this;
      const zh = this.zHorizon, zs = this.spawnZ, zmidH = (zh + zs) / 2;
      const bandZ = zh * 1.2, bandW = (zs - zh) * 0.12, xMax = 0.8 * zmidH;
      // only the swells that can reach the band just beyond the horizon matter
      const near = swells.filter((sw) => Math.abs(sw.z - bandZ) <= 3 * bandW + sw.b + Math.abs(sw.tilt) * xMax);
      hcap.fill(0);                                         // whitecap strength along the horizon
      for (let x = 0; x < cols; x++) {
        const X = ((x + 0.5) / cols - 0.5) * zmidH * 1.6;
        let H = 0;
        for (let j = 0; j < near.length; j++) {
          const sw = near[j], zc = this._crestZ(sw, X);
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
      const sunCol = lit.u * cols;
      for (let x = 0; x < cols; x++) {
        const tn = hy[x] > 0 ? HORIZON_HIGH : hy[x] < 0 ? HORIZON_LOW : HORIZON_LINE;
        let hc = hy[x] > 0 ? mixRgb(tn.col, WHITECAP, hcap[x] * 1.3) : tn.col;
        if (lit.shining) {
          const dx = (x + 0.5 - sunCol) / Math.max(2, cols * 0.03);
          hc = mixRgb(hc, lit.glint, 0.45 * Math.exp(-dx * dx) * this.sunVis * this.glow * lit.water);
        }
        this._put(hRow * cols + x, tn, hc);
      }
    }

    /** The sky changes very slowly, so it is only recomputed ten times a second and copied in between. */
    _drawSky() {
      const { chars, colors } = this.frame, nSky = this.hRow * this.cols;
      if (Math.abs(this.t - this.skyT) < 0.1) {
        chars.set(this.skyCh);
        colors.set(this.skyCol);
        return;
      }
      this.skyT = this.t;
      this.twinkle = zSlice(this.t * 0.25);
      if (this.sky) this._drawClouds();
      else this._drawClearSky();
      this.skyCh.set(chars.subarray(0, nSky));
      this.skyCol.set(colors.subarray(0, nSky));
    }

    /** The sky with the clouds off: blank but for the sun's or moon's disc, unclouded, and the dots around it. */
    _drawClearSky() {
      const { cols, hRow, lit } = this, { chars, colors } = this.frame, nSky = hRow * cols;
      chars.fill(SP, 0, nSky);
      colors.fill(0, 0, nSky);
      this.sunVis = 1;
      if (!lit.shining) return;
      const sunX = lit.u * cols, sunY = hRow * (1 - lit.up), R = lit.r, dim = 1 - RAIN_SUN_DIM * this.gloom;
      // nothing is drawn further than 6 radii out; cells are about twice as tall as wide
      const x0 = Math.max(0, Math.floor(sunX - 6 * R) - 1), x1 = Math.min(cols, Math.ceil(sunX + 6 * R) + 1);
      const y0 = Math.max(0, Math.floor(sunY - 3 * R) - 1), y1 = Math.min(hRow, Math.ceil(sunY + 3 * R) + 1);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const dx = x + 0.5 - sunX, dy = (y + 0.5 - sunY) * 2, d = Math.sqrt(dx * dx + dy * dy) / R, i = y * cols + x;
        if (d < 1) {
          this._put(i, d < 0.55 ? SUN_CORE : SUN_RIM, mixRgb(SKY_RAMP[0], d < 0.55 ? lit.core : lit.col, dim));
          continue;
        }
        const dot = this._sunDot(i, x, y, d);
        if (dot >= 0) this._put(i, SKY[1], dot);
      }
    }

    /** How much of the clouds' colour shows in a row of the sky: 1 high up, fading to HAZE_LEAST just above the horizon. */
    _clearness(y) { return HAZE_LEAST + (1 - HAZE_LEAST) * smoothstep(0, HAZE_TOP, (this.hRow - 1 - y) / this.hRow); }

    /** An overcast cloud deck that bunches up toward the horizon, with the sun or moon behind it. */
    _drawClouds() {
      const { cols, hRow, lit, seed: s, t } = this;
      const sunX = lit.u * cols, sunY = hRow * (1 - lit.up), R = lit.r, dim = 1 - RAIN_SUN_DIM * this.gloom;
      // cloud density raises or lowers the whole noise field against the fixed tone thresholds
      const cover = (this.clouds - 0.5) * (this.clouds < 0.5 ? 0.7 : 0.4);
      const grainZ = zSlice(t * 0.08), field = this._cloudRow || (this._cloudRow = new FbmRow(3));
      let visSum = 0, visN = 0;
      for (let y = 0; y < hRow; y++) {
        const up = (hRow - y - 0.5) / hRow;                 // 0 at horizon → 1 at top
        const depth = 1 / (up + 0.2), dy = (y + 0.5 - sunY) * 2;   // cells are about twice as tall as wide
        const clear = this._clearness(y);
        const xAt = (x) => ((x + 0.5) / cols - 0.5) * depth * 1.4 - this.cloudShift;
        field.start(s + 90, depth * 1.1, t * 0.02, xAt(0), xAt(cols - 1));
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const n = field.at(xAt(x)) + cover;
          // an S-curve keeps cloud edges defined; a fine grain breaks up flat areas
          const grain = noise3c(this.nGrain, i, s + 95, x * 0.9, y * 1.7, grainZ) - 0.5;
          const tn = SKY[n < 0.36 ? 0 : n < 0.45 ? 1 : n < 0.56 ? 2 : n < 0.7 ? 3 : 4];
          let col = shade(SKY_RAMP, (smoothstep(0.42, 0.72, n) + grain * 0.24) * 0.94);
          if (lit.shining) {
            const dx = x + 0.5 - sunX, d = Math.sqrt(dx * dx + dy * dy) / R;
            if (d < 6) {
              const thin = 1 - 0.75 * smoothstep(0.45, 0.8, n);   // thick cloud hides it
              if (d < 1.6) { visSum += thin; visN++; }
              if (d < 1) {
                this._put(i, d < 0.55 ? SUN_CORE : SUN_RIM, mixRgb(col, d < 0.55 ? lit.core : lit.col, 0.85 * thin * dim));
                continue;
              }
              // the dots around the sun show in the gaps and through the thinnest cloud
              const dot = n < 0.45 ? this._sunDot(i, x, y, d) : -1;
              if (dot >= 0) { this._put(i, SKY[1], dot); continue; }
              col = mixRgb(col, lit.col, 0.45 * Math.exp(-(d - 1) * (d - 1) / 4) * thin * this.glow);
            }
          }
          this._put(i, tn, mixRgb(HAZE, col, clear));
        }
      }
      this.sunVis = visN ? visSum / visN : 1;
    }

    /** Gulls: one character each, in the bird's own shade of purple. */
    _drawGulls() {
      const { cols, hRow } = this;
      for (const b of this.flock) {
        const x = Math.floor(b.x * cols), y = Math.floor(b.y * hRow);
        if (x < 0 || x >= cols || y < 0 || y > hRow - 2) continue;
        const down = b.flap > 0 && Math.sin(b.phase) < 0;
        this._put(y * cols + x, down ? GULL_DOWN : GULL_UP, b.col);
      }
    }

    /** The sea and the rocks. This is most of the engine's work: whatever is fixed for a row is worked out once per row. */
    _drawSea() {
      const { cols, rows, hRow, rock, rockTop, rocks, wash, swells, lit, seed: s, t, sunVis, glow } = this;
      const { chars, colors } = this.frame, { nRipple, nFoam, nGlint } = this;
      const put = (i, tn, col) => { chars[i] = tn.ch; colors[i] = col; };
      if (!this._rot || this._rot[0].length < swells.length) {
        const m = Math.max(64, swells.length * 2);
        this._rot = Array.from({ length: 9 }, () => new Float64Array(m));
      }
      // for each swell in reach of the row: sin and cos of its crest, their step, and its own numbers
      const [sn, cs, sd, cd, sz, sb, st, front, back] = this._rot, active = [];
      const rippleZ = zSlice(t * 0.6), foamZ = zSlice(t * 0.4), glintZ = zSlice(t * 2.4);
      const sunCol = lit.u * cols, GLINT_COL = lit.glint;
      const glintLo = 0.56 - 0.18 * lit.low, glintHi = 0.82 - 0.12 * lit.low;
      for (let y = hRow + 1; y < rows; y++) {
        const zn = this.zNear[y], zf = this.zFar[y], zm = this.zMid[y];
        const far = zm > 35;                                // distant sea: dim strokes, so nothing outshines the horizon
        const bright = 0.6 + 0.4 * (1 / (1 + zm / 90));     // distant crests are fainter
        const xMaxRow = 0.5 * zm * 1.6;
        // near the horizon one row spans a lot of sea; a crest only covers part of it
        const cover = Math.min(1, Math.sqrt(16 / (zf - zn)));
        const glintW = cols * (0.012 + 0.07 * (y - hRow) / (rows - hRow)) * (1 + 0.5 * lit.low);
        let na = 0;
        for (let j = 0; j < swells.length; j++) {
          const sw = swells[j], spread = sw.b + Math.abs(sw.tilt) * xMaxRow, reach = 3 * sw.L * 1.3;
          if (sw.z - spread - reach <= zf && sw.z + spread + reach >= zn) {
            // sin(X·k + p) is stepped along the row by rotation instead of calling Math.sin per cell
            const a0 = -xMaxRow * (1 - 1 / cols) * sw.k + sw.p, da = (2 * xMaxRow / cols) * sw.k;
            sn[na] = Math.sin(a0); cs[na] = Math.cos(a0); sd[na] = Math.sin(da); cd[na] = Math.cos(da);
            sz[na] = sw.z; sb[na] = sw.b; st[na] = sw.tilt; front[na] = sw.L * 0.7; back[na] = sw.L * 1.3;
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
          let val = 0.3 * noise3c(nRipple, i, s + 20, X * 0.12, zm * 0.25, rippleZ);   // background ripple
          let foam = 0, cap = 0;
          for (let j = 0; j < na; j++) {
            const zc = sz[j] + sb[j] * sn[j] + st[j] * X;    // = this._crestZ(sw, X)
            // distance from the crest to this row's slice of sea (0 if the crest is inside it)
            const d = zc < zn ? zn - zc : zc > zf ? zc - zf : 0;
            const behind = zm > zc;                           // row lies seaward of the crest
            const q = d / (behind ? back[j] : front[j]);
            if (q > BELL_MAX) continue;
            const sw = active[j], g = d === 0 ? 1 : bell(q);
            val = Math.max(val, g * sw.A * bright * cover + 0.05);
            if (g > 0.35) cap = Math.max(cap, this._whitecap(sw, X, zc) * g);
            // breaking builds up over ~8 m of travel, and starts in patches along the crest
            if (zc >= sw.breakZ + 2) continue;
            const brk = smoothstep(sw.breakZ + 2, sw.breakZ - 8, zc) * (0.55 + 0.9 * noise1(s + 40, X * 0.15 + sw.p * 7));
            const trail = behind ? Math.exp(-(zm - zc) / (sw.L * 1.2)) : 0;
            foam = Math.max(foam, Math.min(1, brk) * this.surf * (g * sw.A + trail * 0.5 * sw.A));
          }
          // foam washing at the foot of the rocks: one row, so the shoreline stays crisp
          const wv = wash[x];
          if (rocks && y === rockTop[x] - 1 && wv > 0.2) {
            put(i, wv > 0.8 ? FOAM[1] : wv > 0.45 ? FOAM[0] : FLECK, shade(FOAM_RAMP, (wv - 0.2) / 1.0));
            continue;
          }
          let white = -1;                                   // how far this cell is into foam
          if (foam > 0.05) white = foam * 0.6 - noise3c(nFoam, i, s + 30, X * 0.5, zm * 0.7, foamZ) + 0.3;
          if (white > 0.55 && foam > 0.8) { put(i, FOAM[1], shade(FOAM_RAMP, 0.85 + (white - 0.55))); continue; }
          if (white > 0.32) { put(i, FOAM[0], shade(FOAM_RAMP, 0.25 + (white - 0.32) * 2)); continue; }
          if (white > 0.2) { put(i, FLECK, shade(FOAM_RAMP, (white - 0.2) * 2)); continue; }
          let k = val < 0.18 ? 0 : val < 0.32 ? 1 : val < 0.5 ? 2 : val < 0.72 ? 3 : 4;
          // sun shimmer: a path of twinkling glints below the sun, widening toward the viewer
          let glint = 0;
          if (lit.shining) {
            const dx = (x + 0.5 - sunCol) / glintW;
            if (dx * dx < 6) {
              const tw = noise3c(nGlint, i, s + 110, X * 0.8, zm * 1.4, glintZ);     // fast flicker
              glint = smoothstep(glintLo, glintHi, tw + 0.25 * val) * bell(Math.abs(dx)) * sunVis * glow * lit.water;
              if (glint > 0.15 && k < 2) k = 2;                // a glint shows even on flat water
            }
          }
          if (white > 0.06 && !far && k < 3) k = 3;         // crest starting to whiten
          if (k === 0) { put(i, SEA[0], 0); continue; }      // flat water is blank: no colour needed
          if (far) {
            const fc = mixRgb(shade(FAR_RAMP, (val - 0.32) / 0.4), WHITECAP, cap * 1.3);   // same glyph, white if capped
            put(i, k >= 3 ? FAR_CREST : k >= 2 ? FAR_SEA : SEA[0], glint > 0 ? mixRgb(fc, GLINT_COL, glint * 0.8) : fc);
            continue;
          }
          let col = shade(SEA_RAMP, (val - 0.12) / 0.75);
          if (cap > 0) col = mixRgb(col, WHITECAP, cap * 1.3);
          if (white > 0.06) col = mixRgb(col, FOAM_RAMP[0], (white - 0.06) / 0.14);
          if (glint > 0) col = mixRgb(col, GLINT_COL, glint * 0.8);
          put(i, SEA[k], col);
        }
      }
    }

    /**
     * Rain: short streaks (two rows for the nearer drops), then the splashes. Like the spray, it
     * never breaks the horizon line. The tiny background drops go first, and behind the rocks.
     */
    _drawRain() {
      const { cols, rows, hRow, rock, rocks } = this, { chars, colors } = this.frame;
      const nSky = hRow * cols, isDisc = (ch) => ch === SUN_CORE.ch || ch === SUN_RIM.ch;
      const putRain = (i, tn, col) => {
        // over a cloud, the sun or the moon the drop only tints it (a cloud more where it's thin), keeping its own character;
        // it shows in full in the gaps. The tint fades toward the horizon with the clouds, but not on the sun or moon
        if (i < nSky && chars[i] !== SP) {
          const fade = this.sky && !isDisc(chars[i]) ? this._clearness(Math.floor(i / cols)) : 1;
          colors[i] = mixRgb(colors[i], col, RAIN_IN_CLOUD[chars[i]] * fade);
        }
        else this._put(i, tn, col);
      };
      for (const d of this.farDrops) {
        const x = Math.floor(d.u * cols), y = Math.floor(d.v * rows), i = y * cols + x;
        if (x >= 0 && x < cols && y >= 0 && y < rows && y !== hRow && !(rocks && rock[i])) putRain(i, d.tn, shade(RAIN_RAMP, 0.15 + 0.35 * d.near));
      }
      const streak = this.slant > 0.45 ? RAIN_RIGHT : this.slant < -0.45 ? RAIN_LEFT : RAIN, lean = Math.round(this.slant);
      for (const d of this.drops) {
        const x1 = Math.floor(d.u * cols), y1 = Math.floor(d.v * rows), y0 = d.near > 0.4 ? y1 - 1 : y1;
        for (let y = Math.max(0, y0); y <= y1 && y < rows; y++) {
          const x = x1 - (y1 - y) * lean;
          if (y !== hRow && x >= 0 && x < cols) putRain(y * cols + x, streak, shade(RAIN_RAMP, d.near));
        }
      }
      for (const p of this.drips) {
        const x = Math.floor(p.u * cols), y = Math.floor(p.v * rows);
        if (x >= 0 && x < cols && y >= 0 && y < rows && y !== hRow) this._put(y * cols + x, RAIN_DRIP);
      }
    }

    /** Spray on top of everything: the more particles in a cell, the heavier its glyph. */
    _drawSpray() {
      const { cols, rows, hRow, dens } = this, cells = [];
      for (const p of this.particles) {
        const x = Math.floor(p.u * cols), y = Math.floor(p.v * rows);
        if (x < 0 || x >= cols || y < 0 || y >= rows || y === hRow) continue;
        const i = y * cols + x;
        if (dens[i]++ === 0) cells.push(i);
      }
      for (const i of cells) {
        const d = dens[i];
        this._put(i, SPRAY[d < 2 ? 0 : d < 3 ? 1 : d < 5 ? 2 : 3], shade(SPRAY_RAMP, (d - 1) / 6));
        dens[i] = 0;                                        // left clean for the next frame
      }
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
    sunAt,
  };
});

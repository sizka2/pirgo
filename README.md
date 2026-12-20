# pirgo

Animated ASCII art of the sea, seen by someone standing on a rocky shore. Swells appear at the horizon, roll toward you, break into foam and throw spray off the rocks at your feet. It runs in a terminal or on a static website.

**Live demo:** https://sizka2.github.io/pirgo/

Nothing in pirgo is a pre-made loop. A seeded random stream picks the shoreline: the rocks along the bottom of the screen, its inlets and a few small rocks just offshore. After that, everything moves on its own:

- **Swells** spawn just beyond the first row of sea below the horizon, at random intervals. Most are small or medium; big ones are rarer (about one in seven) and mostly arrive in *sets*, following slow noise. Each crest is a slightly wavy line that slows as it approaches. Big swells carry whitecaps from the moment they appear: in colour these use the normal wave characters drawn in white. Near the horizon only a few short, dim flecks show; as the wave comes in they grow, whiten and join up into a line along the crest. Bigger waves break further out and leave a short trail of foam. A swell is only removed once its whole crest has slid under the rocks and off the bottom of the screen.
- **Sun** (on in the terminal and on the web): a soft disc behind the clouds, placed and coloured by the seed (each seed picks a hue from pinkish red round to yellow, unless you choose another) and dimmed when thick cloud drifts over it. Below it a glitter path of twinkling glints runs down the water, narrow at the horizon and widening toward you, strongest on wave crests; the horizon line brightens slightly beneath it.
- **MLG** (optional, off by default): the sun's hue, and its reflection's, turns 30° every second.
- **Gulls** (on in the terminal and on the web): a flock of 4–8 birds following simple boid rules. Each keeps its distance from the others, and steers toward and matches the heading of the neighbours it meets, but only loosely, after a hesitation, and more or less strongly depending on its own sociability. Every so often a gull breaks away and flies its own course for 6–18 seconds before it may rejoin, so the birds form loose, shifting groups with strays rather than one tight flock. They turn back before the top of the screen, the horizon and the sides, mostly glide (`v`) with short bursts of flapping (`v`/`^`), and each keeps its own random shade of purple, from violet to magenta and never too dark.
- **Waves** (on by default): turn them off for a calm sea. The water keeps moving, with ripples and low swells rolling in, but no swell grows big enough to whiten, break, foam or throw spray. Turned off mid-run, the surf dies down over a few seconds.
- **Rocks** (on by default): turn them off for open sea all the way to the bottom of the screen. Swells roll on and off the bottom edge with nothing to crash against, so there is no spray and no foam wash at the shore (with waves on they still whiten and break out at sea).
- **Spray** is thrown up wherever a crest reaches the rocks, and grows with the square of the wave's size, so small waves throw little. It's made of simple particles: most arc up and fall back, while about a fifth are stray droplets flung off at random angles, often well to the side. It leaves a line of foam at the foot of the stone. The number of particles is capped relative to the screen size.
- **Clouds** are a dark overcast deck of drifting noise that bunches up toward the horizon. In colour, bright white is used only for cloud highlights. They show only while the **sky** toggle is on; it starts off on the web and in the terminal. With it off the sky is clear, the sun shows unclouded, and a scatter of `.` dots rings it, densest next to the disc and thinning out, tinted with the sun's colour the way the clouds near it are. They twinkle slowly and follow the sun's hue, MLG included.

### How it's drawn

The engine is deliberately small and cheap: about 2 ms a frame at full-window web size.

- **Perspective:** each screen row below the horizon stands for a distance out to sea. A crest is drawn crisply in whichever row it falls in, so far waves become thin lines and near waves grow into wide bands. Where one row spans many metres near the horizon, a crest only partly covers it and is drawn fainter.
- **Fixed tones, smooth colour:** the picture uses a handful of tones, each with its own glyph, for strong contrast that holds up at low resolution. In colour mode the colour within each tone follows a smooth gradient, so the sky rises from dark grey through lit cloud to white highlights instead of jumping between them. The colour still has defined cloud edges and a fine grain, so the cloud shapes read clearly. The tones are:
  - sky: ` . - = #`
  - sea: `` . - ~`` in saturated blue-turquoise (the horizon too), so the water separates clearly from the grey sky
  - foam: `: o @` (crests whiten first, then fleck, then foam, building up over a few seconds as a wave starts to break)
  - stone: `# %`
  - spray: `. : * @`
- **The two key lines:**
  - The **horizon** is a single unbroken line that always stays on the same row. The sky row above it is kept clear, and the distant sea below it is drawn in dim tones. Its glyph shows the sea out there: `~` where an incoming crest is standing up (following the wave's shape), `_` in a lull between swells, and `=` when level. Changes come in short runs, never as single-character spikes.
  - The **shoreline** is the lit top edge of every rock, drawn bright against the dark sea. The foam wash is limited to one row, so it never blurs that edge.

Animation speed does not depend on the frame rate. Changing the FPS changes only how smooth the motion looks.

## Terminal

Requires Node.js 14 or later. There are no dependencies.

```sh
node bin/pirgo.js                 # or: npm start
node bin/pirgo.js --scale 0.5 --fps 30 --no-color
npm link && pirgo --seed cliffs   # install the `pirgo` command globally
```

| option | meaning | default |
|---|---|---|
| `-s, --scale <n>` | resolution as a fraction of the terminal (0.1–1) | `1` |
| `--cols <n>`, `--rows <n>` | fixed grid size (overrides `--scale`) | |
| `-f, --fps <n>` | frames per second (1–60) | `20` |
| `--color` / `--no-color` | coloured or plain text | colour on a TTY, unless `NO_COLOR` is set |
| `--color-mode <m>` | `truecolor` or `256` | auto-detect |
| `--sky` / `--no-sky` | overcast sky with drifting clouds, or a clear sky with sun-coloured dots around the sun | clear sky |
| `--no-sun` | hide the sun and its shimmer on the water | shown |
| `--sun-hue <deg>` | colour of the sun and its shimmer, as a hue from 0 to 359 | the seed's own, 350–45 (pinkish red to yellow) |
| `--mlg` | turn the sun's hue 30° every second | off |
| `--no-gulls` | hide the flock of gulls | shown |
| `--no-rocks` | open sea: no rocky shore, so waves never crash | rocks |
| `--no-waves` | calm sea: it still moves, but no white crests, foam or spray | waves |
| `--seed <value>` | coastline and weather seed (number or text) | random |
| `--frames <n>` | run n frames, then exit | |
| `--no-status` | hide the status line | |

Keys: `+`/`-` FPS · `]`/`[` resolution · `c` colour · `k` sky · `w` waves · `o` rocks · `s` sun · `m` MLG · `g` gulls · `space` pause · `r` new seed · `h` status line · `q` quit.

When output goes to a pipe or file, pirgo prints a single plain frame and exits (`pirgo --cols 100 --rows 30 > shore.txt`).

## Web

The repository root is a static site, published with GitHub Pages at https://sizka2.github.io/pirgo/. Open `index.html` directly (it works over `file://`), or serve the folder:

```sh
npm run serve      # http://localhost:8080
```

The control panel sets resolution (×0.25–×3), frames per second (1–60), coloured or plain text, the sky (clouds), waves, rocks, the sun and its colour, MLG, gulls, and the seed. Waves, rocks, the sun and gulls start on; the sky (clouds) starts off. A new seed brings its own sun colour; moving the slider, or turning MLG on, also turns the sun on if it was off. The page uses the same keys as the terminal. Settings can go in the URL, and **copy link** builds one for you:

```
index.html?scale=1.5&fps=30&color=0&sky=1&sun=1&sunHue=200&mlg=1&gulls=0&waves=0&rocks=0&seed=cliffs
```

On the web, resolution changes the font size, so a higher resolution fits more, smaller characters into the window.

### Embedding the page in another site

Put the page in an iframe:

```html
<iframe src="https://sizka2.github.io/pirgo/?fps=24" title="Animated ASCII seascape" style="width:100%;height:420px;border:0"></iframe>
```

An embedded pirgo matches the site around it: on a light site it loads with the light background, on a dark one with the dark background, and it switches when the site does. It reads this from the CSS `color-scheme` of the iframe (inherited from the host page, as set by `color-scheme: light` / `dark` or `<meta name="color-scheme">`). If the site sets no colour scheme, it follows the visitor's own light or dark setting.

- `?bg=light` or `?bg=dark` in the iframe's URL fixes the background either way.
- A site that changes theme with script alone (a class on `<html>`, say) can tell the embed: `iframe.contentWindow.postMessage({ pirgo: { bg: 'light' } }, '*')` (or `'dark'`).
- Ticking **Light background** or pressing `l` in the embed stops it following the site.

The page on its own (not in an iframe) starts dark unless the URL says `bg=light`.

### Embedding the engine elsewhere

`src/pirgo.js` is a UMD module: `require('./src/pirgo.js')` in Node, or `window.Pirgo` after a `<script>` tag.

```js
const scene = Pirgo.createScene({ seed: 'cliffs', cols: 120, rows: 40, sun: true });  // sun is optional
scene.setSun(false);               // toggle it at any time
scene.setSunHue(200);              // recolour the sun and its shimmer (hue in degrees; option: sunHue)
scene.setSunHue();                 // back to the seed's own hue (scene.defaultSunHue, 350°–45°)
scene.setMlg(true);                // spin the hue 30° a second (option: mlg)
scene.setGulls(true);              // likewise for the gulls (option: gulls)
scene.setSky(false);               // clear the clouds; dots ring the sun instead (option: sky; the engine defaults to true, the web page and terminal start with it off)
scene.setRocks(false);             // open sea, nothing to crash on (option: rocks, default true)
scene.setWaves(false);             // a calm sea: no white crests, foam or spray (option: waves, default true)
scene.step(1 / 30);                 // advance by real seconds
const frame = scene.render();       // { cols, rows, chars: Uint8Array, colors: Uint32Array (0xRRGGBB) }
Pirgo.toLines(frame);               // plain text rows
Pirgo.toAnsiLines(frame, '256');    // ANSI-coloured rows ('truecolor' | '256')
Pirgo.toHTML(frame, true);          // HTML for a <pre> (near-identical neighbouring colours share one span)
scene.resize(200, 60);              // change resolution at any time; the scene is preserved
```

## Layout

```
src/pirgo.js     simulation + rendering engine (shared)
bin/pirgo.js     terminal front-end
index.html       web page
web/app.js       web front-end (draws each frame on a <canvas>)
web/style.css
test/smoke.js    npm test
```

## License

MIT, see [LICENSE](LICENSE).

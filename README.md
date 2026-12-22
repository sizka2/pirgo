# pirgo

Animated ASCII art of the sea, seen by someone standing on a rocky shore. Swells appear at the horizon, roll toward you, break into foam and throw spray off the rocks at your feet. It runs in a terminal or on a static website.

**Live demo:** https://sizka2.github.io/pirgo/

Nothing in pirgo is a pre-made loop. A seeded random stream picks the shoreline: the rocks along the bottom of the screen, its inlets and a few small rocks just offshore. After that, everything moves on its own:

- **Swells** spawn just beyond the first row of sea below the horizon, at random intervals. Most are small or medium; big ones are rarer (about one in seven) and mostly arrive in *sets*, following slow noise. Each crest is a slightly wavy line that slows as it approaches. Big swells carry whitecaps from the moment they appear: in colour these use the normal wave characters drawn in white. Near the horizon only a few short, dim flecks show; as the wave comes in they grow, whiten and join up into a line along the crest. Bigger waves break further out and leave a short trail of foam. A swell is only removed once its whole crest has slid under the rocks and off the bottom of the screen.
- **Sun** (on in the terminal and on the web): a soft disc behind the clouds, placed and coloured by the seed (each seed picks a hue from orange-red to yellow, unless you choose another) and dimmed when thick cloud drifts over it. Below it a glitter path of twinkling glints runs down the water, narrow at the horizon and widening toward you, strongest on wave crests; the horizon line brightens slightly beneath it.
- **Real-time sun** (optional, off by default): the sun crosses the sky from left to right with the device's clock, rising out of the horizon at the date's sunrise and sinking behind it at sunset. At night the moon crosses the same way, from shortly after sunset until shortly before sunrise, with about 20 minutes of empty sky at each change-over (it's a stand-in that fills the night, not the real moon's position). It's always full, the same size as the sun, and pale silver with a faint cast of the sun's colour. The sun climbs well up the sky at midday all year, higher in summer than in winter. As the sun nears the horizon its hue drops by up to 20°, so it reddens as it rises and sets. The lower either is, the stronger, wider and denser its glitter on the water. The time of day slider (`time=1830` in the URL, `--time 18:30` in the terminal) shows any other time of the same day; moving it turns the real-time sun off. Sunrise and sunset are worked out from the date and time zone, without asking for your location: they assume the middle of the time zone and a latitude of 40° N (35° S where summer time falls in January), so they can be off by an hour or more. Set your latitude (`lat` in the URL, `--lat` in the terminal) for closer times.
- **MLG** (optional, off by default): the sun's hue, and its reflection's, turns 30° every second.
- **Gulls** (optional, off by default): a flock of 4–8 birds following simple boid rules. Each keeps its distance from the others, and steers toward and matches the heading of the neighbours it meets, but only loosely, after a hesitation, and more or less strongly depending on its own sociability. Every so often a gull breaks away and flies its own course for 6–18 seconds before it may rejoin, so the birds form loose, shifting groups with strays rather than one tight flock. Turned on mid-run they fly in from beyond the sides of the screen, and turned off they leave the same way. They turn back before the top of the screen, the horizon and the sides, mostly glide (`v`) with short bursts of flapping (`v`/`^`), and each keeps its own random shade of purple, from violet to magenta and never too dark.
- **Waves** (on by default): turn them off for a calm sea. The water keeps moving, with ripples and low swells rolling in, but no swell grows big enough to whiten, break, foam or throw spray. Turned off mid-run, the surf dies down over a few seconds.
- **Rocks** (on by default): turn them off for open sea all the way to the bottom of the screen. Swells roll on and off the bottom edge with nothing to crash against, so there is no spray and no foam wash at the shore (with waves on they still whiten and break out at sea).
- **Spray** is thrown up wherever a crest reaches the rocks, and grows with the square of the wave's size, so small waves throw little. Smaller rocks throw less, and lower: the ones just offshore get a fraction of what the main shore does. It's made of simple particles: most arc up and fall back, while about a fifth are stray droplets flung off at random angles, often well to the side. It leaves a line of foam at the foot of the stone. The number of particles is capped relative to the screen size.
- **Rain** (off by default): drops fall from the top of the screen and land in the foreground, on the near sea and the rocks. Drops that land lower are nearer, so they fall faster and are drawn brighter. Each has about a one in three chance of throwing up a tiny splash of 2–4 droplets where it lands. Many tiny, dim drops (`.` and `,`) fall more slowly in the background and vanish into the sea further out. With the sky on, drops blend into the clouds: they tint the cloud they pass through instead of drawing over it, strongly where it is thin and barely where it is thick, and show in full only in the gaps. They tint the sun and moon in the same way, with the sky on or off. While it rains the sun is slightly dimmer, and its glow in the sky and its glitter on the water are about half as strong; they fade down and back over a couple of seconds. Turned off mid-run, the drops already in the air still land.
- **Clouds** are a dark overcast deck of drifting noise that bunches up toward the horizon. They are drawn in greys, up to a light grey for the highlights, so they stay dimmer than the foam, and in colour they fade out toward the horizon until the row just above it is barely visible. A density setting takes them from a few wisps to a heavy overcast. They show only while the **sky** toggle is on; it starts off on the web and in the terminal. With it off the sky is clear and the sun shows unclouded. Either way a scatter of `.` dots rings the sun (with the sky on, in the gaps and through the thinnest cloud), densest next to the disc and thinning out, tinted with the sun's colour the way the clouds near it are. They twinkle slowly and follow the sun's hue, MLG included.
- **Automated environment** (optional, off by default): the weather changes by itself over minutes. Cloud density holds for 1½–8 minutes, then climbs or falls to a new random level at 5–20 points a minute, averaging about 35%, so clear spells are common and heavy overcast is rarer. Above 30% density rain may start, more likely the cloudier it is. It fades in from 1%, its intensity drifts within a limit set by the density (about 16% at 30% density, up to full rain under full cloud), and it fades back to 1% before it stops. In fair weather the waves have calm spells of a few minutes, and the gulls come and go, staying away from heavier rain. Change one of these settings by hand and it holds for a while, then the weather carries on from there. The same seed brings the same weather.
- **Wind** is a light breeze under a clear sky that strengthens with the cloud density, with slow gusts. It carries the clouds and the spray, and slants the rain (drawn with `/` or `\` when it blows hard). The seed picks its direction.
- **Sound** (web only, muted until you turn it on): recordings that follow the picture. Each wave that reaches the rocks plays a crash matched to its size and placed where it hits, rolling along the shore and softer on the small rocks, and its spray patters down after it. With the rocks off, waves are heard breaking further out. Beneath them are the sea, the wind with its gusts, the rain at its present intensity, and the calls of the gulls in view.

### How it's drawn

The engine is deliberately small and cheap: about 2 ms a frame at full-window web size.

- **Perspective:** each screen row below the horizon stands for a distance out to sea. A crest is drawn crisply in whichever row it falls in, so far waves become thin lines and near waves grow into wide bands. Where one row spans many metres near the horizon, a crest only partly covers it and is drawn fainter.
- **Fixed tones, smooth colour:** the picture uses a handful of tones, each with its own glyph, for strong contrast that holds up at low resolution. In colour mode the colour within each tone follows a smooth gradient, so the sky rises from dark grey through lit cloud to light grey highlights instead of jumping between them. The colour still has defined cloud edges and a fine grain, so the cloud shapes read clearly. The tones are:
  - sky: ` . - = #`
  - sea: `` . - ~`` in saturated blue-turquoise (the horizon too), so the water separates clearly from the grey sky
  - foam: `: o @` (crests whiten first, then fleck, then foam, building up over a few seconds as a wave starts to break)
  - stone: `# %`
  - spray: `. : * @`
  - rain: `|` (`/` or `\` in a strong wind), or `. ,` in the background, with `.` for its splashes
- **The two key lines:**
  - The **horizon** is a single unbroken line that always stays on the same row. Clouds come right down to the row above it, and the distant sea below it is drawn in dim tones. Its glyph shows the sea out there: `~` where an incoming crest is standing up (following the wave's shape), `_` in a lull between swells, and `=` when level. Changes come in short runs, never as single-character spikes.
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
| `--clouds <n>` | cloud density, 0–100; turns the sky on | `50` |
| `--no-sun` | hide the sun and its shimmer on the water | shown |
| `--sun-size <n>` | size of the sun or moon and its ring of dots in percent, 50–300 | `100` |
| `--real-sun` | the sun moves with this device's clock, from sunrise to sunset, and a moon crosses at night | off |
| `--time <hh:mm>` | the same, held at this time of day instead of the clock's | |
| `--lat <deg>` | latitude for sunrise and sunset, north positive | `40`, or `-35` where summer time falls in January |
| `--sun-hue <deg>` | colour of the sun and its shimmer, as a hue from 0 to 359 | the seed's own, 10–50 (orange-red to yellow) |
| `--mlg` | turn the sun's hue 30° every second | off |
| `--gulls` | a flock of gulls in the sky | off |
| `--no-rocks` | open sea: no rocky shore, so waves never crash | rocks |
| `--no-waves` | calm sea: it still moves, but no white crests, foam or spray | waves |
| `--rain` | rain falling into the foreground, with tiny splashes | off |
| `--rain-amount <n>` | rain intensity in percent, 1–100; turns rain on | `100` |
| `--auto` | automate the environment: clouds, rain, waves and gulls change by themselves | off |
| `--seed <value>` | coastline and weather seed (number or text) | random |
| `--frames <n>` | run n frames, then exit | |
| `--no-status` | hide the status line | |

Keys: `+`/`-` FPS · `]`/`[` resolution · `c` colour · `k` sky · `w` waves · `o` rocks · `n` rain · `s` sun · `t` real-time sun · `m` MLG · `a` automate · `g` gulls · `space` pause · `r` new seed · `h` status line · `q` quit.

Where the status line is too narrow for every setting, `‹` and `›` show that there is more: `←` and `→` scroll it. `↑` expands it upwards, over the bottom of the scene, to show every setting at once, and `↓` brings back the single line.

When output goes to a pipe or file, pirgo prints a single plain frame and exits (`pirgo --cols 100 --rows 30 > shore.txt`).

## Web

The repository root is a static site, published with GitHub Pages at https://sizka2.github.io/pirgo/. Open `index.html` directly (it works over `file://`), or serve the folder:

```sh
npm run serve      # http://localhost:8080
```

The control panel sets resolution (×0.25–×3), frames per second (1–60), coloured or plain text, the sky (clouds) and its cloud density, rain and its intensity, waves, rocks, the sun and its colour, the size of the sun and moon, the real-time sun, the time of day, MLG, gulls, the automated environment, and the seed. While the environment is automated, its controls move with the weather. Waves, rocks and the sun start on; the sky (clouds), rain, the real-time sun, gulls and the automated environment start off. A new seed brings its own sun colour; moving the sun colour slider, moving the time of day slider, or turning the real-time sun or MLG on, also turns the sun on if it was off. Likewise, moving the cloud density slider turns the sky on, and moving the rain intensity slider turns the rain on. The page uses the same keys as the terminal, plus `u` for sound.

The **sound** section at the bottom has a master volume and a slider each for wave crashes, sea spray, background waves, wind, rain and gulls. Sound always starts muted, links included, though **copy link** keeps the volumes you have changed. Nothing is downloaded until it is turned on (about 2 MB), and it pauses with the picture. Browsers don't let a page opened from disk load sound files, so over `file://` everything else works but the sound needs `npm run serve`. The recordings are public domain (CC0); they are listed in [web/audio/CREDITS.md](web/audio/CREDITS.md).

 Settings can go in the URL (for example `auto=1` for the automated environment, or `realSun=1&lat=52` for the real-time sun at 52° N), and **copy link** builds one for you:

```
index.html?scale=1.5&fps=30&color=0&sky=1&clouds=70&sun=1&sunHue=200&sunSize=150&mlg=1&gulls=1&waves=0&rocks=0&rain=1&rainAmount=60&seed=cliffs
```

On the web, resolution changes the font size, so a higher resolution fits more, smaller characters into the window.

### Embedding the page in another site

Put the page in an iframe:

```html
<iframe src="https://sizka2.github.io/pirgo/?fps=24" title="Animated ASCII seascape" style="width:100%;height:420px;border:0"></iframe>
```

### Embedding the engine elsewhere

`src/pirgo.js` is a UMD module: `require('./src/pirgo.js')` in Node, or `window.Pirgo` after a `<script>` tag.

```js
const scene = Pirgo.createScene({ seed: 'cliffs', cols: 120, rows: 40, sun: true });  // sun is optional
scene.setSun(false);               // toggle it at any time
scene.setSunHue(200);              // recolour the sun and its shimmer (hue in degrees; option: sunHue)
scene.setSunHue();                 // back to the seed's own hue (scene.defaultSunHue, 10°–50°)
scene.setSunSize(2);               // size of the sun or moon and its ring of dots, 0.5–3 (option: sunSize, default 1)
scene.setRealSun(true);            // move the sun with the clock (options: realSun, latitude, clock)
scene.setTimeOfDay(18.5);          // or hold it at a time of day, in hours (option: timeOfDay); null ends it
scene.sunNow();                    // { altitude, noonAltitude, progress, sunrise, sunset, up, latitude, moon }, times in local hours
scene.setMlg(true);                // spin the hue 30° a second (option: mlg)
scene.setGulls(true);              // likewise for the gulls (option: gulls)
scene.setSky(false);               // clear the clouds; just the sun and its dots (option: sky; the engine defaults to true, the web page and terminal start with it off)
scene.setClouds(0.8);              // cloud density, 0–1 (option: clouds, default 0.5)
scene.setRocks(false);             // open sea, nothing to crash on (option: rocks, default true)
scene.setRain(true);               // rain (option: rain, default false)
scene.setRainAmount(0.6);          // how hard it rains, 0.01–1 (option: rainAmount, default 1)
scene.setAuto(true);               // let the clouds, rain, waves and gulls change by themselves (option: auto, default false)
scene.onSound = (e) => {};           // called for sounds: { type: 'crash' | 'spray' | 'break' | 'gull', size: 0–1, u: 0–1 across, swell, small: on a small rock }
scene.soundLevels();                // { rain, wind, sea }, each 0–1, for the steady sounds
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
bin/menu.js      lays out its menu
index.html       web page
web/app.js       web front-end (draws each frame on a <canvas>)
web/sound.js     plays the sounds
web/audio/       recordings, with their credits
web/style.css
test/            npm test runs these files side by side
```

## License

MIT, see [LICENSE](LICENSE).

<div align="center">

<img src="docs/screenshots/banner.png" alt="Bikini Bottom" width="100%">

<h1>🍍&nbsp; Bikini&nbsp;Bottom &nbsp;🍍</h1>

<h3>A whole cartoon town on the seabed —<br>grown from a seed string, drawn on the GPU</h3>

<p><i>No modelling package. &nbsp;No texture files. &nbsp;No build step.<br>
No dependencies but a single vendored Three.js.</i></p>

&nbsp;

<a href="https://winchxyz.github.io/bikini-bottom/"><img src="https://img.shields.io/badge/%E2%96%B6%20%20explore%20it%20live-0AA5C4?style=for-the-badge&labelColor=07374A&logoColor=white" alt="Explore it live" height="42"></a>

&nbsp;

<img src="https://img.shields.io/badge/three.js-r169-F2C94C?style=flat-square&labelColor=1c2b33" alt="Three.js r169">
<img src="https://img.shields.io/badge/WebGL-2.0-0AA5C4?style=flat-square&labelColor=1c2b33" alt="WebGL 2.0">
<img src="https://img.shields.io/badge/GLSL%20ES-3.00-7ED6A5?style=flat-square&labelColor=1c2b33" alt="GLSL ES 3.00">
<br>
<img src="https://img.shields.io/badge/npm%20dependencies-0-4CAF50?style=flat-square&labelColor=1c2b33" alt="npm dependencies: 0">
<img src="https://img.shields.io/badge/build%20step-none-4CAF50?style=flat-square&labelColor=1c2b33" alt="build step: none">
<img src="https://img.shields.io/badge/lines%20of%20own%20code-10.4k-9C7BD4?style=flat-square&labelColor=1c2b33" alt="10,400 lines">
<br>
<img src="https://img.shields.io/badge/draw%20calls-65-E88B4B?style=flat-square&labelColor=1c2b33" alt="65 draw calls">
<img src="https://img.shields.io/badge/triangles%2Fframe-14.9M-E88B4B?style=flat-square&labelColor=1c2b33" alt="14.9M triangles">
<img src="https://img.shields.io/badge/1080p-180%20fps-E86B6B?style=flat-square&labelColor=1c2b33" alt="180 fps at 1080p">

&nbsp;

<table>
<tr>
<td width="50%"><img src="docs/screenshots/conch-street.png" alt="Conch Street"><br><sub><b>Conch Street</b> — 120, 122 and 124, left to right from the road</sub></td>
<td width="50%"><img src="docs/screenshots/street.png" alt="Downtown"><br><sub><b>Downtown</b> — boatmobiles keeping right</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/jellyfish-fields.png" alt="Jellyfish Fields"><br><sub><b>Jellyfish Fields</b> — open country, no suburbs</sub></td>
<td width="50%"><img src="docs/screenshots/rock-bottom.png" alt="Rock Bottom"><br><sub><b>Rock Bottom</b> — a town on the floor of a trench</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/screenshots/town.png" alt="The whole town from above"><br><sub><b>The whole town</b> — 527 houses, 19.8 km of road, one seed string</sub></td>
</tr>
</table>

</div>

<br>

Every rock, road, house, fish and jellyfish in those pictures was computed from one
string. Change the seed and you get a different but equally coherent town. The
geometry is generated at load time, the textures are computed in the fragment shader
from world-space coordinates, and the whole city merges into a handful of draw calls.

Three.js supplies the WebGL context, the scene graph and the vector maths. Everything
else — the noise, the geometry batcher, the cel shading, the ink outlines, the water,
the traffic AI, the characters — is written from scratch in this repository.

Needs a browser with WebGL 2: Chrome, Edge, Firefox, or Safari 15+.

---

## Run it locally

Any static file server works, because there is nothing to build:

```bash
python -m http.server 5178
```

Or use the one in the repo, which also accepts the screenshots the inspection
harness posts back:

```bash
node serve.js
```

Then open <http://127.0.0.1:5178>.

## Controls

| | |
|---|---|
| `W` `A` `S` `D` | move · `Q`/`E` down/up · `Shift` boost · `Ctrl` crawl |
| click | grab the mouse to look around, `Esc` releases |
| `T` / `F` / `O` | cinematic tour · free fly · orbit |
| `1`–`9` | jump to a landmark (full list in the panel on the right) |
| `H` | hide the interface · `P` save a PNG |
| scroll | fly speed (or zoom, in orbit mode) |

## Settings

The panel on the left is grouped into sections:

- **Camera** — FOV, look sensitivity, fly speed, invert Y, invert X.
- **World** — size preset, and density sliders for buildings, kelp, coral, boats,
  people, fish, jellyfish and bubbles. Density changes apply on rebuild.
- **Graphics** — quality preset (Low / Medium / High / Ultra), render scale, ink
  weight, bloom, sun rays, caustics, saturation, and toggles for shadows, marine
  snow and motion.
- **Time & water** — time of day, murk, and an automatic day cycle.

---

## Technologies and libraries

The dependency list is deliberately one item long.

| | |
|---|---|
| **[Three.js](https://threejs.org) r169** | The only third-party code. Vendored at `vendor/three.module.js` — no CDN at runtime, no package manager. Used for the WebGL2 renderer, the scene graph, `BufferGeometry` / `InstancedMesh`, `RawShaderMaterial` on GLSL 3, render targets with multiple attachments, and the vector/matrix/colour maths. Its primitive generators (torus, sphere, lathe, extrude) are used as raw vertex sources that the project's own batcher then transforms and merges. |
| **WebGL 2 / GLSL ES 3.00** | Written by hand, not through Three's material system. Multiple render targets for the G-buffer, hardware instancing for crowds and traffic, and `EXT_disjoint_timer_query_webgl2` for the timings quoted below. |
| **Canvas 2D** | The only rasterised textures in the project: the shop signs, painted as text into an offscreen `<canvas>`. Everything else is computed in the fragment shader. |
| **Node.js** | Only for `serve.js`, 56 lines of static file server plus a `POST /shot` endpoint that the screenshot harness writes frames to. The app itself never needs it. |
| **Plain ES modules** | No bundler, no transpiler, no JSX, no TypeScript, no `package.json`. The browser loads `src/main.js` as a module and follows the imports. |

Written from scratch rather than pulled in:

- **Seeded PRNG and noise** — mulberry32, value noise, fbm and ridged noise, in both
  JS (`src/core/rng.js`) and GLSL (`src/core/glsl.js`), so the CPU and the GPU agree
  about the same world.
- **Geometry batcher** (`src/core/builder.js`) — a turtle-graphics transform stack
  that bakes every primitive into one merged buffer, which is why the entire city
  draws in a handful of calls.
- **Cel shading, ink outlines, shadows, god rays, bloom, tone mapping** — all custom
  passes; none of Three's built-in materials or post-processing is used.
- **18 procedural surface patterns** computed from world-space coordinates.
- **Traffic** — a directed lane graph with steering agents.
- **Crowd animation** — limb rotation done entirely in the vertex shader from a
  per-instance walk phase, so hundreds of walking fish cost one draw call.

---

## The map

The geography follows what the show actually establishes, not invention.

![Conch Street](docs/screenshots/conch-street.png)

- **Conch Street is the spine.** One road running from downtown out to the outskirts,
  with everything the show puts on it placed along it by parameter: the Reef Cinema,
  then the Krusty Krab with the Chum Bucket directly opposite, then Residents' Row.
  Seen from the road the three run 120, 122, 124 left to right — Patrick's rock,
  Squidward's moai, SpongeBob's pineapple — side by side on one straight tangent,
  all facing the same stretch of street, the way the establishing shot frames them.
  Which way round that reads is not a matter of taste: the houses stand 19 m off the
  centreline on the side (0.849, −0.528), so for a viewer across the road the street
  tangent runs right to left across the frame, and the offsets have to be ordered
  against it.
- **Rock Bottom** is a separate town on the floor of a deep trench *below* Bikini
  Bottom, reached past Jellyfish Fields down the Trench of Advanced Darkness. The
  road hairpins down the trench wall in switchbacks. Down there the sunlight is gone,
  the buildings are dark and angular, the windows and the anglerfish lamps glow, and
  the plants are bioluminescent.
- **The Flying Dutchman's Graveyard** is the wasteland: grey-green waste ground,
  gravestones, scattered wrecks, a stack of hulls piled on top of each other, pools
  of goo, and the Dutchman's own three-masted ship hanging above it.
- Also generated: **Goo Lagoon**, **Jellyfish Fields**, **Kelp Forest**, **Sand
  Mountain** (with a lodge, a chairlift and slalom flags), **Make Out Reef**,
  **Ancient Mariner Valley** (colonnade and a cracked colossus), **Tentacle Acres**,
  **Glove World**, and the industrial quarter.

Canon is genuinely inconsistent about how big the place is — one episode gives the
population as 538, another implies about 50,000; Hillenburg called it a large city
and Squidward calls it a "hick town". So **world size is a setting** (Small / Medium
/ Large, roughly 3 / 4.8 / 6.4 km across) rather than a guess.

### Districts are zoned

Not every region is a place people live, and the generator knows the difference. Each
region carries an explicit build policy that both the road layout and the plot
placement read from, so the two can never drift apart:

| policy | what it gets | regions |
|---|---|---|
| `town` | full street grid and houses | downtown, the outskirts, the industrial quarter |
| `settlement` | its own small grid, its own architecture | Rock Bottom, Tentacle Acres |
| `approach` | one access road that reaches the landmark and stops — no ring, no plots | Goo Lagoon, Glove World, Sand Mountain, Sandy's Treedome |
| `wild` | no local streets and no plots at all | Jellyfish Fields, Kelp Forest, Make Out Reef, Ancient Mariner Valley, the graveyard |

`wild` means nothing is *built* there. It does not mean no tarmac ever crosses the
disc: a route that has somewhere else to be may still pass through, and the Kelp
Forest is the clearest case — of the 808 m of road inside it, 284 m is its own access
track and **475 m is the Sand Mountain road passing through on its way to the
mountain**, which is exactly what a road through a forest looks like.

Measured live in the browser on the shipped seed, before and after zoning:

| region | policy | road m | houses |
|---|---|---|---|
| downtown | `town` | 4361 → 4390 | 121 → **121** |
| industrial | `town` | 988 → 1004 | 38 → **49** |
| Tentacle Acres | `settlement` | 1269 → 1267 | 38 → **38** |
| Rock Bottom | `settlement` | 1556 → 1561 | 21 → **25** |
| Kelp Forest | `wild` | 1973 → 808 | 77 → **2** |
| Goo Lagoon | `approach` | 2069 → 116 | 25 → **0** |
| Glove World | `approach` | 1920 → 302 | 23 → **0** |
| Jellyfish Fields | `wild` | 1713 → 579 | 10 → **0** |
| Ancient Mariner Valley | `wild` | 1110 → 198 | 29 → **0** |
| Make Out Reef | `wild` | 996 → 0 | 44 → **0** |
| Sandy's Treedome | `approach` | 752 → 274 | 14 → **0** |
| Sand Mountain | `approach` | 330 → 0 | 0 → 0 |

Total 27 172 → 19 793 road metres and 767 → 527 houses, with downtown untouched and
the three inhabited places gaining rather than losing. The Kelp Forest's remaining two
are Tentacle Acres houses standing in the overlap of the two discs; counted by the
`regionAt` label the generator itself uses, every non-building region is 0 on every
seed tested.

![Jellyfish Fields](docs/screenshots/jellyfish-fields.png)

Zoning the houses out of Jellyfish Fields immediately exposed the next bug: there were
no jellyfish in it. `createJellyfish` scattered most of them around a hard-coded
`{ x: -352, z: -292 }` with a 210 m spread, while `REGIONS.jellyfish` sits at
(−800, −560) with r = 300 — 522 m away, so the two discs did not even touch
(210 + 300 = 510). It reads the region now instead of repeating its centre.

Every landmark stays reachable — 21 of 22 have their footprint within 20 m of a road
and 17 of those touch one. The exception is the Sand Mountain summit at 420 m, because
it is a mountain peak; the lodge that serves it is 18.5 m from the track, with the
chairlift connecting the two.

---

## What is generated

Everything is derived from the seed — change it and you get a different but equally
coherent town.

**The seabed** is a height field: a broad swell, a bowl the town sits in, ridged
badlands and rock walls ringing the outside, a genuine peak at Sand Mountain, a gouged
trench, and per-region lift and roughness. Roads and plots stamp a "flatten field"
into it, which is then blurred so nothing ends in a hard shelf.

**The buildings** come from eleven parameterised archetypes, weighted per region: ship
anchors, coral tubes, tiki heads, shopfronts, upturned hulls, barrels, bottles, conch
shells, tin-can towers, gabled houses and shell pagodas. Each grows its own doors,
portholes, shutters, flower boxes, porches, chimneys, roof tanks, aerials, fences and
bins.

![A street](docs/screenshots/street.png)

**Traffic** runs on a directed lane graph derived from the roads. Every lane is offset
to the *right* of its direction of travel, so a→b and b→a are separate lanes on
opposite sides and everybody drives on the right. Boatmobiles steer toward a
look-ahead point, which rounds the corners, and slow for whatever is in front of them.
Boat-buses run the same network more slowly.

**Residents.** SpongeBob, Patrick and Squidward are hand-rigged and walk the pavements
from their own front doors — SpongeBob a wavy-edged sponge in shirt, tie and brown
trousers; Patrick a five-pointed starfish in flowered shorts; Squidward a
six-tentacled octopus with the nose. Behind them a crowd of generic fish townsfolk
walks the same network, animated entirely in the vertex shader from a per-instance
walk phase so the whole crowd is one draw call.

**The water column** carries kelp forests (giant kelp in the Kelp Forest, dead grey
growth in the graveyard, glowing growth in the trench), sea grass, coral, anemones,
boulders and sea stacks; jellyfish, fish schools, bubbles and marine snow; and anemone
flower-clouds drifting across the sky.

---

## How it renders

![Rock Bottom](docs/screenshots/rock-bottom.png)

- **One master surface shader.** Every static object shares a single material.
  Identity travels per-vertex: an sRGB colour triple plus a packed (pattern id,
  pattern scale, gloss, detail) attribute. That lets the entire city — roads,
  buildings, landmarks, coral, props — merge into one buffer and draw in a handful of
  calls.
- **Textures are computed, not loaded.** Eighteen procedural patterns run in the
  fragment shader from world-space coordinates: pineapple quilting, plank seams, brick
  courses, cracked stone, riveted metal, rippled sand, coral pores, awning stripes,
  fish-scale shingles, rope, concrete, foliage, moai basalt, paving slabs, grating and
  sponge. The only rasters in the project are the shop signs.
- **Cel shading with adjustable terracing.** Objects get crisp cel bands; the seabed
  gets nearly smooth shading, because a 3° undulation crossing a band threshold
  otherwise paints a hard contour line across the sand.
- **Ink outlines in screen space.** The main pass writes a second attachment holding
  an octahedral-encoded world normal, an "ink id" hashed from the surface colour, and
  linear depth. The composite pass turns those into silhouettes, creases and
  colour-boundary lines, then dissolves them into the murk with distance.
- **Water as a medium.** Per-channel Beer–Lambert absorption plus sun-aligned
  inscatter, a caustic ridge network crawling over up-facing surfaces, radial god rays
  masked to the sky, two-level bloom, a gentle full-frame refraction wobble, filmic
  tone mapping and a vignette.
- **Custom shadow map.** A single orthographic cascade fitted to the town, with the
  casters isolated on their own render layer.

### Performance

Measured with `EXT_disjoint_timer_query_webgl2` — the GPU's own timer, not a frame
counter — on an RTX 4070 Laptop, High preset, camera in the middle of town:
**65 draw calls and 14.9 M triangles per frame** (the shadow pass re-draws the
casters).

| | GPU ms | fps |
|---|---|---|
| 1920×1080 | 4.72 | 212 |
| 1920×1080 × 1.35 render scale — the shipped default | 5.54 | 180 |
| 3840×2160 | 8.47 | 118 |

---

## Layout

```
index.html             loading screen, HUD
serve.js               static server + POST /shot for grabbing frames
vendor/                three.module.js, vendored
src/main.js            renderer, generation pipeline, render loop, UI
src/core/rng.js        seeded PRNG, value noise, fbm, ridged noise
src/core/glsl.js       noise, procedural patterns, water, shadows, toon lighting
src/core/builder.js    turtle-style geometry batcher, primitives, warp, rocks
src/core/materials.js  surface shader generator + every material variant
src/core/signs.js      canvas sign painter
src/core/controls.js   tour spline, free fly, orbit
src/gen/world.js       height field, flatten grid, terrain mesh
src/gen/city.js        road graph, paving, plots, sidewalk furniture
src/gen/buildings.js   the eleven building archetypes
src/gen/landmarks.js   the famous bits of town
src/gen/nature.js      kelp, coral, anemones, boulders, street dressing
src/gen/atmosphere.js  sky, flower clouds, jellyfish, fish, bubbles, goo
src/fx/post.js         G-buffer, ink, god rays, bloom, grade
```

About 10,400 lines of JavaScript and GLSL, excluding the vendored Three.js.

## Console handles

`window.BB` exposes `state`, `U` (shared uniforms), `post`, `renderer`, `scene`,
`camera`, plus `applyTime(t)`, `start(seed)`, `look(px,py,pz,tx,ty,tz)`,
`snap(name)` and `orbit(name,x,y,z,radius,height,n)` — the last two render frames and
POST them to `serve.js`, which is how every geometry bug in the changelog was found.

---

## Gotchas that bit hard (worth not re-introducing)

- **`THREE.Color` converts hex to linear.** The builder stored those linear components
  as bytes and the shader applied sRGB→linear *again*, so every surface was roughly
  `colour^2.2` too dark. Roads sank into the seabed, the Krusty Krab was black, and
  exposure had been cranked to compensate. `Builder.mesh` now calls
  `convertLinearToSRGB()` before writing bytes, and `World.buildTerrain` does the same
  after its linear blends.
- **Triangle winding in the road helpers.** `stripGeo` wound its quads so the surface
  faced *downward*; with front-face culling the entire carriageway was invisible and
  only the pavement whose offsets happened to run the other way survived.
- **Road surfaces need real height.** At ~4.7 m terrain sampling, geometry only 10 cm
  above the ground gets interpolated over. Carriageways sit at +0.40 and pavements at
  +0.86, with skirts dropping their edges into the sand.
- **Torus orientation.** `TorusGeometry` already lies in the XY plane with its axis
  along +Z — it is *already facing forward*, unlike a cylinder or a lathe, whose axis
  is +Y. Adding the usual `rotX(90°)` lays it flat, which is how every porthole on the
  map ended up as a horizontal slot. Use `Builder.ringFace` (upright) or
  `Builder.ringFlat` (lying in XZ) so the orientation is stated, not implied.
- **A feature on a curved body needs that body's radius at the feature's own height,**
  and must be turned to the real surface normal. The pineapple's windows sank halfway
  into the fruit and read as crescents; the hull house's portholes stood vertical on a
  leaning dome, 0.41 m proud at the top and 0.48 m buried at the bottom.
- **Tangents on an ellipse are not the parameter angle.** The Krusty Krab's roof ribs
  used `rotZ(-a)` on an elliptical arch, which fanned them out at the crown. The
  rotation now comes from the real tangent, `atan2(RW·sin a, RH·cos a)`.
- **Front-face-only culling makes an unclosed solid a hole.** A lathe with no bottom
  cap let 1.6 M of 6.7 M test rays see the background straight through the house. Every
  archetype is now scanned for back-face-first rays from 32 directions.
- **A liquid sheet has to close onto the ground.** Cutting the goo wherever a road had
  claimed the seabed left its cut edge hanging up to 9.95 m in the air at half opacity,
  and the ink pass drew that edge as a black line across the lagoon. Roads crossing the
  basin are now stamped above the goo as a causeway, and boundary vertices are planted
  on the seabed at zero opacity.
- **Non-indexed geometry cannot have smooth normals.** `rockGeo` emitted loose
  triangles, so `computeVertexNormals` gave one normal per facet and every rock edge
  was a hard crease the ink pass outlined. Welding the icosahedron took the worst
  normal discontinuity from 105.5° to 0°.

---

## About

An unofficial fan project, made for the fun of the rendering problem. *SpongeBob
SquarePants* is created by Stephen Hillenburg and owned by Nickelodeon; this
repository is not affiliated with or endorsed by them.

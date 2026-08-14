// ---------------------------------------------------------------------------
//  Bikini Bottom — a fully procedural, GPU-shaded cartoon seabed.
// ---------------------------------------------------------------------------

import * as THREE from '../vendor/three.module.js';
import { RNG, clamp, lerp, smoothstep, TAU } from './core/rng.js';
import { Builder } from './core/builder.js';
import {
  U, staticMaterial, terrainMaterial, foliageMaterial, glassMaterial,
  signMaterial, walkerMaterial,
} from './core/materials.js';
import { makeSignTexture } from './core/signs.js';
import { CameraRig } from './core/controls.js';
import { World, REGIONS, setWorldHalf } from './gen/world.js';
import { layoutCity, buildRoads, makePlots, sidewalkPoints } from './gen/city.js';
import { buildPlot } from './gen/buildings.js';
import { buildLandmarks, lampPost } from './gen/landmarks.js';
import { scatterNature, dressStreets } from './gen/nature.js';
import {
  createSky, createFlowerClouds, createJellyfish, createFish,
  createBubbles, createMotes, createGoo,
} from './gen/atmosphere.js';
import { Traffic } from './gen/traffic.js';
import { makeResidents } from './gen/characters.js';
import { PostFX } from './fx/post.js';

/* ============================== settings ================================== */

const SIZE_PRESETS = [
  { name: 'Small', half: 1500, terrainSeg: 384, scatter: 900 },
  { name: 'Medium', half: 2400, terrainSeg: 512, scatter: 1450 },
  { name: 'Large', half: 3200, terrainSeg: 640, scatter: 1950 },
];
const QUALITY_PRESETS = [
  { name: 'Low', res: 0.75, shadow: 1024, kelp: 900, props: 700, grass: 600, folk: 26, cars: 16, fish: 90, jelly: 90, bub: 250, motes: 900, clouds: 60 },
  { name: 'Medium', res: 1.10, shadow: 1536, kelp: 1900, props: 1300, grass: 1200, folk: 60, cars: 40, fish: 180, jelly: 200, bub: 500, motes: 2000, clouds: 100 },
  { name: 'High', res: 1.35, shadow: 2048, kelp: 3200, props: 2200, grass: 2000, folk: 110, cars: 70, fish: 280, jelly: 340, bub: 850, motes: 3600, clouds: 150 },
  { name: 'Ultra', res: 1.75, shadow: 3072, kelp: 5200, props: 3400, grass: 3200, folk: 170, cars: 110, fish: 420, jelly: 520, bub: 1300, motes: 5200, clouds: 210 },
];

const S = {
  seed: 'bikini-bottom',
  size: 1,
  quality: 2,
  res: 1.35,
  density: { bld: 1, kelp: 1, coral: 1, cars: 1, folk: 1, fish: 1, jelly: 1, bub: 1 },
  ink: 1, bloom: 1, god: 1, caustic: 1, sat: 1.2, murk: 1,
  shadows: true, motes: true, motion: true,
  time: 0.36, dayCycle: false,
  fov: 58, sens: 1, flySpeed: 34, invY: false, invX: false,
};

/* ============================== renderer ================================== */

let contextLost = false;
// ?safe=1 is the link the lost-context message offers: smallest world, every
// density back to 1, render scale down — so it fits on whatever got here.
if (new URLSearchParams(location.search).has('safe')) {
  S.size = 0; S.quality = 1; S.res = 1;
  for (const k in S.density) S.density[k] = 1;
}
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: false, powerPreference: 'high-performance',
  stencil: false, alpha: false,
});
if (!renderer.capabilities.isWebGL2) {
  const e = document.getElementById('err');
  e.style.display = 'block';
  e.textContent = 'This scene needs WebGL 2 (multiple render targets). Try a current Chrome, Edge or Firefox.';
  throw new Error('WebGL2 required');
}
/* --------------------------------------------------------------------------
 * Losing the GPU.
 *
 * Measured on an RTX 4070 Laptop: Medium size with every density at 1 already
 * builds 6.03 M vertices and 325 MB of vertex buffers.  Large is 1.78x the area
 * and the density sliders go to 3, so the worst request is several times that —
 * more than the driver will hand out.  The context is then lost, the canvas goes
 * white, and the next frame throws "Error creating WebGL context" from inside
 * Three with no explanation.  There was no handler for any of it.
 *
 * A lost context cannot be repaired from JavaScript here — every buffer, texture
 * and program is gone — so the honest thing is to say what happened and offer a
 * reload at settings that fit, rather than leave a dead white page.
 */
canvas.addEventListener('webglcontextlost', (ev) => {
  ev.preventDefault();                       // stop the default "do not restore"
  contextLost = true;
  const e = document.getElementById('err');
  e.style.display = 'block';
  e.innerHTML =
    '<b>The GPU dropped the scene.</b><br><br>' +
    'That happens when a build asks for more memory than the driver will give — ' +
    'usually a large world with the density sliders turned up.<br><br>' +
    '<a href="?safe=1" style="color:#8fe3ff">Reload at settings that fit</a>';
}, false);
canvas.addEventListener('webglcontextrestored', () => { location.reload(); }, false);

renderer.setPixelRatio(Math.min(devicePixelRatio || 1, S.res));
renderer.setSize(innerWidth, innerHeight, false);
renderer.autoClear = false;
renderer.setClearColor(0x0a3a52, 1);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(S.fov, innerWidth / innerHeight, 0.6, 5200);
U.uFar.value = camera.far;

const post = new PostFX(renderer,
  Math.floor(innerWidth * renderer.getPixelRatio()),
  Math.floor(innerHeight * renderer.getPixelRatio()));
post.godStrength = 1;
post.uComp.uFar.value = camera.far;

/* --------------------------- shadow map (custom) -------------------------- */
let SHADOW_SIZE = 2048;
let shadowRT = null;
const shadowCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4200);
shadowCam.layers.set(1);
const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });

function makeShadowRT(size) {
  if (shadowRT) { shadowRT.dispose(); shadowRT.depthTexture?.dispose(); }
  SHADOW_SIZE = size;
  shadowRT = new THREE.WebGLRenderTarget(size, size, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true,
  });
  shadowRT.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  shadowRT.depthTexture.minFilter = THREE.NearestFilter;
  shadowRT.depthTexture.magFilter = THREE.NearestFilter;
  U.uShadowMap.value = shadowRT.depthTexture;
  U.uShadowTexel.value = 1 / size;
}
makeShadowRT(2048);

// the shadow volume follows the camera so a 3 km world still gets crisp shadows
let shadowHalf = 420;
function renderShadow() {
  if (!S.shadows) { U.uShadowOn.value = 0; return; }
  U.uShadowOn.value = 1;
  const dir = U.uSunDir.value;
  const cx = camera.position.x, cz = camera.position.z;
  const cy = state.world ? state.world.height(cx, cz) : 0;
  shadowCam.left = -shadowHalf; shadowCam.right = shadowHalf;
  shadowCam.top = shadowHalf; shadowCam.bottom = -shadowHalf;
  // snap to texel grid, otherwise the shadows crawl as the camera moves
  const texel = (shadowHalf * 2) / SHADOW_SIZE;
  const sx = Math.round(cx / texel) * texel, sz = Math.round(cz / texel) * texel;
  shadowCam.position.set(sx - dir.x * 1400, cy - dir.y * 1400, sz - dir.z * 1400);
  shadowCam.up.set(0, 1, 0);
  if (Math.abs(dir.y) > 0.995) shadowCam.up.set(0, 0, 1);
  shadowCam.lookAt(sx, cy, sz);
  shadowCam.updateMatrixWorld(true);
  shadowCam.updateProjectionMatrix();
  U.uShadowMat.value.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);

  scene.overrideMaterial = depthOnly;
  renderer.setRenderTarget(shadowRT);
  renderer.clear(true, true, false);
  renderer.render(scene, shadowCam);
  scene.overrideMaterial = null;
  renderer.setRenderTarget(null);
}

/* ============================ time of day ================================= */

const SKY_KEY = [
  [0.00, 0xff9a5c, 0x2f7f9e, 0x1d5f80, 0x06283c, 0x1d4a54, 1.35, 0.55, 0.85],
  [0.14, 0xffc07a, 0x49b6d8, 0x2a86ae, 0x0a3a58, 0x27606a, 1.10, 0.85, 0.35],
  [0.35, 0xfff2c4, 0x5fd8ef, 0x2496c6, 0x0b4c72, 0x2e737e, 0.95, 1.10, 0.00],
  [0.55, 0xfffbe8, 0x74e4f6, 0x35a6d2, 0x0d5680, 0x347f8a, 0.88, 1.25, 0.00],
  [0.76, 0xffd08a, 0x59c4e2, 0x2f8fbc, 0x0a4468, 0x2b6c78, 1.05, 0.95, 0.20],
  [0.90, 0xff7f4c, 0x2d7a9c, 0x1b5c7e, 0x05243a, 0x1b4652, 1.40, 0.50, 0.80],
  [1.00, 0xff9a5c, 0x2f7f9e, 0x1d5f80, 0x06283c, 0x1d4a54, 1.35, 0.55, 0.85],
];
const _cA = new THREE.Color(), _cB = new THREE.Color();
function lerpKey(t, idx, out) {
  let i = 0;
  while (i < SKY_KEY.length - 2 && SKY_KEY[i + 1][0] < t) i++;
  const a = SKY_KEY[i], b = SKY_KEY[i + 1];
  const k = clamp((t - a[0]) / (b[0] - a[0] || 1), 0, 1);
  if (out) { _cA.setHex(a[idx]); _cB.setHex(b[idx]); return out.copy(_cA).lerp(_cB, k); }
  return lerp(a[idx], b[idx], k);
}

function applyTime() {
  const t = S.time;
  const el = Math.sin(t * Math.PI) * 0.92 + 0.06;
  const az = 0.9 + t * 2.4;
  U.uSunDir.value.set(
    -Math.cos(el * 1.35) * Math.sin(az),
    -Math.max(0.10, Math.sin(el * 1.35)),
    -Math.cos(el * 1.35) * Math.cos(az)).normalize();
  lerpKey(t, 1, U.uSunColor.value);
  lerpKey(t, 2, U.uSkyColor.value);
  lerpKey(t, 3, U.uHorizonColor.value);
  lerpKey(t, 4, U.uDeepColor.value);
  lerpKey(t, 5, U.uAmbGround.value);
  U.uMurk.value = lerpKey(t, 6) * S.murk;
  U.uCaustic.value = lerpKey(t, 7) * S.caustic;
  U.uNight.value = lerpKey(t, 8);
  post.uComp.uSunColor.value.copy(U.uSunColor.value);
  post.godStrength = S.god * lerp(0.7, 1.35, Math.sin(t * Math.PI));
}

/* ============================== generation ================================ */

const state = {
  landmarks: [], meshes: [], world: null, city: null, plots: [], rig: null, traffic: null,
  residents: [], stats: '',
};

function disposeWorld() {
  if (state.traffic) { state.traffic.dispose(); state.traffic = null; }
  for (const m of state.meshes) {
    scene.remove(m);
    m.traverse?.((o) => {
      if (o.geometry) o.geometry.dispose();
      const mat = o.material;
      if (mat && mat !== sharedStatic && mat !== sharedWalker) {
        if (mat.uniforms?.map?.value) mat.uniforms.map.value.dispose();
        mat.dispose();
      }
    });
    if (m.geometry && !m.isGroup) m.geometry.dispose();
  }
  state.meshes.length = 0;
  state.landmarks.length = 0;
  state.residents.length = 0;
}

// materials shared across rebuilds so the residents/vehicles keep one program
const sharedStatic = staticMaterial();
const sharedWalker = walkerMaterial();

function addMesh(m, caster = false) {
  scene.add(m);
  state.meshes.push(m);
  if (caster) { m.layers.enable(1); m.traverse?.((o) => o.layers.enable(1)); }
  return m;
}

/* --------------------------------------------------------------------------
 * Fitting the request into the GPU.
 *
 * Baseline, measured on this scene rather than assumed: Medium size with every
 * density at 1 produces 6.03 M vertices and 325 MB of vertex buffers, i.e. about
 * 54 bytes a vertex once position, normal, colour and the packed material
 * attribute are counted.  Roughly a third of that is terrain and roads, which
 * scale with the mesh resolution; the rest is scattered content, which scales
 * with the world's area and with the density sliders.
 *
 * A budget of 13 M vertices is about 700 MB of buffers, which leaves room for
 * the render targets and the shadow map on a laptop GPU.  Beyond that the driver
 * starts refusing allocations and the context is lost.  Large with every slider
 * at 3 predicts ~29 M, which is exactly the build that died.
 *
 * When the request does not fit, the scatter densities are scaled down to fit
 * and the HUD says so.  Silently building less than was asked for would read as
 * "the sliders do nothing".
 */
const VERT_BUDGET = 13e6;
const BASE = { verts: 6.03e6, seg: 512, half: 2400, terrainShare: 0.35 };

function predictVerts(size, density) {
  const segK = (size.terrainSeg / BASE.seg) ** 2;
  const areaK = (size.half / BASE.half) ** 2;
  // weighted by how much each slider actually contributes to the vertex count
  const W = { bld: 2.6, kelp: 1.5, coral: 1.2, folk: 0.3, cars: 0.3, fish: 0.2, jelly: 0.2, bub: 0.1 };
  let num = 0, den = 0;
  for (const k in W) { num += W[k] * (density[k] ?? 1); den += W[k]; }
  const d = num / den;
  return BASE.verts * (BASE.terrainShare * segK + (1 - BASE.terrainShare) * areaK * d);
}

/** scale the scatter densities so the build fits; returns a note, or null */
function fitToBudget(size, density) {
  const want = predictVerts(size, density);
  if (want <= VERT_BUDGET) return null;
  const floor = predictVerts(size, {});                 // everything at 1
  if (floor >= VERT_BUDGET) {
    for (const k in density) density[k] = Math.min(density[k], 0.6);
    return `world too large for this GPU — densities held at 0.6`;
  }
  // solve for the uniform factor that lands on the budget
  let lo = 0.15, hi = 1;
  const scaled = (f) => {
    const d = {}; for (const k in density) d[k] = 1 + (density[k] - 1) * f;
    return d;
  };
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (predictVerts(size, scaled(mid)) > VERT_BUDGET) hi = mid; else lo = mid;
  }
  const d = scaled(lo);
  const before = { ...density };
  for (const k in density) density[k] = +d[k].toFixed(2);
  const worst = Math.max(...Object.keys(density).map(k => before[k]));
  return `${Math.round(want / 1e6)} M vertices requested, ${Math.round(VERT_BUDGET / 1e6)} M fits — ` +
    `densities scaled ${worst}× → ${Math.max(...Object.values(density))}×`;
}

function* generator(seedStr) {
  const rng = new RNG(seedStr);
  const size = SIZE_PRESETS[S.size];
  const q = QUALITY_PRESETS[S.quality];
  const fitNote = fitToBudget(size, S.density);
  if (fitNote) console.warn('[bikini bottom] ' + fitNote);
  state.fitNote = fitNote;
  setWorldHalf(size.half);
  worldHalf = size.half;
  camera.far = size.half * 2.2;
  camera.updateProjectionMatrix();
  U.uFar.value = camera.far;
  post.uComp.uFar.value = camera.far;

  const world = new World(rng.next() * 4294967296, { scale: size.half / 2400 });
  state.world = world;

  const bStatic = new Builder('static');
  const bKelp = new Builder('kelp');
  const signBatch = [], glassBatch = [], gooBatch = [];
  const ctx = {
    sign(lines, opts, pos, rotY, width, offset) { signBatch.push({ lines, opts, pos, rotY, width, offset }); },
    glass(geometry, position, colour, opacity) { glassBatch.push({ geometry, position, colour, opacity }); },
    goo(spec) { gooBatch.push(spec); },
  };

  // the graveyard keeps its own grey-green pall instead of being washed cyan
  U.uFogPatch.value.set(REGIONS.graveyard.x, REGIONS.graveyard.z, 460, 0.9);
  U.uFogPatchColor.value.setHex(0x6a7a5e);

  yield ['charting Bikini Bottom', 0.03];

  yield ['laying out Conch Street', 0.08];
  const city = layoutCity(world, rng.fork(1));
  state.city = city;

  yield ['building the landmarks', 0.16];
  state.landmarks = buildLandmarks(bStatic, world, city, rng.fork(2), ctx);

  yield ['grading the ground', 0.30];
  world.smoothFlat(4);
  for (const n of city.nodes) n.y = world.height(n.x, n.z);

  yield ['paving the roads', 0.33];
  buildRoads(bStatic, world, city);

  yield ['zoning the plots', 0.38];
  const plots = makePlots(world, city, rng.fork(3), S.density.bld);
  state.plots = plots;

  yield [`raising ${plots.length} buildings`, 0.40];
  const plotRng = rng.fork(4);
  const SHOPS = ['FRESH KELP', 'BUBBLES', 'CORAL CO.', 'SEA SHELLS', 'ANCHOR & CO',
    'THE REEF', 'BARNACLE BAR', 'SALTY SNACKS', 'DEEP FRIED', 'NET GAINS',
    'KELP SHAKE', 'SHELL CITY', 'SANDY BAR', 'TIDE & CO', 'THE GALLEY',
    'GRANDMA’S', 'SEA PONY', 'PEARL’S', 'ABRASIVE', 'MUSSEL BEACH'];
  for (let i = 0; i < plots.length; i += 24) {
    for (let k = i; k < Math.min(i + 24, plots.length); k++) {
      buildPlot(bStatic, plots[k], plotRng, (worldPos, matrix, w) => {
        const name = SHOPS[(plotRng.next() * SHOPS.length) | 0];
        const rotY = Math.atan2(matrix.elements[8], matrix.elements[10]);
        signBatch.push({
          lines: [name],
          opts: {
            w: 512, h: 150, shape: plotRng.bool(0.5) ? 'round' : 'plank',
            bg: plotRng.pick(['#f6ecd0', '#2f6f9e', '#e8483c', '#ffd447', '#2fa08a']),
            border: '#2b1a10', ink: plotRng.bool(0.5) ? '#2b1a10' : '#fdf6e6',
          },
          pos: [worldPos.x, worldPos.y, worldPos.z], rotY, width: Math.min(w, 9),
        });
      });
    }
    yield [`raising ${plots.length} buildings`, 0.40 + 0.18 * (i / plots.length)];
  }

  yield ['planting the kelp forest', 0.60];
  scatterNature(bStatic, bKelp, world, rng.fork(5), {
    kelp: Math.round(q.kelp * S.density.kelp),
    props: Math.round(q.props * S.density.coral),
    grass: Math.round(q.grass * S.density.kelp),
    radius: size.scatter,
  });

  yield ['setting out lamp posts', 0.70];
  dressStreets(bStatic, world, sidewalkPoints(world, city, rng.fork(6)), rng.fork(7), lampPost);

  yield ['pouring the sand', 0.74];
  const terrainIt = world.buildTerrain(size.terrainSeg);
  let tRes = terrainIt.next();
  while (!tRes.done) {
    yield ['pouring the sand', 0.74 + tRes.value * 0.12];
    tRes = terrainIt.next();
  }
  addMesh(new THREE.Mesh(tRes.value, terrainMaterial()));
  const terrainGeo = tRes.value;

  yield ['welding it all together', 0.87];
  const cityGeo = bStatic.build();
  addMesh(new THREE.Mesh(cityGeo, sharedStatic), true);
  const kelpGeo = bKelp.build();
  addMesh(new THREE.Mesh(kelpGeo, foliageMaterial()));

  yield ['painting the signs', 0.90];
  for (const s of signBatch) {
    const tex = makeSignTexture(s.lines, s.opts);
    const aspect = tex.image.height / tex.image.width;
    const g = new THREE.PlaneGeometry(s.width, s.width * aspect);
    const m = new THREE.Mesh(g, signMaterial(tex, { emissive: 0.35 }));
    const off = s.offset ?? 0.34;
    m.position.set(s.pos[0] + Math.sin(s.rotY) * off, s.pos[1], s.pos[2] + Math.cos(s.rotY) * off);
    m.rotation.y = s.rotY;
    addMesh(m);
  }
  for (const gl of glassBatch) {
    const m = new THREE.Mesh(gl.geometry, glassMaterial(gl.colour, gl.opacity));
    m.position.copy(gl.position);
    m.renderOrder = 6;
    addMesh(m);
  }
  // the goo needs the height field: it is clipped to the hollow it sits in and
  // to the flatten field, so it stops at the shoreline instead of flooding the
  // roads.  Returns null when a pool's footprint is all road or all dry land.
  for (const gs of gooBatch) { const g = createGoo(gs, world, plots); if (g) addMesh(g); }

  yield ['filling the water column', 0.93];
  addMesh(createSky());
  addMesh(createFlowerClouds(rng.fork(8), q.clouds));
  addMesh(createJellyfish(world, rng.fork(9), Math.round(q.jelly * S.density.jelly)));
  addMesh(createFish(world, rng.fork(10), Math.round(q.fish * S.density.fish)));
  addMesh(createBubbles(world, rng.fork(11), Math.round(q.bub * S.density.bub)));
  if (S.motes) addMesh(createMotes(rng.fork(12), q.motes, 240));

  yield ['starting the boat traffic', 0.96];
  state.traffic = new Traffic({
    world, city, rng: rng.fork(13),
    staticMat: sharedStatic, walkerMat: sharedWalker,
    counts: {
      cars: Math.round(q.cars * S.density.cars),
      folk: Math.round(q.folk * S.density.folk),
    },
  });
  for (const m of state.traffic.meshes) addMesh(m, true);

  yield ['waking the neighbours', 0.98];
  {
    const residents = makeResidents(sharedStatic);
    // start each of them outside their own front door
    const homes = ['SpongeBob', 'Patrick', 'Squidward'].map((n) =>
      state.landmarks.find(l => l.name.toLowerCase().includes(n.toLowerCase())));
    residents.forEach((r, i) => {
      addMesh(r.group, true);
      const home = homes.find(h => h && h.name.toLowerCase().includes(r.name.toLowerCase()));
      state.traffic.addHero(r, {
        near: home ? { x: home.x, z: home.z } : null,
        speed: r.name === 'Patrick' ? 1.15 : r.name === 'Squidward' ? 1.45 : 1.85,
        phaseRate: r.name === 'SpongeBob' ? 9.5 : r.name === 'Patrick' ? 5.4 : 6.4,
        ride: 0.9,
      });
      state.residents.push(r);
    });
  }

  yield ['charting the tour', 0.99];
  if (!state.rig) state.rig = new CameraRig(camera, canvas, world);
  state.rig.world = world;
  state.rig.buildTour(state.landmarks);
  state.rig.tourT = 0;
  state.rig.mode = 'tour';
  state.rig.blend = 1;
  state.rig.blendTo = null;
  applyCameraSettings();

  const tri = (cityGeo.index.count + terrainGeo.index.count + kelpGeo.index.count) / 3;
  state.stats = `${SIZE_PRESETS[S.size].name} · ${(tri / 1000) | 0}k tris · ${plots.length} buildings\n` +
    `${state.traffic.cars.length} boats · ${state.traffic.folk.length + 3} residents` +
    (state.fitNote ? `\n⚠ ${state.fitNote}` : '');

  yield ['done', 1];
}

let worldHalf = 2400;

/* ================================== UI ==================================== */

const el = (id) => document.getElementById(id);
let uiHidden = false, wantShot = false;

function bindSlider(id, vid, get, set, fmt = (v) => v.toFixed(2)) {
  const s = el(id), v = el(vid);
  if (!s) return;
  s.value = get();
  if (v) v.textContent = fmt(parseFloat(s.value));
  s.addEventListener('input', () => {
    const x = parseFloat(s.value);
    set(x);
    if (v) v.textContent = fmt(x);
  });
}

function applyCameraSettings() {
  camera.fov = S.fov;
  camera.updateProjectionMatrix();
  if (state.rig) {
    state.rig.sensitivity = S.sens;
    state.rig.invertY = S.invY;
    state.rig.invertX = S.invX;
    state.rig.speed = S.flySpeed;
  }
}

function buildLandmarkList() {
  const box = el('lmlist');
  box.innerHTML = '';
  state.landmarks.filter(Boolean).forEach((l, i) => {
    const b = document.createElement('button');
    b.className = 'lm';
    b.textContent = (i < 9 ? `${i + 1}. ` : '') + l.name;
    b.title = l.short || '';
    b.onclick = () => { state.rig.flyTo(l); showPlace(l); };
    box.appendChild(b);
  });
}

let placeTimer = 0;
function showPlace(l) {
  const p = el('place');
  p.innerHTML = l ? `${l.name}${l.short ? `<small>${l.short}</small>` : ''}` : '';
  p.classList.toggle('on', !!l);
  placeTimer = l ? 3.6 : 0;
}

function seg(selector, attr, get, set) {
  const btns = [...document.querySelectorAll(selector)];
  const sync = () => btns.forEach(b => b.classList.toggle('on', +b.dataset[attr] === get()));
  btns.forEach(b => b.onclick = () => { set(+b.dataset[attr]); sync(); });
  sync();
  return sync;
}

function toggle(id, label, get, set) {
  const b = el(id);
  const sync = () => { b.textContent = `${label}: ${get() ? 'on' : 'off'}`; b.classList.toggle('on', get()); };
  b.onclick = () => { set(!get()); sync(); };
  sync();
}

function wireUI() {
  el('seedin').value = S.seed;
  el('regen').onclick = () => start(el('seedin').value.trim() || 'bikini-bottom');
  el('rand').onclick = () => {
    const w = ['krabby', 'patty', 'jellyfish', 'plankton', 'bubble', 'kelp', 'reef', 'anchor',
      'goo', 'chum', 'conch', 'squid', 'coral', 'tide', 'barnacle', 'trench', 'dutchman'];
    const s = `${w[(Math.random() * w.length) | 0]}-${(Math.random() * 9999) | 0}`;
    el('seedin').value = s;
    start(s);
  };

  el('mTour').onclick = () => state.rig.setMode('tour');
  el('mFly').onclick = () => state.rig.setMode('fly');
  el('mOrbit').onclick = () => state.rig.setMode('orbit');

  bindSlider('sFov', 'vFov', () => S.fov, (v) => { S.fov = v; applyCameraSettings(); }, v => v.toFixed(0));
  bindSlider('sSens', 'vSens', () => S.sens, (v) => { S.sens = v; applyCameraSettings(); }, v => v.toFixed(2));
  bindSlider('sFly', 'vFly', () => S.flySpeed, (v) => { S.flySpeed = v; applyCameraSettings(); }, v => v.toFixed(0));
  toggle('bInvY', 'Invert Y', () => S.invY, (v) => { S.invY = v; applyCameraSettings(); });
  toggle('bInvX', 'Invert X', () => S.invX, (v) => { S.invX = v; applyCameraSettings(); });

  seg('[data-size]', 'size', () => S.size, (v) => { S.size = v; start(S.seed); });
  for (const [id, key] of [['sBld', 'bld'], ['sKelp', 'kelp'], ['sCoral', 'coral'],
  ['sCars', 'cars'], ['sFolk', 'folk'], ['sFish', 'fish'], ['sJelly', 'jelly'], ['sBub', 'bub']]) {
    bindSlider(id, 'v' + id.slice(1), () => S.density[key], (v) => { S.density[key] = v; });
  }

  const qSync = seg('[data-q]', 'q', () => S.quality, (v) => {
    S.quality = v;
    S.res = QUALITY_PRESETS[v].res;
    el('sRes').value = S.res; el('vRes').textContent = S.res.toFixed(2);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, S.res));
    makeShadowRT(QUALITY_PRESETS[v].shadow);
    onResize();
    start(S.seed);
  });
  void qSync;

  bindSlider('sRes', 'vRes', () => S.res, (v) => {
    S.res = v;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, v));
    onResize();
  });
  bindSlider('sInk', 'vInk', () => S.ink, (v) => { S.ink = v; post.uComp.uInk.value = v; });
  bindSlider('sBloom', 'vBloom', () => S.bloom, (v) => { S.bloom = v; post.uComp.uBloom.value = v; });
  bindSlider('sGod', 'vGod', () => S.god, (v) => { S.god = v; applyTime(); });
  bindSlider('sCaus', 'vCaus', () => S.caustic, (v) => { S.caustic = v; applyTime(); });
  bindSlider('sSat', 'vSat', () => S.sat, (v) => { S.sat = v; post.uComp.uSat.value = v; });
  toggle('bShadow', 'Shadows', () => S.shadows, (v) => { S.shadows = v; });
  toggle('bMotes', 'Motes', () => S.motes, (v) => { S.motes = v; start(S.seed); });
  toggle('bAnim', 'Motion', () => S.motion, (v) => {
    S.motion = v;
    if (state.traffic) state.traffic.enabled = v;
  });

  bindSlider('sTime', 'vTime', () => S.time, (v) => { S.time = v; applyTime(); });
  bindSlider('sFog', 'vFog', () => S.murk, (v) => { S.murk = v; applyTime(); });
  toggle('bDay', 'Cycle', () => S.dayCycle, (v) => { S.dayCycle = v; });

  el('bShot').onclick = () => { wantShot = true; };
  el('bHelp').onclick = () => {
    const b = el('bl');
    b.style.display = b.style.display === 'block' ? 'none' : 'block';
  };
  el('fold').onclick = () => {
    const p = el('tl');
    p.classList.toggle('min');
    el('fold').textContent = p.classList.contains('min') ? '▸' : '▾';
  };

  addEventListener('keydown', (e) => {
    const t = document.activeElement;
    if (t && t.tagName === 'INPUT') return;
    if (e.code === 'KeyH') {
      uiHidden = !uiHidden;
      el('hud').style.opacity = uiHidden ? '0' : '1';
      el('hud').style.pointerEvents = uiHidden ? 'none' : '';
    }
    if (e.code === 'KeyP') wantShot = true;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 9 && state.landmarks[n - 1] && !e.metaKey && !e.ctrlKey) {
      state.rig.flyTo(state.landmarks[n - 1]);
      showPlace(state.landmarks[n - 1]);
    }
  });
  el('seedin').addEventListener('keydown', (e) => {
    if (e.code === 'Enter') start(el('seedin').value.trim() || 'bikini-bottom');
    e.stopPropagation();
  });
}

/* =============================== main loop ================================ */

function onResize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio();
  post.setSize(Math.floor(w * pr), Math.floor(h * pr));
}
addEventListener('resize', onResize);

const clock = new THREE.Clock();
const sunUV = new THREE.Vector2(0.5, 0.5);
const _sunWorld = new THREE.Vector3();
const _fwd = new THREE.Vector3();
let fpsAcc = 0, fpsN = 0, fpsTimer = 0, ready = false;

function frame() {
  if (contextLost) return;             // the handler has already explained why
  requestAnimationFrame(frame);
  renderFrame(Math.min(clock.getDelta(), 0.06));
}

function renderFrame(dt) {
  const t = clock.elapsedTime;
  U.uTime.value = t;
  if (!ready) return;

  if (S.dayCycle) {
    S.time = (S.time + dt * 0.01) % 1;
    el('sTime').value = S.time;
    el('vTime').textContent = S.time.toFixed(2);
    applyTime();
  }

  state.rig.update(dt, t);
  U.uCamPos.value.copy(camera.position);
  camera.updateMatrixWorld();

  if (state.traffic && S.motion) state.traffic.update(dt);

  // shadow volume tightens up when close to the ground, widens when flying high
  shadowHalf = clamp(260 + (camera.position.y - (state.world?.height(camera.position.x, camera.position.z) ?? 0)) * 1.9, 260, 1500);

  _sunWorld.copy(U.uSunDir.value).multiplyScalar(-1800).add(camera.position);
  const p = _sunWorld.clone().project(camera);
  sunUV.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
  camera.getWorldDirection(_fwd);
  const facing = -U.uSunDir.value.dot(_fwd);
  const visible = smoothstep(-0.05, 0.45, facing) * (p.z < 1 ? 1 : 0) *
    smoothstep(1.6, 0.6, Math.hypot(sunUV.x - 0.5, sunUV.y - 0.5) * 2);

  renderShadow();
  renderer.setRenderTarget(post.rtScene);
  renderer.clear(true, true, false);
  renderer.render(scene, camera);
  post.render(sunUV, visible, t);

  if (wantShot) {
    wantShot = false;
    try {
      const a = document.createElement('a');
      a.href = renderer.domElement.toDataURL('image/png');
      a.download = `bikini-bottom-${S.seed}-${Date.now()}.png`;
      a.click();
    } catch (e) { console.warn('screenshot failed', e); }
  }

  if (placeTimer > 0) {
    placeTimer -= dt;
    if (placeTimer <= 0) el('place').classList.remove('on');
  } else if (state.rig.mode === 'tour') {
    const near = state.rig.nearest(state.landmarks.filter(Boolean));
    const p2 = el('place');
    if (near && !p2.innerHTML.startsWith(near.name)) {
      p2.innerHTML = `${near.name}${near.short ? `<small>${near.short}</small>` : ''}`;
      p2.classList.add('on');
    } else if (!near) p2.classList.remove('on');
  }

  fpsAcc += dt; fpsN++; fpsTimer += dt;
  if (fpsTimer > 0.5) {
    const here = state.world ? (state.world.regionAt(camera.position.x, camera.position.z) || '') : '';
    const label = here && REGIONS[here] ? REGIONS[here].label
      : (here === 'trench' ? 'Trench of Advanced Darkness' : 'open water');
    el('fps').innerHTML = `<b>${Math.round(fpsN / fpsAcc)} fps</b> · ${label}`;
    fpsAcc = 0; fpsN = 0; fpsTimer = 0;
  }
}

/* ============================ boot / rebuild ============================== */

let building = false;
function start(seedStr) {
  if (building) return;
  building = true;
  S.seed = seedStr;
  ready = false;
  const boot = el('boot');
  boot.classList.remove('gone');
  el('bar').firstElementChild.style.width = '0%';
  el('hud').classList.remove('on');

  disposeWorld();

  const gen = generator(seedStr);
  const step = () => {
    // a hidden tab is throttled to one tick per second, so do far more work
    // per tick there; a visible tab keeps a small budget so the bar animates
    const budget = document.hidden ? 400 : 10;
    const t0 = performance.now();
    let res;
    do {
      res = gen.next();
      if (res.done) break;
      const [label, prog] = res.value;
      el('btask').textContent = label;
      el('bar').firstElementChild.style.width = `${Math.round(prog * 100)}%`;
    } while (performance.now() - t0 < budget && !res.done);

    if (res.done) {
      el('seedlbl').textContent = S.seed;
      el('stats').textContent = state.stats;
      buildLandmarkList();
      applyTime();
      ready = true;
      building = false;
      setTimeout(() => { boot.classList.add('gone'); el('hud').classList.add('on'); }, 240);
    } else if (document.hidden) setTimeout(step, 0);
    else requestAnimationFrame(step);
  };
  if (document.hidden) setTimeout(step, 0);
  else requestAnimationFrame(step);
}

applyTime();
start(S.seed);
const waitReady = setInterval(() => { if (state.rig) { clearInterval(waitReady); wireUI(); } }, 60);
frame();

window.BB = {
  S, state, U, post, renderer, scene, camera, applyTime, start, THREE, REGIONS,
  get worldHalf() { return worldHalf; },
  isReady: () => ready,
  tick: (dt = 0.016) => renderFrame(dt),
  look(px, py, pz, tx, ty, tz) {
    const r = state.rig;
    r.mode = 'fly'; r.blend = 1; r.blendTo = null;
    r.pos.set(px, py, pz);
    const d = new THREE.Vector3(tx - px, ty - py, tz - pz).normalize();
    r.yaw = Math.atan2(-d.x, -d.z);
    r.pitch = Math.asin(clamp(d.y, -1, 1));
    r.vel.set(0, 0, 0);
  },
  /** orbit a point and save `count` shots around it, for close inspection */
  async orbit(name, cx, cy, cz, dist, height, count = 4, pitchAt = 0.4) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      this.look(cx + Math.sin(a) * dist, cy + height, cz + Math.cos(a) * dist,
        cx, cy + height * pitchAt, cz);
      renderFrame(0.05); renderFrame(0.05); renderFrame(0.05);
      out.push(await this.snap(`${name}-${i}`, 1200));
    }
    return out;
  },

  /** axis-aligned bounds of a mesh in world space, for sanity checks */
  bounds(mesh) {
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox.clone();
    mesh.updateMatrixWorld(true);
    b.applyMatrix4(mesh.matrixWorld);
    return { min: b.min.toArray().map(v => +v.toFixed(2)), max: b.max.toArray().map(v => +v.toFixed(2)) };
  },

  async snap(name = 'latest', width = 1400) {
    renderFrame(0.016);
    const src = renderer.domElement;
    const c = document.createElement('canvas');
    c.width = width; c.height = Math.round(width * src.height / src.width);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    const res = await fetch(`/shot?name=${encodeURIComponent(name)}`,
      { method: 'POST', body: c.toDataURL('image/png') });
    return res.text();
  },
};

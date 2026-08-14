// ---------------------------------------------------------------------------
//  Everything that moves in the water column: the sky (which is of course also
//  water), anemone flower-clouds, jellyfish, fish, bubbles and marine snow.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { Builder, Prim, lathe } from '../core/builder.js';
import { U, creatureMaterial, bubbleMaterial } from '../core/materials.js';
import { NOISE, WATER } from '../core/glsl.js';
import { TAU, smoothstep } from '../core/rng.js';
import { REGIONS } from './world.js';

/** turn a built geometry into an instanced one with per-instance attributes */
export function toInstanced(geo, count, attrs) {
  const ig = new THREE.InstancedBufferGeometry();
  ig.index = geo.index;
  for (const name in geo.attributes) ig.setAttribute(name, geo.attributes[name]);
  for (const name in attrs) {
    const { size, array } = attrs[name];
    ig.setAttribute(name, new THREE.InstancedBufferAttribute(array, size));
  }
  ig.instanceCount = count;
  ig.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  ig.boundingBox = new THREE.Box3(new THREE.Vector3(-1e5, -1e5, -1e5), new THREE.Vector3(1e5, 1e5, 1e5));
  return ig;
}

/* ================================== SKY =================================== */

export function createSky() {
  const geo = new THREE.SphereGeometry(1, 40, 26);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: Object.assign({}, U),
    vertexShader: `
      out vec3 vDir;
      void main(){
        vDir = position;
        vec4 mv = viewMatrix * vec4(position*2100.0 + cameraPosition, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: `
      precision highp float;
      layout(location = 0) out vec4 fragColor;
      layout(location = 1) out vec4 gBuf;
      in vec3 vDir;
      ${NOISE}
      ${WATER}
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;

        // water column: bright near the surface, deep teal toward the floor
        vec3 col = mix(uHorizonColor, uSkyColor, smoothstep(-0.02, 0.62, h));
        col = mix(uDeepColor, col, smoothstep(-0.55, 0.02, h));
        col = mix(col, uSkyColor*1.28, smoothstep(0.72, 1.0, h));

        // the sun, seen through a few hundred metres of ocean
        float s = max(dot(d, -uSunDir), 0.0);
        col += uSunColor * pow(s, 1400.0) * 12.0;
        col += uSunColor * pow(s, 26.0) * 0.55;
        col += uSunColor * pow(s, 4.0) * 0.16;

        // cartoon shafts fanning out from it
        float ang = atan(d.x - (-uSunDir.x), d.z - (-uSunDir.z));
        float rays = 0.5 + 0.5*sin(ang*9.0 + uTime*0.10);
        rays *= 0.5 + 0.5*sin(ang*4.0 - uTime*0.07);
        col += uSunColor * rays * pow(s, 3.0) * 0.30;

        // surface caustic shimmer overhead
        float up = smoothstep(0.35, 1.0, h);
        vec2 sp = d.xz/max(h,0.25)*26.0;
        float w = fbm2b(sp*0.10 + uTime*0.03, 3);
        float net = pow(1.0-abs(fbm2b(sp*0.16 + w*1.5, 3)*2.0-1.0), 7.0);
        col += uSunColor * net * up * 0.55 * uCaustic;

        // faint particulate haze
        col *= 0.97 + 0.06*fbm2b(d.xz*4.0 + uTime*0.01, 3);

        fragColor = vec4(col, 1.0);
        gBuf = vec4(0.5, 0.5, 0.0, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/* =========================== FLOWER CLOUDS ================================ */

export function createFlowerClouds(rng, count = 120) {
  const b = new Builder('flower');
  // one flower: a ring of rounded petals around a domed centre
  const petals = 7;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * TAU;
    b.identity();
    b.translate(Math.cos(a) * 1.0, 0, Math.sin(a) * 1.0);
    b.scale(0.78, 0.42, 0.78);
    b.sph(1.0, 0xffffff, { p: 0, s: 1, g: 0.25, d: 0.35 }, 12, 8);
  }
  b.identity(); b.scale(0.95, 0.5, 0.95);
  b.sph(1.0, 0xfff6e0, { p: 0, s: 1, g: 0.3, d: 0.3 }, 14, 9);
  const geo = b.build();

  const inst = new Float32Array(count * 4);
  const origin = new Float32Array(count * 3);
  const tint = new Float32Array(count * 3);
  const tints = [
    [1.0, 1.0, 1.0], [0.97, 0.99, 1.0], [1.0, 0.94, 0.96],
    [0.94, 0.99, 1.0], [1.0, 0.98, 0.90],
  ];
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, TAU);
    const r = 160 + Math.sqrt(rng.next()) * 1500;
    origin[i * 3] = Math.cos(a) * r;
    // clear of the rock walls, which climb to ~240 at the rim of the bowl
    origin[i * 3 + 1] = 210 + rng.range(0, 230) + r * 0.09;
    origin[i * 3 + 2] = Math.sin(a) * r;
    inst[i * 4] = rng.next();
    inst[i * 4 + 1] = rng.range(9, 30);
    inst[i * 4 + 2] = rng.next();
    inst[i * 4 + 3] = rng.next();
    const t = rng.pick(tints);
    tint[i * 3] = t[0]; tint[i * 3 + 1] = t[1]; tint[i * 3 + 2] = t[2];
  }
  const ig = toInstanced(geo, count, {
    ainst: { size: 4, array: inst },
    aorigin: { size: 3, array: origin },
    atint: { size: 3, array: tint },
  });
  const mesh = new THREE.Mesh(ig, creatureMaterial(2));
  mesh.frustumCulled = false;
  mesh.renderOrder = -900;
  return mesh;
}

/* ============================== JELLYFISH ================================= */

export function createJellyfish(world, rng, count = 340) {
  const b = new Builder('jelly');
  // bell (y in 0..1) then tentacles hanging into negative y
  b.identity();
  b.mesh(lathe([[0.02, 1.0], [0.45, 0.96], [0.78, 0.80], [0.97, 0.50],
  [1.0, 0.18], [0.92, 0.03], [0.80, 0.0]], 20), 0xffffff, { p: 0, s: 1, g: 0.4, d: 0.3 });
  // frilly skirt
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    b.identity();
    b.translate(Math.cos(a) * 0.86, 0.02, Math.sin(a) * 0.86);
    b.scale(0.26, 0.16, 0.26);
    b.sph(1.0, 0xffffff, { p: 0, s: 1, g: 0.4, d: 0.3 }, 8, 6);
  }
  // tentacles
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3;
    const rr = 0.30 + (i % 3) * 0.18;
    const len = 1.4 + (i % 4) * 0.55;
    const seg = 6;
    for (let k = 0; k < seg; k++) {
      const t = k / seg;
      b.identity();
      b.translate(Math.cos(a) * rr * (1 - t * 0.4), -len * t - len / seg / 2, Math.sin(a) * rr * (1 - t * 0.4));
      b.mesh(Prim.cyl(0.055 * (1 - t * 0.7), 0.07 * (1 - t * 0.6), len / seg * 1.1, 4),
        0xffffff, { p: 0, s: 1, g: 0.4, d: 0.3 });
    }
  }
  const geo = b.build();

  const inst = new Float32Array(count * 4);
  const origin = new Float32Array(count * 3);
  const tint = new Float32Array(count * 3);
  const palette = [
    [1.00, 0.72, 0.85],   // classic pink
    [1.00, 0.62, 0.78],
    [0.75, 0.86, 1.00],
    [1.00, 0.86, 0.55],
    [0.80, 1.00, 0.86],
    [0.86, 0.72, 1.00],
  ];
  // Read the region rather than repeating its centre.  This used to be a
  // hard-coded { x: -352, z: -292 } with a 210 m spread, while REGIONS.jellyfish
  // is at (-800, -560) with r = 300 — 522 m away, so the two discs did not even
  // touch (210 + 300 = 510) and the region named after jellyfish had none over
  // it at all.  It only became obvious once the houses were zoned out of the
  // fields and there was nothing left to look at.
  const jf = REGIONS.jellyfish;
  for (let i = 0; i < count; i++) {
    let x, z;
    if (i < count * 0.62) {                    // most of them over Jellyfish Fields
      const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * jf.r * 0.92;
      x = jf.x + Math.cos(a) * r; z = jf.z + Math.sin(a) * r;
    } else {
      const a = rng.range(0, TAU), r = 80 + Math.sqrt(rng.next()) * 700;
      x = Math.cos(a) * r; z = Math.sin(a) * r;
    }
    const ground = world.height(x, z);
    origin[i * 3] = x;
    origin[i * 3 + 1] = ground + rng.range(6, 46);
    origin[i * 3 + 2] = z;
    inst[i * 4] = rng.next();
    inst[i * 4 + 1] = rng.range(0.8, 2.4);
    inst[i * 4 + 2] = rng.next();
    inst[i * 4 + 3] = rng.next();
    const t = rng.pickW([[palette[0], 5], [palette[1], 3], [palette[2], 1.4],
    [palette[3], 1.2], [palette[4], 1], [palette[5], 1]]);
    tint[i * 3] = t[0]; tint[i * 3 + 1] = t[1]; tint[i * 3 + 2] = t[2];
  }
  const ig = toInstanced(geo, count, {
    ainst: { size: 4, array: inst },
    aorigin: { size: 3, array: origin },
    atint: { size: 3, array: tint },
  });
  const mat = creatureMaterial(0);
  mat.transparent = true;
  mat.depthWrite = true;
  const mesh = new THREE.Mesh(ig, mat);
  mesh.frustumCulled = false;
  return mesh;
}

/* ================================= FISH =================================== */

export function createFish(world, rng, count = 260) {
  const b = new Builder('fish');
  b.identity();
  b.scale(0.55, 0.75, 1.0);
  b.mesh(lathe([[0.02, -1.0], [0.30, -0.55], [0.52, 0.05], [0.40, 0.55],
  [0.20, 0.85], [0.02, 1.0]], 12), 0xffffff, { p: 9, s: 3, g: 0.45, d: 0.5 });
  // tail
  b.identity(); b.translate(0, 0, -1.05); b.scale(0.12, 1, 1);
  b.mesh(Prim.cone(0.55, 0.9, 5), 0xffffff, { p: 0, s: 1, g: 0.4, d: 0.4 });
  // dorsal + side fins
  b.identity(); b.translate(0, 0.42, -0.1); b.scale(0.08, 1, 1);
  b.mesh(Prim.cone(0.34, 0.7, 4), 0xffffff, { p: 0, s: 1, g: 0.4, d: 0.4 });
  for (const s of [-1, 1]) {
    b.identity(); b.translate(s * 0.28, -0.02, 0.15); b.rotZ(s * 0.7); b.scale(1, 0.1, 1);
    b.mesh(Prim.cone(0.26, 0.5, 4), 0xffffff, { p: 0, s: 1, g: 0.4, d: 0.4 });
  }
  // eyes
  for (const s of [-1, 1]) {
    b.identity(); b.translate(s * 0.20, 0.14, 0.52);
    b.sph(0.12, 0xffffff, { p: 0, s: 1, g: 0.8, d: 0.1 }, 8, 6);
    b.identity(); b.translate(s * 0.22, 0.14, 0.60);
    b.sph(0.06, 0x1a1a1a, { p: 0, s: 1, g: 0.9, d: 0.1 }, 6, 5);
  }
  const geo = b.build();

  const inst = new Float32Array(count * 4);
  const origin = new Float32Array(count * 3);
  const tint = new Float32Array(count * 3);
  const palette = [
    [1.0, 0.78, 0.35], [1.0, 0.55, 0.45], [0.55, 0.85, 1.0],
    [0.70, 1.0, 0.75], [1.0, 0.72, 0.88], [0.95, 0.95, 0.6], [0.75, 0.72, 1.0],
  ];
  // fish travel in schools: pick a few centres and cluster around them
  const schools = 26;
  const centres = [];
  for (let i = 0; i < schools; i++) {
    const a = rng.range(0, TAU), r = 60 + Math.sqrt(rng.next()) * 620;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    centres.push([x, world.height(x, z) + rng.range(8, 40), z, rng.pick(palette)]);
  }
  for (let i = 0; i < count; i++) {
    const c = centres[i % schools];
    origin[i * 3] = c[0] + rng.gauss() * 9;
    origin[i * 3 + 1] = c[1] + rng.gauss() * 5;
    origin[i * 3 + 2] = c[2] + rng.gauss() * 9;
    inst[i * 4] = rng.next();
    inst[i * 4 + 1] = rng.range(0.7, 1.9);
    inst[i * 4 + 2] = rng.next();
    inst[i * 4 + 3] = rng.next();
    const t = c[3];
    const j = rng.range(0.88, 1.12);
    tint[i * 3] = t[0] * j; tint[i * 3 + 1] = t[1] * j; tint[i * 3 + 2] = t[2] * j;
  }
  const ig = toInstanced(geo, count, {
    ainst: { size: 4, array: inst },
    aorigin: { size: 3, array: origin },
    atint: { size: 3, array: tint },
  });
  const mesh = new THREE.Mesh(ig, creatureMaterial(1));
  mesh.frustumCulled = false;
  return mesh;
}

/* ================================ BUBBLES ================================= */

export function createBubbles(world, rng, count = 900) {
  const geo = new THREE.SphereGeometry(1, 10, 8);
  const inst = new Float32Array(count * 4);
  const origin = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 700;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    origin[i * 3] = x;
    origin[i * 3 + 1] = world.height(x, z) + rng.range(0, 6);
    origin[i * 3 + 2] = z;
    inst[i * 4] = rng.next();
    inst[i * 4 + 1] = rng.range(0.10, 0.55);
    inst[i * 4 + 2] = rng.range(0.4, 1.3);
    inst[i * 4 + 3] = rng.range(0.4, 2.6);
  }
  const ig = toInstanced(geo, count, {
    ainst: { size: 4, array: inst },
    aorigin: { size: 3, array: origin },
  });
  const mesh = new THREE.Mesh(ig, bubbleMaterial());
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

/* ============================= MARINE SNOW ================================ */

export function createMotes(rng, count = 4500, radius = 220) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rng.range(-radius, radius);
    pos[i * 3 + 1] = rng.range(-radius * 0.5, radius * 0.5);
    pos[i * 3 + 2] = rng.range(-radius, radius);
    seed[i] = rng.next();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aseed', new THREE.BufferAttribute(seed, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 2);

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: Object.assign({}, U, { uRadius: { value: radius } }),
    vertexShader: `
      attribute float aseed;
      out float vA;
      uniform float uRadius; uniform float uTime; uniform vec3 uCamPos;
      void main(){
        vec3 p = position;
        p.y += sin(uTime*0.25 + aseed*40.0)*3.0 + uTime*0.35*(0.4+aseed);
        p.x += sin(uTime*0.13 + aseed*22.0)*2.5;
        p.z += cos(uTime*0.11 + aseed*17.0)*2.5;
        // wrap into a box that follows the camera
        vec3 rel = p - uCamPos;
        rel = mod(rel + uRadius, 2.0*uRadius) - uRadius;
        vec4 mv = viewMatrix*vec4(uCamPos + rel, 1.0);
        float d = -mv.z;
        vA = smoothstep(3.0, 22.0, d) * smoothstep(uRadius, uRadius*0.45, d) * (0.35+0.65*aseed);
        gl_PointSize = (1.5 + aseed*3.5) * (240.0/max(d,1.0));
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      precision highp float;
      layout(location = 0) out vec4 fragColor;
      layout(location = 1) out vec4 gBuf;
      in float vA;
      uniform vec3 uSkyColor;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float m = smoothstep(0.5, 0.06, length(c));
        if(m*vA < 0.004) discard;
        fragColor = vec4(uSkyColor*1.6 + 0.25, m*vA*0.55);
        gBuf = vec4(0.5,0.5,0.0,1.0);
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 12;
  return pts;
}

/* ============================== GOO SURFACE =============================== */

// How the goo meets the world.  Depths in metres, claims in flatten weight.
const GOO_FEATHER = 1.4;    // depth over which the shoreline fades to nothing
const GOO_MIN_D = 0.10;     // shallower than this is wet beach, not lagoon
const GOO_CLAIM = 0.34;     // flatten weight at which the ground is road/plot
const GOO_FREE = 0.05;      // ...and where it is unambiguously open seabed
const GOO_TUCK = 2.5;       // how far the fading edge may dip toward the ground
const GOO_COVER = 0.18;     // if less of the footprint than this is under the
//                             goo, the pool has missed its hollow entirely

/**
 * Build the goo as a surface that follows the real hollow, not a flat disc.
 *
 * It used to be `CircleGeometry(1, 72)` scaled to the footprint and parked at
 * one Y.  At Goo Lagoon that is a 428 x 368 m ellipse at y = -23.53, and
 * measurement says 25.2% of that footprint is seabed ABOVE -23.53 (dry beach it
 * flooded anyway) while 40.0% of it is road: the carriageway measured at
 * (-655.4, -25.8, 587.8) sits 2.3 m UNDER the plane, so the street network was
 * genuinely submerged rather than merely painted over.
 *
 * So: sample a grid over the footprint, keep a cell only where the seabed is
 * really below the goo level and the flatten field (`world._flatAt`, the grid
 * roads and plots stamp and `smoothFlat` blurs) has not claimed the ground, and
 * feather both edges.  The road comes out as a causeway.
 */
function gooSurface(spec, world, plots) {
  // ~4 m cells, which is the flatten grid's own CELL, but never fewer than 10
  // across so the 14-32 m graveyard pools stay round
  const step = Math.min(4.0, Math.max(0.9, Math.min(spec.rx, spec.rz) / 22));
  const nx = Math.max(10, Math.ceil((spec.rx * 2) / step));
  const nz = Math.max(10, Math.ceil((spec.rz * 2) / step));
  const W = nx + 1, H = nz + 1;
  const N = W * H;
  const ht = new Float32Array(N);      // seabed height at the sample
  const claim = new Float32Array(N);   // flatten weight: 1 = road/plot centre
  const rim = new Float32Array(N);     // elliptical footprint fade, 0 outside
  const px = new Float32Array(N), pz = new Float32Array(N);

  // plots never reach the flatten field — makePlots only calls world.reserve —
  // so building footprints are claimed here directly.  28 of them stand inside
  // the Goo Lagoon ellipse.
  const near = [];
  for (const p of plots || []) {
    const r = Math.max(p.w, p.d) * 0.5 + 4;
    if (Math.abs(p.x - spec.x) < spec.rx + r + 16 && Math.abs(p.z - spec.z) < spec.rz + r + 16)
      near.push({ x: p.x, z: p.z, r });
  }

  let inside = 0;
  for (let j = 0; j < H; j++) {
    const lz = -spec.rz + (2 * spec.rz * j) / nz;
    for (let i = 0; i < W; i++) {
      const lx = -spec.rx + (2 * spec.rx * i) / nx;
      const k = j * W + i;
      px[k] = lx; pz[k] = lz;
      const er = Math.hypot(lx / spec.rx, lz / spec.rz);
      if (er > 1) continue;
      rim[k] = 1 - smoothstep(0.90, 1.0, er);
      ht[k] = world.height(spec.x + lx, spec.z + lz);
      const f = world._flatAt(spec.x + lx, spec.z + lz);
      claim[k] = f ? f.w : 0;
      for (const p of near) {
        const pd = Math.hypot(spec.x + lx - p.x, spec.z + lz - p.z);
        if (pd < p.r + 14) claim[k] = Math.max(claim[k], 1 - smoothstep(p.r, p.r + 14, pd));
      }
      inside++;
    }
  }
  if (!inside) return null;

  // how much of the footprint the given level actually covers
  const covered = (level) => {
    let n = 0;
    for (let k = 0; k < N; k++) if (rim[k] > 0 && level - ht[k] > GOO_MIN_D) n++;
    return n / inside;
  };
  let level = spec.y;
  if (covered(level) < GOO_COVER) {
    // graceful degradation: a small pool whose hollow has drifted out from
    // under it fills to its own 35th percentile instead of vanishing
    const hs = [];
    for (let k = 0; k < N; k++) if (rim[k] > 0) hs.push(ht[k]);
    hs.sort((a, b) => a - b);
    level = Math.max(level, hs[Math.floor(hs.length * 0.35)] + 0.35);
  }

  const pos = [], wet = [], dep = [], idx = [];
  const vid = new Int32Array(N).fill(-1);
  const ok = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    // The claim is no longer a hard cut, only a feather.  Cutting the sheet
    // wherever a road or plot had stamped the ground carved holes in the middle
    // of deep water, and the edge of each hole had to fall to the seabed — a
    // near-vertical skirt whose silhouette the ink pass drew as a hard black
    // line straight across the lagoon.  Roads across the basin are now stamped
    // above the goo (World.roadFloor), so `level - ht > GOO_MIN_D` excludes the
    // causeway on its own and every remaining boundary is a real shoreline,
    // where the drop is GOO_MIN_D and the skirt is centimetres tall.
    ok[k] = (rim[k] > 0 && level - ht[k] > GOO_MIN_D) ? 1 : 0;
  }
  // Which kept vertices are on the cut edge.  This has to be decided from the
  // quads, not from the feather: a quad survives only when all four of its
  // corners are ok, so the outermost surviving vertex is one full cell inside
  // the fade and still carries w ~ 0.66 — far above the 0.55 where the old tuck
  // ramp began, which is why it received exactly zero tuck.  Measured on the
  // lagoon: 390 of 582 boundary vertices hung more than a metre in the air and
  // the worst hung 9.95 m, at an alpha of 0.504.  A boundary vertex is now put
  // on the seabed and made fully transparent, so the sheet closes onto the
  // ground and simply fades out instead of ending in a half-opaque cliff.
  const edge = new Uint8Array(N);
  for (let j = 0; j < nz + 1; j++) {
    for (let i = 0; i < nx + 1; i++) {
      const k = j * W + i;
      if (!ok[k]) continue;
      const n = [i > 0 ? k - 1 : -1, i < nx ? k + 1 : -1,
        j > 0 ? k - W : -1, j < nz ? k + W : -1];
      for (const q of n) if (q < 0 || !ok[q]) { edge[k] = 1; break; }
    }
  }
  const emit = (k) => {
    if (vid[k] >= 0) return vid[k];
    const d = level - ht[k];
    // 1 in open goo, 0 against the beach, the kerb of a road, or the rim
    let w = Math.min(smoothstep(0, GOO_FEATHER, d),
      1 - smoothstep(GOO_FREE, GOO_CLAIM, claim[k]), rim[k]);
    let y = level - Math.min(d - 0.06, GOO_TUCK) * (1 - smoothstep(0, 0.55, w));
    let dd = d;
    if (edge[k]) { y = ht[k] + 0.04; w = 0; dd = 0; }
    const v = pos.length / 3;
    pos.push(px[k], y - spec.y, pz[k]);
    wet.push(w);
    dep.push(dd);
    vid[k] = v;
    return v;
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k00 = j * W + i, k10 = k00 + 1, k01 = k00 + W, k11 = k01 + 1;
      if (!(ok[k00] && ok[k10] && ok[k01] && ok[k11])) continue;
      const a = emit(k00), b = emit(k01), c = emit(k11), d = emit(k10);
      idx.push(a, b, c, a, c, d);      // wound CCW seen from above, normal +Y
    }
  }
  if (!idx.length) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('awet', new THREE.BufferAttribute(new Float32Array(wet), 1));
  geo.setAttribute('adepth', new THREE.BufferAttribute(new Float32Array(dep), 1));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  geo.computeBoundingSphere();
  geo.userData.goo = { cells: idx.length / 6, footprint: inside, level };
  return geo;
}

export function createGoo(spec, world, plots) {
  const geo = gooSurface(spec, world, plots);
  if (!geo) return null;               // the hollow is entirely road or dry land
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: Object.assign({}, U),
    vertexShader: `
      attribute float awet; attribute float adepth;
      out vec3 vW; out float vWet; out float vDepth;
      uniform float uTime;
      void main(){
        vec4 w = modelMatrix*vec4(position,1.0);
        // the swell is damped by awet, so the sheet cannot heave itself over
        // the beach or over the kerb of the causeway it has just been cut to
        w.y += (sin(w.x*0.10 + uTime*0.8)*0.35 + cos(w.z*0.13 - uTime*0.6)*0.30)*awet;
        vW = w.xyz; vWet = awet; vDepth = adepth;
        gl_Position = projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      precision highp float;
      layout(location = 0) out vec4 fragColor;
      layout(location = 1) out vec4 gBuf;
      in vec3 vW; in float vWet; in float vDepth;
      uniform float uFar;
      ${NOISE}
      ${WATER}
      void main(){
        vec3 V = normalize(uCamPos - vW);
        float d = length(uCamPos - vW);
        vec2 q = vW.xz*0.05;
        float sw = fbm2b(q + uTime*0.05, 4);
        float n = fbm2b(q*1.7 + sw*1.2 - uTime*0.03, 4);
        vec3 base = mix(vec3(0.34,0.80,0.14), vec3(0.62,1.00,0.22), n);
        base = mix(base, vec3(0.92,1.05,0.48), pow(1.0-abs(n*2.0-1.0), 8.0)*0.9);
        // scummy foam collects where the goo runs thin — which is now the real
        // contour of the hollow, not the rim of a perfect ellipse — and along
        // every cut edge, so the causeway gets a tide line too
        float shore = max(1.0 - smoothstep(0.30, 2.6, vDepth),
                          1.0 - smoothstep(0.15, 0.85, vWet));
        base = mix(base, vec3(0.95,1.02,0.72), shore*0.70);
        vec3 N = normalize(vec3(sin(vW.x*0.10+uTime*0.8)*0.10, 1.0, cos(vW.z*0.13-uTime*0.6)*0.10));
        float f = pow(1.0-abs(dot(N,V)), 3.0);
        float sp = pow(max(dot(reflect(-V,N), -uSunDir),0.0), 50.0);
        vec3 col = base*(0.75+0.5*max(dot(N,-uSunDir),0.0)) + uSunColor*sp*1.2 + uSkyColor*f*0.5;
        col = waterMedium(col, d, vW, -V);
        // Beer-Lambert through the goo instead of the old flat 0.90-1.00 alpha,
        // which was opaque, drawn last and over everything: a film of it shows
        // the sand and the kerb underneath, ten metres of it does not.  Peaks
        // at ~0.76 + fresnel, so it never erases what is below it.
        float thick = 1.0 - exp(-vDepth*0.42);
        float a = (0.14 + 0.62*thick + f*0.14 + shore*0.08) * vWet;
        if (a < 0.05) discard;       // keeps the feathered edge out of the ink pass
        fragColor = vec4(col, a);
        // The ink id has to fade in with the alpha.  The goo is clipped to a 4 m
        // grid, so its outline is a staircase; writing its own id (0.42) at every
        // fragment the sheet touches made the composite draw a colour-boundary
        // line along that staircase, and the shore came out as a hard black
        // zig-zag even where the goo itself was invisibly thin.  Below a
        // discernible thickness the sheet now declares itself as seabed (0.5),
        // so no boundary exists to outline.
        float inkId = mix(0.5, 0.42, smoothstep(0.16, 0.46, a));
        gBuf = vec4(0.5,0.5,inkId, clamp(d/uFar,0.0,1.0));
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  // the surface is built in metres about its own centre, so no scale here —
  // scaling it would shear the terrain-clipped shoreline off the terrain
  m.position.set(spec.x, spec.y, spec.z);
  m.renderOrder = 5;
  return m;
}

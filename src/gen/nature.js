// ---------------------------------------------------------------------------
//  Seabed flora — kelp forests, sea grass, coral heads, anemones and boulders.
//  Kelp goes into its own batch so the vertex shader can sway it with the
//  current; everything rigid joins the main static batch.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { Prim, lathe, rockGeo, tweak, ribbon } from '../core/builder.js';
import { REGIONS } from './world.js';
import { TAU, lerp, clamp, smoothstep } from '../core/rng.js';

const KELP_COLORS = [0x3f9a3a, 0x57ad42, 0x2f8a4a, 0x6fbf4a, 0x8a9a2f, 0x4a8f6a];
const RED_KELP = [0xb5544a, 0xa8446f, 0x8f4a8a];
const CORAL_COLORS = [0xff8a6b, 0xff6b9a, 0xffb84d, 0xb98ad8, 0x6fd8c8, 0xf2d15c, 0xff5f7e];

/* -------------------------------- kelp ----------------------------------- */

// Blade shapes are shared and cached: a kelp forest is tens of thousands of
// leaves, so each one is a 6-triangle ribbon rather than a squashed cylinder.
const BLADE = { LONG: 0, MED: 1, SHORT: 2 };
const bladeGeo = (kind) => kind === BLADE.LONG ? ribbon(1, 0.16, 3, 0.55, 0.7)
  : kind === BLADE.MED ? ribbon(1, 0.22, 3, 0.75, 0.5)
    : ribbon(1, 0.30, 2, 0.35, 0.35);

function kelpStalk(b, rng, height, thick, color) {
  // more segments on a tall plant, or a 58 m giant kelp gets a blade pair
  // only every five metres and reads as a bare pole
  const seg = Math.max(5, Math.min(24, Math.round(height / 2.5)));
  const lean = rng.range(-0.10, 0.10);
  const P = { p: 12, s: 2.2, g: 0.22, d: 0.7 };
  let r = thick;
  for (let i = 0; i < seg; i++) {
    const t = i / seg, t1 = (i + 1) / seg;
    const r1 = thick * (1 - t1 * 0.62);
    b.push();
    b.translate(Math.sin(t * 4.2) * height * 0.025 + lean * height * t,
      height * t + (height / seg) * 0.5, Math.cos(t * 3.1) * height * 0.02);
    b.rotY(t * 2.4); b.rotZ(lean * 0.6);
    b.mesh(Prim.tube(r1, r, height / seg * 1.1, 5), tweak(color, 0, 0, t * 0.06), P);
    b.pop();

    // paired blades, each with a little gas bladder at its base
    if (i > 0) {
      for (const s of [-1, 1]) {
        // capped: a blade is a leaf, not a sail — scaling it by the full
        // stalk height gave giant kelp nine-metre leaves
        const bl = Math.min(2.4, height * rng.range(0.16, 0.30));
        b.push();
        b.translate(lean * height * t, height * t, 0);
        b.rotY(t * 3.1 + (s > 0 ? 0 : Math.PI) + rng.range(-0.5, 0.5));
        b.rotX(-rng.range(0.35, 0.85));
        b.scale(bl * 0.55, bl, bl * 0.55);
        b.mesh(bladeGeo(i % 3), tweak(color, 0, 0.04, 0.06), { p: 12, s: 2.6, g: 0.24, d: 0.75 });
        b.pop();
      }
    }
    r = r1;
  }
  // crown
  const crown = rng.int(3, 5);
  for (let i = 0; i < crown; i++) {
    const bl = Math.min(2.6, height * rng.range(0.18, 0.30));
    b.push();
    b.translate(lean * height, height * 0.94, 0);
    b.rotY((i / crown) * TAU + rng.range(0, 1));
    b.rotX(-rng.range(0.5, 1.2));
    b.scale(bl * 0.55, bl, bl * 0.55);
    b.mesh(bladeGeo(BLADE.LONG), tweak(color, 0, 0.05, 0.10), { p: 12, s: 2.6, g: 0.24, d: 0.75 });
    b.pop();
  }
  b.push(); b.translate(lean * height, height, 0);
  b.sph(thick * 1.5, tweak(color, 0, 0, 0.10), { p: 12, s: 3, g: 0.3, d: 0.6 }, 6, 5);
  b.pop();
}

function seaGrassClump(b, rng, color) {
  const n = rng.int(7, 12);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), rr = rng.range(0, 0.85);
    const h = rng.range(1.0, 3.4);
    b.push();
    b.translate(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    b.rotY(rng.range(0, TAU)); b.rotZ(rng.gauss() * 0.30);
    b.scale(h * 0.34, h, h * 0.34);
    b.mesh(bladeGeo(i % 3), tweak(color, 0, 0, rng.range(-0.08, 0.10)),
      { p: 12, s: 3, g: 0.2, d: 0.7 });
    b.pop();
  }
  if (rng.bool(0.3)) {
    const a = rng.range(0, TAU);
    b.push();
    b.translate(Math.cos(a) * 0.5, 0.75, Math.sin(a) * 0.5);
    b.mesh(Prim.tube(0.035, 0.045, 1.5, 4), tweak(color, 0, 0, -0.05), { p: 12, s: 4, g: 0.2, d: 0.7 });
    b.translate(0, 0.85, 0);
    b.sph(0.17, rng.pick([0xff9ad5, 0xffd447, 0xfdf6e6, 0xff8a6b]), { p: 0, s: 1, g: 0.3, d: 0.4 }, 6, 4);
    b.pop();
  }
}

/* -------------------------------- coral ---------------------------------- */

function coralFan(b, rng, size, color) {
  const layers = rng.int(3, 5);
  for (let l = 0; l < layers; l++) {
    const t = l / layers;
    b.push();
    b.translate(0, size * (0.35 + t * 0.75), 0);
    b.rotY(l * 1.1);
    b.scale(1, 1, 0.16);
    b.mesh(Prim.torus(size * (0.7 - t * 0.28), size * 0.11, 6, 14, Math.PI * 1.25), color,
      { p: 7, s: 1.4, g: 0.14, d: 1 });
    b.pop();
  }
  b.push(); b.translate(0, size * 0.2, 0);
  b.cyl(size * 0.12, size * 0.2, size * 0.4, 8, tweak(color, 0, -0.1, -0.1), { p: 7, s: 1.6, g: 0.1, d: 1 });
  b.pop();
}

function staghorn(b, rng, size, color, depth = 0, dir = null) {
  const d = dir || new THREE.Vector3(0, 1, 0);
  const len = size * (depth === 0 ? 1 : 0.62);
  const r = size * 0.14 * (1 - depth * 0.22);
  b.push();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  b.m.multiply(new THREE.Matrix4().makeRotationFromQuaternion(q));
  b.translate(0, len / 2, 0);
  b.mesh(Prim.cyl(r * 0.7, r, len, 7), tweak(color, 0, 0, depth * 0.05), { p: 7, s: 1.6, g: 0.12, d: 1 });
  b.translate(0, len / 2, 0);
  if (depth < 3) {
    const branches = rng.int(2, 3);
    for (let i = 0; i < branches; i++) {
      const nd = new THREE.Vector3(rng.gauss() * 0.9, 1, rng.gauss() * 0.9).normalize();
      staghorn(b, rng, size * 0.68, color, depth + 1, nd);
    }
  } else {
    b.sph(r * 1.3, tweak(color, 0, 0.1, 0.12), { p: 7, s: 2, g: 0.2, d: 1 }, 8, 6);
  }
  b.pop();
}

function brainCoral(b, rng, size, color) {
  const g = rockGeo(size, rng.int(0, 999), 2, 0.16, 0.72);
  b.push(); b.translate(0, size * 0.62, 0);
  b.mesh(g, color, { p: 7, s: 2.6, g: 0.12, d: 1 });
  b.pop();
}

function tubeCoral(b, rng, size, color) {
  const n = rng.int(4, 8);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), rr = rng.range(0, size * 0.5);
    const h = size * rng.range(0.7, 1.7);
    b.push();
    b.translate(Math.cos(a) * rr, h / 2, Math.sin(a) * rr);
    b.rotZ(rng.gauss() * 0.2); b.rotX(rng.gauss() * 0.2);
    b.mesh(lathe([[size * 0.1, 0], [size * 0.19, h * 0.55], [size * 0.26, h],
    [size * 0.20, h * 0.98]], 10), color, { p: 7, s: 1.8, g: 0.15, d: 1 });
    b.pop();
  }
}

function anemone(b, rng, size, color) {
  b.push(); b.translate(0, size * 0.25, 0);
  b.mesh(lathe([[size * 0.34, 0], [size * 0.5, size * 0.3], [size * 0.36, size * 0.6]], 12),
    tweak(color, 0, -0.2, -0.1), { p: 7, s: 2.2, g: 0.15, d: 1 });
  b.pop();
  const n = rng.int(14, 22);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.gauss() * 0.2;
    const rr = size * rng.range(0.18, 0.42);
    const h = size * rng.range(0.5, 1.0);
    b.push();
    b.translate(Math.cos(a) * rr, size * 0.75, Math.sin(a) * rr);
    b.rotZ(-Math.cos(a) * 0.55); b.rotX(Math.sin(a) * 0.55);
    b.mesh(Prim.capsule(size * 0.07, h, 3, 6), tweak(color, 0, 0.1, 0.1), { p: 0, s: 1, g: 0.4, d: 0.4 });
    b.pop();
  }
}

/* ------------------------------ scattering -------------------------------- */

/* ------------------------------ scattering -------------------------------- */

/** what grows where */
const BIOME = {
  kelpForest: { kelp: 3.4, giant: 0.75, grass: 1.6, coral: 0.6, palette: 'green' },
  jellyfish: { kelp: 1.5, giant: 0.10, grass: 2.0, coral: 1.4, palette: 'bright' },
  reef: { kelp: 0.5, giant: 0.02, grass: 0.8, coral: 3.2, palette: 'bright' },
  gooLagoon: { kelp: 0.25, giant: 0.0, grass: 0.5, coral: 0.5, palette: 'bright' },
  graveyard: { kelp: 0.35, giant: 0.0, grass: 0.3, coral: 0.6, palette: 'dead' },
  mariner: { kelp: 0.6, giant: 0.05, grass: 0.8, coral: 0.9, palette: 'muted' },
  sandMountain: { kelp: 0.05, giant: 0.0, grass: 0.1, coral: 0.15, palette: 'muted' },
  trench: { kelp: 0.4, giant: 0.05, grass: 0.3, coral: 1.0, palette: 'glow' },
  rockBottom: { kelp: 0.3, giant: 0.0, grass: 0.2, coral: 0.8, palette: 'glow' },
  downtown: { kelp: 0.10, giant: 0.0, grass: 0.35, coral: 0.15, palette: 'bright' },
  acres: { kelp: 0.5, giant: 0.0, grass: 1.0, coral: 0.4, palette: 'bright' },
  industrial: { kelp: 0.35, giant: 0.0, grass: 0.4, coral: 0.3, palette: 'muted' },
  gloveWorld: { kelp: 0.3, giant: 0.0, grass: 0.6, coral: 0.4, palette: 'bright' },
  treedome: { kelp: 0.6, giant: 0.0, grass: 0.9, coral: 0.5, palette: 'bright' },
  outskirts: { kelp: 1.0, giant: 0.06, grass: 1.0, coral: 1.0, palette: 'bright' },
};

const PALETTES = {
  bright: CORAL_COLORS,
  muted: [0xc9a58c, 0xb0967f, 0xa8b09a, 0xc0a8b0, 0xd0bb92],
  dead: [0x8f8f7a, 0x7d8574, 0x9a9384, 0x6f7566, 0xa8a08c],
  glow: [0x6fe8d8, 0x8f7ce8, 0x4ad0ff, 0xff7ab0, 0x7cf2a0],
  green: [0x4f9e3c, 0x6fbf4a, 0x8ac45a, 0x3f8f5a],
};
const KELP_PALETTES = {
  bright: KELP_COLORS, green: KELP_COLORS,
  muted: [0x7a8a5a, 0x6f7f52, 0x8a8a4a],
  dead: [0x7a7a66, 0x8a8574, 0x6d6f5c],
  glow: [0x2f6f8a, 0x3f5f8f, 0x4a7f8a],
};

export function scatterNature(bStatic, bKelp, world, rng, opts = {}) {
  const R = opts.radius ?? 1450;
  const kelpTarget = opts.kelp ?? 3200;
  const propTarget = opts.props ?? 2200;
  const grassTarget = opts.grass ?? 2000;

  bKelp.declareExtra('asway', 4, [0, 0, 1, 0]);

  const biomeAt = (x, z) => BIOME[world.regionAt(x, z) || 'outskirts'] || BIOME.outskirts;

  /* ---- kelp ---- */
  let placed = 0, tries = 0;
  while (placed < kelpTarget && tries < kelpTarget * 8) {
    tries++;
    const a = rng.range(0, TAU);
    const rr = Math.sqrt(rng.next()) * R;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const bi = biomeAt(x, z);
    // thinner where the town is dense, thicker out in the wild
    const dens = bi.kelp * (0.35 + 0.65 * smoothstep(180, 620, Math.hypot(x, z)));
    if (rng.next() > clamp(dens, 0, 1)) continue;
    if (!world.isFree(x, z, 2.2)) continue;
    const n = world.normal(x, z);
    if (n.y < 0.80) continue;
    const y = world.height(x, z);

    const giant = rng.bool(bi.giant);
    const h = giant ? rng.range(30, 58) : rng.range(5, 16);
    const pal = KELP_PALETTES[bi.palette] || KELP_COLORS;
    const col = rng.bool(0.12) ? rng.pick(RED_KELP) : rng.pick(pal);
    world.reserve(x, z, giant ? 3.2 : 1.7, 'kelp');

    bKelp.identity();
    bKelp.translate(x, y - 0.3, z);
    bKelp.rotY(rng.range(0, TAU));
    bKelp.extra('asway', rng.next(), rng.range(0.5, 1.2) * (giant ? 0.7 : 1), h, rng.range(0, TAU));
    // stalk radius must be capped: h*0.036 on a 58 m giant kelp is a
    // two-metre-thick trunk
    kelpStalk(bKelp, rng, h, Math.min(0.34, h * rng.range(0.020, 0.036)), col);
    placed++;
  }

  /* ---- Kelp Forest, densified ----
   * The scatter above samples uniformly over the whole 1450 m disc, so even at
   * the forest's 3.4x weight it lands roughly one plant per 25 m and the
   * "forest" reads as bare sand with poles in it.  This second pass targets the
   * region itself: 310 m radius is 0.30 km2, so the extra plants below bring it
   * to about one every 13 m, which finally looks like a canopy.  It scales with
   * the same density setting as the main pass, and reserves the same footprint,
   * so it cannot double-book ground the town or the first pass already took. */
  {
    const kf = REGIONS.kelpForest;
    const extra = Math.round(kelpTarget * 0.44);
    const pal = KELP_PALETTES.green || KELP_COLORS;
    let n2 = 0, t2 = 0;
    while (n2 < extra && t2 < extra * 10) {
      t2++;
      const a = rng.range(0, TAU), rr = Math.sqrt(rng.next()) * kf.r * 1.06;
      const x = kf.x + Math.cos(a) * rr, z = kf.z + Math.sin(a) * rr;
      if (world.regionAt(x, z) !== 'kelpForest') continue;
      if (!world.isFree(x, z, 2.2)) continue;
      if (world.normal(x, z).y < 0.80) continue;
      const y = world.height(x, z);
      // a real kelp forest is mostly canopy-height plants, not saplings
      const giant = rng.bool(0.30);
      const h = giant ? rng.range(30, 58) : rng.range(11, 24);
      const col = rng.bool(0.10) ? rng.pick(RED_KELP) : rng.pick(pal);
      world.reserve(x, z, giant ? 3.2 : 1.7, 'kelp');
      bKelp.identity();
      bKelp.translate(x, y - 0.3, z);
      bKelp.rotY(rng.range(0, TAU));
      bKelp.extra('asway', rng.next(), rng.range(0.5, 1.2) * (giant ? 0.7 : 1), h, rng.range(0, TAU));
      kelpStalk(bKelp, rng, h, Math.min(0.34, h * rng.range(0.020, 0.036)), col);
      n2++;
    }
  }

  /* ---- sea grass ---- */
  for (let i = 0; i < grassTarget * 2 && i < 40000; i++) {
    const a = rng.range(0, TAU), rr = Math.sqrt(rng.next()) * R * 0.9;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const bi = biomeAt(x, z);
    if (rng.next() > clamp(bi.grass * 0.5, 0, 1)) continue;
    if (!world.isFree(x, z, 1.0)) continue;
    if (world.normal(x, z).y < 0.86) continue;
    const y = world.height(x, z);
    const gcol = bi.palette === 'dead' ? rng.pick([0x8a8a70, 0x7d8468])
      : bi.palette === 'glow' ? rng.pick([0x3f7f8a, 0x4a6f8f])
        : rng.pick([0x63b04a, 0x7fc25a, 0x4f9a55, 0x9ac44a]);
    bKelp.identity();
    bKelp.translate(x, y - 0.1, z);
    bKelp.extra('asway', rng.next(), rng.range(0.9, 1.6), 3.2, rng.range(0, TAU));
    seaGrassClump(bKelp, rng, gcol);
  }

  /* ---- coral, anemones, boulders, spires ---- */
  placed = 0; tries = 0;
  while (placed < propTarget && tries < propTarget * 8) {
    tries++;
    const a = rng.range(0, TAU);
    const rr = Math.sqrt(rng.next()) * R;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const d = Math.hypot(x, z);
    const bi = biomeAt(x, z);
    const dens = bi.coral * (0.3 + 0.7 * smoothstep(160, 560, d));
    if (rng.next() > clamp(dens, 0, 1)) continue;

    // capped: the old distance multiplier reached 2.8x out at the reef, which
    // produced ten-metre brain corals sitting next to two-storey houses
    const size = Math.min(4.6, rng.range(0.9, 3.2) * (1 + smoothstep(600, 1200, d) * 0.7));
    if (!world.isFree(x, z, size * 0.9)) continue;
    const n = world.normal(x, z);
    if (n.y < 0.60) continue;
    const y = world.height(x, z);
    world.reserve(x, z, size * 0.85, 'prop');

    bStatic.identity();
    bStatic.translate(x, y - 0.15, z);
    bStatic.rotY(rng.range(0, TAU));

    const rocky = d > 900 || bi.palette === 'dead' || bi.palette === 'muted';
    const kind = rng.pickW([
      ['fan', bi.palette === 'dead' ? 0.4 : 2],
      ['stag', bi.palette === 'dead' ? 0.5 : 2.2],
      ['brain', 1.8], ['tube', 1.6],
      ['anem', bi.palette === 'dead' ? 0.2 : 1.3],
      ['rock', rocky ? 4.5 : 2.6],
      ['spire', d > 700 ? 2.4 : 0.3],
    ]);
    const pal = PALETTES[bi.palette] || CORAL_COLORS;
    const col = rng.pick(pal);
    const glow = bi.palette === 'glow';
    const P = glow ? { p: 15, s: 1, g: 0.9, d: 0.25 } : null;

    if (kind === 'fan') coralFan(bStatic, rng, size * 1.5, col);
    else if (kind === 'stag') staghorn(bStatic, rng, size * 1.8, col);
    else if (kind === 'brain') brainCoral(bStatic, rng, size, col);
    else if (kind === 'tube') tubeCoral(bStatic, rng, size * 1.4, col);
    else if (kind === 'anem') anemone(bStatic, rng, size * 1.2, col);
    else if (kind === 'rock') {
      bStatic.push();
      bStatic.translate(0, size * 0.35, 0);
      bStatic.mesh(rockGeo(size, rng.int(0, 500), 1, 0.34, rng.range(0.6, 1.0)),
        rng.pick([0x8d8578, 0x7b8288, 0x9a8a72, 0x6f7a80]), { p: 4, s: 0.9, g: 0.05, d: 1 });
      bStatic.pop();
      if (rng.bool(0.4)) {
        for (let k = 0; k < 4; k++) {
          const aa = rng.range(0, TAU);
          bStatic.push();
          bStatic.translate(Math.cos(aa) * size * 0.6, size * 0.55, Math.sin(aa) * size * 0.6);
          bStatic.mesh(lathe([[0.22, 0], [0.3, 0.16], [0.16, 0.3]], 8), 0xdcd2bc,
            { p: 4, s: 3, g: 0.1, d: 1 });
          bStatic.pop();
        }
      }
    } else {
      const h = size * rng.range(3.5, 8.0);
      const seg = 6;
      for (let k = 0; k < seg; k++) {
        const t = k / seg;
        bStatic.push();
        bStatic.translate(Math.sin(t * 3 + rr) * size * 0.5, h * t + h / seg / 2, Math.cos(t * 2.3) * size * 0.4);
        bStatic.rotY(t * 2);
        bStatic.mesh(rockGeo(size * (1.2 - t * 0.75), k * 7 + 3, 1, 0.3, 0.9),
          rng.pick([0x7b8288, 0x8d8578, 0x6f7a80]), { p: 4, s: 0.7, g: 0.04, d: 1 });
        bStatic.pop();
      }
    }

    // bioluminescent tip on anything growing in the dark
    if (glow && kind !== 'rock' && kind !== 'spire') {
      bStatic.push(); bStatic.translate(0, size * 1.5, 0);
      bStatic.sph(size * 0.20, col, P, 8, 6);
      bStatic.pop();
    }
    placed++;
  }
}

/* ------------------------- street furniture ------------------------------ */

export function dressStreets(b, world, points, rng, lampPost) {
  for (const p of points) {
    if (!world.isFree(p.x, p.z, 1.6)) continue;
    world.reserve(p.x, p.z, 1.6, 'prop');
    b.identity(); b.translate(p.x, p.y, p.z); b.rotY(p.angle);
    const kind = rng.pickW([['lamp', 3], ['bin', 1.4], ['bench', 1.4], ['hydrant', 1.0], ['planter', 1.6], ['post', 0.8]]);
    if (kind === 'lamp') lampPost(b, rng.range(5.6, 7.4));
    else if (kind === 'bin') {
      b.push(); b.translate(0, 0.65, 0);
      b.cyl(0.55, 0.48, 1.3, 12, 0x3f6f5a, { p: 5, s: 1.6, g: 0.4, d: 0.9 });
      b.translate(0, 0.72, 0); b.cyl(0.6, 0.6, 0.16, 12, 0x2f5a48, { p: 5, s: 2, g: 0.5, d: 0.9 });
      b.pop();
    } else if (kind === 'bench') {
      b.push(); b.translate(0, 0.55, 0);
      b.box(3.0, 0.16, 0.9, 0xa8763f, { p: 2, s: 2.6, g: 0.12, d: 1 });
      b.translate(0, 0.55, -0.38); b.rotX(-0.18);
      b.box(3.0, 0.9, 0.14, 0xa8763f, { p: 2, s: 2.6, g: 0.12, d: 1 });
      b.pop();
      for (const s of [-1, 1]) {
        b.push(); b.translate(s * 1.3, 0.27, 0); b.box(0.16, 0.55, 0.85, 0x3f4a52, { p: 5, s: 2, g: 0.4, d: 0.9 }); b.pop();
      }
    } else if (kind === 'hydrant') {
      b.push(); b.translate(0, 0.45, 0);
      b.mesh(lathe([[0.36, 0], [0.34, 0.5], [0.26, 0.72], [0.30, 0.8], [0.16, 0.95], [0.0, 1.0]], 12),
        0xd8483c, { p: 5, s: 2.4, g: 0.45, d: 0.9 });
      b.pop();
      for (const s of [-1, 1]) {
        b.push(); b.translate(s * 0.36, 0.85, 0); b.rotZ(Math.PI / 2);
        b.cyl(0.13, 0.13, 0.24, 8, 0xd8483c, { p: 5, s: 2.4, g: 0.45, d: 0.9 }); b.pop();
      }
    } else if (kind === 'planter') {
      b.push(); b.translate(0, 0.42, 0);
      b.cyl(0.85, 0.7, 0.84, 12, 0xd8cdb0, { p: 4, s: 2, g: 0.08, d: 0.9 });
      b.translate(0, 0.5, 0);
      b.sph(0.85, 0x4f9e3c, { p: 12, s: 2.4, g: 0.15, d: 1 }, 10, 8);
      for (let i = 0; i < 5; i++) {
        b.push();
        b.rotY(i * 1.3); b.translate(0.6, 0.3, 0);
        b.sph(0.22, [0xff6b6b, 0xffd447, 0xff9ad5][i % 3], { p: 0, s: 1, g: 0.3, d: 0.4 }, 7, 5);
        b.pop();
      }
      b.pop();
    } else {
      b.push(); b.translate(0, 1.1, 0);
      b.cyl(0.11, 0.13, 2.2, 8, 0x2f4552, { p: 5, s: 2, g: 0.5, d: 0.9 });
      b.translate(0, 1.25, 0);
      b.box(1.5, 0.4, 0.1, 0x2f6f9e, { p: 0, s: 1, g: 0.3, d: 0.4 });
      b.pop();
    }
  }
}

export { kelpStalk, coralFan, staghorn, brainCoral, tubeCoral, anemone };

// ---------------------------------------------------------------------------
//  The famous bits of town.  Every landmark is hand-modelled from primitives
//  but placed, dressed and coloured by the same seeded generator as the rest of
//  the city, so it always sits correctly on the terrain and in the street grid.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { Prim, lathe, warp, rockGeo, slab, prism, tweak } from '../core/builder.js';
import { DISTRICTS, REGIONS, TRENCH } from './world.js';
import { TAU, lerp, clamp } from '../core/rng.js';

/* ========================= shared sub-assemblies ========================== */

/** a curved, tapering leaf blade growing along +Y */
function leafBlade(b, len, wid, col, bend = 0.55, seg = 6) {
  for (let i = 0; i < seg; i++) {
    const t = i / seg, t1 = (i + 1) / seg;
    const w = wid * (1 - Math.pow(t, 1.4)) * (0.35 + 0.65 * Math.sin(Math.min(1, t * 3.2)));
    const w1 = wid * (1 - Math.pow(t1, 1.4)) * (0.35 + 0.65 * Math.sin(Math.min(1, t1 * 3.2)));
    b.push();
    b.translate(0, len * t + (len / seg) * 0.5, Math.pow(t, 2) * len * bend * 0.5);
    b.rotX(t * bend);
    b.mesh(Prim.cyl(Math.max(w1, 0.02), Math.max(w, 0.02), len / seg * 1.05, 5),
      tweak(col, 0, 0, t * 0.10), { p: 12, s: 1.2, g: 0.22, d: 0.8 });
    b.pop();
  }
}

/** a proper admiralty anchor, ~`h` tall, standing on its crown */
function anchorProp(b, h, col = 0x4a5a63) {
  const r = h * 0.045;
  const P = { p: 5, s: 1.4, g: 0.55, d: 0.95 };
  b.push(); b.translate(0, h * 0.52, 0);
  b.cyl(r, r * 1.15, h * 0.9, 12, col, P); b.pop();                     // shank
  b.push(); b.translate(0, h * 0.93, 0);
  b.ringFace(h * 0.075, r * 0.9, col, P, 8, 20); b.pop();               // ring, in the plane of the arms
  b.push(); b.translate(0, h * 0.80, 0); b.rotZ(Math.PI / 2);
  b.cyl(r * 0.68, r * 0.68, h * 0.52, 10, col, P); b.pop();             // stock
  const rr = h * 0.30, A0 = -0.10, A1 = 1.45, SEG = 9;
  // arm centreline: (sin a, 1 - cos a) * rr, so its tangent is (cos a, sin a).
  // A cylinder points along +Y, and rotZ(t) carries +Y to (-sin t, cos t), so
  // the angle that lines it up with the tangent is a - 90° (mirrored for the
  // other arm).  The old code used -a, which splayed the arms outwards.
  const armPt = (a) => ({ x: Math.sin(a) * rr, y: h * 0.09 + (1 - Math.cos(a)) * rr });
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * h * 0.26, h * 0.80, 0);
    b.sph(r * 0.9, col, P, 8, 6); b.pop();
    for (let i = 0; i < SEG; i++) {
      const t = (i + 0.5) / SEG, a = lerp(A0, A1, t);
      const p = armPt(a);
      b.push();
      b.translate(s * p.x, p.y, 0);
      b.rotZ(s * (a - Math.PI / 2));
      b.cyl(r * (0.95 - t * 0.28), r * (1.0 - t * 0.22), rr * ((A1 - A0) / SEG) * 1.25, 8, col, P);
      b.pop();
    }
    // fluke: a flat blade carrying on in the direction the arm ended
    const tip = armPt(A1);
    b.push();
    b.translate(s * tip.x, tip.y, 0);
    b.rotZ(s * (A1 - Math.PI / 2));
    b.translate(0, h * 0.055, 0);
    b.scale(1, 1, 0.42);
    b.mesh(Prim.cone(h * 0.085, h * 0.17, 3), col, P);
    b.pop();
  }
}

function lifebuoy(b, r, col = 0xe8483c) {
  // mounted flat against a wall, so the ring stands upright facing +Z
  b.ringFace(r, r * 0.30, col, { p: 0, s: 1, g: 0.3, d: 0.4 }, 8, 20);
  for (let i = 0; i < 4; i++) {
    b.push();
    b.rotZ((i / 4) * TAU + 0.42);
    b.ringFace(r, r * 0.325, 0xfdf6e6, { p: 0, s: 1, g: 0.3, d: 0.4 }, 6, 5, 0.62);
    b.pop();
  }
}

/** a coil of rope lying around a radius */
function ropeRing(b, r, th, col = 0xc9a86a) {
  b.ringFlat(r, th, col, { p: 10, s: 3.5, g: 0.06, d: 1 }, 7, 30);
}

/**
 * Rope trim following a rectangular footprint: four straight runs plus four
 * quarter-circle corners.  A plain circle of radius `halfW` around a building
 * that is much shallower than it is wide leaves the front run hanging metres
 * out in open water, which is precisely what happened on the Krusty Krab.
 */
function ropeLoop(b, halfW, halfD, y, th, col = 0xc9a86a, corner = 1.6) {
  const cw = Math.min(corner, halfW * 0.5), cd = Math.min(corner, halfD * 0.5);
  const r = Math.min(cw, cd);
  const P = { p: 10, s: 3.5, g: 0.06, d: 1 };
  // straight runs, inset by the corner radius at each end
  for (const sz of [-1, 1]) {
    b.push(); b.translate(0, y, sz * halfD); b.rotZ(Math.PI / 2);
    b.cyl(th, th, (halfW - r) * 2, 8, col, P); b.pop();
  }
  for (const sx of [-1, 1]) {
    b.push(); b.translate(sx * halfW, y, 0); b.rotX(Math.PI / 2);
    b.cyl(th, th, (halfD - r) * 2, 8, col, P); b.pop();
  }
  // quarter-circle corners
  for (const [sx, sz, a0] of [[1, 1, 0], [1, -1, -Math.PI / 2], [-1, -1, Math.PI], [-1, 1, Math.PI / 2]]) {
    b.push();
    b.translate(sx * (halfW - r), y, sz * (halfD - r));
    b.rotY(-a0);
    b.ringFlat(r, th, col, P, 7, 8, Math.PI / 2);
    b.pop();
  }
}

/**
 * Legs and a backing board for a free-standing signboard.
 *
 * `ctx.sign` only queues a textured quad; main.js pushes it 0.34 m along its
 * own normal and nothing else.  Measured across the whole file, the six region
 * billboards had between 17.5 and 198.0 m of open water to the nearest piece of
 * geometry, with their lowest edge 6.58–13.11 m off the seabed.
 *
 * `gy` is the ground under the sign, `sy` the plate's centre height above it.
 *
 * Everything here is measured against the plate PLANE, which main.js puts at
 * local z = +0.34.  Legs on z = 0.12 stood their front faces at 0.42…0.62 and
 * so were drawn *across the face of the sign*: measured proud of the plate by
 * 0.084 (Goo Lagoon) / 0.160 (Kelp, Jellyfish) / 0.198 (Dutchman) / 0.236
 * (Mariner) / 0.274 (Rock Bottom).  Legs go behind the board, board behind the
 * plate — and 0.04 behind it, not flush, or the two coplanar faces z-fight.
 */
function signPosts(b, world, x, gy, z, face, w, plateH, sy, col = 0x6d5f45) {
  const half = Math.min(w * 0.36, 7.0);
  const foot = sy - plateH / 2;                    // the plate's lowest edge
  const r = Math.max(0.14, w * 0.019);
  const top = gy + foot + 0.35;
  for (const s of [-1, 1]) {
    // Each leg stands on the ground under ITS OWN foot.  Both legs pinned to
    // the height under the plate is the treedome-post bug again: measured over
    // the six billboards, 5 of the 12 legs were off the ground — the Rock
    // Bottom board had one leg 1.735 m in the air and the other 2.202 m under
    // the sand, because they stand up to 7 m either side of the plate.
    const lx = x + Math.cos(face) * (s * half) + Math.sin(face) * -0.30;
    const lz = z - Math.sin(face) * (s * half) + Math.cos(face) * -0.30;
    // …and 1.2 into the sand, not 0.6: main.js runs world.smoothFlat(4) right
    // after buildLandmarks, which moves the surface under the Sand Mountain
    // board by 0.888 m, and 0.6 left that leg standing 0.288 m in the air.
    const base = world.height(lx, lz) - 1.2;
    b.identity(); b.translate(x, gy, z); b.rotY(face);
    b.push(); b.translate(s * half, (base + top) * 0.5 - gy, -0.30);
    b.cyl(r, r * 1.25, top - base, 8, col, { p: 2, s: 2.2, g: 0.1, d: 1 }); b.pop();
  }
  // a backing board, so the plate reads as mounted rather than as a decal
  b.identity(); b.translate(x, gy, z); b.rotY(face);
  b.push(); b.translate(0, sy, 0.15);
  b.box(w + r * 3, plateH + r * 2.4, 0.30, col, { p: 2, s: 1.8, g: 0.08, d: 1 }); b.pop();
}

function trafficCone(b, s = 1) {
  b.push(); b.translate(0, 0.08 * s, 0);
  b.box(0.9 * s, 0.16 * s, 0.9 * s, 0xe8592c, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
  b.push(); b.translate(0, 0.75 * s, 0);
  b.mesh(Prim.cone(0.36 * s, 1.4 * s, 12), 0xe8592c, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
  b.push(); b.translate(0, 0.86 * s, 0);
  b.cyl(0.27 * s, 0.30 * s, 0.24 * s, 12, 0xfdf6e6, { p: 0, s: 1, g: 0.2, d: 0.3 }); b.pop();
}

function lampPost(b, h = 6.4, col = 0x2f4552) {
  b.push(); b.translate(0, 0.28, 0);
  b.cyl(0.42, 0.52, 0.56, 10, col, { p: 5, s: 2, g: 0.4, d: 0.9 }); b.pop();
  b.push(); b.translate(0, h * 0.5, 0);
  b.cyl(0.17, 0.24, h, 10, col, { p: 5, s: 1.6, g: 0.45, d: 0.9 }); b.pop();
  b.push(); b.translate(0, h + 0.35, 0);
  b.ringFlat(0.34, 0.09, col, { p: 5, s: 2, g: 0.5, d: 0.9 }, 6, 14); b.pop();
  b.push(); b.translate(0, h + 1.1, 0);
  b.mesh(lathe([[0.05, 0], [0.55, 0.35], [0.62, 0.9], [0.34, 1.35], [0.05, 1.45]], 12),
    0xfff3c4, { p: 15, s: 1, g: 0.9, d: 0.2 }); b.pop();
  b.push(); b.translate(0, h + 2.6, 0);
  b.mesh(Prim.cone(0.62, 0.7, 12), col, { p: 5, s: 2, g: 0.5, d: 0.9 }); b.pop();
}

/* ============================== 124 CONCH ================================= */

function pineappleHouse(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y, z); b.rotY(face);

  const H = 13.6, R = 4.9;
  const prof = [
    [0.01, 0], [2.9, 0.05], [4.05, 0.9], [4.62, 2.3], [R, 4.4], [R * 0.99, 6.4],
    [4.62, 8.4], [4.1, 10.0], [3.25, 11.3], [2.25, 12.3], [1.15, 13.05], [0.02, H],
  ];
  const body = warp(lathe(prof, 40), (v) => {
    const a = Math.atan2(v.z, v.x);
    const k = 1 + 0.045 * Math.cos(a * 10) + 0.012 * Math.sin(v.y * 1.5);
    v.x *= k; v.z *= k;
  });
  b.mesh(body, 0xf0b429, { p: 1, s: 1, g: 0.18, d: 1 });

  // ---- leafy crown ----
  const leaves = 9;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * TAU + 0.2;
    const tilt = 0.30 + (i % 3) * 0.16;
    b.push();
    b.translate(Math.cos(a) * 0.55, H - 0.35, Math.sin(a) * 0.55);
    b.rotY(-a + Math.PI / 2);
    b.rotX(tilt);
    leafBlade(b, 5.4 + (i % 3) * 1.5, 0.78, i % 2 ? 0x2f9c46 : 0x3ab355, 0.75);
    b.pop();
  }
  b.push(); b.translate(0, H - 0.5, 0); b.sph(1.05, 0x2f9c46, { p: 12, s: 2, g: 0.2, d: 0.9 }, 12, 8); b.pop();

  // ---- front door (dark red, arched, with its own porthole) ----
  const fz = 4.66;
  b.push(); b.translate(0, 0, fz);
  b.push(); b.translate(0, 1.75, 0.35); b.box(3.1, 3.5, 0.5, 0x8f2f22, { p: 2, s: 2.6, g: 0.2, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 3.5, 0.35); b.rotX(Math.PI / 2);
  b.cyl(1.55, 1.55, 0.5, 18, 0x8f2f22, { p: 2, s: 2.6, g: 0.2, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 1.7, 0.20); b.box(3.55, 3.6, 0.42, 0x5e1c14, { p: 0, s: 1, g: 0.15, d: 0.5 }); b.pop();
  b.push(); b.translate(0, 3.5, 0.20); b.rotX(Math.PI / 2);
  b.cyl(1.78, 1.78, 0.42, 18, 0x5e1c14, { p: 0, s: 1, g: 0.15, d: 0.5 }); b.pop();
  // porthole in the door
  b.push(); b.translate(0, 3.35, 0.62);
  b.ringFace(0.66, 0.14, 0xf7efd8, { p: 0, s: 1, g: 0.3, d: 0.3 }, 8, 16); b.pop();
  b.push(); b.translate(0, 3.35, 0.56); b.rotX(Math.PI / 2);
  b.cyl(0.62, 0.62, 0.1, 16, 0xbfe9f5, { p: 15, s: 1, g: 0.9, d: 0.2 }); b.pop();
  b.push(); b.translate(1.15, 2.1, 0.62); b.sph(0.16, 0xffd447, { p: 5, s: 2, g: 0.9, d: 0.4 }, 8, 6); b.pop();
  // step + welcome mat
  b.push(); b.translate(0, 0.12, 1.0); b.box(4.4, 0.26, 1.9, 0xe6dcc4, { p: 4, s: 1.4, g: 0.05, d: 0.8 }); b.pop();
  b.push(); b.translate(0, 0.28, 1.15); b.box(2.6, 0.08, 1.1, 0x8a5a3a, { p: 10, s: 4, g: 0.05, d: 1 }); b.pop();
  b.pop();

  // The body is a lathe, so a window has to be planted at the radius the body
  // actually has at that height — a fixed radius buries the upper windows half
  // inside the fruit and they read as crescents.
  const radiusAt = (y) => {
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
      if (y >= y0 && y <= y1) return lerp(r0, r1, (y - y0) / Math.max(y1 - y0, 1e-6));
    }
    return prof[prof.length - 1][0];
  };

  // ---- the big round window (upper left) ----
  const winAt = (ax, ay, rad) => {
    const px = Math.sin(ax), pz = Math.cos(ax);
    const rr = radiusAt(ay) * 1.055 + 0.10;
    b.push();
    b.translate(px * rr, ay, pz * rr);
    b.rotY(ax);
    b.ringFace(rad, rad * 0.20, 0xf7efd8, { p: 0, s: 1, g: 0.3, d: 0.3 }, 8, 20);
    b.pop();
    b.push();
    b.translate(px * (rr - 0.22), ay, pz * (rr - 0.22));
    b.rotY(ax); b.rotX(Math.PI / 2);
    b.cyl(rad * 0.96, rad * 0.96, 0.14, 20, 0xbfe9f5, { p: 15, s: 1, g: 0.9, d: 0.25 });
    b.pop();
    // muntins
    for (let i = 0; i < 2; i++) {
      b.push();
      b.translate(px * (rr + 0.04), ay, pz * (rr + 0.04));
      b.rotY(ax); b.rotZ(i * Math.PI / 2);
      b.box(rad * 1.9, 0.11, 0.2, 0xf7efd8, { p: 0, s: 1, g: 0.3, d: 0.3 });
      b.pop();
    }
  };
  winAt(-0.62, 7.6, 1.55);
  winAt(0.66, 7.2, 1.05);
  winAt(0.05, 10.4, 0.85);

  // window box with flowers under the big window
  b.push();
  b.translate(Math.sin(-0.62) * (radiusAt(6.05) * 1.03), 6.05, Math.cos(-0.62) * (radiusAt(6.05) * 1.03));
  b.rotY(-0.62);
  b.box(3.3, 0.7, 0.9, 0x6b8f3f, { p: 2, s: 3, g: 0.1, d: 0.9 });
  for (let i = 0; i < 5; i++) {
    b.push(); b.translate((i - 2) * 0.62, 0.55, 0.1);
    b.sph(0.30, [0xff6b6b, 0xffd447, 0xff9ad5, 0xfdf6e6, 0xff8a4c][i], { p: 0, s: 1, g: 0.3, d: 0.4 }, 8, 6);
    b.pop();
  }
  b.pop();

  // ---- address plaque ----
  ctx.sign(['124'], { w: 256, h: 160, shape: 'round', bg: '#f7efd8', border: '#5e1c14', ink: '#5e1c14' },
    [x + Math.sin(face + 0.55) * (radiusAt(4.6) * 1.06), y + 4.6,
     z + Math.cos(face + 0.55) * (radiusAt(4.6) * 1.06)], face + 0.55, 1.25);

  // fence + path out to the street
  b.identity(); b.translate(x, y, z); b.rotY(face);
  for (let i = 0; i < 7; i++) {
    b.push(); b.translate(0, 0.06, 6.5 + i * 1.55);
    b.mesh(Prim.cyl(1.5, 1.5, 0.12, 14), 0xe0d3ae, { p: 4, s: 1.6, g: 0.05, d: 0.7 });
    b.pop();
  }

  return {
    name: "SpongeBob's Pineapple", short: '124 Conch St',
    x, z, y, r: 9,
    view: { d: 30, h: 12, a: face },
  };
}

/* ============================== 122 CONCH ================================= */

/**
 * 122 Conch Street — Squidward's moai.
 *
 * Modelled face-forward, not as an extruded side profile: from the front an
 * extrusion is just a flat rectangle, which is exactly why the previous version
 * read as a chimney.  Every feature that makes a moai recognisable — the heavy
 * straight brow, the deep-set eyes beneath it, the long narrow nose that grows
 * out of the face as it descends, the wide thin lips and the jutting chin — is
 * built as its own protruding block.
 */
function moaiHouse(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y, z); b.rotY(face);

  const STONE = 0xb3a894, STONE_D = 0x94897a, STONE_L = 0xc6bba6;
  const P = { p: 13, s: 0.6, g: 0.04, d: 1 };
  const PD = { p: 13, s: 0.75, g: 0.04, d: 1 };

  const W = 12.4;          // width across the cheeks
  const D = 10.2;          // front to back
  const BASE = 3.6;        // the neck block the head sits on
  const H = 18.6;          // total height
  const FZ = D / 2;        // the face plane

  /* ---- neck / base block, with the front door cut into it ---- */
  b.push(); b.translate(0, BASE / 2, 0);
  b.box(W * 1.03, BASE, D * 1.04, STONE_D, P); b.pop();
  b.push(); b.translate(0, BASE, 0);
  b.box(W * 1.06, 0.5, D * 1.07, STONE_L, P); b.pop();

  b.push(); b.translate(0, 0, FZ * 1.02);
  b.push(); b.translate(0, 1.5, 0.28); b.box(3.0, 3.0, 0.55, 0x4a3a2c, { p: 2, s: 2.6, g: 0.2, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 3.0, 0.28); b.rotX(Math.PI / 2);
  b.cyl(1.5, 1.5, 0.55, 20, 0x4a3a2c, { p: 2, s: 2.6, g: 0.2, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 1.5, 0.06); b.box(3.7, 3.1, 0.34, STONE_L, PD); b.pop();
  b.push(); b.translate(0, 3.0, 0.06); b.rotX(Math.PI / 2);
  b.cyl(1.85, 1.85, 0.34, 20, STONE_L, PD); b.pop();
  b.push(); b.translate(1.1, 1.75, 0.6); b.sph(0.17, 0xc9a86a, { p: 5, s: 2, g: 0.9, d: 0.4 }, 8, 6); b.pop();
  b.push(); b.translate(0, 0.15, 1.3); b.box(4.6, 0.3, 2.2, 0xd8cdb0, { p: 4, s: 1.4, g: 0.05, d: 0.8 }); b.pop();
  b.pop();

  /* ---- the head ----
   * A moai is a carved block seen from every side, so the tiers are prisms on
   * a real plan — full-width flat face at exactly the z the old boxes had (the
   * front elevation is untouched), sides that fall back, and two cut rear
   * corners — rather than four identical walls.
   *
   * The head tapers AND leans, so the stone is somewhere different at every
   * height.  These four say where, and every applied feature below asks them:
   * the old build pinned the back courses at a flat z = -5.150 against a back
   * plane running -5.100 → -5.609, so the top course sat 0.209 m *inside* the
   * stone and never appeared at all, and the ears stood on a fixed x = ±6.08 /
   * ±6.20 / ±6.26 against a half-width falling 6.200 → 5.412, leaving the top
   * ear block jutting 1.397 m into open water over a 4.6 m void.
   */
  const SEG = 7;
  const t0At = (yy) => clamp(Math.floor((yy - BASE) / ((H - BASE) / SEG)), 0, SEG - 1) / SEG;
  const wAt = (yy) => W * (1 - 0.13 * t0At(yy) - 0.10 * Math.max(0, t0At(yy) - 0.7));
  const dAt = (yy) => D * (1 - 0.06 * t0At(yy));
  const frontAt = (yy) => -t0At(yy) * 0.9 + dAt(yy) / 2;
  const backAt = (yy) => -t0At(yy) * 0.9 - dAt(yy) / 2;
  // plan outline in the (x, -z) space `prism` extrudes along +Y
  const headPlan = (hw, zf, zb, hwF = hw) => {
    const dz = zf - zb, zm = zf - dz * 0.40;
    return [[-hwF, -zf], [hwF, -zf], [hw, -zm],
      [hw * 0.94, -(zb + dz * 0.30)], [hw * 0.78, -zb],
      [-hw * 0.78, -zb], [-hw * 0.94, -(zb + dz * 0.30)], [-hw, -zm]];
  };
  for (let i = 0; i < SEG; i++) {
    const t0 = i / SEG;
    const hgt = (H - BASE) / SEG;
    const y0 = BASE + (H - BASE) * t0;
    const w = W * (1 - 0.13 * t0 - 0.10 * Math.max(0, t0 - 0.7));
    const d = D * (1 - 0.06 * t0);
    b.push();
    b.translate(0, y0 - hgt * 0.01, 0);
    b.mesh(prism(headPlan(w / 2, -t0 * 0.9 + d / 2, -t0 * 0.9 - d / 2), hgt * 1.02),
      i % 2 ? STONE : tweakStone(STONE, i), P);
    b.pop();
  }
  // tapering crown: the top is cut off, not lidded — two tiers pulling in and
  // sliding back, measured 18.55…19.05 and 18.99…19.49, so the crown ends flat
  // at 19.49 — inside the clarinet stem's 18.40…20.00, which is planted in it
  for (let i = 0; i < 2; i++) {
    const k = 0.90 - i * 0.16, yy = H - 0.05 + i * 0.44;
    const hw = wAt(H - 0.2) * 0.5 * k;
    const zf = frontAt(H - 0.2) - 0.42 - i * 0.46;
    const zb = backAt(H - 0.2) + 0.26 + i * 0.34;
    b.push(); b.translate(0, yy, 0);
    b.mesh(prism(headPlan(hw, zf, zb), 0.50), i ? STONE_L : STONE, P);
    b.pop();
  }

  /* ---- ears: long, running from the temple down to the jaw, every block
     seated on the half-width of the tier it is actually on ---- */
  const EAR_TOP = 15.35, EAR_BOT = 6.30, EN = 9;
  for (const s of [-1, 1]) {
    for (let i = 0; i < EN; i++) {
      const t = i / (EN - 1);
      const yy = lerp(EAR_TOP, EAR_BOT, t);
      const hw = wAt(yy) * 0.5;
      const out = 0.34 + 0.40 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62);
      b.push();
      // buried 0.36 into the side, proud by `out` — no unsupported outer end
      b.translate(s * (hw + out * 0.5 - 0.18), yy, frontAt(yy) - 1.35 - t * 0.55);
      b.box(out + 0.36, (EAR_TOP - EAR_BOT) / (EN - 1) * 1.35, 2.2 + 1.5 * t,
        i % 2 ? STONE : STONE_D, PD);
      b.pop();
    }
    // the lobe, hanging down to the jaw and landing on the neck lip at 3.85
    const yl = 5.55, hwl = wAt(yl) * 0.5;
    b.push();
    b.translate(s * (hwl + 0.10), yl, frontAt(yl) - 1.95);
    b.scale(0.62, 1.35, 1.15); b.sph(1.30, STONE_D, PD, 10, 8); b.pop();
  }

  /* ---- shoulder line: wraps the sides and the back only, its front edge
     pulled back to z = 2.2 so it passes behind the door arch ---- */
  {
    // the front width is the head's own, so the flare grows out of the neck
    // rather than ending in a cut face on the side elevation
    const hw0 = wAt(4.2) * 0.5;
    b.push(); b.translate(0, 3.72, 0);
    b.mesh(prism(headPlan(hw0 + 0.30, 2.2, backAt(4.2) - 0.34, hw0 - 0.05), 0.95), STONE_D, PD); b.pop();
    b.push(); b.translate(0, 4.60, 0);
    b.mesh(prism(headPlan(hw0 + 0.12, 2.0, backAt(4.9) - 0.14, hw0 - 0.05), 0.34), STONE_L, PD); b.pop();
  }

  /* ---- brow: one heavy straight ridge across the whole face ---- */
  b.push(); b.translate(0, 14.4, FZ - 0.2);
  b.box(W * 0.94, 1.5, 2.6, STONE_D, PD); b.pop();
  b.push(); b.translate(0, 15.2, FZ - 0.5);
  b.box(W * 0.90, 0.7, 2.0, STONE_L, PD); b.pop();

  /* ---- eyes: deep sockets under the brow, lit from within ---- */
  for (const s of [-1, 1]) {
    // the socket is recessed well behind the brow so it sits in shadow
    b.push(); b.translate(s * 3.0, 12.5, FZ - 1.35);
    b.box(3.5, 2.6, 1.6, 0x241f1a, { p: 0, s: 1, g: 0.05, d: 0.3 }); b.pop();
    b.push(); b.translate(s * 3.0, 12.5, FZ - 0.62);
    b.box(3.0, 2.1, 0.28, 0xffe9a8, { p: 15, s: 1, g: 0.85, d: 0.2 }); b.pop();
    // window bars
    b.push(); b.translate(s * 3.0, 12.5, FZ - 0.45);
    b.box(0.17, 2.15, 0.2, 0x3a3a3a, { p: 0, s: 1, g: 0.2, d: 0.3 }); b.pop();
    b.push(); b.translate(s * 3.0, 12.5, FZ - 0.45);
    b.box(3.05, 0.17, 0.2, 0x3a3a3a, { p: 0, s: 1, g: 0.2, d: 0.3 }); b.pop();
    // stone sill and the cheekbone under it
    b.push(); b.translate(s * 3.0, 11.2, FZ - 0.35);
    b.box(3.9, 0.45, 1.1, STONE_L, PD); b.pop();
    b.push(); b.translate(s * 4.0, 9.6, FZ - 0.55);
    b.box(3.2, 2.2, 0.9, STONE, PD); b.pop();
  }

  /* ---- nose: narrow at the bridge, growing out of the face as it falls ---- */
  {
    const N = 8, top = 14.0, bot = 6.4;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const yy = lerp(top, bot, t);
      const wide = lerp(1.7, 3.3, Math.pow(t, 1.25));
      const out = lerp(0.25, 2.5, Math.pow(t, 1.5));
      b.push();
      b.translate(0, yy, FZ + out * 0.5 - 0.1);
      b.box(wide, (top - bot) / N * 1.5, out + 0.5, i > N - 3 ? STONE_L : STONE, PD);
      b.pop();
    }
    // nostrils
    for (const s of [-1, 1]) {
      b.push(); b.translate(s * 0.95, 6.5, FZ + 2.1);
      b.box(0.7, 0.5, 0.5, 0x2f2a24, { p: 0, s: 1, g: 0.1, d: 0.3 }); b.pop();
    }
  }

  /* ---- lips: wide, thin, turned down at the corners ---- */
  b.push(); b.translate(0, 5.0, FZ + 0.55);
  b.box(7.2, 1.15, 1.5, STONE_D, PD); b.pop();
  b.push(); b.translate(0, 4.55, FZ + 1.15);
  b.box(6.4, 0.26, 0.6, 0x2f2a24, { p: 0, s: 1, g: 0.1, d: 0.3 }); b.pop();
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 3.3, 4.7, FZ + 0.5); b.rotZ(s * 0.42);
    b.box(1.6, 0.7, 1.3, STONE_D, PD); b.pop();
  }

  /* ---- chin, jutting forward under the mouth ---- */
  b.push(); b.translate(0, 3.6, FZ + 0.35);
  b.box(6.6, 1.8, 1.5, STONE, PD); b.pop();

  /* ---- the back: weathering courses, the arms, and the ring-and-girdle a
     moai actually carries — each one seated on the back plane at its OWN
     height instead of on a flat z (measured above: the top two courses were
     0.039 and 0.209 m inside the stone and drew nothing) ---- */
  const onBack = (yy, w, h, dp, col, xo = 0) => {
    b.push(); b.translate(xo, yy, backAt(yy) - dp * 0.5 + 0.14);
    b.box(w, h, dp, col, PD); b.pop();
  };
  for (let i = 0; i < 5; i++) {
    const yy = 5.0 + i * 2.9;
    onBack(yy, wAt(yy) * 0.70 - i * 0.32, 0.26, 0.44, STONE_D);
  }
  // the arms: two long ridges down the back, hands meeting over the girdle
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const yy = lerp(12.4, 6.6, i / 6);
      onBack(yy, 0.95, (12.4 - 6.6) / 6 * 1.3, 0.40 + i * 0.03, STONE, s * wAt(yy) * 0.30);
    }
    onBack(6.0, 1.5, 1.0, 0.52, STONE_L, s * wAt(6.0) * 0.20);       // the hand
  }
  // girdle and ring, the motif carved on every real moai's lower back
  onBack(5.05, wAt(5.05) * 0.74, 0.62, 0.56, STONE_L);
  {
    const yy = 6.9;
    b.push(); b.translate(0, yy, backAt(yy) - 0.16);
    b.ringFace(1.15, 0.22, STONE_L, PD, 6, 18); b.pop();
  }
  // incised vertical channels between the courses.  The offsets are fractions
  // of the HALF-width: taking them off the full width put them at x = 7.12
  // against a half-width of 5.74, i.e. beside the head rather than on it.
  for (const s of [-1, 1]) for (const xo of [0.30, 0.55]) {
    for (let i = 0; i < 4; i++) {
      const yy = 13.6 + i * 1.5;
      onBack(yy, 0.26, 1.15, 0.34, 0x7c7264, s * wAt(yy) * 0.5 * xo);
    }
  }

  /* ---- a clarinet on the roof, because of course ---- */
  b.push(); b.translate(1.2, H + 0.6, -1.4);
  b.cyl(0.14, 0.14, 1.6, 8, 0x2f3a42, { p: 5, s: 2, g: 0.6, d: 0.8 });
  b.translate(0, 1.4, 0); b.rotZ(0.4);
  b.cyl(0.24, 0.34, 3.0, 10, 0x141414, { p: 0, s: 1, g: 0.7, d: 0.3 });
  b.translate(0, 1.7, 0);
  b.mesh(Prim.cone(0.6, 1.0, 10), 0x141414, { p: 0, s: 1, g: 0.7, d: 0.3 });
  b.pop();

  // 4.3 out, not 3.4: the plate is 1.5 wide, so at 3.4 its inner edge stood at
  // x = 2.65 against a chin that is 6.6 wide (±3.3) and whose front face is
  // 0.460 m PROUD of the plate — measured with a 41×41 ray grid fired at the
  // plate from 6 m along its own normal, 126 of 1681 rays (7.5 %) hit the chin
  // before they reached the number.  At 4.3 the inner edge clears the chin by
  // 0.25 and the plate still has 1.34 m of neck block outboard of it.
  ctx.sign(['122'], { w: 256, h: 160, shape: 'round', bg: '#f7efd8', border: '#3a3a3a', ink: '#3a3a3a' },
    [x + Math.sin(face) * (FZ + 0.3) + Math.cos(face) * 4.3, y + 2.4,
    z + Math.cos(face) * (FZ + 0.3) - Math.sin(face) * 4.3], face, 1.5);

  return {
    name: "Squidward's House", short: '122 Conch St',
    x, z, y, r: 13, view: { d: 40, h: 13, a: face },
  };
}

/** small deterministic stone shade variation between courses */
function tweakStone(c, i) { return tweak(c, 0, 0, ((i % 3) - 1) * 0.022); }

/* ============================== 120 CONCH ================================= */

/**
 * A boulder with a smooth skin.
 *
 * `rockGeo` warps a non-indexed IcosahedronGeometry, so `computeVertexNormals`
 * can only give it one normal per *facet*.  Measured on Patrick's rock:
 * 118 of its 270 interior edges (43.7 %) crossed the ink pass's 18.19° crease
 * threshold and 42 (15.6 %) crossed the 36.87° "fully inked" one, and the worst
 * normal discontinuity at a shared position was 80.30° — which is why it read
 * as a cut crystal instead of a rock.  Welding the duplicated corners first
 * makes the normals genuinely shared (worst spread 0.00°), and a finer
 * subdivision straightens the silhouette.
 *
 * The noise frequencies are also taken on the *unit* sphere rather than in
 * world units, as `rockGeo` does: at absolute frequency the 5 rad/m detail term
 * runs 6.5 cycles across an 8.2 m boulder but less than half a cycle across a
 * 0.5 m pebble, so the one rock in town that is somebody's house was by far the
 * lumpiest thing on the map.  Measured: mean dihedral 19.67° → 9.68°, worst
 * 76.1° → 34.3°, at the same 6-7 % radial roughness.
 * Only worth the extra triangles for that one rock.
 */
function smoothRock(r, seed, detail = 4, amp = 0.24, squash = 1) {
  const src = new THREE.IcosahedronGeometry(r, detail);
  const sp = src.attributes.position.array;
  const map = new Map(), pos = [], idx = [];
  for (let i = 0; i < sp.length; i += 3) {
    const k = `${Math.round(sp[i] * 1e4)},${Math.round(sp[i + 1] * 1e4)},${Math.round(sp[i + 2] * 1e4)}`;
    let v = map.get(k);
    if (v === undefined) { v = pos.length / 3; map.set(k, v); pos.push(sp[i], sp[i + 1], sp[i + 2]); }
    idx.push(v);
  }
  src.dispose();
  const s = seed * 0.7311;
  const uv = [];
  for (let i = 0; i < pos.length; i += 3) {
    const px = pos[i], py = pos[i + 1], pz = pos[i + 2];
    const ux = px / r, uy = py / r, uz = pz / r;
    const n = Math.sin(ux * 1.7 + s) * Math.cos(uz * 1.3 - s * 1.7) +
      0.6 * Math.sin(uy * 2.6 - s * 2.1) * Math.cos(ux * 2.2 + s);
    const n2 = Math.sin(ux * 5.1 + s * 3) * Math.sin(uy * 4.3 + s) * Math.sin(uz * 4.9 - s * 2);
    const k = 1 + amp * n * 0.5 + amp * 0.35 * n2;
    pos[i] = px * k; pos[i + 1] = py * k * squash; pos[i + 2] = pz * k;
    uv.push(Math.atan2(pz, px) / TAU + 0.5, py / (r * 2) + 0.5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function patrickRock(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y - 1.1, z); b.rotY(face);
  // deliberately bigger than the boulders scattered around town, or it reads
  // as one more rock instead of somebody's front door
  b.mesh(smoothRock(8.2, 7, 4, 0.24, 0.70), 0xb08a5e, { p: 4, s: 0.5, g: 0.05, d: 1 });
  // the sand piled up around its base — a squashed dome, not a disc, so it
  // melts into the seabed instead of leaving a machined rim
  b.push(); b.translate(0, 0.3, 0); b.scale(1, 0.15, 1);
  b.mesh(Prim.sph(10.2, 28, 14), 0xded0a6, { p: 6, s: 0.8, g: 0.03, d: 1 }); b.pop();
  // a couple of pebbles
  for (let i = 0; i < 5; i++) {
    const a = i * 1.9;
    b.push(); b.translate(Math.cos(a) * 10.6, 1.0, Math.sin(a) * 10.6);
    b.mesh(rockGeo(0.5 + (i % 3) * 0.22, i * 3 + 1, 1, 0.34), 0x9c7f5e, { p: 4, s: 1.4, g: 0.05, d: 1 });
    b.pop();
  }
  // TV antenna
  b.push(); b.translate(0.3, 6.6, 0);
  b.cyl(0.09, 0.11, 3.4, 8, 0x3a4a52, { p: 5, s: 2, g: 0.6, d: 0.8 });
  b.translate(0, 1.5, 0);
  for (let i = 0; i < 3; i++) {
    b.push(); b.translate(0, -i * 0.62, 0); b.rotZ(Math.PI / 2);
    b.cyl(0.05, 0.05, 2.6 - i * 0.55, 6, 0x3a4a52, { p: 5, s: 2, g: 0.6, d: 0.8 });
    b.pop();
  }
  b.push(); b.rotX(0.5); b.rotZ(0.6);
  b.cyl(0.045, 0.045, 1.6, 6, 0x3a4a52, { p: 5, s: 2, g: 0.6, d: 0.8 }); b.pop();
  b.pop();

  ctx.sign(['120'], { w: 256, h: 160, shape: 'round', bg: '#f7efd8', border: '#7a5a3a', ink: '#7a5a3a' },
    [x + Math.sin(face) * 8.0, y + 3.4, z + Math.cos(face) * 8.0], face, 1.5);

  // …and something to hang it on.  The plate is 1.5 × 0.9375 (256:160 texture)
  // centred at y + 3.4, so its lowest vertex was 2.931 m above the sand with
  // nothing under it.  main.js pushes every sign 0.34 along its own normal, so
  // the post stands at z = 8.12 — 0.12 behind the plate, close enough to read
  // as its support and far enough not to z-fight it.
  b.identity(); b.translate(x, y, z); b.rotY(face);
  const POST = 0x7a5a3a;
  b.push(); b.translate(0, 1.55, 8.12);
  b.cyl(0.10, 0.13, 3.10, 8, POST, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  b.push(); b.translate(0, 2.90, 8.12); b.rotZ(Math.PI / 2);
  b.cyl(0.07, 0.07, 1.25, 6, POST, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  b.push(); b.translate(0, 0.16, 8.12); b.scale(1, 0.45, 1);
  b.mesh(smoothRock(0.85, 3, 2, 0.30), 0xc0a878, { p: 4, s: 1.2, g: 0.05, d: 1 }); b.pop();

  return { name: "Patrick's Rock", short: '120 Conch St', x, z, y, r: 12, view: { d: 32, h: 12, a: face } };
}

/* ============================= KRUSTY KRAB ================================ */

function krustyKrab(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y, z); b.rotY(face);
  const W = 15.5, D = 11.0, WALL = 7.2, PEAK = 13.2;
  const WOOD = 0xc2915b, DARK = 0x7c5533, ROOF = 0xa07a4e;

  // barrel-vault shell: front silhouette extruded back
  const out = [];
  out.push([-W, 0], [W, 0], [W, WALL]);
  for (let i = 1; i < 14; i++) {
    const t = i / 14, a = Math.PI * t;
    out.push([Math.cos(a) * W, WALL + Math.sin(a) * (PEAK - WALL)]);
  }
  out.push([-W, WALL]);
  b.mesh(slab(out, D * 2), WOOD, { p: 2, s: 0.55, g: 0.06, d: 1 });

  // vertical plank ribs on the side walls
  for (const s of [-1, 1])
    for (let i = 0; i < 9; i++) {
      const zz = -D + 0.9 + i * (D * 2 - 1.8) / 8;
      b.push(); b.translate(s * (W + 0.10), WALL * 0.5, zz);
      b.box(0.22, WALL * 0.98, 0.55, DARK, { p: 2, s: 3, g: 0.08, d: 1 });
      b.pop();
    }
  // Hoops over the roof, like a lobster trap.  The arch is an *ellipse*, so the
  // segment angle has to come from the real tangent — using the circle angle
  // fans them out at the crown, which is what made the roof look broken.
  const RW = W + 0.10, RH = PEAK - WALL + 0.10;
  const SEGS = 16;
  const archAt = (a) => ({
    x: Math.cos(a) * RW,
    y: WALL + Math.sin(a) * RH,
    // rotZ that carries +Y onto the tangent (-RW sin a, RH cos a)
    rot: Math.atan2(RW * Math.sin(a), RH * Math.cos(a)),
    len: Math.hypot(RW * Math.sin(a), RH * Math.cos(a)) * (Math.PI / SEGS),
  });
  for (let i = 0; i <= 7; i++) {
    const zz = -D + i * (D * 2) / 7;
    for (let k = 0; k < SEGS; k++) {
      const p = archAt(Math.PI * (k + 0.5) / SEGS);
      b.push(); b.translate(p.x, p.y, zz); b.rotZ(p.rot);
      b.box(0.26, p.len * 1.08, 0.5, DARK, { p: 2, s: 3, g: 0.08, d: 1 });
      b.pop();
    }
  }
  // horizontal roof laths running the length of the trap
  for (let k = 0; k < SEGS; k += 2) {
    const p = archAt(Math.PI * (k + 0.5) / SEGS);
    b.push();
    b.translate(p.x * 1.02, WALL + (p.y - WALL) * 1.02, 0);
    b.rotZ(p.rot);
    b.box(0.18, 0.5, D * 2 + 0.4, ROOF, { p: 2, s: 2.4, g: 0.1, d: 1 });
    b.pop();
  }
  // stone footing
  b.push(); b.translate(0, 0.5, 0);
  b.box(W * 2 + 1.4, 1.0, D * 2 + 1.4, 0x8d8578, { p: 4, s: 0.9, g: 0.04, d: 1 }); b.pop();

  // ---- front elevation ----
  const fz = D + 0.12;
  b.push(); b.translate(0, 0, fz);
  // double doors
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 1.62, 2.6, 0);
    b.box(3.05, 5.2, 0.42, 0x8a4b2f, { p: 2, s: 2.6, g: 0.2, d: 0.95 });
    b.pop();
    b.push(); b.translate(s * 0.42, 3.1, 0.28);
    b.cyl(0.10, 0.10, 1.4, 8, 0xc9a86a, { p: 5, s: 2, g: 0.85, d: 0.5 });
    b.pop();
    b.push(); b.translate(s * 1.62, 3.75, 0.26); b.rotX(Math.PI / 2);
    b.cyl(0.66, 0.66, 0.2, 14, 0xbfe9f5, { p: 15, s: 1, g: 0.9, d: 0.2 }); b.pop();
    b.push(); b.translate(s * 1.62, 3.75, 0.30);
    b.ringFace(0.70, 0.10, 0xdfd6c2, { p: 5, s: 2, g: 0.5, d: 0.5 }, 6, 14); b.pop();
  }
  b.push(); b.translate(0, 5.45, 0.1); b.box(7.4, 0.6, 0.6, DARK, { p: 2, s: 3, g: 0.1, d: 1 }); b.pop();
  // portholes flanking the door
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 8.6, 4.6, 0.1);
    b.ringFace(2.05, 0.38, 0xdfd6c2, { p: 5, s: 2, g: 0.5, d: 0.7 }, 8, 22); b.pop();
    b.push(); b.translate(s * 8.6, 4.6, 0.02); b.rotX(Math.PI / 2);
    b.cyl(1.98, 1.98, 0.16, 22, 0xffe9a8, { p: 15, s: 1, g: 0.9, d: 0.25 }); b.pop();
    // the cross sits *in* the porthole plane, so it rotates about Z only
    for (const bar of [Math.PI / 4, -Math.PI / 4]) {
      b.push(); b.translate(s * 8.6, 4.6, 0.24); b.rotZ(bar);
      b.box(3.9, 0.17, 0.22, 0xdfd6c2, { p: 5, s: 2, g: 0.5, d: 0.6 }); b.pop();
    }
  }
  // lifebuoy high on the gable
  b.push(); b.translate(0, 7.9, 0.35); lifebuoy(b, 1.7); b.pop();
  // awning-ish porch beam on two posts
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 5.6, 2.4, 2.6);
    b.cyl(0.28, 0.32, 4.8, 8, DARK, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  }
  b.push(); b.translate(0, 4.9, 2.6);
  b.box(11.8, 0.55, 0.55, DARK, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  b.push(); b.translate(0, 5.4, 1.4); b.rotX(-0.42);
  b.box(11.8, 0.3, 2.9, 0x9a3b30, { p: 8, s: 1, g: 0.2, d: 0.8 }); b.pop();
  b.pop();

  // rope trim around the base
  ropeLoop(b, W + 0.75, D + 0.75, 1.35, 0.26, 0xc9a86a, 2.2);

  // roof pipe
  b.push(); b.translate(-W * 0.45, PEAK - 0.6, -D * 0.35);
  b.cyl(0.55, 0.6, 3.2, 12, 0x59636b, { p: 5, s: 1.6, g: 0.5, d: 0.95 });
  // the pipe ends 1.6 above its centre; +1.9 floated the collar 0.161 clear
  b.translate(0, 1.55, 0);
  b.ringFlat(0.68, 0.16, 0x49555b, { p: 5, s: 2, g: 0.55, d: 0.9 }, 6, 14);
  b.pop();

  // ---- the anchor out front ----
  b.push(); b.translate(-W - 5.5, 0, D + 5.0); b.rotY(0.5); b.rotZ(0.08);
  anchorProp(b, 12.5);
  b.pop();
  b.push(); b.translate(-W - 5.5, 0.4, D + 5.0);
  b.mesh(Prim.cyl(3.2, 3.6, 0.8, 18), 0xc8bda0, { p: 4, s: 1.2, g: 0.05, d: 0.9 }); b.pop();

  // ---- the sign on two posts ----
  const sx = W - 2.5, sz = D + 8.5;
  // The posts stand BEHIND the board.  On the same z they reached 0.42 forward
  // against a board only 0.275 thick and a sign plate main.js pushes 0.34 out,
  // so they poked through the face of their own sign — 14 of 1681 rays fired at
  // the plate hit a post first.  Set back 0.55 they still bite 0.145 into the
  // board's back face and nothing crosses the front.
  for (const s of [-1, 1]) {
    b.push(); b.translate(sx + s * 4.2, 3.2, sz - 0.55);
    b.cyl(0.35, 0.42, 6.4, 10, DARK, { p: 2, s: 2.2, g: 0.1, d: 1 }); b.pop();
  }
  b.push(); b.translate(sx, 7.4, sz);
  b.box(10.4, 3.6, 0.55, 0x6d4a2e, { p: 2, s: 1.6, g: 0.08, d: 1 }); b.pop();
  b.push(); b.translate(sx, 9.55, sz); b.rotX(-0.3);
  b.box(11.6, 0.35, 1.9, 0x9a3b30, { p: 2, s: 2, g: 0.12, d: 1 }); b.pop();
  ctx.sign(['THE KRUSTY', 'KRAB'],
    { w: 640, h: 260, shape: 'none', ink: '#f7e8c8', outline: '#4a2a14', italic: true },
    [x + Math.sin(face) * sz + Math.cos(face) * sx, y + 7.5, z + Math.cos(face) * sz - Math.sin(face) * sx],
    face, 9.6);

  // parking bays
  b.identity(); b.translate(x, y, z); b.rotY(face);
  for (let i = 0; i < 5; i++) {
    b.push(); b.translate(-24 + i * 4.4, 0.16, D + 13);
    b.box(0.3, 0.05, 8.5, 0xf3e6bd, { p: 0, s: 1, g: 0.1, d: 0.3 });
    b.pop();
  }

  return { name: 'The Krusty Krab', short: 'Home of the Krabby Patty', x, z, y, r: 26, view: { d: 44, h: 14, a: face } };
}

/* ============================== CHUM BUCKET =============================== */

function chumBucket(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y, z); b.rotY(face);
  const METAL = 0x7d8d96, DARKM = 0x4d5c66;
  const P = { p: 5, s: 0.7, g: 0.5, d: 1 };
  const H = 14.5, RB = 6.0, RT = 8.2;

  // the bucket
  b.push(); b.translate(0, H / 2, 0);
  b.cyl(RT, RB, H, 28, METAL, P); b.pop();
  b.push(); b.translate(0, H + 0.35, 0);
  b.ringFlat(RT, 0.45, DARKM, { p: 5, s: 1.6, g: 0.55, d: 1 }, 8, 30); b.pop();
  b.push(); b.translate(0, 0.4, 0);
  b.cyl(RB + 0.5, RB + 0.7, 0.8, 28, DARKM, P); b.pop();
  for (let i = 1; i <= 3; i++) {
    const t = i / 4, r = lerp(RB, RT, t);
    // a hoop banding a vertical bucket: ringFlat, not a torus with a
    // hand-written rotX(90°) — the one call the convention exists to stop
    b.push(); b.translate(0, t * H, 0);
    b.ringFlat(r + 0.06, 0.22, tweak(METAL, 0, 0, -0.12), { p: 5, s: 1.6, g: 0.5, d: 1 }, 6, 30);
    b.pop();
  }
  // handle
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * (RT - 0.2), H - 0.6, 0);
    b.sph(0.7, DARKM, P, 10, 8); b.pop();
  }
  // A half-torus already ENDS on the x axis, at (±r, 0, 0) — exactly where the
  // two pivot knobs above stand.  The rotY(90°) that used to be here swung the
  // bail into the z–y plane, so its ends came down 90° round the rim: measured,
  // 10.264 m from the knob each was supposed to hang on.  Same class as the
  // torus rule at the top of the file, one axis over.
  b.push(); b.translate(0, H - 0.6, 0);
  b.ringFace(RT - 0.2, 0.34, DARKM, { p: 5, s: 1.6, g: 0.55, d: 1 }, 8, 26, Math.PI);
  b.pop();

  // entrance porch
  const fz = lerp(RB, RT, 0.25);
  b.push(); b.translate(0, 0, fz + 0.4);
  b.push(); b.translate(0, 2.1, 0); b.box(3.4, 4.2, 1.2, DARKM, P); b.pop();
  b.push(); b.translate(0, 1.9, 0.7); b.box(2.5, 3.7, 0.4, 0x2f3d45, { p: 5, s: 3, g: 0.4, d: 0.9 }); b.pop();
  b.push(); b.translate(0.85, 2.0, 0.95); b.sph(0.16, 0xbfc9cf, { p: 5, s: 2, g: 0.9, d: 0.4 }, 8, 6); b.pop();
  b.push(); b.translate(0, 4.6, 0.9); b.rotX(-0.35);
  b.box(4.6, 0.22, 2.0, 0x8c3b3b, { p: 8, s: 1, g: 0.25, d: 0.8 }); b.pop();
  b.push(); b.translate(0, 0.14, 1.6); b.box(5.0, 0.28, 2.4, 0x9aa4a9, { p: 16, s: 1.1, g: 0.35, d: 0.9 }); b.pop();
  b.pop();

  // lab chimney + antenna
  b.push(); b.translate(-3.6, H + 1.6, -2.2);
  b.cyl(0.85, 0.95, 3.6, 14, DARKM, P);
  // the chimney tops out 1.8 above its own centre, so +2.2 left the cap
  // hanging 0.227 above it; 1.7 bands the top of the flue
  b.translate(0, 1.7, 0); b.ringFlat(1.05, 0.2, 0x3c4952, { p: 5, s: 2, g: 0.5, d: 1 }, 6, 16);
  b.pop();
  b.push(); b.translate(3.8, H + 3.4, 1.2);
  b.cyl(0.14, 0.18, 7.0, 8, DARKM, P);
  b.translate(0, 3.8, 0); b.sph(0.6, 0xff5a4a, { p: 15, s: 1, g: 0.9, d: 0.3 }, 10, 8);
  b.pop();
  // satellite-ish dish, on a mast — it used to hang 0.103 clear of everything
  // 3.4 long, not 2.8, with the base left where it was: at 2.8 the mast topped
  // out at H+2.2 under a dish seated at H+2.4 and the two missed each other by
  // 0.043 m.  Now the mast reaches H+2.5 and the dish is bedded 0.1 onto it.
  b.push(); b.translate(-5.2, H + 1.1, 2.6);
  b.cyl(0.16, 0.20, 3.4, 8, DARKM, P); b.pop();
  // The dish was a single-surface lathe, i.e. a hole: a back-face-first ray
  // scan over 24 directions found 117 of 8080 rays (1.45 %) hitting a back
  // face first and 45 (0.56 %) finding no front face at all — from anywhere
  // above, you looked straight through the Chum Bucket.  The profile now runs
  // out along the back, over the rim and in along the face, so it is a solid.
  b.push(); b.translate(-5.2, H + 2.4, 2.6); b.rotZ(0.5); b.rotX(-0.7);
  b.mesh(lathe([[0, 0.00], [2.20, 0.20], [2.40, 1.00], [2.26, 1.04], [2.02, 0.34], [0, 0.14]], 18),
    0xb9c3c9, { p: 5, s: 1.4, g: 0.5, d: 0.9 });
  b.pop();

  // painted banner across the bucket
  ctx.sign(['CHUM BUCKET'],
    { w: 768, h: 200, shape: 'none', ink: '#f2f6f8', outline: '#22303a', italic: true },
    [x + Math.sin(face) * (lerp(RB, RT, 0.62) + 0.25), y + H * 0.62, z + Math.cos(face) * (lerp(RB, RT, 0.62) + 0.25)],
    face, 11.5);

  // a sad little sign out front
  b.identity(); b.translate(x, y, z); b.rotY(face);
  b.push(); b.translate(6.5, 2.2, 12.5);
  b.cyl(0.22, 0.26, 4.4, 8, 0x53616b, { p: 5, s: 2, g: 0.4, d: 1 });
  b.pop();
  ctx.sign(['FREE', 'CHUM'], { w: 300, h: 240, shape: 'round', bg: '#dfe6ea', border: '#22303a', ink: '#22303a' },
    [x + Math.sin(face) * 12.5 + Math.cos(face) * 6.5, y + 5.2, z + Math.cos(face) * 12.5 - Math.sin(face) * 6.5],
    face, 2.6);

  return { name: 'The Chum Bucket', short: "Plankton's laboratory", x, z, y, r: 16, view: { d: 36, h: 13, a: face } };
}

/* ============================= SANDY'S TREEDOME =========================== */

function treedome(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y, z); b.rotY(face);
  const R = 15.5;

  // foundation ring
  b.push(); b.translate(0, 0.5, 0);
  b.mesh(Prim.cyl(R + 1.4, R + 2.2, 1.0, 40), 0x8d8578, { p: 4, s: 0.9, g: 0.05, d: 1 }); b.pop();
  b.push(); b.translate(0, 1.1, 0);
  b.ringFlat(R + 0.6, 0.5, 0x9aa4a9, { p: 5, s: 1.2, g: 0.55, d: 1 }, 8, 44); b.pop();

  // meridian ribs + latitude hoops.  Both were raw Prim.torus calls, one of
  // them with a hand-written rotX(90°) — exactly the pair the builder's
  // ringFace/ringFlat exist to keep straight.  Same geometry, stated intent.
  for (let i = 0; i < 12; i++) {
    b.push(); b.translate(0, 1.0, 0); b.rotY((i / 12) * Math.PI);
    b.ringFace(R, 0.20, 0xb9c3c9, { p: 5, s: 1.6, g: 0.6, d: 0.9 }, 6, 30, Math.PI);
    b.pop();
  }
  for (let i = 1; i <= 3; i++) {
    const a = (i / 4) * Math.PI * 0.5;
    // the hoop is a latitude circle of the same sphere as the glass: radius
    // cos(a)·R at height 1.0 + sin(a)·R
    b.push(); b.translate(0, 1.0 + Math.sin(a) * R, 0);
    b.ringFlat(Math.cos(a) * R, 0.16, 0xb9c3c9, { p: 5, s: 1.6, g: 0.6, d: 0.9 }, 6, 40);
    b.pop();
  }
  // crown fitting
  b.push(); b.translate(0, R + 1.1, 0); b.sph(1.0, 0x9aa4a9, { p: 5, s: 1.4, g: 0.6, d: 0.9 }, 12, 8); b.pop();

  // grass floor
  b.push(); b.translate(0, 1.05, 0);
  b.mesh(Prim.cyl(R - 0.3, R - 0.3, 0.5, 40), 0x6fbb4e, { p: 12, s: 1.1, g: 0.06, d: 1 }); b.pop();

  // the oak
  b.push(); b.translate(-2.0, 1.2, -1.5);
  b.mesh(lathe([[2.4, 0], [1.5, 1.2], [1.15, 4.0], [1.0, 7.0], [0.8, 8.4]], 14),
    0x7a5636, { p: 2, s: 1.3, g: 0.06, d: 1 });
  // hollow (her front door)
  b.push(); b.translate(0, 3.0, 1.05); b.rotX(Math.PI / 2);
  b.cyl(0.85, 0.85, 0.7, 14, 0x2a1d12, { p: 0, s: 1, g: 0.05, d: 0.4 }); b.pop();
  // …and something to reach it with.  The sill measures y = 2.15 in oak-local
  // (world 3.35), i.e. 2.05 above the grass at 1.3: a front door up a bare
  // trunk.  Three log blocks, each running back to z = 1.05 (inside the trunk
  // flare, which is 2.14 wide at the bottom step and 1.39 at the top one) so
  // every tread rests on the whole of the one below rather than on one edge.
  for (let i = 0; i < 3; i++) {
    const h = 0.70 * (i + 1);           // tops at 0.70 / 1.40 / 2.10, sill 2.15
    const zf = 3.30 - i * 0.70;         // front edge steps back toward the trunk
    b.push(); b.translate(0, h / 2, (1.05 + zf) / 2);
    b.box(2.0 - i * 0.3, h, zf - 1.05, 0x8a6238, { p: 2, s: 2.2, g: 0.1, d: 1 });
    b.pop();
  }
  // ---- crown ----
  // Built from many small smooth clusters, not a handful of rockGeo lumps: the
  // same warped icosahedron that makes convincing boulders reads as a pile of
  // rocks when it is painted green, because the silhouette is faceted.
  const boughs = [
    [0.0, 6.8, 0.0, 0.0], [2.6, 6.4, 1.0, -0.9], [-2.4, 6.6, -1.1, 0.9],
    [0.7, 6.2, -2.5, 0.0], [-0.9, 6.3, 2.4, 0.0],
  ];
  for (const [bx, by, bz, tilt] of boughs) {
    if (bx || bz) {
      b.push();
      b.translate(bx * 0.45, by - 0.4, bz * 0.45);
      b.rotZ(tilt * 0.55); b.rotX(bz * 0.16);
      b.cyl(0.20, 0.36, 2.4, 7, 0x7a5636, { p: 2, s: 1.8, g: 0.06, d: 1 });
      b.pop();
    }
  }
  const CROWN = [];
  // a dome of clusters: a wide lower tier, a narrower upper one, plus a cap
  for (let ring = 0; ring < 3; ring++) {
    const n = [7, 5, 3][ring];
    const rad = [3.5, 2.5, 1.2][ring];
    const y = [8.0, 9.7, 11.0][ring];
    const size = [2.05, 1.85, 1.6][ring];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + ring * 0.7;
      CROWN.push([Math.cos(a) * rad, y + Math.sin(a * 2.3 + ring) * 0.5,
        Math.sin(a) * rad, size * (0.85 + 0.3 * ((i * 7 + ring * 3) % 5) / 5)]);
    }
  }
  CROWN.push([0, 8.7, 0, 3.0]);
  for (const [bx, by, bz, br] of CROWN) {
    b.push(); b.translate(bx, by, bz);
    b.scale(1, 0.88, 1);
    b.sph(br, 0x4f9e3c, { p: 12, s: 1.5, g: 0.10, d: 1 }, 12, 9);
    b.pop();
  }
  // a few darker clusters underneath for depth
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.4;
    b.push();
    b.translate(Math.cos(a) * 2.7, 7.5 + (i % 2) * 0.4, Math.sin(a) * 2.7);
    b.scale(1, 0.8, 1);
    b.sph(1.5, 0x3d7c2e, { p: 12, s: 2.0, g: 0.08, d: 1 }, 10, 8);
    b.pop();
  }
  // ---- the swing bough, its rope and the tyre ----
  // The bough used to be posed by eye with rotZ(-0.9)·rotX(0.3), and both ends
  // landed wrong: its fat end sat at horizontal r = 2.23 where the trunk is only
  // 1.05 wide, so it floated 0.89 clear of the trunk, and its outer 60 % was
  // swallowed by crown cluster #26 — none of it was actually visible.  The rope
  // then hung from world (2.00, 7.80, 2.11), which measures 1.40 m from the
  // nearest point of the bough's surface: it was tied to thin air.
  // Bough now laid between three sampled points, the way the arms and roof ribs
  // elsewhere in this file had to be fixed.
  // root is set far enough in that the whole end cap is buried, not just its
  // centre: |(x,z)| = 0.52 + the 0.32 cap radius = 0.84, against a trunk radius
  // of 1.09 at y = 5.20.
  const SA = [0.35, 5.20, 0.38];
  const SM = [2.04, 6.23, 2.22];   // a slight upward kink
  const SB = [3.52, 6.70, 3.83];   // tip: 1.33 ellipsoid-radii clear of the nearest cluster
  const BARK = { p: 2, s: 1.6, g: 0.06, d: 1 };
  b.beam(SA, SM, 0.32, 0x7a5636, BARK, 7);
  b.beam(SM, SB, 0.23, 0x7a5636, BARK, 7);
  b.push(); b.translate(SM[0], SM[1], SM[2]); b.sph(0.31, 0x7a5636, BARK, 8, 6); b.pop();
  // rope drops plumb from 0.12 above the bough axis at 86 % of the outer
  // segment — 0.117 perpendicular to that axis, inside its 0.23 radius.
  const SWT = 0.86;
  const SWX = SM[0] + (SB[0] - SM[0]) * SWT, SWZ = SM[2] + (SB[2] - SM[2]) * SWT;
  const ROPE_TOP = SM[1] + (SB[1] - SM[1]) * SWT + 0.12;
  const TYR = 0.95, TYT = 0.34;
  // grass is at oak-local y = 0.1 (world 1.3); the tyre's lowest point clears it by 0.85
  const TYY = 0.1 + 0.85 + TYR + TYT;
  const ROPE_BOT = TYY + TYR;      // the rope ends inside the top of the tread
  b.push(); b.translate(SWX, (ROPE_TOP + ROPE_BOT) / 2, SWZ);
  b.cyl(0.06, 0.06, ROPE_TOP - ROPE_BOT, 6, 0x8a7a5a, { p: 10, s: 4, g: 0.05, d: 1 });
  b.pop();
  b.push(); b.translate(SWX, ROPE_BOT + 0.30, SWZ);
  b.sph(0.13, 0x8a7a5a, { p: 10, s: 4, g: 0.05, d: 1 }, 8, 6); b.pop();   // the knot
  // the tyre hangs in a vertical plane, turned to the trunk's radial normal the
  // same way a porthole on a body of revolution is
  b.push(); b.translate(SWX, TYY, SWZ); b.rotY(Math.atan2(SWX, SWZ));
  b.ringFace(TYR, TYT, 0x2b2b2f, { p: 5, s: 2.4, g: 0.15, d: 0.9 }, 8, 18);
  b.pop();
  b.pop();

  // picnic table + a jug of nuts
  // grass surface is at y=1.3; the table top has to clear it
  b.push(); b.translate(5.5, 2.05, 3.5); b.rotY(0.5);
  b.box(4.4, 0.22, 2.0, 0xa87b4a, { p: 2, s: 2.4, g: 0.1, d: 1 });
  for (const sx of [-1, 1]) {
    b.push(); b.translate(sx * 1.7, -0.6, 0); b.box(0.22, 1.2, 1.9, 0x8a6238, { p: 2, s: 3, g: 0.1, d: 1 }); b.pop();
    b.push(); b.translate(sx * 1.7, -0.35, 0); b.box(0.3, 0.18, 3.2, 0x8a6238, { p: 2, s: 3, g: 0.1, d: 1 }); b.pop();
  }
  for (const sz of [-1, 1]) {
    b.push(); b.translate(0, -0.35, sz * 1.35); b.box(4.4, 0.18, 0.8, 0xa87b4a, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  }
  // the jug of nuts the comment above has always promised.  The table top is
  // 0.22 thick about its own centre, so its surface is at local y = +0.11 and
  // everything standing on it is measured up from there.
  b.push(); b.translate(-1.35, 0.11, 0.25);
  b.push(); b.translate(0, 0.22, 0); b.cyl(0.17, 0.24, 0.44, 10, 0xb98a55, { p: 6, s: 1.6, g: 0.18, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 0.52, 0); b.cyl(0.09, 0.13, 0.16, 8, 0xb98a55, { p: 6, s: 1.6, g: 0.18, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 0.64, 0); b.sph(0.10, 0x6b4a2a, { p: 2, s: 2, g: 0.1, d: 1 }, 8, 6); b.pop();
  b.pop();
  for (const [ax, az] of [[-0.45, 0.15], [-0.2, -0.3], [0.15, 0.05]]) {
    // squashed 0.85 in y, so the resting height is 0.11·0.85 = 0.0935, not 0.11
    b.push(); b.translate(ax, 0.11 + 0.0935, az);
    b.scale(1, 0.85, 1); b.sph(0.11, 0x8a6238, { p: 2, s: 1.4, g: 0.2, d: 1 }, 8, 6); b.pop();
  }
  b.pop();

  // airlock tunnel + hatch
  b.push(); b.translate(0, 3.0, R + 1.0); b.rotX(Math.PI / 2);
  b.cyl(2.6, 2.6, 7.0, 20, 0xa8b2b8, { p: 5, s: 1.2, g: 0.5, d: 1 }); b.pop();
  b.push(); b.translate(0, 3.0, R + 4.5); b.rotX(Math.PI / 2);
  b.cyl(3.0, 3.0, 0.7, 20, 0x8e9aa1, { p: 5, s: 1.4, g: 0.5, d: 1 }); b.pop();
  b.push(); b.translate(0, 3.0, R + 4.95);
  b.ringFace(1.6, 0.28, 0xffd447, { p: 5, s: 2, g: 0.7, d: 0.8 }, 8, 18); b.pop();
  for (let i = 0; i < 5; i++) {
    b.push(); b.translate(0, 3.0, R + 5.0); b.rotZ((i / 5) * TAU);
    b.translate(1.6, 0, 0); b.box(0.7, 0.18, 0.4, 0xffd447, { p: 5, s: 2, g: 0.7, d: 0.8 }); b.pop();
  }
  // Steps up to the hatch.  The old flight had 0.55 risers under 0.50-thick
  // treads, so there was a 0.05 slot between every step; the bottom one floated
  // 0.10 above the ground; and the top one stopped at z = 21.10, leaving a 0.75
  // gap to the flange face at z = 20.35 — a staircase that reached nothing.
  // Nested blocks all rooted at y = 0 and running back to z = 19.0 (inside the
  // tunnel, whose axis is at y = 3.0 with radius 2.6), so the flight is solid,
  // sits on the sand and dies into the hatch surround.
  for (let i = 0; i < 3; i++) {
    const h = 0.55 * (i + 1);           // treads at 0.55 / 1.10 / 1.65
    const zf = R + 7.1 - i * 1.2;       // front edges 22.6 / 21.4 / 20.2
    b.push(); b.translate(0, h / 2, (19.0 + zf) / 2);
    b.box(5.0, h, zf - 19.0, 0x9aa4a9, { p: 16, s: 1.2, g: 0.3, d: 0.9 }); b.pop();
  }

  // the glass shell itself (transparent, added as its own mesh)
  ctx.glass(new THREE.SphereGeometry(R, 40, 24, 0, TAU, 0, Math.PI * 0.5),
    new THREE.Vector3(x, y + 1.0, z), 0xbdf3ff, 0.13);

  // sign stands off to one side so it does not block the airlock
  const sgx = -12.5, sgz = R + 7.0;
  ctx.sign(["SANDY'S"], { w: 512, h: 200, shape: 'plank', bg: '#e6c68a', border: '#5c3a1e', ink: '#5c3a1e' },
    [x + Math.sin(face) * sgz + Math.cos(face) * sgx, y + 6.2,
     z + Math.cos(face) * sgz - Math.sin(face) * sgx], face, 5.6);
  b.identity(); b.translate(x, y, z); b.rotY(face);
  // The posts are pinned to the dome's own ground height, but they stand 25.7 m
  // out from its centre, past the edge of the 26 m flat: measured against the
  // finished terrain their feet were 0.611 and 0.687 m in the air.  Run them
  // 1.0 down instead of stopping at 0, so they are planted at either end.
  for (const s of [-1, 1]) {
    b.push(); b.translate(sgx + s * 2.4, 2.3, sgz);
    b.cyl(0.2, 0.24, 6.6, 8, 0x5c3a1e, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  }

  return { name: "Sandy's Treedome", short: 'Air, grass and a tyre swing', x, z, y, r: 22, view: { d: 46, h: 18, a: face } };
}

/* ========================= MRS PUFF'S BOATING SCHOOL ====================== */

function boatingSchool(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y, z); b.rotY(face);
  const W = 12.5, D = 8.5, H = 7.5;
  const CREAM = 0xf1e2bd, BLUE = 0x2f6f9e;

  b.push(); b.translate(0, H / 2, 0); b.box(W * 2, H, D * 2, CREAM, { p: 11, s: 0.6, g: 0.08, d: 0.9 }); b.pop();
  // hipped roof
  b.push(); b.translate(0, H + 1.9, 0); b.rotY(Math.PI / 4);
  b.mesh(Prim.cone(Math.max(W, D) * 1.34, 4.0, 4), BLUE, { p: 9, s: 0.8, g: 0.2, d: 1 }); b.pop();
  b.push(); b.translate(0, H + 0.25, 0);
  b.box(W * 2 + 1.2, 0.5, D * 2 + 1.2, 0xfdf6e6, { p: 0, s: 1, g: 0.15, d: 0.5 }); b.pop();

  // windows and door
  const fz = D + 0.1;
  for (let i = -2; i <= 2; i++) {
    if (i === 0) continue;
    b.push(); b.translate(i * 4.3, 3.6, fz);
    b.box(2.9, 3.0, 0.3, 0xbfe9f5, { p: 15, s: 1, g: 0.85, d: 0.25 });
    b.push(); b.translate(0, 0, 0.16); b.box(3.2, 0.2, 0.3, 0xfdf6e6, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
    b.push(); b.translate(0, 0, 0.16); b.box(0.2, 3.2, 0.3, 0xfdf6e6, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
    b.pop();
  }
  b.push(); b.translate(0, 2.3, fz); b.box(3.4, 4.6, 0.4, 0xc0392b, { p: 2, s: 2.6, g: 0.25, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 2.3, fz + 0.1); b.box(0.16, 4.6, 0.3, 0xfdf6e6, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
  b.push(); b.translate(0, 4.9, fz + 0.6); b.rotX(-0.4);
  b.box(6.2, 0.25, 2.4, BLUE, { p: 8, s: 1, g: 0.2, d: 0.8 }); b.pop();
  b.push(); b.translate(0, 0.15, fz + 1.2); b.box(6.6, 0.3, 2.4, 0xe6dcc4, { p: 4, s: 1.2, g: 0.05, d: 0.8 }); b.pop();

  // little lighthouse tower on the corner
  b.push(); b.translate(-W - 1.2, 0, -D + 2.0);
  b.push(); b.translate(0, 7.0, 0); b.cyl(2.0, 2.6, 14.0, 18, 0xfdf6e6, { p: 0, s: 1, g: 0.12, d: 0.6 }); b.pop();
  for (let i = 0; i < 4; i++) {
    b.push(); b.translate(0, 1.8 + i * 3.4, 0);
    b.cyl(2.48 - i * 0.11, 2.55 - i * 0.11, 1.7, 18, 0xc0392b, { p: 0, s: 1, g: 0.12, d: 0.5 }); b.pop();
  }
  // gallery / lantern / cap: the shaft tops out at 14.00 and each of these
  // three used to start where the one below ended plus a slot — gallery 0.150
  // above the shaft, lantern 0.150 above the gallery, cap flush on the lantern
  b.push(); b.translate(0, 14.1, 0); b.cyl(2.5, 2.5, 0.5, 18, 0x37474f, { p: 5, s: 1.6, g: 0.5, d: 0.9 }); b.pop();
  b.push(); b.translate(0, 15.2, 0); b.cyl(1.7, 1.7, 2.0, 14, 0xffe9a8, { p: 15, s: 1, g: 0.9, d: 0.2 }); b.pop();
  b.push(); b.translate(0, 17.1, 0); b.mesh(Prim.cone(2.3, 2.0, 14), 0xc0392b, { p: 9, s: 1.2, g: 0.2, d: 0.9 }); b.pop();
  b.pop();

  // driving course: painted pad + cones + a boat-car
  b.push(); b.translate(0, 0.12, D + 24);
  b.box(34, 0.16, 26, 0x8f8879, { p: 11, s: 0.55, g: 0.05, d: 0.9 }); b.pop();
  for (let i = 0; i < 9; i++) {
    b.push();
    b.translate(-13 + (i % 3) * 13 + Math.sin(i) * 2.4, 0.22, D + 13 + Math.floor(i / 3) * 8.4);
    trafficCone(b, 1.0); b.pop();
  }
  for (let i = 0; i < 6; i++) {
    b.push(); b.translate(-15 + i * 6, 0.22, D + 24);
    b.box(0.35, 0.05, 3.2, 0xf3e6bd, { p: 0, s: 1, g: 0.1, d: 0.3 }); b.pop();
  }

  ctx.sign(["MRS. PUFF'S", 'BOATING SCHOOL'],
    { w: 768, h: 300, shape: 'plank', bg: '#f6ecd0', border: '#2f6f9e', ink: '#2f6f9e', accent: '#c0392b' },
    [x + Math.sin(face) * (D + 6.0) + Math.cos(face) * 0, y + 7.2, z + Math.cos(face) * (D + 6.0)], face, 11);
  b.identity(); b.translate(x, y, z); b.rotY(face);
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 4.6, 2.4, D + 6.0);
    b.cyl(0.26, 0.3, 5.0, 8, 0x2f6f9e, { p: 5, s: 2, g: 0.4, d: 0.9 }); b.pop();
  }

  return { name: "Mrs. Puff's Boating School", short: 'Please drive carefully', x, z, y, r: 26, view: { d: 48, h: 16, a: face } };
}

/* =============================== GOO LAGOON ============================== */

function gooLagoon(b, world, rng, ctx) {
  const d = DISTRICTS.gooLagoon;
  const cx = d.x, cz = d.z;
  // base(), not height(): height() now includes the raised causeway the roads
  // stamp across the basin, so measuring from it fed its own +7.5 back in and
  // put the goo surface at -10.62 instead of -19.51 — nine metres above the
  // road that was just lifted clear of it.  `gooLift` lives on the region so
  // the goo mesh, the plot zoning and the causeway all read the same number.
  const gooY = world.base(cx, cz) + d.gooLift;

  // lifeguard tower
  const lx = cx - 62, lz = cz - 46;
  const ly = world.height(lx, lz);
  b.identity(); b.translate(lx, ly, lz); b.rotY(Math.atan2(cx - lx, cz - lz));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.push(); b.translate(sx * 2.4, 3.2, sz * 2.4); b.rotZ(-sx * 0.06); b.rotX(sz * 0.06);
    b.cyl(0.28, 0.34, 6.6, 8, 0xd8c8a8, { p: 2, s: 2.2, g: 0.1, d: 1 }); b.pop();
  }
  b.push(); b.translate(0, 6.6, 0); b.box(7.0, 0.4, 7.0, 0xd8c8a8, { p: 2, s: 1.8, g: 0.1, d: 1 }); b.pop();
  b.push(); b.translate(0, 8.2, -3.2); b.box(7.0, 3.0, 0.35, 0xf1e2bd, { p: 2, s: 2, g: 0.1, d: 1 }); b.pop();
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 3.3, 8.2, 0); b.box(0.35, 3.0, 7.0, 0xf1e2bd, { p: 2, s: 2, g: 0.1, d: 1 }); b.pop();
  }
  b.push(); b.translate(0, 10.2, 0); b.rotY(Math.PI / 4);
  b.mesh(Prim.cone(5.6, 2.2, 4), 0xd8483c, { p: 9, s: 1, g: 0.2, d: 1 }); b.pop();
  b.push(); b.translate(0, 7.4, 3.4); lifebuoy(b, 1.1); b.pop();
  ctx.sign(['LIFEGUARD'], { w: 512, h: 140, shape: 'none', ink: '#ffffff', outline: '#a02a20' },
    [lx + Math.sin(Math.atan2(cx - lx, cz - lz)) * 3.6, ly + 9.4, lz + Math.cos(Math.atan2(cx - lx, cz - lz)) * 3.6],
    Math.atan2(cx - lx, cz - lz), 5.2);

  // umbrellas, towels, boards, rings
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, TAU), rad = rng.range(130, 205);
    const px = cx + Math.cos(a) * rad, pz = cz + Math.sin(a) * rad * 0.86;
    if (!world.isFree(px, pz, 4)) continue;
    const py = world.height(px, pz);
    if (py < gooY + 0.5) continue;
    world.reserve(px, pz, 4, 'beach');
    b.identity(); b.translate(px, py, pz); b.rotY(rng.range(0, TAU));
    const kind = rng.pickW([['umbrella', 3], ['board', 2], ['towel', 3], ['ring', 1]]);
    if (kind === 'umbrella') {
      b.push(); b.rotZ(rng.gauss() * 0.18);
      // The shaft goes 1.0 m under the sand rather than standing on it: main.js
      // runs world.smoothFlat(4) after buildLandmarks and the blur pulls the
      // beach down under anything planted flush (measured over three seeds, up
      // to 0.40 m on the open sand — and 2.87 m where Glove World's 96 m pad,
      // stamped later and without an isFree test, lands on top of the beach).
      b.push(); b.translate(0, 1.5, 0);
      b.cyl(0.12, 0.14, 5.0, 8, 0xe8e0c8, { p: 0, s: 1, g: 0.3, d: 0.4 }); b.pop();
      b.translate(0, 4.0, 0);
      const c1 = rng.pick([0xe8483c, 0x2f8fd0, 0xffc94d, 0xff6bb5]);
      // The hub.  The eight panels are cones tilted off the axis, so their inner
      // corners stop 0.79 m out from a shaft only 0.12 m thick — measured, all
      // eight panels of all six umbrellas hung as one ring 0.660 m clear of the
      // pole holding them up, and no amount of moving them in can close it
      // (the nearest a panel's own surface ever comes to the axis is 0.65 m).
      // A 0.86 m boss swallows those corners and reads as the runner a real
      // umbrella's ribs are pinned to.
      b.push(); b.translate(0, -0.30, 0);
      b.cyl(0.80, 0.86, 0.50, 10, 0xe8e0c8, { p: 0, s: 1, g: 0.3, d: 0.4 }); b.pop();
      for (let k = 0; k < 8; k++) {
        b.push(); b.rotY((k / 8) * TAU);
        b.translate(1.55, -0.55, 0); b.rotZ(-0.45);
        b.mesh(Prim.cone(1.3, 0.4, 3), k % 2 ? c1 : 0xfdf6e6, { p: 0, s: 1, g: 0.25, d: 0.4 });
        b.pop();
      }
      b.pop();
    } else if (kind === 'board') {
      // A board stood in the sand, leaning: the lathe runs local y -2.4…2.6 and
      // is lifted 2.2, so it plants itself 0.2 deep.  The rotX(90°) that used to
      // be here turned the +Y the profile grows along into +Z and laid the board
      // out flat in mid-water — measured, the four boards floated 1.088 / 1.335 /
      // 1.699 / 1.777 m above the sand.  The scale still flattens local z, which
      // is the board's thickness, so it is a board either way.
      // 1.5, not 2.2: the profile runs -2.4…2.6, so the old lift planted the
      // tip 0.2 m deep and smoothFlat's blur then lifted it clear of the sand
      // on 3 of the 10 boards a town scatters.  At 1.5 the tip is 0.9 m under.
      b.push(); b.rotZ(rng.range(-0.35, 0.35)); b.translate(0, 1.5, 0);
      b.scale(1, 1, 0.22);
      b.mesh(lathe([[0.02, -2.4], [0.9, -0.6], [1.0, 0.6], [0.55, 2.0], [0.02, 2.6]], 12),
        rng.pick([0xffc94d, 0x2fd0a0, 0xff6b6b, 0x9a86c8]), { p: 0, s: 1, g: 0.6, d: 0.3 });
      b.pop();
    } else if (kind === 'towel') {
      // 1.0 thick with its top face still at +0.15, so the towel reads exactly
      // as it did and the 0.85 m below grade is only there to keep it on the
      // sand after smoothFlat's blur has moved the sand (measured: 3 of the 6
      // towels a town lays came off the ground, by 0.11…0.29 m on the open
      // beach and 9.21 m inside Glove World's pad).
      b.push(); b.translate(0, -0.35, 0);
      b.box(2.6, 1.00, 4.2, rng.pick([0xff6b6b, 0x5fd0ff, 0xffd447, 0x7ef2a5]), { p: 8, s: 1, g: 0.1, d: 0.7 });
      b.pop();
    } else {
      b.push(); b.translate(0, 0.4, 0); b.rotX(rng.range(-0.2, 0.2)); lifebuoy(b, 1.0, rng.pick([0xe8483c, 0xffc94d])); b.pop();
    }
  }

  // snack shack
  const sx = cx + 78, sz = cz - 70, sy = world.height(sx, sz);
  const sf = Math.atan2(cx - sx, cz - sz);
  b.identity(); b.translate(sx, sy, sz); b.rotY(sf);
  b.push(); b.translate(0, 2.6, 0); b.box(10, 5.2, 7, 0xf1e2bd, { p: 2, s: 1.2, g: 0.1, d: 1 }); b.pop();
  b.push(); b.translate(0, 5.6, 0); b.box(11.2, 0.8, 8.2, 0x2fa08a, { p: 9, s: 1, g: 0.2, d: 1 }); b.pop();
  b.push(); b.translate(0, 3.6, 3.6); b.box(7.2, 2.6, 0.5, 0x2b1a10, { p: 0, s: 1, g: 0.1, d: 0.4 }); b.pop();
  b.push(); b.translate(0, 5.2, 5.0); b.rotX(-0.5); b.box(11.0, 0.25, 3.4, 0xe8483c, { p: 8, s: 1, g: 0.2, d: 0.8 }); b.pop();
  ctx.sign(['GOO LAGOON', 'SNACK BAR'],
    { w: 640, h: 260, shape: 'plank', bg: '#ffe9a8', border: '#8a4b2f', ink: '#8a4b2f' },
    [sx + Math.sin(sf) * 3.7, sy + 7.4, sz + Math.cos(sf) * 3.7], sf, 8);

  // volleyball net
  const vx = cx - 100, vz = cz + 58, vy = world.height(vx, vz);
  b.identity(); b.translate(vx, vy, vz); b.rotY(0.6);
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 6.0, 2.6, 0); b.cyl(0.16, 0.2, 5.2, 8, 0xd8c8a8, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  }
  b.push(); b.translate(0, 4.0, 0); b.box(12.0, 2.0, 0.08, 0xf7efd8, { p: 16, s: 2.6, g: 0.2, d: 1 }); b.pop();

  // the goo itself
  // generous footprint: the shoreline is decided by the seabed, not by this
  // ellipse, so the rim should sit outside anywhere the goo can reach
  ctx.goo({ x: cx, z: cz, y: gooY, rx: 246, rz: 214 });

  ctx.sign(['GOO LAGOON'],
    { w: 768, h: 200, shape: 'banner', bg: '#a8e05a', border: '#3f6b1e', ink: '#2c4d14' },
    [cx - 130, world.height(cx - 130, cz - 120) + 9, cz - 120], -0.7, 16);
  signPosts(b, world, cx - 130, world.height(cx - 130, cz - 120), cz - 120, -0.7, 16, 16 * 200 / 768, 9, 0x3f6b1e);

  return {
    name: 'Goo Lagoon', short: 'The beach',
    x: cx, z: cz, y: gooY, r: 200, view: { d: 210, h: 78, a: -2.35 },
  };
}

const lerpNum = (a, b, t) => a + (b - a) * t;

/* ============================== GLOVE WORLD ============================== */

function gloveWorld(b, world, rng, ctx) {
  const d = DISTRICTS.gloveWorld;
  const cx = d.x, cz = d.z, cy = world.height(cx, cz);
  const face = Math.atan2(0 - cx, 0 - cz);
  world.addFlat(cx, cz, 96, cy, 26);
  world.reserve(cx, cz, 100, 'park');

  b.identity(); b.translate(cx, cy, cz); b.rotY(face);
  // paved plaza
  b.push(); b.translate(0, 0.14, 0);
  b.mesh(Prim.cyl(88, 88, 0.2, 40), 0xc4b498, { p: 14, s: 1.1, g: 0.06, d: 0.8 }); b.pop();

  // ---- the giant glove gateway ----
  const GLOVE = 0xfdf6e6;
  b.push(); b.translate(0, 0, 62);
  b.push(); b.translate(0, 9.0, 0); b.scale(1.0, 1.0, 0.62);
  b.sph(7.4, GLOVE, { p: 0, s: 1, g: 0.25, d: 0.5 }, 20, 16); b.pop();
  const fingers = [[-4.4, 15.2, 0.16, 6.2], [-1.5, 16.6, 0.05, 7.4], [1.5, 16.4, -0.05, 7.0], [4.3, 15.0, -0.16, 5.8]];
  for (const [fx, fy, ft, fl] of fingers) {
    b.push(); b.translate(fx, fy, 0); b.rotZ(ft); b.scale(1, 1, 0.62);
    b.mesh(Prim.capsule(1.55, fl, 5, 12), GLOVE, { p: 0, s: 1, g: 0.25, d: 0.5 });
    b.pop();
  }
  b.push(); b.translate(-7.2, 10.4, 0); b.rotZ(1.05); b.scale(1, 1, 0.62);
  b.mesh(Prim.capsule(1.7, 5.0, 5, 12), GLOVE, { p: 0, s: 1, g: 0.25, d: 0.5 }); b.pop();
  b.push(); b.translate(0, 2.6, 0); b.scale(1, 1, 0.62);
  b.cyl(6.6, 6.9, 4.0, 22, 0xe8483c, { p: 8, s: 1, g: 0.2, d: 0.7 }); b.pop();
  // walk-through arch
  b.push(); b.translate(0, 3.0, 0); b.box(6.0, 6.0, 9.0, 0x1a2a33, { p: 0, s: 1, g: 0.05, d: 0.3 }); b.pop();
  b.pop();

  ctx.sign(['GLOVE WORLD!'],
    { w: 768, h: 220, shape: 'none', ink: '#ffd447', outline: '#b02a1e', italic: true, glow: '#ff9a3c' },
    [cx + Math.sin(face) * 62 + Math.sin(face) * 0, cy + 24.5, cz + Math.cos(face) * 62], face, 18);

  // ---- ferris wheel ----
  const wx = -34, wz = -18;
  b.push(); b.translate(wx, 0, wz);
  // A-frame legs.  The sign of the lean was inverted, which is the butterfly-roof
  // bug wearing a different hat: the feet ended up 1.59 m apart and the tops
  // 19.21 m apart, each top 9.60 m from an axle only 3.76 m long, so the legs
  // stopped in mid-air between the two rims instead of carrying the hub.
  // rotZ(+s·0.36) puts the feet at ±9.60 on the paving and the tops at ±0.80,
  // inside the axle's ±1.88.
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 5.2, 12, 0); b.rotZ(s * 0.36);
    b.cyl(0.6, 0.9, 25.0, 10, 0xd8483c, { p: 5, s: 1.4, g: 0.5, d: 0.95 }); b.pop();
  }
  b.push(); b.translate(0, 23.5, 0); b.rotZ(Math.PI / 2);
  b.cyl(0.8, 0.8, 3.6, 12, 0x37474f, { p: 5, s: 1.6, g: 0.6, d: 0.95 }); b.pop();
  const R = 17.5;
  for (const zz of [-1.4, 1.4]) {
    // the wheel stands upright, so this is a ringFace — not a raw Prim.torus
    b.push(); b.translate(0, 23.5, zz);
    b.ringFace(R, 0.42, 0xffd447, { p: 5, s: 1.6, g: 0.55, d: 0.9 }, 7, 44); b.pop();
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    b.push(); b.translate(0, 23.5, 0); b.rotZ(a); b.translate(0, R / 2, 0);
    b.cyl(0.14, 0.14, R, 6, 0xf1e2bd, { p: 5, s: 2, g: 0.5, d: 0.85 }); b.pop();
    // gondolas shaped like little gloves, on a hanger that reaches the wheel.
    // The car hangs 1.9 m under the rim point and is a capsule 1.15 m in
    // radius, so its crown stops 0.30 m short of the spoke end it hangs from —
    // and the two rims are offset to z = +-1.4, where the capsule is already
    // too narrow to reach them.  Measured: 3 of the 16 cars were a component of
    // their own, 0.200…0.300 m clear of the whole wheel.
    b.push();
    b.translate(Math.sin(a) * R, 23.5 + Math.cos(a) * R, 0);
    b.push(); b.translate(0, -0.875, 0);
    b.cyl(0.10, 0.10, 2.05, 6, 0xf1e2bd, { p: 5, s: 2, g: 0.5, d: 0.85 }); b.pop();
    b.translate(0, -1.9, 0);
    b.mesh(Prim.capsule(1.15, 0.9, 5, 12), [0xe8483c, 0x2f8fd0, 0xffd447, 0x7ef2a5][i % 4],
      { p: 0, s: 1, g: 0.3, d: 0.5 });
    b.pop();
  }
  b.pop();

  // ---- roller coaster: a closed loop of track on trestles ----
  const path = [];
  const N = 72;
  for (let i = 0; i < N; i++) {
    const t = i / N, a = t * TAU;
    const rad = 46 + Math.sin(a * 3) * 12;
    path.push(new THREE.Vector3(
      Math.cos(a) * rad + 22,
      6 + Math.sin(a * 4) * 6.5 + Math.sin(a * 2 + 1) * 4.5 + 6,
      Math.sin(a) * rad * 0.72 + 14));
  }
  // A rail's offset is taken at each NODE, from the mean of the two segments
  // meeting there, so consecutive rail beams share their end points exactly.
  // Per-segment offsets do not: the normal swings by up to 0.1 m from one
  // segment to the next round this lobed loop, and the two 0.38 m cylinders
  // then met corner to corner instead of face to face — measured, 3 of the 144
  // rail beams came away as components of their own, 0.110…0.117 m clear of
  // everything, on stretches with no sleeper (every 2nd) or trestle (every 3rd).
  const sides = path.map((p, i) => {
    const d = new THREE.Vector3().subVectors(path[(i + 1) % N], path[(i - 1 + N) % N]);
    return new THREE.Vector3(-d.z, 0, d.x).normalize();
  });
  for (let i = 0; i < N; i++) {
    const p0 = path[i], p1 = path[(i + 1) % N];
    const s0 = sides[i], s1 = sides[(i + 1) % N];
    for (const off of [-1.1, 1.1]) {
      b.beam([p0.x + s0.x * off, p0.y, p0.z + s0.z * off],
        [p1.x + s1.x * off, p1.y, p1.z + s1.z * off], 0.38, 0xf2564a, { p: 5, s: 2, g: 0.55, d: 0.9 }, 6);
    }
    // sleepers between the rails
    if (i % 2 === 0) {
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(1.35);
      b.beam([p0.x - side.x, p0.y - 0.35, p0.z - side.z],
        [p0.x + side.x, p0.y - 0.35, p0.z + side.z], 0.18, 0xffd447, { p: 5, s: 2, g: 0.5, d: 0.9 }, 5);
    }
    if (i % 3 === 0) {
      // A proper trestle: two splayed legs that actually reach the ground, with
      // ties and cross-braces spanning between them.  The old version hung two
      // fixed-length braces off the track at -3.5 and -6.5 m, so on a high
      // stretch they floated in mid-water and on a low one they went underground.
      const gy = world.height(cx + p0.x, cz + p0.z) - cy;
      const top = p0.y - 0.35, h = top - gy;
      if (h > 1.0) {
        const spread = Math.min(2.6, 0.9 + h * 0.10);
        const L = [[-0.9, -spread], [0.9, spread]];
        for (const [tx, bxo] of L) {
          b.beam([p0.x + tx, top, p0.z], [p0.x + bxo, gy, p0.z],
            0.30, 0xf1e2bd, { p: 2, s: 2, g: 0.15, d: 0.9 }, 6);
        }
        const TIES = Math.max(1, Math.round(h / 3.4));
        for (let k = 1; k <= TIES; k++) {
          const u = k / (TIES + 1), y = top - h * u;
          const xa = p0.x + lerpNum(-0.9, -spread, u), xb = p0.x + lerpNum(0.9, spread, u);
          b.beam([xa, y, p0.z], [xb, y, p0.z], 0.13, 0xf1e2bd, { p: 2, s: 2, g: 0.15, d: 0.9 }, 5);
          const uy = top - h * ((k - 1) / (TIES + 1));
          const xa2 = p0.x + lerpNum(-0.9, -spread, (k - 1) / (TIES + 1));
          const xb2 = p0.x + lerpNum(0.9, spread, (k - 1) / (TIES + 1));
          b.beam([xa2, uy, p0.z], [xb, y, p0.z], 0.10, 0xf1e2bd, { p: 2, s: 2, g: 0.15, d: 0.9 }, 4);
          b.beam([xb2, uy, p0.z], [xa, y, p0.z], 0.10, 0xf1e2bd, { p: 2, s: 2, g: 0.15, d: 0.9 }, 4);
        }
      }
    }
  }

  // ---- striped side-show tents ----
  for (let i = 0; i < 7; i++) {
    const a = 2.2 + i * 0.42;
    const tx = Math.cos(a) * 62, tz = Math.sin(a) * 56;
    b.push(); b.translate(tx, 0, tz); b.rotY(rng.range(0, TAU));
    b.push(); b.translate(0, 2.2, 0); b.cyl(4.4, 4.6, 4.4, 14, 0xfdf6e6, { p: 8, s: 1, g: 0.15, d: 0.8 }); b.pop();
    b.push(); b.translate(0, 6.2, 0); b.mesh(Prim.cone(5.6, 4.0, 14), [0xe8483c, 0x2f8fd0, 0xffd447][i % 3],
      { p: 8, s: 1, g: 0.2, d: 0.8 }); b.pop();
    b.push(); b.translate(0, 8.6, 0); b.sph(0.55, 0xffd447, { p: 15, s: 1, g: 0.9, d: 0.3 }, 8, 6); b.pop();
    b.pop();
  }
  // balloon cart.  The pole was centred on y = 0, so half of it was under the
  // paving and its top reached 1.50 while the lowest balloon started at 2.34 —
  // six balloons floating 0.84 m over a half-buried stick, with no strings.
  b.push(); b.translate(16, 0, 48);
  b.push(); b.translate(0, 0.35, 0);
  b.box(1.7, 0.7, 1.1, 0x8a4b2f, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
  b.push(); b.translate(0, 1.85, 0);
  b.cyl(0.10, 0.13, 3.0, 8, 0x8a7a5a, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
  for (let i = 0; i < 6; i++) {
    const bx = Math.sin(i * 1.1) * 1.6, by = 3.4 + (i % 3) * 0.9, bz = Math.cos(i * 1.1) * 1.6;
    b.beam([0, 3.25, 0], [bx, by, bz], 0.035, 0xf1e2bd, { p: 0, s: 1, g: 0.2, d: 0.3 }, 4);
    b.push(); b.translate(bx, by, bz);
    b.scale(1, 1.25, 1);
    b.sph(0.85, [0xe8483c, 0xffd447, 0x2f8fd0, 0x7ef2a5, 0xff6bb5, 0xffffff][i], { p: 0, s: 1, g: 0.6, d: 0.3 }, 10, 8);
    b.pop();
  }
  b.pop();

  return { name: 'Glove World', short: 'Amusement park', x: cx, z: cz, y: cy, r: 100, view: { d: 190, h: 78, a: face } };
}

/* ========================= smaller civic landmarks ======================= */

function simpleBlock(b, o) {
  const { w, d, h, wall, roof, pat = 3, ps = 0.55 } = o;
  b.push(); b.translate(0, h / 2, 0); b.box(w * 2, h, d * 2, wall, { p: pat, s: ps, g: 0.08, d: 0.95 }); b.pop();
  b.push(); b.translate(0, h + 0.4, 0); b.box(w * 2 + 1.0, 0.8, d * 2 + 1.0, roof, { p: 0, s: 1, g: 0.15, d: 0.5 }); b.pop();
}

function windowRow(b, n, y, spacing, w, h, z, glass = 0xffe9a8, frame = 0xfdf6e6) {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * spacing;
    b.push(); b.translate(x, y, z);
    b.box(w, h, 0.3, glass, { p: 15, s: 1, g: 0.85, d: 0.25 });
    b.push(); b.translate(0, 0, 0.14); b.box(w + 0.28, 0.18, 0.3, frame, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
    b.push(); b.translate(0, 0, 0.14); b.box(0.18, h + 0.28, 0.3, frame, { p: 0, s: 1, g: 0.2, d: 0.4 }); b.pop();
    b.pop();
  }
}

function civic(b, world, rng, ctx, spec) {
  const { x, z, face, name, short, lines, signOpts, r } = spec;
  const y = world.height(x, z);
  b.identity(); b.translate(x, y, z); b.rotY(face);
  spec.build(b, y);
  if (lines) {
    const sd = spec.signZ ?? (spec.d + 0.5);
    const sw = spec.signW ?? spec.w * 1.5;
    const sy = spec.signY ?? spec.h + 2.2;
    ctx.sign(lines, signOpts, [x + Math.sin(face) * sd, y + sy, z + Math.cos(face) * sd], face, sw);
    // The plate lands at sd + 0.34 from the centre line, i.e. 0.84 m proud of a
    // wall at z = d, and four of these sit above the roofline as well — the
    // Weenie Hut sign measured 0.645 m from the nearest geometry, Salty Spitoon
    // 0.470, the jail 0.350.  A backing board carries them, on brackets down to
    // the roof wherever the plate clears it.
    const sh = sw * signOpts.h / signOpts.w;
    // 0.14, not 0.18: the plate plane is sd + 0.34, so a 0.32-thick board on
    // sd + 0.18 put its front face at exactly sd + 0.34 — coplanar with the
    // sign on all eight civic buildings, which z-fights.  0.14 sets it 0.040
    // behind the plate.
    b.push(); b.translate(0, sy, sd + 0.14);
    b.box(sw + 0.6, sh + 0.5, 0.32, 0x3a3a3a, { p: 5, s: 1.6, g: 0.25, d: 0.8 }); b.pop();
    const foot = sy - sh / 2 - 0.25;
    const ay = Math.min(foot - 0.1, spec.h + 0.5);   // land inside the roof slab
    for (const s of [-1, 1])
      b.beam([s * sw * 0.34, foot + 0.15, sd + 0.14], [s * sw * 0.30, ay, spec.d - 0.3],
        0.16, 0x3a3a3a, { p: 5, s: 2, g: 0.3, d: 0.8 }, 6);
  }
  return { name, short, x, z, y, r, view: { d: r * 2.2, h: r * 0.6, a: face } };
}


/* ============================== REEF CINEMA ============================== */

function reefCinema(b, x, y, z, face, ctx) {
  b.identity(); b.translate(x, y, z); b.rotY(face);
  const W = 15, D = 11, H = 12;
  b.push(); b.translate(0, H / 2, 0);
  b.box(W * 2, H, D * 2, 0xe6c9a8, { p: 4, s: 0.45, g: 0.08, d: 0.9 }); b.pop();
  // stepped art-deco parapet.  1.4-thick tiers on a 1.5 pitch left a 0.100 m
  // slot between every step; 1.5 on a 1.4 pitch laps them.
  for (let i = 0; i < 3; i++) {
    b.push(); b.translate(0, H + 0.6 + i * 1.4, 0);
    b.box(W * 2 - i * 5, 1.5, D * 2 - i * 3.6, 0xd8a86a, { p: 4, s: 0.6, g: 0.12, d: 0.8 });
    b.pop();
  }
  b.push(); b.translate(0, H + 6.2, 0);
  b.cyl(0.36, 0.36, 4.4, 8, 0xffd447, { p: 5, s: 2, g: 0.8, d: 0.5 }); b.pop();
  b.push(); b.translate(0, H + 8.9, 0);
  b.sph(0.9, 0xffe9a8, { p: 15, s: 1, g: 0.9, d: 0.2 }, 12, 9); b.pop();

  // marquee canopy
  b.push(); b.translate(0, 6.2, D + 3.2);
  b.box(W * 2 + 3, 1.1, 7.0, 0xc0392b, { p: 0, s: 1, g: 0.3, d: 0.5 }); b.pop();
  for (let i = 0; i < 22; i++) {
    const t = i / 21;
    b.push(); b.translate(-W - 1.2 + t * (W * 2 + 2.4), 5.55, D + 6.6);
    b.sph(0.20, 0xfff3c4, { p: 15, s: 1, g: 0.9, d: 0.2 }, 7, 5); b.pop();
  }
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * (W - 1), 3.1, D + 6.4);
    b.cyl(0.16, 0.2, 6.2, 8, 0xd8a86a, { p: 5, s: 2, g: 0.6, d: 0.7 }); b.pop();
  }
  // doors + posters
  for (let i = -1; i <= 1; i++) {
    b.push(); b.translate(i * 4.2, 2.4, D + 0.1);
    b.box(3.0, 4.8, 0.4, 0x6d3f33, { p: 2, s: 2.4, g: 0.3, d: 0.9 }); b.pop();
    b.push(); b.translate(i * 4.2, 3.0, D + 0.35);
    b.box(2.2, 3.4, 0.12, 0xffe9a8, { p: 15, s: 1, g: 0.85, d: 0.25 }); b.pop();
  }
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * 11.5, 3.6, D + 0.3);
    b.box(3.0, 4.4, 0.3, 0x2b1a3a, { p: 0, s: 1, g: 0.3, d: 0.4 }); b.pop();
    b.push(); b.translate(s * 11.5, 3.6, D + 0.5);
    b.box(2.5, 3.8, 0.16, 0xf2a15c, { p: 15, s: 1, g: 0.6, d: 0.3 }); b.pop();
  }
  // ticket booth
  b.push(); b.translate(0, 1.6, D + 8.6);
  b.cyl(1.7, 1.8, 3.2, 10, 0xf6efd8, { p: 0, s: 1, g: 0.2, d: 0.5 }); b.pop();
  b.push(); b.translate(0, 3.5, D + 8.6);
  b.mesh(Prim.cone(2.3, 1.1, 10), 0xc0392b, { p: 9, s: 1.2, g: 0.25, d: 0.8 }); b.pop();

  ctx.sign(['REEF CINEMA'],
    { w: 900, h: 200, shape: 'none', ink: '#ffe066', outline: '#7a1f16', glow: '#ff9a3c' },
    [x + Math.sin(face) * (D + 6.9), y + 7.6, z + Math.cos(face) * (D + 6.9)], face, 22);
  ctx.sign(['NOW SHOWING', 'MERMAID MAN VI'],
    { w: 768, h: 260, shape: 'round', bg: '#1b1030', border: '#ffd447', ink: '#ffd447' },
    [x + Math.sin(face) * (D + 3.9) + Math.cos(face) * 0, y + 9.4, z + Math.cos(face) * (D + 3.9)],
    face, 12);
  // that board stands 4.24 m out from the front wall above the canopy —
  // measured 0.619 m from the nearest geometry.  Backing board and two struts
  // down onto the marquee it is supposed to be part of.
  // main.js pushes the plate 0.34 along its normal, i.e. to z = D + 4.24, so a
  // 0.32-thick board centred on D + 4.12 put its FRONT face at D + 4.28 —
  // 0.040 m in front of the sign.  Measured with a 21x21 ray grid fired at the
  // plate: 441 of 441 rays hit the board first, i.e. the board hid the whole of
  // "NOW SHOWING / MERMAID MAN VI".  D + 4.04 leaves the face 0.040 behind it.
  b.push(); b.translate(0, 9.4, D + 4.04);
  b.box(12.6, 4.6, 0.32, 0x7a1f16, { p: 2, s: 1.6, g: 0.15, d: 0.9 }); b.pop();
  for (const s of [-1, 1])
    b.beam([s * 4.6, 7.4, D + 4.04], [s * 4.6, 6.5, D + 3.2], 0.17, 0x7a1f16,
      { p: 5, s: 2, g: 0.3, d: 0.8 }, 6);

  return { name: 'Reef Cinema', short: 'On Conch Street', x, z, y, r: 24, view: { d: 52, h: 18, a: face } };
}

/* ============================== ROCK BOTTOM ============================== */

function rockBottomTown(b, world, rng, city, ctx) {
  const rb = REGIONS.rockBottom;
  const cy = world.height(rb.x, rb.z);
  world.reserve(rb.x, rb.z, 30, 'landmark');

  const DARK = [0x2a3038, 0x333b45, 0x252b33, 0x3a3f4a];
  const GLOW = [0x6fe8d8, 0xffb04a, 0xff6b8a, 0x8fd0ff];

  // squat, angular buildings with bright little windows
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, TAU), r = 18 + Math.sqrt(rng.next()) * 130;
    const x = rb.x + Math.cos(a) * r, z = rb.z + Math.sin(a) * r;
    if (!world.isFree(x, z, 9)) continue;
    const n = world.normal(x, z);
    if (n.y < 0.9) continue;
    world.reserve(x, z, 9, 'bldg');
    const y = world.height(x, z);
    const face = Math.atan2(rb.x - x, rb.z - z) + rng.gauss() * 0.3;
    b.identity(); b.translate(x, y, z); b.rotY(face);
    const w = rng.range(5, 9), d = rng.range(5, 8), h = rng.range(5, 13);
    b.push(); b.translate(0, h / 2, 0);
    b.box(w * 2, h, d * 2, rng.pick(DARK), { p: 4, s: 0.5, g: 0.1, d: 0.95 }); b.pop();
    b.push(); b.translate(0, h + 0.4, 0);
    b.box(w * 2 + 0.8, 0.8, d * 2 + 0.8, 0x1b2026, { p: 4, s: 0.8, g: 0.12, d: 0.9 }); b.pop();
    const glow = rng.pick(GLOW);
    // the lure bracket below leaves the wall at this height, up the middle
    const ly = Math.min(5.55, h - 0.5);
    const rows = Math.max(1, Math.floor(h / 3.2));
    for (let ry = 0; ry < rows; ry++)
      for (let rx = -1; rx <= 1; rx++) {
        if (rng.bool(0.28)) continue;
        // …so no window there, or the bracket is driven straight through the
        // glass: the middle window of a row spans ±0.7 about its centre and the
        // bracket occupies y = ly−0.09 … ly+0.21 where it crosses the pane, so
        // they overlap for |Δy| < 0.95.  Measured before this test: 11 of the
        // 12 buildings this seed raises had a bracket through a lit window.
        if (rx === 0 && Math.abs(2.2 + ry * 3.2 - ly) < 1.0) continue;
        b.push(); b.translate(rx * w * 0.55, 2.2 + ry * 3.2, d + 0.05);
        b.box(1.5, 1.4, 0.3, glow, { p: 15, s: 1, g: 0.9, d: 0.25 }); b.pop();
      }
    b.push(); b.translate(0, 2.2, d + 0.1);
    b.box(2.2, 4.2, 0.4, 0x14181d, { p: 0, s: 1, g: 0.1, d: 0.4 }); b.pop();
    // An anglerfish lure lamp over the door.  A lure has to grow out of
    // something: the old one was a bare vertical pole standing in mid-water
    // 0.9 m clear of the wall, its nearest neighbour 0.247 m away.  Now it is
    // a bracket off the wall with the lure hanging from its end.
    // …and it has to be on the wall, not above it: h runs 5…13, so a fixed
    // 5.55 stood the bracket 0.29 m over the parapet of the shortest ones.
    // `ly` is computed above the window loop, which keeps its pane clear.
    b.beam([0, ly, d - 0.15], [0, ly + 0.35, d + 0.9], 0.09, 0x14181d, { p: 5, s: 2, g: 0.5, d: 0.8 }, 6);
    b.push(); b.translate(0, ly - 0.40, d + 0.9);
    b.cyl(0.055, 0.055, 1.55, 6, 0x14181d, { p: 5, s: 2, g: 0.5, d: 0.8 }); b.pop();
    b.push(); b.translate(0, ly - 1.13, d + 0.9);
    b.sph(0.34, glow, { p: 15, s: 1, g: 0.9, d: 0.2 }, 9, 7); b.pop();
  }

  // the bus stop everybody remembers
  {
    const bx = rb.x + 20, bz = rb.z + 34, by = world.height(bx, bz);
    const face = Math.atan2(rb.x - bx, rb.z - bz);
    world.reserve(bx, bz, 8, 'prop');
    b.identity(); b.translate(bx, by, bz); b.rotY(face);
    b.push(); b.translate(0, 0.12, 0); b.box(7.4, 0.24, 3.4, 0x2a3038, { p: 4, s: 0.9, g: 0.08, d: 0.9 }); b.pop();
    for (const s of [-1, 1]) {
      b.push(); b.translate(s * 3.3, 1.8, -1.3);
      b.cyl(0.17, 0.17, 3.6, 8, 0x1b2026, { p: 5, s: 2, g: 0.5, d: 0.9 }); b.pop();
    }
    b.push(); b.translate(0, 3.8, -0.6); b.rotX(-0.14);
    b.box(7.6, 0.26, 3.4, 0x1b2026, { p: 5, s: 1.4, g: 0.4, d: 0.9 }); b.pop();
    b.push(); b.translate(0, 1.8, -1.5); b.box(6.8, 3.2, 0.14, 0x6fe8d8, { p: 15, s: 1, g: 0.9, d: 0.2 }); b.pop();
    // the bench goes against the back panel (z -1.57…-1.43), not out in the
    // middle of the shelter: at z = -0.5 it reached neither the panel (0.38 m
    // short) nor the two legs (0.13 m short in x), and measured as a component
    // of its own 0.222 m clear of the whole bus stop
    b.push(); b.translate(0, 0.9, -1.0); b.box(6.0, 0.26, 1.1, 0x333b45, { p: 4, s: 2, g: 0.1, d: 0.9 }); b.pop();
    // the vending machine with the very long tongue
    b.push(); b.translate(4.6, 1.6, -1.2);
    b.box(1.6, 3.2, 1.0, 0x455a64, { p: 5, s: 1.6, g: 0.45, d: 0.9 });
    b.translate(0, 0.5, 0.55); b.box(1.1, 1.6, 0.12, 0xffb04a, { p: 15, s: 1, g: 0.9, d: 0.2 });
    b.pop();
  }

  ctx.sign(['ROCK BOTTOM'],
    { w: 900, h: 200, shape: 'none', ink: '#6fe8d8', outline: '#0b1014', glow: '#3fd8c8' },
    [rb.x + 6, cy + 16, rb.z + 118], 0.1, 26);
  signPosts(b, world, rb.x + 6, world.height(rb.x + 6, rb.z + 118), rb.z + 118, 0.1,
    26, 26 * 200 / 900, cy + 16 - world.height(rb.x + 6, rb.z + 118), 0x1b2026);

  return {
    name: 'Rock Bottom', short: 'Down in the trench', x: rb.x, z: rb.z, y: cy,
    r: 150, view: { d: 175, h: 62, a: 0.5 },
  };
}

/* ==================== FLYING DUTCHMAN'S GRAVEYARD ======================== */

function dutchmanGraveyard(b, world, rng, ctx) {
  const g = REGIONS.graveyard;
  const cy = world.height(g.x, g.z);
  world.reserve(g.x, g.z, 60, 'landmark');

  const HULL = [0x5f6a5a, 0x6b6f60, 0x565f53, 0x74705c];

  /** a broken ship hull lying at an angle */
  const wreck = (x, y, z, rot, len, tilt, roll, col) => {
    b.identity(); b.translate(x, y, z); b.rotY(rot); b.rotX(tilt); b.rotZ(roll);
    const W = len * 0.30, H = len * 0.34;
    // Elliptical sections, not a tapered box: a box reads as a packing crate
    // from every angle no matter how the ends are pinched.
    const hull = warp(Prim.box(W, H, len, 6, 6, 14), (v) => {
      const t = v.z / len + 0.5;                       // 0 stern → 1 stem
      const bow = 1 - Math.pow(Math.max(0, t - 0.52) / 0.48, 1.6) * 0.92;
      const stern = 1 - Math.pow(Math.max(0, 0.18 - t) / 0.18, 2) * 0.30;
      const yb = v.y / H + 0.5;                        // 0 keel → 1 sheer
      // round the bilge: half-ellipse below the waterline, flare above it
      const round = yb < 0.62 ? Math.sqrt(Math.max(0.02, 1 - Math.pow(1 - yb / 0.62, 2)))
        : 1 + (yb - 0.62) * 0.30;
      v.x *= bow * stern * round;
      v.y -= (1 - Math.min(1, yb * 1.7)) * H * 0.10;   // keel rocker
      if (t > 0.88) v.y += H * 0.26;                   // stem rises
      if (t < 0.06) v.y += H * 0.10;
    });
    b.mesh(hull, col, { p: 2, s: 0.7, g: 0.05, d: 1 });
    // A deck so the shell is not an open crate when seen from above — at the
    // SHEER, H*0.50, not H*0.42.  Down there it was a slab sealed inside a
    // closed hull, drawing nothing and touching nothing: measured, 6 of the 18
    // wrecks a town lays had their deck as a component of its own, 0.101…0.160 m
    // clear of the planking all round it (the hull flares out to 1.09*W/2 at
    // that height against the deck's 0.36*W).  Straddling the top face it beds
    // into the hull along its whole length and is the deck it says it is.
    b.push(); b.translate(0, H * 0.50, -len * 0.05);
    b.box(W * 0.72, H * 0.06, len * 0.62, tweak(col, 0, 0, -0.06), { p: 2, s: 1.2, g: 0.05, d: 1 });
    b.pop();
    // ribs where the planking has gone
    for (let i = 0; i < 6; i++) {
      const t = -0.42 + i * 0.17;
      b.push(); b.translate(0, H * 0.18, t * len); b.rotZ(Math.PI / 2);
      b.cyl(len * 0.018, len * 0.018, W * 1.05, 6, 0x3f4438, { p: 2, s: 3, g: 0.05, d: 1 });
      b.pop();
    }
    // mast + tattered spar
    b.push(); b.translate(0, H * 0.5 + len * 0.20, len * 0.06);
    b.cyl(len * 0.020, len * 0.028, len * 0.42, 8, 0x4a4a3c, { p: 2, s: 2, g: 0.05, d: 1 });
    b.translate(0, len * 0.14, 0); b.rotZ(Math.PI / 2);
    b.cyl(len * 0.013, len * 0.013, len * 0.30, 6, 0x4a4a3c, { p: 2, s: 2, g: 0.05, d: 1 });
    b.pop();
  };

  // a stack of hulls at the centre, exactly as the level describes
  wreck(g.x, cy + 3, g.z, 0.3, 46, 0.02, 0.05, HULL[0]);
  wreck(g.x + 4, cy + 13, g.z - 6, 1.4, 38, -0.05, -0.22, HULL[1]);
  wreck(g.x - 6, cy + 22, g.z + 3, 2.6, 30, 0.08, 0.30, HULL[2]);
  wreck(g.x + 2, cy + 29, g.z + 1, 0.9, 22, -0.10, -0.12, HULL[3]);

  // scattered wrecks
  for (let i = 0; i < 14; i++) {
    const a = rng.range(0, TAU), r = 70 + Math.sqrt(rng.next()) * 230;
    const x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r;
    if (!world.isFree(x, z, 16)) continue;
    world.reserve(x, z, 16, 'wreck');
    const len = rng.range(16, 40);
    wreck(x, world.height(x, z) + len * 0.10, z, rng.range(0, TAU), len,
      rng.range(-0.22, 0.22), rng.range(-0.5, 0.5), rng.pick(HULL));
  }

  // gravestones
  for (let i = 0; i < 90; i++) {
    const a = rng.range(0, TAU), r = 30 + Math.sqrt(rng.next()) * 270;
    const x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r;
    if (!world.isFree(x, z, 1.6)) continue;
    world.reserve(x, z, 1.6, 'prop');
    const y = world.height(x, z);
    b.identity(); b.translate(x, y, z); b.rotY(rng.range(0, TAU)); b.rotZ(rng.gauss() * 0.16);
    const h = rng.range(1.6, 3.2), w = rng.range(0.9, 1.5);
    // Both kinds are set 0.8 m INTO the ground, keeping every top face where it
    // was.  A stone stood on the surface does not stay on it: the slab was
    // seated at exactly y = 0 and the cross's shaft at h*0.05, i.e. 0.08…0.16 m
    // in the air before anything else happened, and then the rotZ tilt, the
    // slope across the stone's own width and smoothFlat's blur move the sand
    // again.  Measured over three seeds, 39 of 143 slabs and 79 of 102 crosses
    // ended up off the ground, the worst by 0.54 m — a graveyard of hovering
    // headstones.  0.8 m covers the worst of the three.
    const SINK = 0.8;
    if (rng.bool(0.6)) {
      b.push(); b.translate(0, (h - SINK) / 2, 0);
      b.box(w, h + SINK, 0.32, 0x8d9184, { p: 4, s: 1.4, g: 0.05, d: 1 }); b.pop();
      b.push(); b.translate(0, h, 0); b.rotX(Math.PI / 2);
      b.cyl(w / 2, w / 2, 0.32, 12, 0x8d9184, { p: 4, s: 1.4, g: 0.05, d: 1 }); b.pop();
    } else {
      b.push(); b.translate(0, (h * 1.05 - SINK) / 2, 0);
      b.box(0.30, h * 1.05 + SINK, 0.30, 0x8d9184, { p: 4, s: 1.6, g: 0.05, d: 1 }); b.pop();
      b.push(); b.translate(0, h * 0.78, 0);
      b.box(w * 1.2, 0.30, 0.30, 0x8d9184, { p: 4, s: 1.6, g: 0.05, d: 1 }); b.pop();
    }
  }

  // pools of goo
  for (let i = 0; i < 5; i++) {
    const a = rng.range(0, TAU), r = 60 + rng.next() * 200;
    const x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r;
    ctx.goo({ x, z, y: world.height(x, z) + 0.5, rx: rng.range(14, 32), rz: rng.range(12, 28) });
  }

  // the Flying Dutchman's own ship, hanging above it all
  {
    const sx = g.x - 30, sy = cy + 62, sz = g.z + 40;
    b.identity(); b.translate(sx, sy, sz); b.rotY(-0.6); b.rotZ(0.06);
    const len = 54, W = 15, H = 17;
    b.mesh(warp(Prim.box(W, H, len, 5, 5, 14), (v) => {
      const t = v.z / len + 0.5;
      v.x *= 1 - Math.pow(Math.max(0, t - 0.5) / 0.5, 1.6) * 0.92;
      const yb = v.y / H + 0.5;
      v.x *= 0.42 + 0.72 * Math.min(1, yb * 1.4);
      if (t > 0.92) v.y += 3.0;
      if (t < 0.1) v.y += 1.4;
    }), 0x4a5a4a, { p: 2, s: 0.55, g: 0.08, d: 1 });
    b.push(); b.translate(0, H * 0.55, -len * 0.16);
    b.box(W * 0.7, 5.0, len * 0.3, 0x3f4a3c, { p: 2, s: 0.9, g: 0.08, d: 1 }); b.pop();
    for (let i = 0; i < 3; i++) {
      const mz = -len * 0.22 + i * len * 0.26;
      b.push(); b.translate(0, H * 0.5 + 14, mz);
      b.cyl(0.55, 0.75, 28, 8, 0x3a3f30, { p: 2, s: 1.4, g: 0.06, d: 1 }); b.pop();
      for (let k = 0; k < 2; k++) {
        b.push(); b.translate(0, H * 0.5 + 8 + k * 11, mz);
        b.box(W * 0.9, 7.0 - k * 1.6, 0.4, 0x9fb08a, { p: 8, s: 0.9, g: 0.15, d: 0.7 }); b.pop();
      }
    }
    // Masthead light, ON the masthead: the foremast is 28 m of cylinder rising
    // from H*0.5, so its top is at H*0.5 + 28 and a 1.3 m lamp centred at +30
    // hung 0.700 m above the mast it is meant to burn on (measured — the only
    // part of the ship that was not attached to the ship).  At +28.6 it laps
    // the masthead by 0.7 m.
    b.push(); b.translate(0, H * 0.5 + 28.6, -len * 0.22);
    b.sph(1.3, 0x8ff2c8, { p: 15, s: 1, g: 0.9, d: 0.2 }, 10, 8); b.pop();
  }

  ctx.sign(['FLYING DUTCHMAN’S', 'GRAVEYARD'],
    { w: 900, h: 280, shape: 'plank', bg: '#7c8479', border: '#2b3226', ink: '#20261c' },
    [g.x - 190, world.height(g.x - 190, g.z - 210) + 10, g.z - 210], 0.9, 22);
  signPosts(b, world, g.x - 190, world.height(g.x - 190, g.z - 210), g.z - 210, 0.9, 22, 22 * 280 / 900, 10, 0x2b3226);

  return {
    name: "Flying Dutchman's Graveyard", short: 'Ship wastes', x: g.x, z: g.z, y: cy,
    r: 260, view: { d: 88, h: 26, a: -2.2 },
  };
}

/* ============================= SAND MOUNTAIN ============================= */

function sandMountain(b, world, rng, ctx) {
  const m = REGIONS.sandMountain;
  const peak = world.height(m.x, m.z);
  world.reserve(m.x, m.z, 40, 'landmark');

  // lodge at the foot
  const lx = m.x - 300, lz = m.z + 300;
  const ly = world.height(lx, lz);
  const face = Math.atan2(m.x - lx, m.z - lz) + Math.PI;
  world.addFlat(lx, lz, 30, ly, 24);
  world.reserve(lx, lz, 34, 'landmark');
  b.identity(); b.translate(lx, ly, lz); b.rotY(face);
  b.push(); b.translate(0, 4.5, 0); b.box(30, 9, 18, 0xb98a5a, { p: 2, s: 0.7, g: 0.08, d: 1 }); b.pop();
  b.push(); b.translate(0, 12.0, 0); b.rotY(Math.PI / 4);
  b.mesh(Prim.cone(23, 8.5, 4), 0x7a4a36, { p: 9, s: 0.8, g: 0.2, d: 1 }); b.pop();
  b.push(); b.translate(0, 9.6, 0); b.box(33, 0.9, 21, 0x8f5c40, { p: 2, s: 1.2, g: 0.12, d: 1 }); b.pop();
  for (let i = -2; i <= 2; i++) {
    b.push(); b.translate(i * 5.4, 4.4, 9.2);
    b.box(3.2, 3.2, 0.4, 0xffe9a8, { p: 15, s: 1, g: 0.85, d: 0.25 }); b.pop();
  }
  b.push(); b.translate(0, 2.6, 9.4); b.box(4.0, 5.2, 0.5, 0x6d3f33, { p: 2, s: 2.4, g: 0.2, d: 0.9 }); b.pop();
  b.push(); b.translate(10, 14.0, -4); b.cyl(1.5, 1.7, 9, 10, 0x8d8578, { p: 4, s: 1.2, g: 0.06, d: 1 }); b.pop();

  // The seventh region billboard, and the one the sign audit missed: measured
  // 4.471 m of open water to the nearest geometry with its lowest edge 13.28 m
  // off the ground.  It stood 15 m out, which is *inside* the lodge's roof
  // cone — the pyramid's eaves reach 16.26 m from the centre at y = 7.75, so
  // legs there would be driven through the roof.  Out at 24 m it is clear of
  // them and still on the 30 m flat, so it gets the same two legs and backing
  // board as the other six.
  const sgo = 24;
  const sgx = lx + Math.sin(face) * sgo, sgz = lz + Math.cos(face) * sgo;
  const sgy = world.height(sgx, sgz);
  ctx.sign(['SAND MOUNTAIN'],
    { w: 900, h: 200, shape: 'plank', bg: '#f6ecd0', border: '#7a4a36', ink: '#7a4a36' },
    [sgx, ly + 15.5, sgz], face, 20);
  signPosts(b, world, sgx, sgy, sgz, face, 20, 20 * 200 / 900, ly + 15.5 - sgy, 0x7a4a36);

  // Chairlift from the lodge to the summit.  Three things were wrong and all
  // three are the same mistake — a part placed by a number instead of by the
  // thing it attaches to:
  //   · the pylons were a fixed 13 m with their crossarm at gy + 13.20, while
  //     the cable runs gy + 12 … gy + 18, so mid-run the cable hung 4.80 m
  //     above the arm it is supposed to rest on;
  //   · the two cables were offset ±1.7 in *x*, not perpendicular to a run
  //     that goes diagonally, so they were skewed across the line;
  //   · the chair's hanger stood at the chair's own x with the seat 0.50 m
  //     away in z and either cable 1.70 m away in x — it held nothing.
  const N = 16;
  const rl = Math.hypot(m.x - lx, m.z - lz);
  const ox = -(m.z - lz) / rl, oz = (m.x - lx) / rl;      // perpendicular to the run
  const CAB = { p: 5, s: 2, g: 0.6, d: 0.8 };
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const px = lerp(lx, m.x, t), pz = lerp(lz, m.z, t);
    const gy = world.height(px, pz);
    const cableY = gy + 12 + Math.sin(t * Math.PI) * 6;
    // …and there is no pylon at i = 0, because i = 0 IS the lodge: the run
    // starts at (lx, lz), the lodge's own centre.  Measured, pylon 0 stood at
    // (940.00, -780.00) inside a lodge box spanning x 923.03…956.97,
    // z -796.97…-763.03, and ran y 79.23…91.23 — straight up through the 9 m
    // wall, through the roof slab at 88.38…89.28 and out of the roof cone.  The
    // cable still starts at gy + 12 = 91.23, which is inside the roof cone
    // (radius 11.5 at that height), so it now comes out of the lodge roof the
    // way a base station should.
    if (i % 2 === 0 && i > 0) {
      const ph = cableY - gy;                              // the pylon carries the cable
      // …and the foot goes 2.6 m under the sand rather than sitting flush on
      // it.  main.js runs world.smoothFlat(4) immediately after
      // buildLandmarks, and on this slope that drops the surface by up to
      // 2.154 m: all 8 masts, planted at exactly gy, ended up airborne
      // (0.208 / 0.228 / 0.474 / 0.554 / 1.620 / 1.647 / 1.923 / 2.154).
      const SINK = 2.6;
      b.identity(); b.translate(px, gy, pz);
      b.push(); b.translate(0, (ph - SINK) * 0.5, 0);
      b.cyl(0.5, 0.75, ph + SINK, 8, 0x8d959a, { p: 5, s: 1.4, g: 0.5, d: 0.9 }); b.pop();
      b.identity();
      b.beam([px + ox * 2.0, cableY, pz + oz * 2.0], [px - ox * 2.0, cableY, pz - oz * 2.0],
        0.28, 0x6f7a80, { p: 5, s: 2, g: 0.5, d: 0.9 }, 8);
    }
    if (i < N) {
      const t2 = (i + 1) / N;
      const qx = lerp(lx, m.x, t2), qz = lerp(lz, m.z, t2);
      const qy = world.height(qx, qz) + 12 + Math.sin(t2 * Math.PI) * 6;
      b.identity();
      for (const o of [-1.7, 1.7]) {
        b.beam([px + ox * o, cableY, pz + oz * o], [qx + ox * o, qy, qz + oz * o], 0.12, 0x3a4046, CAB, 5);
      }
    }
    // Chairs, hung from the cable they actually run on — and at MID-SPAN, not
    // at a station.  i % 3 lands on the same i as i % 2 every sixth station, so
    // 3 of the 6 chairs were built inside the pylon they shared it with: the
    // hanger runs down from cableY, which is exactly where the crossarm is, and
    // the seat is 2.4 wide about a point 1.7 out, so its inner edge reached the
    // 0.5 m mast.  Measured: 3 hanger-through-crossarm and 3 seat-through-mast
    // intersections.  The cable segment is a straight beam, so the midpoint of
    // its two ends is exactly on its axis.
    if (i % 3 === 1 && i < N) {
      const tm = (i + 1) / N;
      const nx = lerp(lx, m.x, tm), nz = lerp(lz, m.z, tm);
      const ny = world.height(nx, nz) + 12 + Math.sin(tm * Math.PI) * 6;
      const hy = (cableY + ny) / 2;              // the chair hangs from here
      const hx = (px + nx) / 2 + ox * -1.7, hz = (pz + nz) / 2 + oz * -1.7;
      // …and the hanger is as long as the gradient needs it to be.  The chair
      // hangs level but the cable does not run level: the top of the backrest
      // is a fixed 1.75 m below the hanger and its downhill face stands 0.81 m
      // back from it, where the cable has already dropped 0.81*grade.  With a
      // fixed 2.5 m hanger the 0.12 m cable therefore cut into the top of the
      // back — measured against the cable's own axis over three seeds, 1, 4 and
      // 1 chairs of 5 with the worst face 0.040 / 0.074 / 0.021 m inside it,
      // and 8 / 30 / 4 intersecting triangle pairs by Moller tri/tri.
      // Perpendicular to a cable at gradient g the back's top edge stands
      // (D - 1.75)/hypot(1,g) - 0.81*g/hypot(1,g) clear, so D = 1.75 +
      // 0.81*g + (0.12 + 0.15)*hypot(1,g) leaves 0.15 m of daylight at any
      // gradient; below g = 0.55 that is under the 2.5 m the chairs already
      // had, so on the gentle stretches nothing moves at all.
      const grade = Math.abs(ny - cableY) / Math.max(1e-3, Math.hypot(nx - px, nz - pz));
      const drop = Math.max(2.5, 1.75 + 0.81 * grade + 0.27 * Math.hypot(1, grade));
      b.identity();
      b.beam([hx, hy, hz], [hx, hy - drop + 0.05, hz], 0.09, 0x3a4046, CAB, 6);
      b.identity(); b.translate(hx, hy - drop, hz); b.rotY(Math.atan2(m.x - lx, m.z - lz));
      b.box(2.4, 0.24, 1.6, 0xe8483c, { p: 0, s: 1, g: 0.3, d: 0.5 });
      b.push(); b.translate(0, 0.9, -0.7);
      b.box(2.4, 1.7, 0.22, 0xe8483c, { p: 0, s: 1, g: 0.3, d: 0.5 }); b.pop();
    }
  }

  // slalom flags down the slope
  for (let i = 0; i < 26; i++) {
    const t = 0.12 + (i / 26) * 0.8;
    const px = lerp(m.x, lx, t) + Math.sin(i * 1.7) * 60;
    const pz = lerp(m.z, lz, t) + Math.cos(i * 1.3) * 60;
    if (!world.isFree(px, pz, 2)) continue;
    const py = world.height(px, pz);
    b.identity(); b.translate(px, py, pz);
    // 1.0 m of the pole is below grade: planted flush it stood at exactly 0.00
    // and smoothFlat(4) then lifted the run's sand out from under it by up to
    // 0.64 m over three seeds (2 / 7 / 3 flags of 25 came off the ground).
    b.push(); b.translate(0, 1.1, 0); b.cyl(0.09, 0.09, 4.2, 6, 0xf6efd8, { p: 0, s: 1, g: 0.3, d: 0.4 }); b.pop();
    b.push(); b.translate(0.7, 2.8, 0);
    b.box(1.4, 0.9, 0.06, i % 2 ? 0xe8483c : 0x2f6f9e, { p: 0, s: 1, g: 0.2, d: 0.5 }); b.pop();
  }

  return {
    name: 'Sand Mountain', short: 'Ski slopes', x: m.x, z: m.z, y: peak,
    r: 320, view: { d: 430, h: 150, a: 2.4 },
  };
}

/* ============================== KELP FOREST ============================== */

function kelpForestCamp(b, world, rng, ctx) {
  const k = REGIONS.kelpForest;
  const cy = world.height(k.x, k.z);
  world.reserve(k.x, k.z, 26, 'landmark');

  // a clearing with a campfire ring and log seats
  b.identity(); b.translate(k.x, cy + 0.18, k.z);
  b.mesh(Prim.cyl(13, 13, 0.2, 26), 0xa89a70, { p: 6, s: 0.7, g: 0.04, d: 0.9 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    b.identity(); b.translate(k.x + Math.cos(a) * 3.0, cy + 0.4, k.z + Math.sin(a) * 3.0);
    b.mesh(rockGeo(0.55, i, 1, 0.3), 0x8d8578, { p: 4, s: 2, g: 0.05, d: 1 });
  }
  for (let i = 0; i < 6; i++) {
    b.identity(); b.translate(k.x, cy + 0.9 + i * 0.22, k.z); b.rotY(i * 1.1); b.rotZ(0.5);
    b.cyl(0.16, 0.2, 2.4, 6, 0x6d4a2c, { p: 2, s: 2.4, g: 0.08, d: 1 });
  }
  b.identity(); b.translate(k.x, cy + 2.2, k.z);
  b.sph(1.2, 0xff8a3c, { p: 15, s: 1, g: 0.9, d: 0.2 }, 12, 9);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.4;
    b.identity(); b.translate(k.x + Math.cos(a) * 7.5, cy, k.z + Math.sin(a) * 7.5); b.rotY(-a);
    b.push(); b.translate(0, 0.6, 0); b.rotZ(Math.PI / 2);
    b.cyl(0.55, 0.6, 4.4, 10, 0x7a5636, { p: 2, s: 1.6, g: 0.06, d: 1 }); b.pop();
  }

  ctx.sign(['KELP FOREST'],
    { w: 900, h: 200, shape: 'plank', bg: '#dff0c0', border: '#3f6b1e', ink: '#2c4d14' },
    [k.x + 160, world.height(k.x + 160, k.z + 160) + 9, k.z + 160], 2.4, 20);
  signPosts(b, world, k.x + 160, world.height(k.x + 160, k.z + 160), k.z + 160, 2.4, 20, 20 * 200 / 900, 9, 0x3f6b1e);

  return {
    name: 'Kelp Forest', short: 'Mind the campers', x: k.x, z: k.z, y: cy,
    r: 280, view: { d: 190, h: 78, a: 2.4 },
  };
}

/* ========================= ANCIENT MARINER VALLEY ======================== */

function marinerValley(b, world, rng, ctx) {
  const m = REGIONS.mariner;
  const cy = world.height(m.x, m.z);
  world.reserve(m.x, m.z, 40, 'landmark');

  // a colonnade of weathered pillars leading to a cracked statue
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    for (const s of [-1, 1]) {
      const px = m.x + (t - 0.5) * 180, pz = m.z + s * 26;
      const py = world.height(px, pz);
      const h = 12 - (i % 3) * 2.5;
      b.identity(); b.translate(px, py, pz); b.rotZ(rng.gauss() * 0.05);
      b.push(); b.translate(0, h / 2, 0);
      b.cyl(1.5, 1.8, h, 14, 0xd8cdb0, { p: 4, s: 0.7, g: 0.06, d: 1 }); b.pop();
      if (i % 3 !== 2) {
        b.push(); b.translate(0, h + 0.6, 0);
        b.box(4.6, 1.2, 4.6, 0xc9bda0, { p: 4, s: 0.9, g: 0.06, d: 1 }); b.pop();
      }
    }
  }
  // the statue: a giant weathered figure holding a trident
  b.identity(); b.translate(m.x + 106, world.height(m.x + 106, m.z), m.z);
  b.push(); b.translate(0, 2.0, 0); b.box(16, 4, 16, 0xc9bda0, { p: 4, s: 0.6, g: 0.06, d: 1 }); b.pop();
  // The lathe runs local y = -6 … 8, so translating it to 12.0 stood its feet
  // at y = 6.00 on a plinth whose top is 4.00 — the colossus floated 2.00 m
  // clear of its own base.  10.0 plants it.
  b.push(); b.translate(0, 10.0, 0);
  b.mesh(lathe([[3.6, -6], [4.2, -2], [3.4, 3], [2.6, 6], [1.6, 8]], 16),
    0xd8cdb0, { p: 4, s: 0.5, g: 0.06, d: 1 }); b.pop();
  b.push(); b.translate(0, 20.0, 0); b.scale(1, 1.15, 1);
  b.sph(2.7, 0xd8cdb0, { p: 4, s: 0.7, g: 0.06, d: 1 }, 14, 10); b.pop();
  // The trident: the prongs are set from the shaft's real tip.  rotZ(-0.2)
  // carries the tip to x = 6.586, but the old prongs were laid out around the
  // shaft's *base* x of 4.4 — the outermost stood 3.59 m off the end of its
  // own shaft, the same "rotate by the parameter, place by the parameter"
  // mistake the anchor arms and the Krusty roof ribs had.
  b.push(); b.translate(4.4, 16.0, 0); b.rotZ(-0.2);
  b.cyl(0.5, 0.5, 22, 10, 0xb9ad92, { p: 4, s: 1.1, g: 0.08, d: 1 });
  b.translate(0, 11.0, 0);                       // now at the tip
  b.push(); b.rotZ(Math.PI / 2);
  b.cyl(0.34, 0.34, 3.4, 8, 0xb9ad92, { p: 4, s: 1.2, g: 0.08, d: 1 }); b.pop();
  for (let i = -1; i <= 1; i++) {
    b.push(); b.translate(i * 1.4, 1.5, 0);
    b.mesh(Prim.cone(0.5, 3.4, 8), 0xb9ad92, { p: 4, s: 1.2, g: 0.08, d: 1 }); b.pop();
  }
  b.pop();

  ctx.sign(['ANCIENT MARINER VALLEY'],
    { w: 1000, h: 190, shape: 'plank', bg: '#e8dcc0', border: '#6d5f45', ink: '#4a4030' },
    [m.x - 130, world.height(m.x - 130, m.z + 60) + 9, m.z + 60], 1.2, 24);
  signPosts(b, world, m.x - 130, world.height(m.x - 130, m.z + 60), m.z + 60, 1.2, 24, 24 * 190 / 1000, 9);

  return {
    name: 'Ancient Mariner Valley', short: 'Ruins', x: m.x, z: m.z, y: cy,
    r: 200, view: { d: 210, h: 72, a: -1.4 },
  };
}

/* ================================ assembly =============================== */

export function buildLandmarks(b, world, city, rng, ctx) {
  const out = [];

  /** a spot beside Conch Street: t along the street, side -1/+1, distance out */
  const conchSpot = (t, side, dist) => {
    const p = city.pointOnConch(t);
    const px = -p.dz, pz = p.dx;                     // right-hand normal
    const x = p.x + px * side * dist, z = p.z + pz * side * dist;
    return { x, z, face: Math.atan2(-px * side, -pz * side) };
  };
  const settle = (s, r, soft = 24) => {
    world.addFlat(s.x, s.z, r, world.height(s.x, s.z), soft);
    world.reserve(s.x, s.z, r + 4, 'landmark');
    return world.height(s.x, s.z);
  };

  /* ---------------- Residents' Row: 124, 122, 120 Conch Street ----------- */
  // The establishing shot has the three of them side by side, close together,
  // all facing the same stretch of road — so they are placed along one straight
  // tangent rather than at three separate points on the curving street.
  {
    const p = city.pointOnConch(0.755);
    const px = -p.dz, pz = p.dx;                       // right-hand normal
    const OUT = 19, GAP = 33;
    // houses sit on the left of the street, so their fronts look back along +n
    const face = Math.atan2(px, pz);
    // keep the whole frontage clear — of houses *and* of scattered rocks and
    // coral, which otherwise crowd in and bury Patrick's rock
    for (let k = -4; k <= 4; k++)
      for (const o of [OUT - 12, OUT + 6, OUT + 24]) {
        world.reserve(p.x + p.dx * k * 18 - px * o, p.z + p.dz * k * 18 - pz * o, 16, 'row');
      }
    // Order along the street, seen from the road: Patrick 120, Squidward 122,
    // SpongeBob 124.  Measured rather than eyeballed — the houses stand 19 m off
    // the centreline on the side (0.849, -0.528), so a viewer across the road
    // has the street tangent running right-to-left across the frame, which means
    // increasing `off` reads LEFT to right.  Patrick therefore takes the most
    // negative offset.  With the previous order the row read
    // SpongeBob -> Squidward -> Patrick from the street, i.e. mirrored.
    const row = [
      { fn: patrickRock, off: -GAP, r: 12 },
      { fn: moaiHouse, off: 0, r: 13 },
      { fn: pineappleHouse, off: GAP, r: 13 },
    ];
    for (const h of row) {
      const x = p.x + p.dx * h.off - px * OUT;
      const z = p.z + p.dz * h.off - pz * OUT;
      world.addFlat(x, z, h.r + 6, world.height(x, z), 22);
      world.reserve(x, z, h.r + 7, 'landmark');
      out.push(h.fn(b, x, world.height(x, z), z, face, ctx));
    }
  }

  /* ---------------- the Krusty Krab and, across the road, the Chum Bucket */
  {
    const kk = conchSpot(0.430, -1, 38);
    out.push(krustyKrab(b, kk.x, settle(kk, 40, 30), kk.z, kk.face, ctx));
    const cb = conchSpot(0.452, 1, 34);
    out.push(chumBucket(b, cb.x, settle(cb, 28, 26), cb.z, cb.face, ctx));
  }

  /* ---------------- the Reef Cinema, further up Conch Street ------------- */
  {
    const rc = conchSpot(0.235, 1, 32);
    out.push(reefCinema(b, rc.x, settle(rc, 30, 26), rc.z, rc.face, ctx));
  }

  /* ---------------- bus stop at the far end of Conch Street -------------- */
  {
    const s = conchSpot(0.905, -1, 11);
    const by = world.height(s.x, s.z);
    world.reserve(s.x, s.z, 7, 'prop');
    b.identity(); b.translate(s.x, by, s.z); b.rotY(s.face);
    b.push(); b.translate(0, 0.1, 0); b.box(6.4, 0.2, 3.0, 0xd8cdb0, { p: 14, s: 1.2, g: 0.06, d: 0.8 }); b.pop();
    for (const q of [-1, 1]) {
      b.push(); b.translate(q * 2.9, 1.6, -1.2);
      b.cyl(0.16, 0.16, 3.2, 8, 0x2f6f9e, { p: 5, s: 2, g: 0.5, d: 0.9 }); b.pop();
    }
    b.push(); b.translate(0, 3.4, -0.6); b.rotX(-0.16);
    b.box(6.6, 0.24, 3.0, 0x2f6f9e, { p: 5, s: 1.4, g: 0.4, d: 0.9 }); b.pop();
    b.push(); b.translate(0, 1.6, -1.35); b.box(6.0, 3.0, 0.14, 0xbfe9f5, { p: 15, s: 1, g: 0.9, d: 0.2 }); b.pop();
    // …and the same again here: against the glazing at z -1.42…-1.28, not
    // floating 0.123 m clear of the shelter in the middle of it
    b.push(); b.translate(0, 0.85, -0.90); b.box(5.4, 0.24, 1.0, 0xa8763f, { p: 2, s: 2.4, g: 0.1, d: 1 }); b.pop();
    ctx.sign(['CONCH ST.'], { w: 512, h: 150, shape: 'round', bg: '#2f6f9e', border: '#f7efd8', ink: '#f7efd8' },
      [s.x + Math.sin(s.face) * 3.4 + Math.cos(s.face) * 3.2, by + 4.4,
      s.z + Math.cos(s.face) * 3.4 - Math.sin(s.face) * 3.2], s.face, 3.4);
    // the plate stands 3.2 m to the side of the shelter, so it needs its own
    // pole: its lowest edge was 3.90 m up with 2.741 m to the nearest geometry
    b.push(); b.translate(3.2, 1.95, 3.30);
    b.cyl(0.11, 0.14, 3.90, 8, 0x2f6f9e, { p: 5, s: 2, g: 0.5, d: 0.9 }); b.pop();
  }

  /* ---------------- Sandy's dome ---------------- */
  {
    const d = REGIONS.treedome;
    const face = Math.atan2(0 - d.x, 0 - d.z);
    world.addFlat(d.x, d.z, 26, world.height(d.x, d.z), 26);
    world.reserve(d.x, d.z, 32, 'landmark');
    out.push(treedome(b, d.x, world.height(d.x, d.z), d.z, face, ctx));
  }

  /* ---------------- Boating School ---------------- */
  {
    const bx = 268, bz = 210;
    const face = Math.atan2(0 - bx, 0 - bz);
    world.addFlat(bx, bz, 36, world.height(bx, bz), 26);
    world.reserve(bx, bz, 42, 'landmark');
    out.push(boatingSchool(b, bx, world.height(bx, bz), bz, face, ctx));
  }

  /* ---------------- the regions ---------------- */
  out.push(gooLagoon(b, world, rng, ctx));
  out.push(gloveWorld(b, world, rng, ctx));
  out.push(rockBottomTown(b, world, rng, city, ctx));
  out.push(dutchmanGraveyard(b, world, rng, ctx));
  out.push(sandMountain(b, world, rng, ctx));
  out.push(kelpForestCamp(b, world, rng, ctx));
  out.push(marinerValley(b, world, rng, ctx));

  /* ---------------- civic buildings downtown ---------------- */
  const civics = [
    {
      key: 'cityhall', name: 'Bikini Bottom City Hall', short: 'Municipal building',
      x: -26, z: -124, w: 15, d: 11, h: 13, r: 24,
      lines: ['CITY HALL'], signW: 12, signY: 15.5,
      signOpts: { w: 640, h: 170, shape: 'none', ink: '#f7efd8', outline: '#243a4a' },
      build(bb) {
        simpleBlock(bb, { w: 15, d: 11, h: 13, wall: 0xe8dcbe, roof: 0xc9bda0, pat: 4, ps: 0.4 });
        for (let i = 0; i < 6; i++) {
          bb.push(); bb.translate(-11.5 + i * 4.6, 6.0, 11.9);
          bb.cyl(0.85, 0.95, 12.0, 14, 0xf6efd8, { p: 4, s: 1.2, g: 0.1, d: 0.7 });
          bb.pop();
        }
        bb.push(); bb.translate(0, 12.4, 8.5);
        bb.mesh(Prim.cone(13.2, 3.2, 3), 0xd8cdb0, { p: 4, s: 0.9, g: 0.1, d: 0.8 }); bb.pop();
        // the dome sprang from y = 15.40 over a roof slab topping out at 14.00,
        // so it floated 1.40 m; it gets the drum a dome is supposed to sit on
        bb.push(); bb.translate(0, 14.5, 0);
        bb.cyl(8.4, 9.2, 2.0, 20, 0xe8dcbe, { p: 4, s: 0.9, g: 0.1, d: 0.8 }); bb.pop();
        bb.push(); bb.translate(0, 15.4, 0); bb.mesh(Prim.hemi(8.2, 22, 11), 0x3f8f9e, { p: 9, s: 0.8, g: 0.3, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(0, 23.6, 0); bb.cyl(0.5, 0.5, 3.0, 8, 0xffd447, { p: 5, s: 2, g: 0.8, d: 0.6 }); bb.pop();
        bb.push(); bb.translate(0, 25.6, 0); bb.sph(1.0, 0xffd447, { p: 5, s: 2, g: 0.85, d: 0.5 }, 12, 9); bb.pop();
        windowRow(bb, 5, 7.0, 5.4, 2.2, 4.0, 11.1);
        bb.push(); bb.translate(0, 2.6, 11.2); bb.box(4.2, 5.2, 0.5, 0x6d4a2e, { p: 2, s: 2.4, g: 0.2, d: 0.9 }); bb.pop();
        for (let i = 0; i < 4; i++) {
          bb.push(); bb.translate(0, 0.2 + i * 0.42, 14.2 + i * 1.0);
          bb.box(12, 0.44, 1.2, 0xe0d3ae, { p: 4, s: 1.2, g: 0.06, d: 0.8 }); bb.pop();
        }
      },
    },
    {
      key: 'jail', name: 'Bikini Bottom Jail', short: 'Do not pass go',
      x: -196, z: 92, w: 13, d: 10, h: 11, r: 22,
      lines: ['BIKINI BOTTOM JAIL'], signW: 12, signY: 13.4,
      signOpts: { w: 768, h: 160, shape: 'none', ink: '#e6ecef', outline: '#2b3a42' },
      build(bb) {
        simpleBlock(bb, { w: 13, d: 10, h: 11, wall: 0x9aa3a8, roof: 0x6f7a80, pat: 11, ps: 0.4 });
        for (let i = 0; i < 5; i++) {
          bb.push(); bb.translate((i - 2) * 4.8, 6.4, 10.2);
          bb.box(2.4, 2.4, 0.4, 0x1a2228, { p: 0, s: 1, g: 0.1, d: 0.3 });
          for (let k = 0; k < 4; k++) {
            bb.push(); bb.translate(-0.9 + k * 0.6, 0, 0.3);
            bb.cyl(0.09, 0.09, 2.5, 6, 0x3b4650, { p: 5, s: 2, g: 0.6, d: 0.9 }); bb.pop();
          }
          bb.pop();
        }
        bb.push(); bb.translate(0, 2.6, 10.3); bb.box(4.0, 5.2, 0.5, 0x4d5c66, { p: 5, s: 2, g: 0.45, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(-15.5, 0, -8);
        bb.push(); bb.translate(0, 8, 0); bb.cyl(1.7, 2.2, 16, 12, 0x8d959a, { p: 11, s: 0.6, g: 0.08, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(0, 17, 0); bb.cyl(3.4, 3.4, 2.4, 12, 0x5f6d74, { p: 5, s: 1.4, g: 0.4, d: 0.9 }); bb.pop();
        // the cap tops out at 18.20, so the cone's base at 18.40 floated 0.200
        bb.push(); bb.translate(0, 19.1, 0); bb.mesh(Prim.cone(4.0, 2.0, 12), 0x455058, { p: 9, s: 1.2, g: 0.3, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(0, 17.2, 3.2); bb.sph(0.8, 0xfff3c4, { p: 15, s: 1, g: 0.9, d: 0.2 }, 10, 8); bb.pop();
        bb.pop();
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * TAU;
          bb.push(); bb.translate(Math.cos(a) * 22, 1.6, Math.sin(a) * 18);
          bb.box(3.4, 3.2, 0.8, 0x8d959a, { p: 11, s: 0.7, g: 0.06, d: 0.9 }); bb.pop();
        }
      },
    },
    {
      key: 'shoals', name: 'Shady Shoals Rest Home', short: 'Retired heroes welcome',
      x: -300, z: -160, w: 16, d: 9, h: 6.5, r: 24,
      lines: ['SHADY SHOALS'], signW: 12, signY: 9.0,
      signOpts: { w: 768, h: 190, shape: 'plank', bg: '#f6ecd0', border: '#7a5a3a', ink: '#7a5a3a' },
      build(bb) {
        simpleBlock(bb, { w: 16, d: 9, h: 6.5, wall: 0xf0d9b5, roof: 0x9e6b4a, pat: 2, ps: 0.9 });
        bb.push(); bb.translate(0, 7.6, 0);
        bb.box(34, 0.6, 20.5, 0x9e6b4a, { p: 9, s: 0.9, g: 0.2, d: 1 }); bb.pop();
        for (let i = 0; i < 7; i++) {
          bb.push(); bb.translate(-13.5 + i * 4.5, 3.0, 12.5);
          bb.cyl(0.28, 0.32, 6.0, 8, 0xfdf6e6, { p: 2, s: 2.4, g: 0.1, d: 0.9 }); bb.pop();
        }
        bb.push(); bb.translate(0, 6.3, 12.5); bb.box(32, 0.6, 1.0, 0xfdf6e6, { p: 2, s: 2, g: 0.1, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(0, 0.3, 11.0); bb.box(32, 0.6, 6.0, 0xe0d3ae, { p: 2, s: 1.6, g: 0.08, d: 0.9 }); bb.pop();
        windowRow(bb, 6, 3.8, 5.0, 2.6, 2.6, 9.2);
        bb.push(); bb.translate(0, 2.2, 9.3); bb.box(3.4, 4.4, 0.5, 0x6d4a2e, { p: 2, s: 2.4, g: 0.2, d: 0.9 }); bb.pop();
        for (const cx of [-9, -5.5, 6, 9.5]) {
          bb.push(); bb.translate(cx, 0.7, 10.6); bb.rotY(0.1);
          bb.box(1.2, 0.14, 1.2, 0x8a6238, { p: 2, s: 3, g: 0.1, d: 1 });
          bb.translate(0, 0.7, -0.5); bb.box(1.2, 1.4, 0.14, 0x8a6238, { p: 2, s: 3, g: 0.1, d: 1 });
          bb.pop();
        }
      },
    },
    {
      key: 'spitoon', name: 'The Salty Spitoon', short: 'How tough are ya?',
      x: 140, z: 66, w: 11, d: 8, h: 8.5, r: 18,
      lines: ['THE SALTY SPITOON'], signW: 10.5, signY: 11.0,
      signOpts: { w: 768, h: 180, shape: 'none', ink: '#ff5a4a', outline: '#1b262c', glow: '#ff3b28' },
      build(bb) {
        simpleBlock(bb, { w: 11, d: 8, h: 8.5, wall: 0x4a5560, roof: 0x2b343c, pat: 4, ps: 0.5 });
        bb.push(); bb.translate(0, 2.4, 8.4); bb.box(4.0, 4.8, 0.5, 0x7a1f16, { p: 2, s: 2.4, g: 0.3, d: 0.9 }); bb.pop();
        for (const s of [-1, 1]) {
          bb.push(); bb.translate(s * 3.4, 0.9, 12.5);
          bb.cyl(0.16, 0.2, 1.8, 8, 0xffd447, { p: 5, s: 2, g: 0.8, d: 0.6 });
          bb.translate(0, 1.1, 0); bb.sph(0.28, 0xffd447, { p: 5, s: 2, g: 0.85, d: 0.5 }, 8, 6);
          bb.pop();
        }
        bb.push(); bb.translate(0, 1.5, 12.5); bb.rotZ(Math.PI / 2);
        bb.cyl(0.14, 0.14, 6.8, 8, 0x8a1f2a, { p: 10, s: 3, g: 0.2, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(0, 0.16, 10.6); bb.box(4.0, 0.16, 5.0, 0x8a1f2a, { p: 8, s: 1.2, g: 0.1, d: 0.7 }); bb.pop();
        windowRow(bb, 3, 5.6, 6.0, 2.0, 1.6, 8.2, 0xffb36b);
      },
    },
    {
      key: 'weenie', name: "Weenie Hut Jr's", short: 'For the not-so-tough',
      x: 186, z: 44, w: 8.5, d: 7, h: 6.5, r: 16,
      lines: ["WEENIE HUT JR'S"], signW: 9, signY: 9.0,
      signOpts: { w: 768, h: 180, shape: 'round', bg: '#ffd447', border: '#e8483c', ink: '#e8483c' },
      build(bb) {
        simpleBlock(bb, { w: 8.5, d: 7, h: 6.5, wall: 0xffe08a, roof: 0xe8483c, pat: 0, ps: 1 });
        // the capsule's radius is 1.9, so at y = 9.6 the wiener's underside was
        // at 7.70 over a roof slab topping out at 7.30 — 0.40 m of open water
        bb.push(); bb.translate(0, 9.0, 0); bb.rotZ(Math.PI / 2); bb.rotY(0.2);
        bb.mesh(Prim.capsule(1.9, 8.0, 6, 14), 0xd88a4a, { p: 0, s: 1, g: 0.3, d: 0.6 });
        bb.pop();
        bb.push(); bb.translate(0, 10.3, 0); bb.rotZ(Math.PI / 2); bb.rotY(0.2); bb.scale(0.5, 1, 0.5);
        bb.mesh(Prim.capsule(1.2, 7.0, 5, 10), 0xffd447, { p: 0, s: 1, g: 0.4, d: 0.5 });
        bb.pop();
        bb.push(); bb.translate(0, 2.2, 7.4); bb.box(3.0, 4.4, 0.5, 0xe8483c, { p: 0, s: 1, g: 0.3, d: 0.6 }); bb.pop();
        windowRow(bb, 2, 4.6, 8.0, 2.6, 2.2, 7.2);
      },
    },
    {
      key: 'barg', name: "Barg'N-Mart", short: 'Everything, cheap',
      x: -150, z: 214, w: 21, d: 13, h: 9, r: 30,
      lines: ["BARG'N-MART"], signW: 17, signY: 11.6,
      signOpts: { w: 900, h: 200, shape: 'none', ink: '#ffffff', outline: '#1f5aa8', glow: '#4aa3ff' },
      build(bb) {
        simpleBlock(bb, { w: 21, d: 13, h: 9, wall: 0xe6e0d2, roof: 0x4a6d8a, pat: 11, ps: 0.45 });
        bb.push(); bb.translate(0, 9.8, 0); bb.box(44, 1.6, 28, 0x4a6d8a, { p: 5, s: 0.8, g: 0.3, d: 0.9 }); bb.pop();
        for (let i = 0; i < 6; i++) {
          bb.push(); bb.translate(-17 + i * 6.8, 3.4, 13.2);
          bb.box(5.4, 5.4, 0.4, 0xbfe9f5, { p: 15, s: 1, g: 0.85, d: 0.3 }); bb.pop();
          bb.push(); bb.translate(-17 + i * 6.8, 3.4, 13.4);
          bb.box(0.3, 5.6, 0.3, 0xfdf6e6, { p: 0, s: 1, g: 0.2, d: 0.4 }); bb.pop();
        }
        bb.push(); bb.translate(0, 7.6, 15.0); bb.rotX(-0.28);
        bb.box(44, 0.4, 5.0, 0x2f6f9e, { p: 8, s: 1, g: 0.2, d: 0.8 }); bb.pop();
        for (let i = 0; i < 12; i++) {
          bb.push(); bb.translate(-30 + i * 5.4, 0.18, 26); bb.box(0.3, 0.05, 9, 0xf3e6bd, { p: 0, s: 1, g: 0.1, d: 0.3 }); bb.pop();
        }
        bb.push(); bb.translate(0, 0.16, 22); bb.box(64, 0.14, 30, 0x8f8879, { p: 11, s: 0.5, g: 0.05, d: 0.9 }); bb.pop();
      },
    },
    {
      key: 'hospital', name: 'Bikini Bottom Hospital', short: 'Emergency room',
      x: 66, z: -190, w: 13, d: 10, h: 16, r: 24,
      lines: ['HOSPITAL'], signW: 11, signY: 18.4,
      signOpts: { w: 640, h: 170, shape: 'none', ink: '#e8483c', outline: '#ffffff', glow: '#ff6b6b' },
      build(bb) {
        simpleBlock(bb, { w: 13, d: 10, h: 16, wall: 0xf3f1ea, roof: 0xbfc9cf, pat: 11, ps: 0.4 });
        for (let r = 0; r < 4; r++) windowRow(bb, 5, 3.4 + r * 3.4, 4.8, 2.4, 2.0, 10.2, 0xbfe9f5);
        bb.push(); bb.translate(0, 2.6, 10.4); bb.box(5.0, 5.2, 0.5, 0xbfe9f5, { p: 15, s: 1, g: 0.85, d: 0.3 }); bb.pop();
        bb.push(); bb.translate(0, 6.0, 12.6); bb.rotX(-0.2);
        bb.box(11, 0.4, 5.0, 0xe8483c, { p: 0, s: 1, g: 0.25, d: 0.5 }); bb.pop();
        for (const s of [-1, 1]) {
          bb.push(); bb.translate(s * 4.6, 3.0, 14.6); bb.cyl(0.24, 0.28, 6.0, 8, 0xbfc9cf, { p: 5, s: 2, g: 0.5, d: 0.9 }); bb.pop();
        }
        bb.push(); bb.translate(0, 13.2, 10.4);
        bb.box(5.4, 1.6, 0.4, 0xe8483c, { p: 0, s: 1, g: 0.3, d: 0.4 });
        bb.box(1.6, 5.4, 0.4, 0xe8483c, { p: 0, s: 1, g: 0.3, d: 0.4 });
        bb.pop();
      },
    },
    {
      key: 'fancy', name: 'Fancy! Restaurant', short: 'Very fancy',
      x: 214, z: -60, w: 10, d: 8, h: 9, r: 17,
      lines: ['FANCY!'], signW: 8, signY: 11.4,
      signOpts: { w: 512, h: 200, shape: 'oval', bg: '#2b1a3a', border: '#ffd447', ink: '#ffd447' },
      build(bb) {
        simpleBlock(bb, { w: 10, d: 8, h: 9, wall: 0x6a4a7a, roof: 0x3b2a4a, pat: 4, ps: 0.5 });
        // same as City Hall: the dome sprang from 10.40 over a roof at 9.80
        bb.push(); bb.translate(0, 9.7, 0);
        bb.cyl(7.1, 7.8, 1.6, 18, 0x6a4a7a, { p: 4, s: 0.8, g: 0.12, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(0, 10.4, 0); bb.mesh(Prim.hemi(7.0, 20, 10), 0x9a86c8, { p: 9, s: 0.9, g: 0.35, d: 0.9 }); bb.pop();
        bb.push(); bb.translate(0, 17.0, 0); bb.sph(0.9, 0xffd447, { p: 15, s: 1, g: 0.9, d: 0.3 }, 10, 8); bb.pop();
        bb.push(); bb.translate(0, 2.6, 8.4); bb.box(3.6, 5.2, 0.5, 0x2b1a3a, { p: 2, s: 2.4, g: 0.4, d: 0.8 }); bb.pop();
        windowRow(bb, 4, 5.4, 4.6, 2.0, 3.0, 8.2, 0xffd9a8);
        for (const s of [-1, 1]) {
          bb.push(); bb.translate(s * 4.6, 3.2, 10.4);
          bb.cyl(0.3, 0.34, 6.4, 10, 0xffd447, { p: 5, s: 2, g: 0.8, d: 0.6 });
          bb.translate(0, 3.6, 0); bb.sph(0.62, 0xfff3c4, { p: 15, s: 1, g: 0.9, d: 0.2 }, 10, 8);
          bb.pop();
        }
        bb.push(); bb.translate(0, 0.2, 11.4); bb.box(9.0, 0.3, 5.0, 0x8a1f2a, { p: 8, s: 1.2, g: 0.1, d: 0.7 }); bb.pop();
      },
    },
  ];

  for (const c of civics) {
    let px = c.x, pz = c.z, tries = 0;
    while (!world.isFree(px, pz, c.r) && tries < 50) {
      const a = rng.range(0, TAU), rr = 8 + tries * 4.0;
      px = c.x + Math.cos(a) * rr; pz = c.z + Math.sin(a) * rr; tries++;
    }
    const face = Math.atan2(0 - px, 0 - pz) + rng.gauss() * 0.25;
    world.addFlat(px, pz, c.r + 3, world.height(px, pz), 24);
    world.reserve(px, pz, c.r + 4, 'landmark');
    out.push(civic(b, world, rng, ctx, { ...c, x: px, z: pz, face }));
  }

  /* -------- Jellyfish Fields: coral arches and giant flowers -------- */
  {
    const d = REGIONS.jellyfish;
    world.reserve(d.x, d.z, 170, 'nature');
    for (let i = 0; i < 16; i++) {
      const a = rng.range(0, TAU), rr = rng.range(40, 210);
      const ax = d.x + Math.cos(a) * rr, az = d.z + Math.sin(a) * rr;
      const rot = rng.range(0, TAU);
      const R = rng.range(7, 17);
      // An arch is 2R across and it stands on its two ENDS, not on its centre.
      // Seated at the centre's own height it hung off the ground wherever the
      // fields slope: measured over three seeds, one arch of 16 floated 0.104 m
      // and another 1.317 m (and once its knobs were attached to it the whole
      // arch came away as one floating component).  It is now seated on the
      // lower of its two feet, 0.3 m in.
      const fx = Math.cos(rot) * R, fz = -Math.sin(rot) * R;   // rotY(rot) on (+-R,0,0)
      const ay = Math.min(world.height(ax, az),
        world.height(ax + fx, az + fz), world.height(ax - fx, az - fz)) - 0.3;
      b.identity(); b.translate(ax, ay, az); b.rotY(rot);
      // an arch stands upright, so it is a ringFace
      const tube = R * rng.range(0.10, 0.17);
      b.ringFace(R, tube,
        rng.pick([0xf07a9a, 0xf2a15c, 0xb98ad8, 0xf2d15c]), { p: 7, s: 1.1, g: 0.12, d: 1 }, 8, 24, Math.PI);
      // Knobs ON the arch, not inside it.  Each one used to be offset from the
      // tube's CENTRE LINE by gauss()*1.2 in z — but the tube is R*0.10…0.17
      // thick, up to 2.89 m, so on the bigger arches the knob was swallowed
      // whole: measured over the town's 80 knobs, 23 of them lay entirely
      // inside their own arch with 0.107…1.416 m of clear water between them
      // and its inner wall, drawing nothing at all.  A knob now sits on the
      // tube's surface at azimuth `v` round it, sunk 45 % of its own radius, so
      // it always breaks the surface and always reads as a growth on the arch.
      for (let k = 0; k < 5; k++) {
        const u = Math.PI * (0.15 + k * 0.18);
        const v = rng.gauss() * 1.1;                 // where round the tube it sits
        const kr = rng.range(0.9, 2.0);
        const seat = tube - kr * 0.45;               // |seat| < tube for every kr here
        b.push();
        b.translate(Math.cos(u) * (R + seat * Math.cos(v)), Math.sin(u) * (R + seat * Math.cos(v)),
          seat * Math.sin(v));
        b.sph(kr, rng.pick([0xff9ad5, 0xffd447, 0x7ef2a5]), { p: 7, s: 1.6, g: 0.15, d: 1 }, 10, 8);
        b.pop();
      }
    }
    ctx.sign(['JELLYFISH FIELDS'],
      { w: 900, h: 190, shape: 'plank', bg: '#e9f5c8', border: '#4d7a2a', ink: '#3c6420' },
      [d.x + 170, world.height(d.x + 170, d.z + 190) + 9, d.z + 190], 2.4, 20);
    signPosts(b, world, d.x + 170, world.height(d.x + 170, d.z + 190), d.z + 190, 2.4, 20, 20 * 190 / 900, 9, 0x4d7a2a);
    out.push({
      name: 'Jellyfish Fields', short: 'Mind the stingers',
      x: d.x, z: d.z, y: world.height(d.x, d.z), r: 220, view: { d: 180, h: 70, a: 2.4 },
    });
  }

  return out;
}

export { lampPost, trafficCone, anchorProp, lifebuoy };

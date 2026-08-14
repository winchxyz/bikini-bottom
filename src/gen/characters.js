// ---------------------------------------------------------------------------
//  The residents of 124, 122 and 120 Conch Street.
//
//  Each is a small rig: a body mesh plus limb pivots parented to a group, with
//  a walk cycle.  Two rules learned the hard way here:
//
//   * A limb's geometry must already point the way it hangs.  Rotating the
//     *mesh* by 180° to "flip a cone downward" also mirrors the offset that
//     positioned it, which is how Patrick's legs ended up inside his body.
//   * Limbs have to start inside the body surface, or they read as detached
//     sticks.  Every joint below is closed with a ball.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { Builder, Prim, lathe, warp, slab } from '../core/builder.js';
import { TAU } from '../core/rng.js';

const P = (o) => Object.assign({ p: 0, s: 1, g: 0.3, d: 0.4, t: 0 }, o);

function partMesh(build, material) {
  const b = new Builder('part');
  build(b);
  return new THREE.Mesh(b.build(), material);
}

/* ============================== SpongeBob ================================= */

export function makeSpongeBob(material) {
  const group = new THREE.Group();
  const YEL = 0xf2d42a, YEL_D = 0xd9b81f;
  const HIP = 0.68, SHO = 1.56;
  const BW = 0.96, BH = 1.34, BD = 0.50;      // sponge body
  const BY = 1.36;                            // its centre height

  const body = partMesh((b) => {
    const sponge = warp(Prim.box(BW, BH, BD, 8, 10, 4), (v) => {
      const wy = Math.sin(v.y * 11.0) * 0.036 + Math.sin(v.y * 5.0 + 1.0) * 0.028;
      const wx = Math.sin(v.x * 12.0) * 0.026;
      if (Math.abs(v.x) > 0.44) v.x += Math.sign(v.x) * wy;
      if (Math.abs(v.z) > 0.22) v.z += Math.sign(v.z) * (wy * 0.7 + wx * 0.5);
      if (v.y > 0.62) v.y += wx * 0.6;
      if (v.y < -0.62) v.y -= wx * 0.5;
    });
    b.identity(); b.translate(0, BY, 0);
    b.mesh(sponge, YEL, { p: 17, s: 3.4, g: 0.16, d: 0.9, t: 0 });

    for (const [px, py, pz, pr] of [[-0.27, 1.66, 0.26, 0.10], [0.21, 1.54, 0.26, 0.13],
    [-0.06, 1.40, 0.26, 0.08], [0.31, 1.82, 0.26, 0.09], [-0.33, 1.24, 0.26, 0.11],
    [0.10, 1.92, 0.26, 0.07]]) {
      b.identity(); b.translate(px, py, pz); b.rotX(Math.PI / 2);
      b.cyl(pr, pr * 0.8, 0.06, 9, YEL_D, P({ g: 0.1, d: 0.5 }));
    }

    // ---- face ----
    for (const s of [-1, 1]) {
      b.identity(); b.translate(s * 0.195, 1.74, 0.23);
      b.sph(0.19, 0xfdfdf8, P({ g: 0.75, d: 0.15 }), 14, 10);
      b.identity(); b.translate(s * 0.195, 1.74, 0.365); b.rotX(Math.PI / 2);
      b.cyl(0.10, 0.10, 0.055, 14, 0x2f8fd0, P({ g: 0.8, d: 0.15 }));
      b.identity(); b.translate(s * 0.195, 1.74, 0.395); b.rotX(Math.PI / 2);
      b.cyl(0.048, 0.048, 0.04, 12, 0x141414, P({ g: 0.9, d: 0.1 }));
      for (let i = 0; i < 3; i++) {
        const a = -0.5 + i * 0.5;
        b.identity();
        b.translate(s * 0.195 + Math.sin(a) * 0.175, 1.74 + Math.cos(a) * 0.175, 0.26);
        b.rotZ(-a); b.rotX(0.2);
        b.cyl(0.012, 0.02, 0.11, 5, 0x141414, P({ g: 0.6, d: 0.2 }));
      }
    }
    b.identity(); b.translate(0, 1.58, 0.26); b.rotX(Math.PI / 2);
    b.mesh(Prim.cone(0.055, 0.20, 9), YEL, P({ p: 17, s: 4, g: 0.16, d: 0.7 }));
    b.identity(); b.translate(0, 1.38, 0.255); b.scale(1, 0.42, 1);
    b.mesh(Prim.torus(0.20, 0.028, 5, 16, Math.PI), 0x5a3a1c, P({ g: 0.3, d: 0.3 }));
    for (const s of [-1, 1]) {
      b.identity(); b.translate(s * 0.055, 1.335, 0.255);
      b.box(0.075, 0.085, 0.05, 0xfdfdf8, P({ g: 0.6, d: 0.2 }));
    }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      b.identity(); b.translate(s * (0.25 + (i % 2) * 0.07), 1.49 - i * 0.05, 0.255);
      b.sph(0.017, 0x8a6a1c, P({ g: 0.2, d: 0.3 }), 5, 4);
    }

    // ---- clothes: plain brown trousers, not striped awning fabric ----
    b.identity(); b.translate(0, 0.88, 0);
    b.box(BW * 1.02, 0.40, BD * 1.03, 0x9b6b32, P({ p: 2, s: 6, g: 0.12, d: 0.55 }));
    b.identity(); b.translate(0, 1.10, 0);
    b.box(BW * 1.03, 0.085, BD * 1.04, 0x2a2118, P({ g: 0.4, d: 0.4 }));
    b.identity(); b.translate(0, 1.10, 0.26);
    b.box(0.11, 0.11, 0.03, 0xe0b64a, P({ g: 0.8, d: 0.3 }));
    b.identity(); b.translate(0, 1.22, 0);
    b.box(BW * 1.02, 0.15, BD * 1.03, 0xfdf6e6, P({ g: 0.2, d: 0.4 }));
    for (const s of [-1, 1]) {
      b.identity(); b.translate(s * 0.10, 1.255, 0.255); b.rotZ(s * 0.7);
      b.box(0.16, 0.09, 0.03, 0xfdf6e6, P({ g: 0.2, d: 0.4 }));
    }
    b.identity(); b.translate(0, 1.21, 0.265);
    b.box(0.075, 0.075, 0.035, 0xd2352a, P({ g: 0.3, d: 0.4 }));
    b.identity(); b.translate(0, 1.08, 0.265); b.rotZ(Math.PI);
    b.mesh(Prim.cone(0.085, 0.20, 3), 0xd2352a, P({ g: 0.3, d: 0.4 }));
  }, material);
  group.add(body);

  const legs = [], arms = [];
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1;
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.21, HIP, 0);
    pivot.add(partMesh((b) => {
      b.identity(); b.translate(0, -0.20, 0);
      b.cyl(0.052, 0.050, 0.42, 8, YEL, P({ p: 17, s: 6, g: 0.16, d: 0.6 }));
      for (let k = 0; k < 3; k++) {
        b.identity(); b.translate(0, -0.44 - k * 0.055, 0);
        b.cyl(0.062, 0.062, 0.056, 9, k === 1 ? 0x2f6f9e : 0xd2352a, P({ g: 0.2, d: 0.4 }));
      }
      b.identity(); b.translate(0, -0.385, 0);
      b.cyl(0.062, 0.062, 0.05, 9, 0xfdf6e6, P({ g: 0.2, d: 0.4 }));
      b.identity(); b.translate(0, -0.62, 0.045);
      b.mesh(warp(Prim.box(0.155, 0.10, 0.28, 2, 2, 4), (v) => { if (v.z > 0.10) v.y += 0.02; }),
        0x1f1f22, P({ g: 0.55, d: 0.4 }));
    }, material));
    group.add(pivot); legs.push(pivot);

    // arms hang clear of the 0.96-wide body, or they vanish into its silhouette
    const arm = new THREE.Group();
    arm.position.set(s * 0.49, SHO, 0);
    arm.add(partMesh((b) => {
      b.identity(); b.translate(s * 0.01, -0.01, 0);
      b.sph(0.095, YEL, P({ p: 17, s: 8, g: 0.16, d: 0.6 }), 10, 8);
      b.identity(); b.translate(s * 0.055, -0.27, 0); b.rotZ(s * 0.14);
      b.cyl(0.044, 0.050, 0.52, 8, YEL, P({ p: 17, s: 7, g: 0.16, d: 0.6 }));
      b.identity(); b.translate(s * 0.10, -0.57, 0);
      b.sph(0.078, YEL, P({ p: 17, s: 8, g: 0.16, d: 0.6 }), 9, 7);
      for (let f = 0; f < 4; f++) {
        b.identity();
        b.translate(s * (0.10 + (f - 1.5) * 0.019), -0.655, 0.014 * (f - 1.5));
        b.cyl(0.017, 0.015, 0.09, 5, YEL, P({ p: 17, s: 9, g: 0.16, d: 0.6 }));
      }
    }, material));
    group.add(arm); arms.push(arm);
  }

  return {
    name: 'SpongeBob', group, legs, arms, body,
    animate(phase) {
      const sw = Math.sin(phase);
      legs[0].rotation.x = sw * 0.62;
      legs[1].rotation.x = -sw * 0.62;
      arms[0].rotation.x = -sw * 0.55;
      arms[1].rotation.x = sw * 0.55;
      body.position.y = Math.abs(sw) * 0.05;
      body.rotation.z = sw * 0.035;
    },
  };
}

/* ================================ Patrick ================================= */

export function makePatrick(material) {
  const group = new THREE.Group();
  const PINK = 0xf2a0b4, PINK_D = 0xd9808f;
  const R = 1.06, r = 0.46, CY = 0.96;        // star radius, inner radius, centre
  const HIP = CY - r * 0.31;                  // flat underside of the body

  // Five-pointed star, top point up.  Outer vertices at 90° + k·72°, inner
  // vertices between them.  The body keeps the head and both arm points; the
  // two lower points are separate meshes so they can take the walk cycle.
  const V = (deg, rad) => [Math.cos(deg * Math.PI / 180) * rad, Math.sin(deg * Math.PI / 180) * rad];
  const bodyOutline = [
    V(198, r), V(162, R), V(126, r), V(90, R), V(54, r), V(18, R), V(342, r),
  ];

  const body = partMesh((b) => {
    const star = warp(slab(bodyOutline, 0.50), (v) => {
      const d = Math.hypot(v.x, v.y);
      v.z *= 0.5 + 0.8 * Math.max(0, 1 - d * 0.9);      // fat in the middle
    });
    b.identity(); b.translate(0, CY, 0);
    b.mesh(star, PINK, { p: 7, s: 3.0, g: 0.18, d: 0.85, t: 0 });

    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, rr = 0.26 + (i % 3) * 0.22;
      b.identity();
      b.translate(Math.cos(a) * rr, CY + Math.sin(a) * rr, 0.23);
      b.sph(0.035 + (i % 2) * 0.015, PINK_D, P({ p: 7, s: 6, g: 0.15, d: 0.7 }), 6, 5);
    }

    // face sits on the head point, well above the star's centre
    for (const s of [-1, 1]) {
      b.identity(); b.translate(s * 0.20, CY + 0.50, 0.20); b.scale(1, 1.15, 1);
      b.sph(0.145, 0xfdfdf8, P({ g: 0.7, d: 0.15 }), 12, 9);
      b.identity(); b.translate(s * 0.20, CY + 0.48, 0.325);
      b.sph(0.052, 0x141414, P({ g: 0.9, d: 0.1 }), 8, 6);
      b.identity(); b.translate(s * 0.21, CY + 0.665, 0.235); b.rotZ(-s * 0.28);
      b.box(0.20, 0.055, 0.09, PINK_D, P({ p: 7, s: 8, g: 0.15, d: 0.7 }));
    }
    b.identity(); b.translate(0, CY + 0.30, 0.215); b.scale(1, 0.45, 1);
    b.mesh(Prim.torus(0.30, 0.032, 5, 20, Math.PI), 0x8a3a4a, P({ g: 0.3, d: 0.3 }));
    b.identity(); b.translate(0, CY - 0.06, 0.235);
    b.sph(0.032, PINK_D, P({ p: 7, s: 8, g: 0.15, d: 0.6 }), 7, 5);

    // ---- flowered shorts ----
    // Sized to the star's own width at this height: between the arm points and
    // the leg points the body narrows to about ±0.36, so a 1.0-wide box hangs
    // out either side of him.
    // The depth mattered and was wrong.  The star slab is 0.50 thick and then
    // warped by 0.5 + 0.8*(1 - 0.9d), so at the body's centre — which is exactly
    // where the shorts sit — its half-thickness is 0.25*1.3 = 0.325.  The shorts
    // were 0.50 deep, half-thickness 0.25, so Patrick's body pushed straight
    // through them front and back and the flowers, pinned at ±0.25, were buried
    // inside him.  0.72 deep clears the body by 3.5 cm at the worst point.
    const SW = 0.74, SH = 0.34, SD = 0.72, SY = HIP + 0.15, SZ = SD / 2;
    b.identity(); b.translate(0, SY + 0.03, 0);
    b.box(SW, SH - 0.06, SD, 0x3f9e46, P({ g: 0.15, d: 0.5 }));
    // hem flares a little wider than the waist, the way trunks hang
    b.identity(); b.translate(0, SY - SH / 2 + 0.06, 0);
    b.box(SW + 0.10, 0.13, SD + 0.03, 0x3f9e46, P({ g: 0.15, d: 0.5 }));
    b.identity(); b.translate(0, SY - SH / 2 + 0.01, 0);
    b.box(SW + 0.13, 0.06, SD + 0.05, 0x2f7a36, P({ g: 0.2, d: 0.5 }));
    // waistband
    b.identity(); b.translate(0, SY + SH / 2 + 0.03, 0);
    b.box(SW + 0.03, 0.09, SD + 0.03, 0x2f7a36, P({ g: 0.2, d: 0.5 }));
    // leg cuffs, so the hem is not one unbroken slab
    for (const sx of [-1, 1]) {
      b.identity(); b.translate(sx * SW * 0.28, SY - SH / 2 - 0.04, 0);
      b.box(SW * 0.40, 0.10, SD + 0.06, 0x2f7a36, P({ g: 0.2, d: 0.5 }));
    }
    for (let i = 0; i < 4; i++) {
      const px = (i / 3 - 0.5) * (SW - 0.22);
      const py = SY + ((i % 2) - 0.5) * 0.13;
      for (const z of [SZ, -SZ]) {
        b.identity(); b.translate(px, py, z);
        b.scale(1, 1, 0.5); b.sph(0.058, 0x8e5bbd, P({ g: 0.2, d: 0.4 }), 7, 5);
        b.identity(); b.translate(px, py, z * 1.075);
        b.scale(1, 1, 0.5); b.sph(0.024, 0xffe066, P({ g: 0.4, d: 0.3 }), 5, 4);
      }
    }
  }, material);
  group.add(body);

  const legs = [], arms = [];
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1;
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.30, HIP + 0.06, 0);
    // the cone is built pointing DOWN in its own geometry — no mesh flipping
    pivot.add(partMesh((b) => {
      b.identity(); b.translate(0, -0.42, 0); b.rotX(Math.PI); b.rotZ(s * 0.10);
      b.scale(1, 1, 0.62);
      b.mesh(Prim.cone(0.26, 0.86, 5), PINK, P({ p: 7, s: 4, g: 0.18, d: 0.8 }));
      b.identity(); b.translate(s * 0.03, -0.82, 0.03); b.scale(1.2, 0.55, 1.45);
      b.sph(0.15, PINK_D, P({ p: 7, s: 6, g: 0.18, d: 0.8 }), 9, 7);
    }, material));
    group.add(pivot); legs.push(pivot);

    // the star's own side points are the arms, so the pivots only carry a hand
    const arm = new THREE.Group();
    const ap = V(s > 0 ? 18 : 162, R * 0.92);
    arm.position.set(ap[0], CY + ap[1], 0);
    arm.add(partMesh((b) => {
      b.identity(); b.translate(s * 0.10, -0.02, 0); b.scale(1.1, 0.9, 0.62);
      b.sph(0.16, PINK, P({ p: 7, s: 6, g: 0.18, d: 0.8 }), 9, 7);
    }, material));
    group.add(arm); arms.push(arm);
  }

  return {
    name: 'Patrick', group, legs, arms, body,
    animate(phase) {
      const sw = Math.sin(phase);
      legs[0].rotation.x = sw * 0.46;
      legs[1].rotation.x = -sw * 0.46;
      arms[0].rotation.x = -sw * 0.30;
      arms[1].rotation.x = sw * 0.30;
      body.position.y = Math.abs(sw) * 0.06;
      body.rotation.z = sw * 0.06;
    },
  };
}

/* =============================== Squidward ================================ */

export function makeSquidward(material) {
  const group = new THREE.Group();
  const TEAL = 0x93cfc4, TEAL_D = 0x74b2a6, SHIRT = 0xa8804f;
  const HIP = 1.18, SHO = 2.04;   // hip pivot sits inside the shirt hem (y 1.14)

  /** one smooth tapering tentacle, built as a single tapered tube + tip */
  const tentacle = (b, len, rTop, rTip, col, lean = 0) => {
    b.identity(); b.translate(0, -len / 2, 0); b.rotZ(lean);
    b.cyl(rTip, rTop, len, 10, col, P({ g: 0.25, d: 0.5 }));
    b.identity(); b.translate(Math.sin(lean) * len * 0.5, -len + Math.cos(lean) * 0.0, 0.04);
    b.scale(1.15, 0.6, 1.5);
    b.sph(rTip * 1.5, TEAL_D, P({ g: 0.3, d: 0.5 }), 9, 7);
  };

  const body = partMesh((b) => {
    b.identity(); b.translate(0, 2.34, 0); b.scale(1, 1.28, 0.95);
    b.mesh(lathe([[0.02, -0.46], [0.26, -0.40], [0.36, -0.16], [0.38, 0.14],
    [0.30, 0.38], [0.16, 0.48], [0.02, 0.50]], 18), TEAL, P({ g: 0.25, d: 0.5 }));

    // the nose: a single smooth taper rather than a stack of discs
    b.identity(); b.translate(0, 2.28, 0.30); b.rotX(1.05);
    b.mesh(lathe([[0.115, 0], [0.105, 0.20], [0.085, 0.40], [0.055, 0.56], [0.02, 0.62]], 12),
      TEAL, P({ g: 0.25, d: 0.5 }));
    b.identity(); b.translate(0, 2.00, 0.70);
    b.sph(0.05, TEAL_D, P({ g: 0.3, d: 0.4 }), 7, 5);

    for (const s of [-1, 1]) {
      b.identity(); b.translate(s * 0.20, 2.52, 0.19); b.scale(1, 0.92, 1);
      b.sph(0.155, 0xf2ecd8, P({ g: 0.7, d: 0.15 }), 12, 9);
      b.identity(); b.translate(s * 0.205, 2.49, 0.30);
      b.sph(0.055, 0x9a4a2a, P({ g: 0.7, d: 0.2 }), 8, 6);
      b.identity(); b.translate(s * 0.205, 2.49, 0.335);
      b.sph(0.028, 0x141414, P({ g: 0.9, d: 0.1 }), 6, 5);
      b.identity(); b.translate(s * 0.20, 2.565, 0.19); b.rotX(-0.25); b.scale(1, 0.62, 1);
      b.sph(0.163, TEAL, P({ g: 0.25, d: 0.5 }), 12, 8);
    }
    b.identity(); b.translate(0, 2.08, 0.19); b.scale(1, 0.4, 1);
    b.mesh(Prim.torus(0.13, 0.024, 5, 14, Math.PI), 0x5a7a72, P({ g: 0.3, d: 0.3 }));

    b.identity(); b.translate(0, 1.58, 0);
    b.mesh(lathe([[0.30, -0.44], [0.40, -0.26], [0.42, 0.10], [0.36, 0.32], [0.26, 0.40]], 16),
      SHIRT, P({ p: 8, s: 2.2, g: 0.15, d: 0.6 }));
    b.identity(); b.translate(0, 1.22, 0);
    b.cyl(0.315, 0.30, 0.12, 16, TEAL, P({ g: 0.25, d: 0.5 }));
    // shoulders, so the arms have something to grow out of
    for (const s of [-1, 1]) {
      b.identity(); b.translate(s * 0.36, 1.90, 0); b.rotZ(s * 0.5);
      b.cyl(0.14, 0.125, 0.30, 10, SHIRT, P({ p: 8, s: 3, g: 0.15, d: 0.6 }));
      b.identity(); b.translate(s * 0.42, 1.80, 0);
      b.sph(0.125, TEAL, P({ g: 0.25, d: 0.5 }), 9, 7);
    }
  }, material);
  group.add(body);

  const legs = [], arms = [];
  const legX = [-0.34, -0.12, 0.12, 0.34];
  const legZ = [0.10, -0.10, -0.10, 0.10];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(legX[i], HIP, legZ[i]);
    pivot.add(partMesh((b) => {
      tentacle(b, 1.20, 0.105, 0.044, TEAL, Math.sign(legX[i]) * 0.05);
    }, material));
    group.add(pivot); legs.push(pivot);
  }
  // Arms.  They used to be the same straight tapered tube as the legs, only
  // thinner (r 0.075 against the legs' 0.105) and hung from x = ±0.44 while the
  // shoulder ball sits at ±0.42 — so from any distance they read as two more
  // wires in a bundle of six.  They are now jointed: an upper limb, an elbow, a
  // forearm angled forward, and a flattened paddle hand, hung off the shoulder
  // ball itself.
  const ARM1 = 0.44, ARM2 = 0.40, ELBOW = 0.34;
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1;
    const arm = new THREE.Group();
    arm.position.set(s * 0.42, 1.80, 0);      // exactly the shoulder ball
    arm.add(partMesh((b) => {
      b.identity(); b.translate(0, -ARM1 / 2, 0); b.rotZ(s * 0.10);
      b.cyl(0.084, 0.110, ARM1, 10, TEAL, P({ g: 0.25, d: 0.5 }));
      const ex = Math.sin(s * 0.10) * ARM1, ey = -Math.cos(s * 0.10) * ARM1;
      b.identity(); b.translate(ex, ey, 0);
      b.sph(0.084, TEAL, P({ g: 0.25, d: 0.5 }), 9, 7);
      b.identity(); b.translate(ex, ey, 0); b.rotX(ELBOW); b.rotZ(s * 0.06);
      b.translate(0, -ARM2 / 2, 0);
      b.cyl(0.056, 0.082, ARM2, 10, TEAL, P({ g: 0.25, d: 0.5 }));
      b.identity(); b.translate(ex, ey, 0); b.rotX(ELBOW); b.rotZ(s * 0.06);
      b.translate(0, -ARM2 - 0.04, 0); b.scale(1.25, 0.60, 1.6);
      b.sph(0.078, TEAL_D, P({ g: 0.3, d: 0.5 }), 9, 7);
    }, material));
    group.add(arm); arms.push(arm);
  }

  return {
    name: 'Squidward', group, legs, arms, body,
    animate(phase) {
      for (let i = 0; i < 4; i++) {
        legs[i].rotation.x = Math.sin(phase + i * (Math.PI / 2)) * 0.42;
        legs[i].rotation.z = Math.sin(phase * 0.5 + i) * 0.06;
      }
      arms[0].rotation.x = -Math.sin(phase) * 0.34;
      arms[1].rotation.x = Math.sin(phase) * 0.34;
      // hold them a little off the body so the silhouette separates
      arms[0].rotation.z = -0.13;
      arms[1].rotation.z = 0.13;
      body.position.y = Math.abs(Math.sin(phase)) * 0.055;
      body.rotation.z = Math.sin(phase) * 0.03;
    },
  };
}

/** all three, ready to be dropped onto the pavement network */
export function makeResidents(material) {
  return [makeSpongeBob(material), makePatrick(material), makeSquidward(material)];
}

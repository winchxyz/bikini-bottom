// ---------------------------------------------------------------------------
//  Procedural buildings.  Bikini Bottom architecture is basically "nautical
//  junk, scaled up and lived in", so the archetypes here are anchors, coral
//  tubes, tiki heads, upturned hulls, barrels, bottles and conch shells.
//
//  Local space convention for every archetype: +Z faces the street, the origin
//  sits on the pavement.
//
//  Rings go through `Builder.ringFace` (upright, facing +Z) or `Builder.ringFlat`
//  (lying in XZ), never `Prim.torus` directly, which states nothing about which
//  way the ring is turned.  The rule now holds here without exception: even the
//  hull's elliptical rubbing strakes, which need a scale on the matrix first,
//  come out of ringFlat vertex-for-vertex identical (see hullHouse).
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { Prim, lathe, slab, tweak } from '../core/builder.js';
import { TAU, lerp, clamp } from '../core/rng.js';

export const PALETTE = {
  wall: [0xf5b79c, 0x7fd3c4, 0xf8d97f, 0xc79ce6, 0xf78f77, 0x93cff5, 0xf0e6c8,
    0xd9a06e, 0x76c9a4, 0xf5a0c4, 0xb3dc82, 0xf3c87a, 0x8fb4ee, 0xe89a5c,
    0xa8e0d0, 0xf0c0d8],
  roof: [0x4f7386, 0x8f5340, 0x2f5c6e, 0x7a4670, 0x4a6b34, 0x8f6c30, 0x33475e,
    0x9a5a3a, 0x3f6f5a],
  trim: [0xfdf6e6, 0x334552, 0x6d3f33, 0xf7e3a1, 0x2e5a63, 0xffffff],
  accent: [0xff6b6b, 0xffc94d, 0x5fd0ff, 0x7ef2a5, 0xff9ad5, 0xffe066, 0xff8a4c],
};
const GLASS = 0xa9e7f5;

/* ---- shared roof + dressing helpers --------------------------------- */

/** a proper gable roof with overhanging eaves, a ridge and a fascia board */
function gableRoof(b, w, d, h, color, trim, ridgeAlong = 'x') {
  // Eaves overhang.  0.64, not 0.7: boxHouse's w and d can be the plot's own
  // width and depth, so this is the whole clearance the roof has, and makePlots
  // leaves gaps as small as 1.5 m — half of which, 0.75 m, is all a building
  // may reach past its own plot line before two neighbours at their widest
  // touch.  At 0.7 the roof was the only part of the house outside it, twice
  // over: measured 6.80 m against a 6.75 m allowance on a 12x12 plot for the
  // ridge cap (ov + 0.1), and 6.77 m for the pitched panel itself, whose 0.28
  // thickness adds another 0.14*sin(slope) = 0.072 m at the steepest pitch.
  // At 0.64 those measure 6.74 and 6.71.
  const ov = 0.64;
  const W = (ridgeAlong === 'x' ? w : d) + ov * 2;
  const D = (ridgeAlong === 'x' ? d : w) + ov * 2;
  const slope = Math.atan2(h, D / 2);
  const face = Math.hypot(h, D / 2);
  // rotX(s*slope), NOT -s.  With the sign the other way round the panel's far
  // edge lands at (y=h, z=D/2) and its near edge at (0, 0) — eaves in the air
  // and the ridge line in the middle at ground height, i.e. a butterfly roof
  // with the ridge cap floating unattached above the valley.  Measured on
  // boxHouse: outer edge h, centre 0; correct is outer 0, centre h.
  for (const s of [-1, 1]) {
    b.push();
    if (ridgeAlong !== 'x') b.rotY(Math.PI / 2);
    b.translate(0, h / 2, s * D / 4);
    b.rotX(s * slope);
    b.box(W, 0.28, face, color, { p: 9, s: 1.1, g: 0.2, d: 1 });
    b.pop();
  }
  // ridge cap
  b.push();
  if (ridgeAlong !== 'x') b.rotY(Math.PI / 2);
  b.translate(0, h + 0.1, 0);
  b.box(W + 0.2, 0.32, 0.5, trim, { p: 0, s: 1, g: 0.25, d: 0.5 });
  b.pop();
  // gable ends: flat triangles closing the two open ends of the roof
  const tri = slab([[-D / 2, 0], [D / 2, 0], [0, h]], 0.26);
  for (const s of [-1, 1]) {
    b.push();
    if (ridgeAlong !== 'x') b.rotY(Math.PI / 2);
    b.translate(s * (W / 2 - ov), 0, 0);   // the wall line, so the eaves overhang it
    b.rotY(Math.PI / 2);
    b.mesh(tri, color, { p: 9, s: 1.3, g: 0.2, d: 1 });
    b.pop();
  }
}

/**
 * Water tanks, vents, aerials and washing lines on a flat roof.
 *
 * `roof` is the deck itself, declared by the archetype that owns it:
 *   kind/r or kind/w,d   the deck's own footprint, centred on the plot
 *   top                  the y its surface is really at
 *   decks                raised platforms on it a prop may stand on instead
 *   keepOut              circles already taken (a flue, a coral knob)
 *
 * Three things were measured wrong here, all of them the same mistake — a prop
 * placed by a number rather than by the surface it stands on.
 *
 *  1. The footprint was a RECTANGLE taken from the plot, and two of the three
 *     archetypes that take clutter are round.  Sampling x and z independently
 *     over +-0.32 of an 18x16 rectangle puts a corner sample 1.41 times further
 *     out than an edge one, so a tank could stand 2.4 m outside the rim of a
 *     5.9 m drum with nothing under it.  A disc roof is sampled as a disc, and
 *     the sampled radius is now the deck's own minus PROP_R, so the prop's
 *     whole footprint is on it (measured over 780 instances per archetype:
 *     0 of 209,310 / 207,354 clutter vertices with nothing beneath them).
 *  2. `top` was h + 0.9 for every archetype whatever its roof was really at, so
 *     every prop hovered: measured per prop over 517 / 510 / 509 of them,
 *     shopFront floated 0.20…0.42 m (517 of 517 over 10 cm), towerCan
 *     0.10…0.32 (428 of 510) and coralTube 0.65…1.12 (475 of 509).  The
 *     archetype states its own deck height instead, and every prop's lowest
 *     point is now at 0 in this frame.
 *  3. Nothing knew what was already up there.  462 of 517 shopFront props stood
 *     inside the set-back roof structure — 33,371 of 71,536 clutter vertices
 *     (47 %) strictly inside that box — and 469 of 509 coralTube props inside a
 *     crown knob.  A prop now stands wholly on one surface or is re-rolled, and
 *     is skipped if ten tries find nowhere: on a coral tube that is nearly
 *     always, because the crown covers the drum (measured: no 1.15 m-clear spot
 *     anywhere on 85 of 105 tops), which is the honest answer — the crown IS
 *     that archetype's roof feature.
 */
const PROP_R = 1.5;                  // half-width of the widest prop (the pipe run)
function propSeat(roof, x, z) {
  for (const k of roof.keepOut || [])
    if (Math.hypot(x - k.x, z - k.z) < k.r + PROP_R) return null;
  for (const s of roof.decks || []) {
    const dx = Math.abs(x - s.x), dz = Math.abs(z - s.z);
    if (dx < s.w * 0.5 - PROP_R && dz < s.d * 0.5 - PROP_R) return s.top;   // wholly on it
    if (dx < s.w * 0.5 + PROP_R && dz < s.d * 0.5 + PROP_R) return null;    // half on, half off
  }
  return roof.top;
}
function roofClutter(b, roof, rng) {
  const n = rng.int(1, 3);
  for (let i = 0; i < n; i++) {
    let x = 0, z = 0, top = null;
    for (let k = 0; k < 10 && top === null; k++) {
      if (roof.kind === 'disc') {
        const a = rng.range(0, TAU);                       // sqrt for uniform area
        const rr = Math.sqrt(rng.next()) * Math.max(0, roof.r - PROP_R);
        x = Math.sin(a) * rr; z = Math.cos(a) * rr;
      } else {
        x = rng.range(-1, 1) * Math.max(0, roof.w * 0.5 - PROP_R);
        z = rng.range(-1, 1) * Math.max(0, roof.d * 0.5 - PROP_R);
      }
      top = propSeat(roof, x, z);
    }
    if (top === null) continue;      // no room left up there for this one
    const kind = rng.pickW([['tank', 2], ['vent', 2], ['aerial', 1.4], ['crate', 1.2], ['pipes', 1.4]]);
    b.push(); b.translate(x, top, z); b.rotY(rng.range(0, TAU));
    if (kind === 'tank') {
      b.translate(0, 1.35, 0);       // 1.35, so the legs below reach the deck
      b.cyl(0.85, 0.85, 1.9, 12, 0x8d959a, { p: 5, s: 1.6, g: 0.45, d: 0.9 });
      b.translate(0, 1.15, 0);
      b.mesh(Prim.cone(1.0, 0.6, 12), 0x6f7a80, { p: 5, s: 2, g: 0.5, d: 0.9 });
      for (let k = 0; k < 3; k++) {
        b.push(); b.rotY(k * 2.1); b.translate(0.7, -1.9, 0);
        b.cyl(0.07, 0.07, 1.2, 5, 0x5f6a70, { p: 5, s: 2, g: 0.5, d: 0.9 }); b.pop();
      }
    } else if (kind === 'vent') {
      b.translate(0, 0.5, 0);
      b.box(1.1, 1.0, 1.1, 0xb9c3c9, { p: 16, s: 1.4, g: 0.35, d: 0.9 });
      b.translate(0, 0.7, 0);
      b.cyl(0.55, 0.6, 0.35, 10, 0x6f7a80, { p: 5, s: 2, g: 0.5, d: 0.9 });
    } else if (kind === 'aerial') {
      b.translate(0, 1.6, 0);
      b.cyl(0.06, 0.08, 3.2, 6, 0x3f4a52, { p: 5, s: 2, g: 0.6, d: 0.8 });
      for (let k = 0; k < 3; k++) {
        b.push(); b.translate(0, 0.7 - k * 0.5, 0); b.rotZ(Math.PI / 2);
        b.cyl(0.035, 0.035, 1.8 - k * 0.35, 5, 0x3f4a52, { p: 5, s: 2, g: 0.6, d: 0.8 }); b.pop();
      }
    } else if (kind === 'crate') {
      b.translate(0, 0.45, 0);
      b.box(1.2, 0.9, 1.0, 0xa37b4a, { p: 2, s: 2.4, g: 0.1, d: 1 });
    } else {
      for (let k = 0; k < 3; k++) {                        // 0.13 = the pipe's own radius
        b.push(); b.translate(k * 0.35 - 0.35, 0.13 + k * 0.1, 0); b.rotZ(Math.PI / 2);
        b.cyl(0.13, 0.13, 2.2, 7, 0x7a8288, { p: 5, s: 2, g: 0.5, d: 0.9 }); b.pop();
      }
    }
    b.pop();
  }
}

/** shutters either side of a window opening */
function shutters(b, w, h, color) {
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * (w * 0.5 + 0.28), 0, 0.06);
    b.box(0.42, h * 1.05, 0.14, color, { p: 2, s: 4, g: 0.15, d: 0.8 });
    b.pop();
  }
}

/** a window box spilling flowers */
function flowerBox(b, w, colors) {
  b.push(); b.translate(0, -0.55, 0.22);
  b.box(w * 0.95, 0.34, 0.42, 0x6b8f3f, { p: 2, s: 3, g: 0.1, d: 0.9 });
  const n = Math.max(3, Math.round(w * 2));
  for (let i = 0; i < n; i++) {
    b.push(); b.translate((i / (n - 1) - 0.5) * w * 0.8, 0.28, 0.05);
    b.sph(0.15, colors[i % colors.length], { p: 0, s: 1, g: 0.3, d: 0.4 }, 6, 5);
    b.pop();
  }
  b.pop();
}

/* ------------------------------ tiny fittings ----------------------------- */

/**
 * A flat n-gon in the XY plane facing +Z: the cheapest thing that closes a hole.
 * A closed cylinder spends 4n + 2 vertices to cap the same opening and hides
 * three quarters of them inside whatever it is plugging; this costs n + 1.
 * The rim is (sin, cos), i.e. the same phase LatheGeometry uses, so a disc and a
 * lathe of the same radius and segment count share their rim exactly instead of
 * crossing it half a segment out and leaving slivers.
 */
const _discs = new Map();
function disc(r, seg = 16) {
  const key = `${r},${seg}`;
  let g = _discs.get(key);
  if (g) return g;
  const pos = new Float32Array((seg + 1) * 3), nrm = new Float32Array((seg + 1) * 3);
  const uv = new Float32Array((seg + 1) * 2), idx = [];
  nrm[2] = 1; uv[0] = 0.5; uv[1] = 0.5;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU, s = Math.sin(a), c = Math.cos(a);
    pos[(i + 1) * 3] = s * r; pos[(i + 1) * 3 + 1] = c * r;
    nrm[(i + 1) * 3 + 2] = 1;
    uv[(i + 1) * 2] = 0.5 + s * 0.5; uv[(i + 1) * 2 + 1] = 0.5 + c * 0.5;
    idx.push(0, ((i + 1) % seg) + 1, i + 1);       // CCW seen from +Z, i.e. front
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  _discs.set(key, g);
  return g;
}

function porthole(b, r, frame = 0xd9dee2, glass = GLASS, depth = 0.35) {
  b.ringFace(r, r * 0.22, frame, { p: 5, s: 2, g: 0.75, d: 0.6 }, 8, 18);
  b.push(); b.translate(0, 0, -depth * 0.4);
  b.rotX(Math.PI / 2);
  b.cyl(r * 0.98, r * 0.98, 0.12, 18, glass, { p: 15, s: 1, g: 0.9, d: 0.2 });
  b.pop();
}

function windowSquare(b, w, h, frame = 0xfdf6e6, glass = GLASS) {
  b.box(w, h, 0.3, glass, { p: 15, s: 1, g: 0.85, d: 0.25 });
  const t = Math.min(w, h) * 0.14;
  for (const [dx, dy, sw, sh] of [[0, h / 2, w + t, t], [0, -h / 2, w + t, t],
  [-w / 2, 0, t, h + t], [w / 2, 0, t, h + t]]) {
    b.push(); b.translate(dx, dy, 0.10); b.box(sw, sh, 0.34, frame, { p: 2, s: 3, g: 0.2, d: 0.7 }); b.pop();
  }
  b.push(); b.translate(0, 0, 0.12); b.box(t * 0.7, h, 0.30, frame, { p: 2, s: 3, g: 0.2, d: 0.5 }); b.pop();
  b.push(); b.translate(0, 0, 0.12); b.box(w, t * 0.7, 0.30, frame, { p: 2, s: 3, g: 0.2, d: 0.5 }); b.pop();
}

function doorArch(b, w, h, color = 0x8a4b2f, knob = 0xffd447) {
  // slab
  b.push(); b.translate(0, (h - w / 2) / 2, 0);
  b.box(w, h - w / 2, 0.42, color, { p: 2, s: 2.4, g: 0.15, d: 0.9 });
  b.pop();
  // arched head
  b.push(); b.translate(0, h - w / 2, 0); b.rotX(Math.PI / 2);
  b.cyl(w / 2, w / 2, 0.42, 16, color, { p: 2, s: 2.4, g: 0.15, d: 0.9 });
  b.pop();
  // frame
  b.push(); b.translate(0, (h - w / 2) / 2, -0.06);
  b.box(w + 0.5, h - w / 2, 0.3, 0xfdf6e6, { p: 0, s: 1, g: 0.2, d: 0.4 });
  b.pop();
  b.push(); b.translate(w * 0.30, h * 0.48, 0.26); b.sph(0.14, knob, { p: 5, s: 2, g: 0.9, d: 0.4 }, 8, 6); b.pop();
  // step
  b.push(); b.translate(0, 0.10, 0.45); b.box(w + 1.2, 0.24, 1.1, 0xe6dcc4, { p: 4, s: 1.2, g: 0.05, d: 0.8 }); b.pop();
}

// Awning: a striped canopy sloping *down* away from the wall, with a valance
// hanging off its front edge whose bottom edge is scalloped.
//
// Two measured bugs lived here.  The panel used `rotX(-0.42)`, which tilts the
// front edge *up* — the canopy sloped backwards into the building.  And the
// "scallops" were `cyl(segWidth/2, …)` after `rotX(90°)`: full discs one whole
// segment across (1.35 m radius on a 19 m shopfront) standing on edge facing
// the street, so the shop read as a row of giant octagonal plates.  The
// scallops are now small discs sized from the segment, and they sit at the
// bottom of the valance so only their lower halves show.
function awning(b, w, depth, color, rng) {
  const seg = Math.max(5, Math.round(w / 2.6));
  const segW = w / seg;
  const tilt = 0.42;                                  // slope, front edge lower
  const hemY = -Math.sin(tilt) * depth * 0.58;        // front edge of the panel
  const hemZ = depth * 0.5 + Math.cos(tilt) * depth * 0.58;
  const vh = 0.46;                                    // valance drop
  const r = 0.22;                                     // scallop radius
  const ns = Math.max(2, Math.round(segW / (r * 2)));
  for (let i = 0; i < seg; i++) {
    const cx = (i + 0.5 - seg / 2) * segW;
    const c = i % 2 ? color : 0xfdf6e6;
    b.push();
    b.translate(cx, 0, depth / 2);
    b.rotX(tilt);
    b.box(segW * 0.995, 0.16, depth * 1.16, c, { p: 0, s: 1, g: 0.25, d: 0.5 });
    b.pop();
    // valance, hanging from the hem and kicked slightly forward
    b.push();
    b.translate(cx, hemY, hemZ);
    b.rotX(-0.26);
    b.push(); b.translate(0, -vh / 2, 0);
    b.box(segW * 0.995, vh, 0.11, c, { p: 0, s: 1, g: 0.25, d: 0.5 });
    b.pop();
    for (let k = 0; k < ns; k++) {                    // scalloped bottom edge
      b.push();
      b.translate((k + 0.5 - ns / 2) * (segW / ns), -vh, 0);
      b.rotX(Math.PI / 2);                            // cylinder axis +Y -> +Z
      b.cyl(r, r, 0.11, 12, c, { p: 0, s: 1, g: 0.25, d: 0.5 });
      b.pop();
    }
    b.pop();
  }
  // front bar the canopy hangs off, and a bracket at each end
  b.push(); b.translate(0, hemY + 0.12, hemZ); b.rotZ(Math.PI / 2);
  b.cyl(0.07, 0.07, w, 6, 0x6f7a80, { p: 5, s: 2, g: 0.5, d: 0.9 }); b.pop();
  for (const sx of [-1, 1]) {
    b.push(); b.translate(sx * w * 0.48, hemY / 2 + 0.06, hemZ / 2);
    b.rotX(-Math.atan2(hemZ, -hemY));
    b.cyl(0.06, 0.06, Math.hypot(hemZ, hemY), 6, 0x6f7a80, { p: 5, s: 2, g: 0.5, d: 0.9 });
    b.pop();
  }
  void rng;
}

function chimneyPipe(b, r, h, color = 0x6f7a80) {
  b.cyl(r, r * 1.1, h, 12, color, { p: 5, s: 1.6, g: 0.5, d: 0.9 });
  b.push(); b.translate(0, h / 2 + 0.1, 0);
  b.ringFlat(r * 1.15, r * 0.22, tweak(color, 0, 0, -0.1), { p: 5, s: 2, g: 0.6, d: 0.8 }, 7, 14);
  b.pop();
}

/* ------------------------------- archetypes ------------------------------- */

function anchorHouse(b, p, rng) {
  const w = Math.min(p.w, 19), h = rng.range(11, 17);
  const col = rng.pick(PALETTE.wall);
  const trim = tweak(col, 0, -0.1, -0.34);
  const shankR = w * 0.135;
  // Everything that reaches sideways — the arms, the stock and the flukes — is
  // a fixed multiple of `span`, so the anchor's whole x-silhouette scales with
  // one number and does not depend on h at all: measured over a 0.1 m sweep of
  // p.w, its widest point (the outboard spur of a fluke) sits at 0.668280 *
  // span, to six figures, on every plot and at every height.  Dividing by a
  // rounded-UP 0.6684 keeps the worst case just inside the line — measured
  // 0.7488 m, never 0.7500.  makePlots advances along the road by `width + gap`
  // with gap in 1.5..8, so a building may reach at most HALF the smallest gap —
  // 0.75 m — past its own plot line, or two neighbours at their widest touch.
  // span was w, i.e. min(p.w, 19), which measured a worst reach of 12.70 m
  // against a 9.5 m plot line on a 19x12 plot: +3.20 m into the neighbour, on
  // the along-the-road axis where they are only 1.5..8 m apart.  Capping span
  // and not w leaves the shank — and with it the doorway and the portholes —
  // full size; the arms lose at most 19% of their spread (span/w bottoms out at
  // 0.807 at p.w = 19, and is 1.0 once p.w reaches 24), which reads as an anchor
  // with a heavier shank rather than as a smaller house.  Measured after: worst
  // +0.75 m in x over the whole 12..24 x 12..21 range.
  const span = Math.min(w, (p.w * 0.5 + 0.75) / 0.6684);

  // shank
  b.push(); b.translate(0, h * 0.46, 0);
  b.cyl(shankR * 0.86, shankR, h * 0.92, 16, col, { p: 5, s: 0.9, g: 0.35, d: 0.85 });
  b.pop();
  // stock (crossbar near the top)
  b.push(); b.translate(0, h * 0.80, 0); b.rotZ(Math.PI / 2);
  b.cyl(shankR * 0.42, shankR * 0.42, span * 1.02, 12, trim, { p: 5, s: 1.2, g: 0.4, d: 0.85 });
  b.pop();
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * span * 0.5, h * 0.80, 0);
    b.sph(shankR * 0.5, trim, { p: 5, s: 1.4, g: 0.45, d: 0.8 }, 10, 8); b.pop();
  }
  // shackle ring — upright in the anchor's own plane, so ringFace
  b.push(); b.translate(0, h * 0.95, 0);
  b.ringFace(shankR * 1.5, shankR * 0.34, trim, { p: 5, s: 1.2, g: 0.5, d: 0.85 }, 8, 18);
  b.pop();
  // Curved arms + flukes.
  //
  // The arms were seven cylinders posed with `rotZ(-s * a * 0.9)`, which is not
  // the tangent of the curve they follow.  At the crown (a = 0) the true angle
  // is -s*90deg and the code produced 0; at the tip it wanted -0.26*s and got
  // -1.22*s.  The arm therefore burst out of the shank as a fan of loose
  // wedges.  Each segment is now placed between two sampled points on the arc,
  // so its length and angle are the real ones and the arm is continuous.
  const A0 = -0.18, A1 = 1.42, rr = span * 0.47;
  const armX = (a, s) => s * Math.sin(a) * rr;
  const armY = (a) => h * 0.10 + (1 - Math.cos(a)) * rr * 0.86;
  for (const s of [-1, 1]) {
    const seg = 9;
    for (let i = 0; i < seg; i++) {
      const a0 = lerp(A0, A1, i / seg), a1 = lerp(A0, A1, (i + 1) / seg);
      const x0 = armX(a0, s), y0 = armY(a0), x1 = armX(a1, s), y1 = armY(a1);
      const len = Math.hypot(x1 - x0, y1 - y0);
      const t = i / seg;
      b.push();
      b.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
      b.rotZ(Math.atan2(-(x1 - x0), y1 - y0));       // cylinder axis +Y -> the chord
      b.cyl(shankR * (0.92 - t * 0.34), shankR * (0.96 - t * 0.34), len * 1.14, 10, col,
        { p: 5, s: 1, g: 0.35, d: 0.85 });
      b.pop();
    }
    // fluke: a flat blade on the end of the arm, in the anchor's own plane.
    // It used to be `Prim.cone(r, h, 3)` — a triangular *pyramid* — parked at
    // h*0.42, about 1.5 m short of where the arm actually ends.
    const xe = armX(A1, s), ye = armY(A1);
    const ang = Math.atan2(-(armX(A1, s) - armX(A1 - 0.12, s)), armY(A1) - armY(A1 - 0.12));
    const bw = span * 0.115, bl = span * 0.30;
    // The blade outline is NOT symmetric — the spur at 1.5*bw — so re-using it
    // verbatim on both arms put the spur outboard on +x and inboard on -x.
    // Measured on a 19x12 plot: +3.20 m past the plot line on one side against
    // +1.28 on the other, i.e. the two flukes of one anchor differed by 1.92 m.
    // The mirrored copy has its point ORDER reversed as well as its x negated,
    // so the outline is a true mirror and not a re-wound one.  ExtrudeGeometry
    // happens to normalise the winding itself — measured signed volume +30.029
    // with the reverse, without it, and on the original — but only front faces
    // are drawn here, so the sign is not left to a library detail.
    const blade = [[-bw, -bl * 0.12], [bw, -bl * 0.12], [bw * 1.5, bl * 0.5], [0, bl]];
    b.push();
    b.translate(xe, ye, 0);
    b.rotZ(ang);
    b.mesh(slab(s > 0 ? blade : blade.map(q => [-q[0], q[1]]).reverse(), shankR * 0.55),
      trim, { p: 5, s: 1.1, g: 0.4, d: 0.85 });
    b.pop();
  }
  // living quarters cut into the shank.  `doorArch` is anchored at its base, so
  // the old y = h*0.30 hung the front door four metres up a smooth shank.
  const shankAt = (y) => shankR * lerp(1, 0.86, Math.min(1, y / (h * 0.92)));
  b.push(); b.translate(0, 0, shankAt(2.0) * 0.99); doorArch(b, 2.5, 4.0, 0x7a4a2c); b.pop();
  for (let i = 0; i < 2; i++) {
    const px = (i - 0.5) * shankR * 1.05;
    const zz = Math.sqrt(Math.max(0.04, shankAt(h * 0.60) ** 2 - px * px));
    b.push(); b.translate(px, h * 0.60, zz * 0.99);
    b.rotY(Math.atan2(px, zz));      // face along the surface normal, or the ring
    porthole(b, 0.72); b.pop();      // cuts into the shank and reads as a crescent
  }
  b.push(); b.translate(0, h * 0.72, shankAt(h * 0.72) * 0.99); porthole(b, 0.6); b.pop();
  return h;
}

function coralTube(b, p, rng) {
  const floors = rng.int(2, 4);
  let y = 0, r = Math.min(p.w, p.d) * rng.range(0.30, 0.40);
  let r0 = 0, rt0 = 0, fh0 = 0;                 // ground floor, for the doorway
  const col = rng.pick(PALETTE.wall);
  const trim = rng.pick(PALETTE.trim);
  for (let f = 0; f < floors; f++) {
    const fh = rng.range(4.0, 5.6);
    const rt = r * rng.range(0.80, 0.93);
    if (f === 0) { r0 = r; rt0 = rt; fh0 = fh; }
    b.push(); b.translate(0, y + fh / 2, 0);
    b.cyl(rt, r, fh, 20, f === 0 ? col : tweak(col, 0.02 * f, 0, 0.04 * f), { p: 7, s: 0.8, g: 0.1, d: 0.9 });
    b.pop();
    // rim between floors
    b.push(); b.translate(0, y + fh, 0);
    b.ringFlat(rt * 1.02, r * 0.09, trim, { p: 0, s: 1, g: 0.2, d: 0.5 }, 7, 20);
    b.pop();
    // portholes around the drum
    const count = f === 0 ? 2 : rng.int(3, 5);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + (f * 0.4) + (f === 0 ? Math.PI / 2 : 0);
      const rr = lerp(r, rt, 0.5);
      b.push();
      b.translate(Math.sin(a) * rr * 0.99, y + fh * 0.55, Math.cos(a) * rr * 0.99);
      b.rotY(a);
      porthole(b, Math.min(0.85, r * 0.19));
      b.pop();
    }
    y += fh; r = rt;
  }
  // knobbly coral crown.  Each knob is remembered so the roof clutter knows the
  // drum top is already occupied — measured, 3 to 6 spheres of 0.22..0.45 r
  // within 0.6 r of the axis leave no 1.15 m-clear spot on 85 of 105 tops.
  const knobs = rng.int(3, 6), crown = [];
  for (let i = 0; i < knobs; i++) {
    const a = rng.range(0, TAU), rr = rng.range(0, r * 0.6);
    const ky = rng.range(0.2, 1.4), kr = rng.range(r * 0.22, r * 0.45);
    b.push();
    b.translate(Math.sin(a) * rr, y + ky, Math.cos(a) * rr);
    b.sph(kr, tweak(col, 0.01, 0.1, 0.08), { p: 7, s: 1.4, g: 0.15, d: 1 }, 10, 8);
    b.pop();
    crown.push({ x: Math.sin(a) * rr, z: Math.cos(a) * rr, r: kr });
  }
  // The doorway used to be placed at `r`, which by this point is the *top*
  // floor's radius after `r = rt` had run once per storey (≈0.55 of the ground
  // floor on a three-storey tube).  The door was therefore buried inside the
  // drum and only a sliver of its arch poked through.  `doorArch` is also
  // anchored at its base, so the y=1.9 left it floating.  Both measured.
  const dh = 3.8;
  const rDoor = lerp(r0, rt0, Math.min(1, (dh * 0.5) / fh0));   // radius at mid-door
  b.push(); b.translate(0, 0, rDoor * 0.99);
  doorArch(b, 2.4, dh, rng.pick([0x7a4a2c, 0x2e5a63, 0x8b3f3f])); b.pop();
  // `r` is the top drum's radius by now and `y` its lid — the deck itself.  The
  // usable radius is the 20-gon's INRADIUS: at the circumradius a prop's corner
  // sails past the flat of a segment and drops to the storey below (measured,
  // that put one prop 4.46 m above what was under it).
  p.roof = { kind: 'disc', r: r * Math.cos(Math.PI / 20), top: y, keepOut: crown };
  return y;
}

function tikiHouse(b, p, rng) {
  const w = Math.min(p.w, p.d) * 0.78, h = rng.range(9, 14);
  const col = rng.pick([0x8a6a4a, 0x7a5c3c, 0x9b7a55, 0x6f5a44]);
  const dk = tweak(col, 0, 0.04, -0.15);        // shadowed cuts
  const lt = tweak(col, 0, -0.03, 0.09);        // proud, tool-lit carving
  const CV = { p: 13, s: 1.2, g: 0.05, d: 1 };  // same moai basalt as the tiers

  // Stacked carved tiers.  Two measured defects lived here.  The boxes were
  // `sh * 0.96` tall, so every joint had a 0.04*sh see-through gap — 0.12 m at
  // h = 12, seg = 4.  And the yaw jitter was gauss()*0.12: a box of half-width
  // hx and half-depth 0.9*hx reaches hx*(cos a + 0.9*sin a), and what matters is
  // the worst *difference* between two tiers, 2*jitter.  At 0.12 that is
  // 1.22*hx against a per-tier shrink of 0.94, so the corners of every upper
  // tier hung out over the tier below.  The binding constraint is the shallow
  // axis: 0.94*(0.45 cos a + 0.5 sin a) <= 0.45 needs a <= 0.0574.  gauss() is
  // bounded by +-1, so gauss()*0.028 caps the difference at 0.056 rad and gives
  // 0.4486*w against 0.45*w — inside, with 0.0014*w to spare.  Tiers are also
  // full height now, so every joint is closed.
  const seg = rng.int(3, 5);
  const sh = h / seg;
  const tiers = [];
  for (let i = 0; i < seg; i++)
    tiers.push({ y0: i * sh, y1: (i + 1) * sh, s: 1 - i * 0.06, a: rng.gauss() * 0.028 });
  const tierAt = (y) => tiers[clamp(Math.floor(y / sh), 0, seg - 1)];
  // An applied feature is taller than a tier, so it lands on several of them.
  // s falls with height, so the tier that can SWALLOW it is the lowest one it
  // touches — anchoring to the tier at the feature's CENTRE leaves everything
  // below that point behind the wider tier under it, which is exactly the
  // crescent the porthole rule warns about, one axis over.  Measured by slicing
  // each feature's front face into 12 horizontal bands and testing each band's
  // most-proud point against the real tier OBBs, over 252 instances covering
  // the whole makePlots range: centre-anchored, 3138 of 76,608 bands were
  // behind the wall — eye 7.3%, ear plate 10.1%, slit jamb 10.9%, slit reveal
  // 6.3%, pupil 0.4%, worst 0.283 m deep.  Anchored to the widest tier the
  // feature's own height spans, with backing deep enough to still meet the
  // narrower tiers above: 0 of 76,608.
  const tierUnder = (y, hh) => tierAt(y - hh);

  /* A frame on one blind elevation of a tier: origin on the face, +Z pointing
     out of it, +X across it, +Y up.  side -1 = left (-X), +1 = right (+X),
     0 = back (-Z).  The street face (+Z) carries the mask and is never one of
     these, so nothing here can ever land on top of the carved head.
     fn is given the face width and `fx`, the local +X direction that points at
     the street (0 on the back face), so a piece can be made flush with the
     street corner instead of overshooting it into open air. */
  const onFace = (t, side, y, fn) => {
    const hx = w * t.s * 0.5, hz = w * t.s * 0.45;
    b.push(); b.rotY(t.a);
    if (side === 0) { b.translate(0, y, -hz); b.rotY(Math.PI); fn(hx * 2, 0); }
    else { b.translate(side * hx, y, 0); b.rotY(side * Math.PI / 2); fn(hz * 2, -side); }
    b.pop();
  };
  // A V-section flute.  Prim.tube(r,r,l,3) is an open triangular prism whose
  // first vertex sits at +Z, so the apex points out of the wall and the flat
  // back edge (z = -r/2) beds into it; open ends cost 8 vertices against 22.
  //
  // "Both ends are covered by the shoulder collars anyway" held only for the
  // small flutes: the collar stands w*0.045 proud and their apex reaches
  // 1.5*0.027w = 0.040w, so a joint really does bury them.  The SPINE rib is
  // w*0.075 — apex 0.113w — so 1.08 m of it stands clear of the collar at every
  // joint, and the bottom tier has no collar under it at all.  Measured with a
  // back-face-first scan over 32 orthographic directions at a fixed 0.12 m ray
  // pitch across 6 instances: 8,447 of 7,127,548 hitting rays took a back face
  // first and 3,793 of them found no front face anywhere — you saw the seabed
  // through the totem — 208 and 46 of those from cameras at or above the
  // horizon.  Capping the spine ribs and the ground tier's flutes, the only ends
  // that are neither behind a collar nor inside the thatch, takes both counts to
  // 0 over 9,045,976 rays for +224 vertices (5.2%).  Capping every rib costs
  // +724 and measures the same 0, so it is not worth it.
  const rib = (x, len, r, c, capped) => {
    b.push(); b.translate(x, 0, r * 0.5 - 0.03);
    b.mesh(capped ? Prim.cyl(r, r, len, 3) : Prim.tube(r, r, len, 3), c, CV); b.pop();
  };
  // Zig-zag band as ONE extruded outline per face rather than a row of boxes:
  // 14 outline points ≈ 78 vertices against 6 boxes ≈ 144, and it reads as a
  // continuous cut instead of a dotted line.
  const chevron = (fw, bh, n, c, z) => {
    const L = fw * 0.9, o = [], hi = bh * 0.50, lo = bh * 0.06, th = bh * 0.44;
    for (let i = 0; i <= n; i++) o.push([-L / 2 + (i / n) * L, i % 2 ? hi : lo]);
    for (let i = n; i >= 0; i--) o.push([-L / 2 + (i / n) * L, (i % 2 ? hi : lo) - th]);
    b.push(); b.translate(0, 0, z); b.mesh(slab(o, 0.20), c, CV); b.pop();
  };

  // ---- tier bodies ----
  for (const t of tiers) {
    b.push(); b.translate(0, (t.y0 + t.y1) / 2, 0); b.rotY(t.a);
    b.box(w * t.s, sh, w * t.s * 0.9, tweak(col, 0, 0, (t.y0 / sh) * 0.02),
      { p: 13, s: 1.1, g: 0.06, d: 1 });
    b.pop();
  }
  // Tool-cut arrises up every vertical edge.  Inset by 0.66*cw: the rotated
  // strip's outer point then clears the box face by 0.047*cw = 0.0035*w, enough
  // to read as a raised arris, while at 0.60 it stuck out 0.0012*w past the
  // *tier below* once the worst 0.064 rad yaw difference was applied.  Measured.
  const cw = w * 0.075;
  for (const t of tiers) {
    const hx = w * t.s * 0.5, hz = w * t.s * 0.45;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.push(); b.rotY(t.a);
      b.translate(sx * (hx - cw * 0.66), (t.y0 + t.y1) / 2, sz * (hz - cw * 0.66));
      b.rotY(Math.PI / 4);
      b.box(cw, sh, cw, dk, CV);
      b.pop();
    }
  }

  // ---- carving on the three blind elevations ----
  for (let i = 0; i < seg; i++) {
    const t = tiers[i], my = (t.y0 + t.y1) / 2;
    for (const side of [-1, 1, 0]) onFace(t, side, my, (fw) => {
      const n = side === 0 ? 6 : 4;
      for (let kk = 0; kk < n; kk++) {
        const x = (kk + 0.5 - n / 2) * (fw / n);
        if (side === 0 && Math.abs(x) < fw * 0.16) continue;   // leave the spine clear
        // 1.02, not 0.995: the 0.005*sh the ribs used to leave at each joint was
        // a 13 mm slot straight through the carving, and four rays of one
        // instance found the background through it from 5 deg above level.
        // Capped on the ground tier only — every other end is behind a collar.
        rib(x, sh * 1.02, w * 0.027, lt, i === 0);
      }
    });
    // carved rear spine, running the whole totem, with lashing notches
    onFace(t, 0, my, () => {
      const r = w * 0.075;
      rib(0, sh * 1.02, r, lt, true);      // capped: it out-reaches every collar
      // The lashing has to CROSS the rib, so it must reach past the rib's apex
      // at 1.5r - 0.03 (1.81 m at w = 16.4).  A 0.22-deep band at z = 0.10 left
      // its middle 1.85 m inside the rib and only two ~0.8 m stubs showing:
      // measured 39-43% of the band's own outward face visible from behind.
      // It now spans z = -0.05 … 1.5r + 0.06, i.e. a strap over the spine, with
      // its back edge bedded into the wall like the rib's own (-0.03) rather
      // than coplanar with it.
      const bd = 1.5 * r + 0.11;
      for (let kk = 0; kk < 4; kk++) {
        b.push(); b.translate(0, (kk + 0.5 - 2) * (sh / 4), bd / 2 - 0.05);
        b.box(r * 2.8, sh * 0.05, bd, dk, CV); b.pop();
      }
    });
    // Notched shoulder line straddling each joint.  The collar is w*0.10 deep,
    // which still bridges the step to the tier above at the worst case: the
    // 0.056 rad yaw difference swings the upper face by 0.056*hx = 0.46 m at
    // w = 16.4, on top of the 0.027*w = 0.44 m taper step.  It stands w*0.045
    // proud so it out-reads the flutes, whose apex is at 1.5*r = 0.040*w.
    if (i < seg - 1) {
      const bh = Math.min(0.62, sh * 0.24), dep = w * 0.10, out = w * 0.045;
      for (const side of [-1, 1, 0]) onFace(t, side, t.y1, (fw, fx) => {
        // The 3% over-length mitres each collar into the one round the corner,
        // but the STREET face carries no collar, so a centred band overshot the
        // front corner by 0.015*fw (measured 0.10-0.22 m) into open air.  The
        // whole allowance is thrown backwards instead: flush at the street end,
        // buried in the back collar at the other.
        b.push(); b.translate(-fx * fw * 0.015, 0, out - dep / 2);
        b.box(fw * 1.03, bh, dep, dk, CV); b.pop();
        // 0.10, not 0.13: slab(o, 0.20) is centred on z, so at out + 0.13 the
        // band spanned out+0.03 … out+0.23 and hung 0.03 m off the collar face.
        chevron(fw, bh, 6, lt, out + 0.10);
      });
    }
  }
  // ear lugs, level with the eyes, on the flanks of whichever tier holds them
  // (the lug plate is 0.28*w tall and a tier can be only 1.8 m, so like every
  // other applied piece it is given ~1 m of backing depth: the step to the next
  // tier's face is 0.03*w = 0.49 m at w = 16.4, plus the yaw swing)
  const ey = h * 0.63, er = w * 0.115, te = tierUnder(ey, er * 1.2);
  for (const side of [-1, 1]) onFace(te, side, ey, () => {
    // 2.4 deep, not 1.0: the plate reaches er*1.2 = 0.138*w above its anchor,
    // which is up to three 0.03*w tier steps = 1.47 m at w = 16.4.  Front face
    // unmoved at +0.35.
    b.push(); b.translate(0, 0, -0.85);
    b.box(er * 1.6, er * 2.4, 2.4, lt, CV); b.pop();
    // ringFace, not Prim.torus: it must stand upright facing out of the flank,
    // which in this frame is +Z — exactly what ringFace already does
    b.push(); b.translate(0, 0, 0.38);
    b.ringFace(er * 0.72, er * 0.20, dk, CV, 5, 12); b.pop();
    b.push(); b.translate(0, 0, 0.36); b.rotX(Math.PI / 2);
    b.cyl(er * 0.30, er * 0.30, 0.22, 10, dk, CV); b.pop();
  });
  // one slit window a side at two heights — habitable, but kept subordinate to
  // the carving (four slits, not eight: they were 960 of the 5250 vertices)
  for (const yy of [h * 0.34, h * 0.78]) {
    const tt = tierUnder(yy, 0.93);            // the jamb is 1.86 tall
    for (const side of [-1, 1]) onFace(tt, side, yy, (fw) => {
      // 2.2 / 2.0 deep so the reveal still meets the tier two steps up; front
      // faces unmoved at +0.22 (slot) and +0.23 (jamb)
      b.push(); b.translate(fw * 0.24, 0, -0.88);
      b.box(0.34, 1.5, 2.2, 0x140f0b, { p: 0, s: 1, g: 0, d: 0.2 });
      for (const q of [-1, 1]) {
        b.push(); b.translate(q * 0.30, 0, 0.11); b.box(0.24, 1.86, 2.0, lt, CV); b.pop();
      }
      b.pop();
    });
  }
  // modest rear hatch, set off the spine so the two do not fight
  onFace(tiers[0], 0, 0, (fw) => {
    const dw = 1.5, dh = 2.4, x = -fw * 0.24;
    b.push(); b.translate(x, dh * 0.5 + 0.1, -0.23);
    b.box(dw + 0.5, dh + 0.4, 0.9, dk, CV);
    b.translate(0, 0, 0.53);
    b.box(dw, dh, 0.18, 0x4a3524, { p: 2, s: 2.6, g: 0.12, d: 0.9 });
    b.pop();
    b.push(); b.translate(x + dw * 0.30, dh * 0.5 + 0.1, 0.42);
    b.ringFace(0.19, 0.055, 0x8a7a4a, { p: 5, s: 2, g: 0.6, d: 0.7 }, 6, 12); b.pop();
    b.push(); b.translate(x, 0.09, 0.55);
    b.box(dw + 1.0, 0.18, 0.9, 0xd8cdb0, { p: 4, s: 1.2, g: 0.05, d: 0.8 }); b.pop();
  });

  // ---- the street face: the carved mask ----
  // Every feature now sits on the face of the tier at its OWN height.  The old
  // fixed fz = 0.46*w floated the brow off a tier whose front face is only at
  // 0.396*w (seg = 4).  Each piece is also given >= 0.9 m of backing depth, so
  // a feature spanning a joint still meets the narrower, differently-yawed tier
  // behind it instead of leaving a slot; the front faces are unmoved.
  // fn gets the tier it is anchored to and the NARROWEST tier its own height
  // spans, so a wide piece can be sized to the one that actually backs it.
  const onFront = (y, x, dz, fn, hh = 0) => {
    const t = tierUnder(y, hh);
    b.push(); b.rotY(t.a); b.translate(x, y, w * t.s * 0.45 + dz); fn(t, tierAt(y + hh)); b.pop();
  };
  // The brow is a ledge across the mask, so its width has to come from the tier
  // it is on, not from w.  At w*0.9 it measured 14.74 m wide against an anchored
  // tier half-width of 6.767 — 0.655 m of slab hanging past each side face with
  // nothing behind it.  0.94 of the narrowest tier it spans keeps both ends
  // backed, with 3% to spare against the 0.056 rad yaw difference between tiers.
  onFront(h * 0.72, 0, -0.44, (t, tu) =>
    b.box(w * Math.min(t.s, tu.s) * 0.94, h * 0.09, 1.8, dk, { p: 13, s: 1.4, g: 0.05, d: 1 }),
    h * 0.045);
  for (const s of [-1, 1]) {
    // 2.4 long at dz = -0.85, i.e. the same front face (+0.35) as before but
    // 1.65 m of backing, which covers the three 0.027*w = 0.44 m front-face
    // steps the disc can reach up across.  Pupil shares the eye's anchor tier
    // so the two cannot land on different planes.
    onFront(h * 0.61, s * w * 0.21, -0.85, () => {
      b.rotX(Math.PI / 2);
      b.cyl(w * 0.115, w * 0.115, 2.4, 14, 0xf7efd8, { p: 0, s: 1, g: 0.4, d: 0.3 });
    }, w * 0.115);
    onFront(h * 0.61, s * w * 0.21, 0.36, () => {
      b.rotX(Math.PI / 2);
      b.cyl(w * 0.05, w * 0.05, 0.2, 10, 0x22303a, { p: 0, s: 1, g: 0.6, d: 0.2 });
    }, w * 0.115);
  }
  onFront(h * 0.50, 0, 0.20, () =>
    b.mesh(Prim.cone(w * 0.12, w * 0.26, 4), tweak(col, 0, 0.05, 0.06),
      { p: 13, s: 1.4, g: 0.05, d: 1 }));
  // The mouth is the front door, so it has to reach the ground AND be walkable.
  // It used to span y = -0.06*h … 0.18*h: at h = 9 that is 1.62 m of headroom,
  // a slot you cannot get through.  The head is now pinned to at least 2.45 m
  // while the sill still runs 0.05*h below grade.
  const mTop = Math.max(h * 0.21, 2.45), mBot = -h * 0.05;
  onFront(0, 0, 0.05, () => {
    b.push(); b.translate(0, (mTop + mBot) / 2, -0.65);
    b.box(w * 0.44, mTop - mBot, 2.0, 0x1a1410, { p: 0, s: 1, g: 0, d: 0.2 }); b.pop();
    b.push(); b.translate(0, mTop + 0.20, -0.22);
    b.box(w * 0.56, 0.36, 1.4, lt, CV); b.pop();
    for (const s of [-1, 1]) {                       // carved jambs, down to grade
      b.push(); b.translate(s * (w * 0.22 + 0.20), (mTop + 0.3) / 2, -0.26);
      b.box(0.30, mTop + 0.3, 1.4, lt, CV); b.pop();
    }
    for (let i = 0; i < 5; i++) {                    // teeth, hung from the lintel
      b.push(); b.translate((i - 2) * w * 0.085, mTop - h * 0.035, 0.40);
      b.box(w * 0.055, h * 0.06, 0.3, 0xf7efd8, { p: 0, s: 1, g: 0.3, d: 0.3 }); b.pop();
    }
  });

  // Thatch cap.  It used to be r = 0.82*w, i.e. 1.64*w across: measured 13.43 m
  // of half-span against a 10.5 m plot line on a 21x21 plot — 2.93 m into the
  // neighbour, at EVERY plot size, since both scale with min(p.w, p.d).
  // makePlots (city.js) advances along the road by `width + gap` with gap in
  // 1.5..8, so two plots on the same side of a road can be 1.5 m apart, and the
  // eaves may therefore reach at most HALF the smallest gap — 0.75 m — past the
  // plot line.  Two neighbouring totems at their widest then still cannot touch.
  // Every archetype in this file is now held to the same allowance on the
  // along-the-road axis and on the back of the plot: measured over the whole
  // range, the worst any of the eleven reaches is +0.75.  Measured after:
  // worst overhang +0.75 m in x and +0.75 m in z over the whole 12..24 x 12..21
  // range, against +2.93 m before.  The hat is still a wide cone — 11.25 m of
  // radius on that 21x21 plot against a 8.19 m top tier.
  //
  // The cone also had to come up 0.65 m.  It is only 0.731*R wide by the time it
  // reaches y = h, so at the capped radius its old base ring at h - 0.7 would
  // have left the top tier's corners 1.47 m out in the open.  With the base ring
  // at h - 0.05 nothing does: rebuilding the cone from its own vertices as a
  // convex solid and testing every other vertex above its base plane against it,
  // over 390 instances covering the whole plot range, the closest any of them
  // comes to breaking out is 0.218 m inside.  The old cone was not clear either
  // — it measured 0.030 m of poke-through on a 14x20 plot.
  const eaveR = Math.min(p.w, p.d) * 0.5 + 0.75;
  b.push(); b.translate(0, h + 1.25, 0);
  b.mesh(Prim.cone(eaveR, 2.6, 8), 0xb08a4a, { p: 10, s: 1.6, g: 0.05, d: 1 }); b.pop();
  b.push(); b.translate(0, h - 0.55, 0);
  b.ringFlat(w * tiers[seg - 1].s * 0.52, w * 0.035, dk, CV, 5, 12); b.pop();
  return h;
}

function shopFront(b, p, rng, signMaker) {
  // d = p.d - 0.7, not p.d: this is the only archetype that filled its plot
  // wall-to-wall front-to-back, and it has a door on the BACK elevation.
  // doorArch's step is a fixed 1.1 m deep and sits 0.45 m off the leaf, so the
  // back step measured 1.05 m past the rear plot line — and behind a shop
  // there is no front garden to spill into, unlike the +Z steps every other
  // archetype has.  0.35 m of yard each side brings it to 0.70, inside the
  // 0.75 m allowance (half the smallest gap makePlots leaves), for a footprint
  // change of under 5%.
  const w = Math.min(p.w, 20), d = Math.min(p.d - 0.7, 16), h = rng.range(7.5, 12);
  const col = rng.pick(PALETTE.wall);
  const roofC = rng.pick(PALETTE.roof);
  const trimC = rng.pick(PALETTE.trim);
  const pat = rng.pickW([[3, 3], [2, 2], [11, 2], [0, 1]]);

  b.push(); b.translate(0, h / 2, 0);
  b.box(w, h, d, col, { p: pat, s: pat === 3 ? 0.55 : 0.7, g: 0.08, d: 0.95 });
  b.pop();
  // parapet / cornice
  b.push(); b.translate(0, h + 0.35, 0);
  b.box(w + 0.9, 0.7, d + 0.9, tweak(col, 0, -0.05, 0.14), { p: 0, s: 1, g: 0.15, d: 0.5 }); b.pop();
  const decks = [];
  if (rng.bool(0.7)) {
    // set-back roof structure with its own coping, not a lid the size of the roof
    const ox = rng.gauss() * w * 0.12, oz = rng.gauss() * d * 0.12;
    b.push(); b.translate(ox, h + 1.5, oz);
    b.box(w * 0.52, 1.8, d * 0.52, roofC, { p: 3, s: 0.7, g: 0.12, d: 0.9 });
    b.translate(0, 1.05, 0);
    b.box(w * 0.58, 0.3, d * 0.58, trimC, { p: 0, s: 1, g: 0.2, d: 0.5 });
    b.pop();
    // Its coping is a second, higher deck for the roof clutter — measured on the
    // footprint of the structure below, not of the coping that overhangs it, so
    // a prop standing wholly on it is standing wholly on something.
    decks.push({ x: ox, z: oz, w: w * 0.52, d: d * 0.52, top: h + 2.7 });
  }

  // shop window + door
  const fz = d / 2;
  b.push(); b.translate(-w * 0.16, 2.4, fz + 0.05);
  windowSquare(b, w * 0.42, 3.2); b.pop();
  b.push(); b.translate(w * 0.30, 0, fz + 0.05); doorArch(b, 2.4, 4.0, rng.pick([0x7a4a2c, 0x2e5a63, 0x8b3f3f])); b.pop();
  // upper windows
  const rows = Math.max(1, Math.floor((h - 5.5) / 3.2));
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < 3; i++) {
      b.push(); b.translate((i - 1) * w * 0.28, 5.8 + r * 3.2, fz + 0.05);
      windowSquare(b, w * 0.17, 1.9); b.pop();
    }

  // ---- the other three elevations ----
  // Every window used to sit on `fz`, so from any other angle this was a blank
  // brick box — and with 78 of them in town most are seen from the side.
  const winY = [];
  for (let r = 0; r < rows + 1; r++) { const y = 2.6 + r * 3.2; if (y < h - 1.4) winY.push(y); }
  for (const side of [-1, 1]) {                       // side walls
    const cols = Math.max(2, Math.floor(d / 4.4));
    for (const y of winY)
      for (let i = 0; i < cols; i++) {
        b.push();
        b.translate(side * (w / 2 + 0.05), y, (i - (cols - 1) / 2) * (d / cols));
        b.rotY(side * Math.PI / 2);
        windowSquare(b, 1.5, 1.8, trimC);
        b.pop();
      }
    // downpipe on the corner
    b.push(); b.translate(side * (w / 2 - 0.15), h / 2, -d / 2 + 0.2);
    b.cyl(0.14, 0.14, h, 7, 0x8a9298, { p: 5, s: 2, g: 0.45, d: 0.9 }); b.pop();
  }
  {                                                    // rear elevation
    const cols = Math.max(2, Math.floor(w / 4.6));
    for (const y of winY)
      for (let i = 0; i < cols; i++) {
        b.push();
        b.translate((i - (cols - 1) / 2) * (w / cols), y, -d / 2 - 0.05);
        b.rotY(Math.PI);
        windowSquare(b, 1.4, 1.7, trimC);
        b.pop();
      }
    b.push(); b.translate(-w * 0.26, 0, -d / 2 - 0.05); b.rotY(Math.PI);
    doorArch(b, 1.9, 3.4, 0x53433a); b.pop();
    // Fire escape — landings sit *between* the window rows (2.6, 5.8, 9.0…),
    // and hard against one corner, so it stops covering the glazing.
    //
    // It is on the BACK elevation, where nothing is allowed past the plot line
    // + 0.75 m (half the smallest gap makePlots leaves) — and it was the only
    // part of this archetype that broke that: the 1.1 m landing hung at
    // -d/2 - 0.55, so its outer edge measured 1.10 m past the boundary.  The
    // landing is pulled in to -d/2 - 0.20, which beds 0.35 m of it into the
    // wall and puts the outer edge at exactly -d/2 - 0.75.  Its railing then
    // had to move with it — and it was on the wrong edge anyway: at +0.5 from
    // the landing centre it stood at -d/2 - 0.05, i.e. flat against the back
    // wall with the whole balcony outboard of it.
    for (let r = 0; r < rows; r++) {
      const y = 4.3 + r * 3.2;
      if (y > h - 1.0) break;
      b.push(); b.translate(w * 0.32, y, -d / 2 - 0.20);
      b.box(w * 0.26, 0.12, 1.1, 0x9aa4a9, { p: 16, s: 1.6, g: 0.4, d: 0.9 });
      b.translate(0, 0.52, -0.5);
      b.box(w * 0.26, 0.95, 0.07, 0x9aa4a9, { p: 16, s: 2.4, g: 0.4, d: 0.9 });
      b.pop();
      // ladder down to the landing below
      b.push(); b.translate(w * 0.32 + w * 0.10, y - 1.6, -d / 2 - 0.66); b.rotZ(0.16);
      b.box(0.5, 3.0, 0.07, 0x9aa4a9, { p: 16, s: 3.0, g: 0.4, d: 0.9 });
      b.pop();
    }
  }
  // awning + sign
  const acc = rng.pick(PALETTE.accent);
  // Awning depth.  At 2.0 m the scalloped hem of the valance measures 2.04 m
  // past this plot's own street-front line — fine against a boulevard, street or
  // lane, where makePlots' setback of k.w + k.walk + 1.2 leaves 1.2 m of verge
  // and then 2.3 to 3.6 m of PAVEMENT before the kerb.  ROAD_KIND.track has
  // walk = 0, so there the 1.2 m is the whole clearance and the same awning hung
  // 0.84 m over the carriageway at 4.4 m.  Not a hypothetical: measured over 8
  // seeds, 8 of 325 track plots drew a shopFront, about one per town.  At 1.1 m
  // deep the hem measures 1.11 m past the line — 0.09 m of verge to spare.
  b.push(); b.translate(0, 4.4, fz + 0.1);
  awning(b, w * 0.96, p.road === 'track' ? 1.1 : 2.0, acc, rng); b.pop();
  // The sign used to go at h*0.78 — with h in [7.5, 12] that is 5.9–9.4, i.e.
  // straight across the upper window rows at 5.8 / 9.0.  It now sits on the
  // parapet, which is always clear of the top row (windows stop at h-1.4).
  if (signMaker) signMaker(b.point(0, h + 0.35, fz + 0.55), b.m, w * 0.78);
  // the parapet is a solid slab over the whole plan, so the deck is its top face
  p.roof = { kind: 'rect', w, d, top: h + 0.7, decks };
  return h;
}

function hullHouse(b, p, rng) {
  // The long axis is local X — and local X is the axis ALONG the road.
  // makePlots advances down the road by `width + gap` and offsets away from it
  // by `setback + depth/2`, so p.w spans local X and p.d spans local Z.  `len`
  // was taken from p.d and the beam from p.w, i.e. the hull lay broadside
  // across its plot with the plot's real long axis unused: measured +2.58 m
  // past the plot line in x on a 12x17 plot and +3.73 m in z on an 18x12 one.
  // They are simply the other way round now.  The door and the portholes stay
  // on +Z, so they still face the street exactly as before — this turns the
  // hull to lie along the road, it does not turn the house round.  The beam is
  // tied to the length rather than taken raw from p.d, because a 12x21 plot
  // would otherwise give a hull wider than it is long (the old caps, 18 beam
  // against 17 length, already did on most plots).
  //
  // ALWAYS along the road, though — not along whichever side of the plot is
  // longer.  makePlots draws width on [12,24] and depth on [12,21], so the plot
  // is the deeper way round on exactly 3/8 of them (measured: 65 of the 165
  // hulls four seeds actually build, 39.4 %), and on those the two rules
  // differ.  Both were built as real geometry on those same 165 plots — the
  // same lathe, the same 22 segments — and measured: turning the hull to the
  // plot's long axis buys 9.7 % of footprint (166.7 -> 182.8 m2 of waterline
  // plan) and costs 1.07 m of street frontage (17.10 -> 16.03 m), but it swings
  // the door and the three portholes onto the hull's tightly-curved END.  The
  // door is a flat 2.3 m leaf, and its back face then stands 0.979 m off the
  // planking at worst against 0.610 m on the broadside — 0.414 against 0.297 m
  // averaged over the 165 — on the one elevation the street sees.  Neither rule
  // overruns the plot (0.000 m either way, in x and in z), so the tie is broken
  // on the frontage and the door, and the spare depth stays a back garden —
  // which is what every round archetype in this file leaves anyway.
  const h = rng.range(8, 12);
  const len = Math.min(p.w, 19);                 // along the road
  const w = Math.min(p.d, len * 0.72);           // beam
  const col = rng.pick([0x8b5b3c, 0x6d4530, 0x9c6b45, 0x53707d, 0x7d5a7a]);
  // Upturned hull: a lathe cross-section stretched along X.
  //
  // It used to carry a `rotY(90°)` before the stretch.  A lathe is a surface of
  // revolution, so the rotation changed nothing about its shape — but it did
  // move the *scale* onto world Z, so the hull ran long in Z while the bands
  // (rotX only) ran long in X, the keel (rotZ) ran along X, and the door and
  // portholes were pinned at z = w*0.38 / w*0.30 — well inside a hull whose Z
  // half-length was len/2.  Everything below now shares one long axis, X, and
  // sits on the real ellipse.
  const K = 0.7;                                   // profile exponent
  const f = (y) => Math.pow(Math.cos(Math.min(1, y / h) * Math.PI * 0.5), K);
  const A = (y) => (len / 2) * f(y);               // X semi-axis at height y
  const C = (y) => (w / 2) * f(y);                 // Z semi-axis at height y
  // The profile starts ON THE AXIS, not at the waterline.  It used to start at
  // [w/2, 0], i.e. with an open disc of the hull's full beam facing down, and
  // only front faces are drawn: from any camera below the seabed you looked
  // straight up into the hull and out through the far side.  Measured with an
  // orthographic back-face-first scan over 24 view directions on a 24x21 plot,
  // 43,077 of 157,289 hitting rays took a back face first and 38,362 of those
  // found no front face at all.  One extra profile point closes it with a flat
  // sole for 23 vertices, and the sole shares the hull's own bottom ring, so the
  // seam cannot leak the way a separately-placed cap can.
  const pts = [[0, 0]];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;                              // wide at the waterline, closed at the keel
    pts.push([Math.pow(Math.cos(t * Math.PI * 0.5), K) * w * 0.5, t * h]);
  }
  b.push(); b.scale(len / w, 1, 1);
  b.mesh(lathe(pts, 22), col, { p: 2, s: 1.0, g: 0.12, d: 1 });
  b.pop();
  // keel ridge, along the long axis
  b.push(); b.translate(0, h + 0.06, 0); b.rotZ(Math.PI / 2);
  b.cyl(0.42, 0.42, len * 0.62, 8, tweak(col, 0, 0, -0.15), { p: 2, s: 2, g: 0.15, d: 1 }); b.pop();
  // Rubbing strakes — the same ellipse as the hull, pushed just proud of it.
  // The beam-to-length stretch has to be on the matrix before the ring, which
  // looks like it rules the helper out, since ringFlat applies its own rotX
  // AFTER whatever is on the matrix.  It does not: a scale along X commutes
  // exactly with a rotation about X, so `scale · ringFlat` and `rotX · scale ·
  // torus` are the same matrix.  Measured on this strake at three beam ratios,
  // 161 vertices each: worst position delta 0.000e+0, worst normal delta
  // 0.000e+0 — and the comparator does see a difference when there is one, 2.795
  // m with the scale put on Z instead, where the two genuinely do not commute.
  for (let i = 1; i <= 3; i++) {
    const y = (i / 4) * h;
    b.push(); b.translate(0, y, 0); b.scale(len / w, 1, 1);
    b.ringFlat(w * 0.5 * f(y) * 1.035, 0.18, 0x2f3a42, { p: 5, s: 2, g: 0.5, d: 0.8 }, 6, 22);
    b.pop();
  }
  // Door, in the side of the hull — which is the elevation facing the street —
  // on the surface at its own mid-height.  The widest-radius rule the portholes
  // below obey does not pay for its own cost here, so it is deliberately not
  // applied.  Measured on the leaf's FRONT face against the real 22-sided lathe
  // (not the analytic ellipse), sampling the whole outline — the slab AND the
  // arched head, which is the top 1.15 m of the same door and is where this
  // actually binds — over the whole 12..24 x 12..21 range at h = 8..12:
  // -0.15 … +1.06 m, the +1.06 at the crown of the arch on the shortest hull
  // (h = 8) at the widest beam it can have, a 19 x 14 plot.  The rectangular
  // slab alone measures -0.15 … +0.52 and hides the head entirely; the buried
  // end is necessarily the same for both, since it is the leaf's own bottom
  // edge and the head only adds points higher up a wall that has already fallen
  // away.  Anchoring at C(0) instead is worse on the proud side, not better —
  // +0.14 … +1.36 over the same sweep, because it pushes the crown a further
  // 0.30 m off a wall that leans 30 deg — so the anchor stays at C(dh/2).  The
  // head does stand a metre clear of the hull though: if that reads, the fix is
  // to seat the arch on its own top radius, not to move the whole leaf.
  const dh = 3.6, cD = C(dh * 0.5);
  b.push(); b.translate(0, 0, cD * 0.99); doorArch(b, 2.3, dh, 0x3a2a1c); b.pop();
  // Portholes.  The hull is a dome, so its surface leans back as it rises and a
  // disc placed with rotY alone stands in a vertical plane through its own
  // centre — proud at the top and buried at the bottom, the floating half-rings
  // visible on the dome in z-dart-1.png.  Re-measured on the current beam over
  // the whole 12..24 x 12..21 range, 266,760 rim vertices against the real
  // ellipse family: rotY alone gives a rim standoff of -0.65 … +0.63 m round a
  // 0.62 m disc, while taking the meridian too gives -0.24 … +0.14 m — which is
  // the ring's own 0.136 m tube thickness plus its 0.06 m of bedding, i.e. the
  // rim sits ON the hull.  The disc therefore takes the real meridian normal as
  // well as the azimuth.  For the ellipse x = A(y) sin th, z = C(y) cos th the
  // normal is
  //   (C sin th, -(w*len/4) f f', A cos th),
  // since A and C share the profile f — so the tilt is
  //   beta = atan2(-(w*len/4) f'(y), hypot(C sin th, A cos th) / f)
  // and rotX(-beta) after rotY takes +Z (which is where a porthole already
  // faces) onto it.
  const py = h * 0.45, a = A(py), c = C(py);
  const uy = Math.min(1, py / h) * Math.PI * 0.5;
  const fp = -K * Math.pow(Math.cos(uy), K - 1) * Math.sin(uy) * (Math.PI / (2 * h));
  for (const th of [-0.62, 0, 0.62]) {
    const x = a * Math.sin(th), z = c * Math.cos(th);
    const hz = Math.hypot((w / 2) * Math.sin(th), (len / 2) * Math.cos(th));
    b.push();
    b.translate(x, py, z);
    b.rotY(Math.atan2(Math.sin(th) / a, Math.cos(th) / c));
    b.rotX(-Math.atan2(-(w * len / 4) * fp, hz));
    b.translate(0, 0, -0.06);              // bedded along the real normal now
    porthole(b, 0.62);
    b.pop();
  }
  // chimney: sits where the hull surface actually is at that x, not in mid-air
  const cx = len * 0.26;
  const ty = (2 / Math.PI) * Math.acos(Math.min(1, Math.pow(cx / (len / 2), 1 / K)));
  b.push(); b.translate(cx, ty * h + 1.1, 0); chimneyPipe(b, 0.42, 2.6); b.pop();
  return h;
}
function barrelHouse(b, p, rng) {
  const r = Math.min(p.w, p.d) * 0.36, h = rng.range(8, 12);
  const col = rng.pick([0x9a6b3f, 0x82552f, 0xa87b49, 0x7d5a3a]);
  // [0, 0] first: the barrel's lathe used to start at [0.82r, 0], an open disc
  // the width of the barrel facing straight down.  The lid covers the top, so
  // this was the only hole — measured 16,065 of 177,227 hitting rays taking a
  // back face first from below, 13,585 of them straight through.
  const pts = [[0, 0]];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    pts.push([r * (0.82 + 0.24 * Math.sin(t * Math.PI)), t * h]);
  }
  b.mesh(lathe(pts, 22), col, { p: 2, s: 1.5, g: 0.12, d: 1 });
  for (let i = 1; i <= 3; i++) {
    const t = i / 4, rr = r * (0.82 + 0.24 * Math.sin(t * Math.PI));
    b.push(); b.translate(0, t * h, 0);          // a hoop bands a vertical body: ringFlat
    b.ringFlat(rr * 1.02, 0.24, 0x59636b, { p: 5, s: 2, g: 0.55, d: 0.9 }, 6, 22);
    b.pop();
  }
  b.push(); b.translate(0, h + 0.25, 0); b.cyl(r * 0.9, r * 0.92, 0.6, 20, tweak(col, 0, 0, -0.08), { p: 2, s: 2, g: 0.1, d: 1 }); b.pop();
  b.push(); b.translate(0, 0, r * 0.95); doorArch(b, 2.2, 3.4, 0x4a3320); b.pop();
  b.push(); b.translate(0, h * 0.62, r * 0.98); porthole(b, 0.7); b.pop();
  return h;
}

function bottleHouse(b, p, rng) {
  const r = Math.min(p.w, p.d) * 0.30, h = rng.range(11, 16);
  const col = rng.pick([0x6fbf8a, 0x7fb6d8, 0xc9a05a, 0x9a86c8]);
  // [0, 0] first: the neck is capped by the cork, but the base was an open disc
  // of radius r facing down — measured 7,810 of 166,843 hitting rays taking a
  // back face first, 7,782 of them with no front face anywhere along the ray.
  const pts = [
    [0, 0],
    [r, 0], [r * 1.02, h * 0.10], [r, h * 0.52], [r * 0.92, h * 0.62],
    [r * 0.40, h * 0.76], [r * 0.30, h * 0.90], [r * 0.34, h * 0.95], [r * 0.30, h],
  ];
  b.mesh(lathe(pts, 22), col, { p: 0, s: 1, g: 0.55, d: 0.5 });
  b.push(); b.translate(0, h + 0.35, 0); b.cyl(r * 0.40, r * 0.40, 0.7, 16, 0xc94b3a, { p: 5, s: 2, g: 0.5, d: 0.8 }); b.pop();
  // label
  b.push(); b.translate(0, h * 0.30, 0);
  b.cyl(r * 1.015, r * 1.015, h * 0.30, 22, 0xf6efd8, { p: 0, s: 1, g: 0.1, d: 0.4 }); b.pop();
  // doorArch is anchored at its base, so translating to y=1.8 hung the front
  // door nearly two metres up a smooth bottle.  Same bug as coralTube had.
  b.push(); b.translate(0, 0, r * 1.0); doorArch(b, 2.1, 3.4, 0x3f2f22); b.pop();
  // A porthole is a flat disc ~1.1 m tall.  On the shoulder of the bottle
  // (h*0.62) the profile falls from r*0.92 to r*0.40 within a metre, so a disc
  // placed at the radius of its own centre has its lower half swallowed by the
  // hull — measured, and it read as a row of crescents.  They now sit on the
  // straight barrel just above the label, where the profile is flat, at the
  // largest radius their own height spans.
  for (let i = 0; i < 3; i++) {
    const a = -0.6 + i * 0.6;
    const py = h * 0.50, pr = r * 1.005;
    b.push(); b.translate(Math.sin(a) * pr, py, Math.cos(a) * pr); b.rotY(a); porthole(b, 0.5); b.pop();
  }
  return h;
}

function shellHouse(b, p, rng) {
  // 0.45, not 0.47: the shell spans 2.133*R in x, so at 0.47 it measured 21.05 m
  // on a 21 m plot — 0.027 m over the boundary on each side, with nothing left
  // for the plot dressing.  At 0.45 the span is 0.96 of the plot's short side,
  // i.e. 0.42 m of clearance each side on a 21 m plot.
  const R = Math.min(p.w, p.d) * 0.45;
  const col = rng.pick([0xf5d6b8, 0xf2c4a0, 0xe8b9c8, 0xf7e2b6]);
  const lipC = tweak(col, 0.02, 0.12, 0.05);
  const SH = { p: 7, s: 1.1, g: 0.22, d: 0.85 };

  // A conch is a logarithmic spiral: one growth factor E = e^(k*th) scales the
  // coil radius, the whorl radius and the descent together, which is what makes
  // the surface continuous and self-similar.  This used to be 48 loose spheres
  // swept along a spiral, which read as a lumpy worm.
  //
  // The three constants are not free.  Consecutive whorls (th and th-2pi) have
  // centres f*E*hypot(A,B) apart, where f = 1 - e^(-2pi*k), and radii C*E and
  // C*E*(1-f); they only meet — a suture rather than a corkscrew gap — when
  //     C*(2-f) >= f*hypot(A,B).
  // k = 0.11 gives f = 0.4990; with B = 2A that needs C >= 0.7433*A, so
  // C = 0.85*A leaves 0.087*R*E of overlap at every seam.  A + C = R fixes the
  // scale, hence A = R/1.85, and the shell stands 1.43*R tall.
  const k = 0.11, turns = 4.3, th0 = -turns * TAU;
  const A = R / 1.85, C = A * 0.85, B = A * 2.0;
  // recentre on the plot: measured raw, the whorl+lip runs x -0.882R..1.252R and
  // z -0.867R..0.596R, so it sat 0.185R off in x and 0.136R off in z
  const ox = -R * 0.355, oz = R * 0.136;
  const Ytop = B + C - R * 0.06;           // body whorl beds 0.06*R into the sand
  const E = (t) => Math.exp(k * t);
  // the last 1.1 rad thickens and swings out — the flared lip of a mature conch
  const flare = (t) => { const q = clamp((t + 1.1) / 1.1, 0, 1); return q * q; };
  // and the first 1.8 rad narrows to a point instead of ending in a blunt stub
  const tipf = (t) => { const q = clamp((t - th0) / 1.8, 0, 1); return 0.16 + 0.84 * q * q * (3 - 2 * q); };
  const rho = (t) => C * E(t) * tipf(t) * (1 + 0.42 * flare(t));
  const cen = (t) => {
    const e = E(t), d = A * e * (1 + 0.26 * flare(t));
    return [ox + d * Math.cos(t), Ytop - B * e, oz + d * Math.sin(t)];
  };
  // the generating circle lies in the plane through the axis, spanned by the
  // radial direction u = (cos th, 0, sin th) and +Y — the standard shell model
  const surf = (t, ph) => {
    const c = cen(t), r = rho(t), cp = Math.cos(ph);
    return [c[0] + r * cp * Math.cos(t), c[1] + r * Math.sin(ph), c[2] + r * cp * Math.sin(t)];
  };

  // ---- the swept whorl ----
  // Sweep parameters.  Steps are bunched towards the aperture, where E (and so
  // the arc length per radian) is 20x what it is at the apex — but the power law
  // puts 9% of the whole 27 rad range into the FIRST step, a 2.46 rad (141 deg)
  // jump at the tip.  A quad that spans 141 deg of coil cuts across the spiral
  // instead of following it, and the tip rendered as folded slivers facing away
  // from the viewer: an orthographic scan found a back-face-first ray at the
  // apex from four of 32 view directions, one of them a hole straight through.
  // Bounding the step at 0.6 rad — where the chord error d*(1 - cos(dt/2)) =
  // 0.045d is still well under the tube's own radius, which never falls below
  // 0.136d — costs 12 extra rings (168 vertices, +3.6% on the archetype) and
  // closes it: 0 left over 1,089,952 rays, bar one silhouette-grazing ray whose
  // front and back hits are the same distance to five decimals and which
  // vanishes under any jitter of the sampling grid.
  const ts = [], M0 = 78;
  for (let i = 0; i <= M0; i++) ts.push(th0 + (0 - th0) * Math.pow(i / M0, 0.55));
  for (let i = 1; i < ts.length; i++)
    if (ts[i] - ts[i - 1] > 0.6) { ts.splice(i, 0, (ts[i] + ts[i - 1]) * 0.5); i--; }
  const M = ts.length - 1, N = 14;
  const pos = new Float32Array((M + 1) * N * 3);
  const nor = new Float32Array((M + 1) * N * 3);
  const uvs = new Float32Array((M + 1) * N * 2);
  const ind = [];
  let top = 0;
  for (let i = 0; i <= M; i++) {
    const t = ts[i];
    const c = cen(t);
    for (let j = 0; j < N; j++) {
      const ph = (j / N) * TAU;
      const p0 = surf(t, ph);
      // normal from the two real tangents of the swept surface, not from the
      // in-plane radius: the generating circle is sheared by the coil
      const ep = 1e-3;
      const pt = surf(t + ep, ph), pp = surf(t, ph + ep);
      const ax = pt[0] - p0[0], ay = pt[1] - p0[1], az = pt[2] - p0[2];
      const bx = pp[0] - p0[0], by = pp[1] - p0[1], bz = pp[2] - p0[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      if (nx * (p0[0] - c[0]) + ny * (p0[1] - c[1]) + nz * (p0[2] - c[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const L = Math.hypot(nx, ny, nz) || 1, o = i * N + j;
      pos[o * 3] = p0[0]; pos[o * 3 + 1] = p0[1]; pos[o * 3 + 2] = p0[2];
      nor[o * 3] = nx / L; nor[o * 3 + 1] = ny / L; nor[o * 3 + 2] = nz / L;
      uvs[o * 2] = (i / M) * 5; uvs[o * 2 + 1] = j / N;
      if (p0[1] > top) top = p0[1];
    }
  }
  // Winding: (a, b, c) = (dP/dphi) x (dP/dth), which is the OUTWARD face here —
  // the other order is invisible under front-face-only culling.  Measured at
  // th = 0: (dP/dth) x (dP/dphi) dots -0.46 into the outward radius.
  for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) {
    const j2 = (j + 1) % N;
    const a = i * N + j, b2 = i * N + j2, c2 = (i + 1) * N + j2, d2 = (i + 1) * N + j;
    ind.push(a, b2, c2, a, c2, d2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(ind);
  b.mesh(g, col, SH);
  // close the pinprick left at the apex by the taper
  const ap0 = cen(th0);
  b.push(); b.translate(ap0[0], ap0[1], ap0[2]);
  b.sph(rho(th0) * 1.6, col, SH, 6, 5); b.pop();

  // ---- suture line ----
  // The whorl above sits at (-A*f*E, +B*f*E) from this one's centre, i.e. at
  // phi = atan2(B, -A) = 2.034 rad round the generating circle.  That direction
  // points at the CENTRE of the neighbour, not at the seam: the neighbour's
  // circle-circle intersection covers 2.034 +/- 0.342 (the same arc the knobs
  // below are kept clear of), so a cord laid on 2.034 sits 1.08 m *inside* the
  // whorl above and is invisible.  Measured by rendering rather than by parity
  // (an open-ended tube mesh makes an inside/outside test unreliable): over 32
  // orthographic views the cord at 2.034 showed 0.001 m2 of a 171 m2 silhouette
  // — 0.00%, i.e. nothing at all.  The visible seam is the near edge of that
  // arc, 2.034 - 0.342, so the cord goes at -0.34: half of it beds into the
  // neighbour and half stands proud, which is what a raised suture cord is.
  // Re-measured there: 3.64 m2 visible, 2.13% of the silhouette, on every plot
  // size.  The ink pass then draws a line on the colour boundary for free.
  const phS = Math.atan2(B, -A) - 0.34;
  {
    const S = 46, sp = [], sn = [], si = [], tS = Math.log(0.11) / k;
    for (let i = 0; i <= S; i++) {
      const t = tS + (0 - tS) * Math.pow(i / S, 0.7);
      const c = cen(t), r = rho(t);
      for (let m = -1; m <= 1; m++) {
        // The edge strips go at 0.97, not 1.0: at exactly rho they sit on the
        // *analytic* surface, which is up to r*(1 - cos(pi/14)) = 0.025r outside
        // the 14-sided mesh, so the cord's edges stood proud of the faceted
        // whorl and its underside — an unbacked ribbon — showed as back faces
        // from grazing angles (measured 4-6 back-face-first rays of 16900).
        // 0.03r of bedding is more than the 0.025r sagitta, so the edges are
        // buried on every facet and only the raised centre reads.
        const ph = phS + m * 0.20, cp = Math.cos(ph), gg = m === 0 ? 1.05 : 0.97;
        sp.push(c[0] + r * gg * cp * Math.cos(t), c[1] + r * gg * Math.sin(ph), c[2] + r * gg * cp * Math.sin(t));
        sn.push(cp * Math.cos(t), Math.sin(ph), cp * Math.sin(t));
      }
    }
    for (let i = 0; i < S; i++) for (let m = 0; m < 2; m++) {
      const a = i * 3 + m, b3 = i * 3 + m + 1, c3 = (i + 1) * 3 + m + 1, d3 = (i + 1) * 3 + m;
      si.push(a, b3, c3, a, c3, d3);
    }
    const gs = new THREE.BufferGeometry();
    gs.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sp), 3));
    gs.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(sn), 3));
    gs.setIndex(si);
    b.mesh(gs, tweak(col, -0.02, 0.14, -0.20), { p: 7, s: 1.4, g: 0.2, d: 0.9 });
  }

  // ---- shoulder knobs ----
  // A conch carries a ring of blunt spines on the shoulder of each whorl.  phi
  // = 0.95 rad is clear of the suture at 2.06 and of the arc the whorl above
  // covers, which runs 2.06 +/- 0.34 (circle-circle intersection, measured).
  // Constant spacing in th makes them self-similar: both size and gap scale E.
  for (let t = -0.5; t > th0; t -= 0.72) {
    const e = E(t); if (e < 0.16) break;
    const ph = 0.95, r = rho(t), c = cen(t), cp = Math.cos(ph);
    const kl = C * e * 0.5, kr = C * e * 0.30;
    b.push();
    b.translate(c[0] + r * cp * Math.cos(t), c[1] + r * Math.sin(ph), c[2] + r * cp * Math.sin(t));
    // +Y -> the surface normal (cos ph cos th, sin ph, cos ph sin th)
    b.rotY(Math.PI / 2 - t); b.rotX(Math.PI / 2 - ph);
    b.translate(0, kl * 0.3, 0);
    b.cone(kr, kl, 5, tweak(col, 0, 0.05, -0.06), SH);
    b.pop();
  }

  // ---- openings, distributed round the body ----
  // Each disc is seated on the real surface point and turned to the real
  // normal: rotY(pi/2 - th) then rotX(-phi) maps +Z, which is the way a
  // porthole already faces, onto (cos phi cos th, sin phi, cos phi sin th).
  // phi is kept inside (-0.37, 1.72) — outside that the whorl above or below
  // swallows the disc and it reads as a crescent.
  for (const [t, ph] of [[-1.15, -0.18], [-2.55, 0.42], [-4.05, 0.05], [-5.45, 0.66],
  [-7.0, 0.20], [-8.7, 0.52], [-10.6, 0.30]]) {
    const e = E(t); if (e < 0.12) continue;
    const r = rho(t), c = cen(t), cp = Math.cos(ph);
    b.push();
    b.translate(c[0] + r * cp * Math.cos(t), c[1] + r * Math.sin(ph), c[2] + r * cp * Math.sin(t));
    b.rotY(Math.PI / 2 - t); b.rotX(-ph);
    porthole(b, clamp(C * e * 0.32, 0.34, 0.85));
    b.pop();
  }

  // ---- aperture ----
  // At th = 0 the generating plane IS the XY plane, so the rim ring needs no
  // rotation at all: ringFace already stands upright facing +Z (never
  // Prim.torus, and never rotX'd).  Behind it the tube is closed off flat.  A
  // cone would be worse than useless: a funnel opening towards the viewer
  // presents only its back faces.
  const a0 = cen(0), r0 = rho(0);
  // The lip is an ARC, not a full ring.  A conch this size rests with a third of
  // its flare in the sand — the rim dives to y = -3.22 m on a 21x21 plot — so
  // the full torus put 61 of its 225 vertices under the ground, measured over
  // 390 instances covering the whole 12..24 x 12..21 plot range.  The arc starts
  // where the TUBE, not its centre line, is entirely below y = 0: a constant
  // 0.774 of the ring radius under the aperture centre, since every term here
  // scales with R.  Both cut ends are therefore buried, and each is closed by a
  // disc, so none of this buys a new hole for a camera below the seabed.
  // Measured: 189 + 18 vertices against 225, and 34 below grade against 61.
  // With the plug below, the archetype loses 127 vertices an instance (-2.8%),
  // its above-grade bounding box is identical to the last float on every plot
  // size, and its front-face silhouette over 16 views changes only where the old
  // plug's rim used to poke out through the shell wall.
  const lipR = r0 * 0.985, lipT = r0 * 0.15;
  const lipP = { p: 0, s: 1, g: 0.3, d: 0.5 };
  const step = TAU / 24;                                          // the old ring's pitch
  const lipA = Math.asin(clamp((-lipT - a0[1]) / lipR, -1, 1));   // < 0
  // Snapped OUTWARD onto that pitch, so every vertex that survives lands exactly
  // where it landed on the full ring: the above-grade bounding box then matches
  // to the last float and the silhouette cannot shift by half a facet.
  // Unsnapped it moved the box 0.042 m and the silhouette 0.09% — nothing, but
  // not nothing enough to claim the shape is untouched.
  const lip0 = Math.floor(lipA / step) * step;
  const lip1 = Math.ceil((Math.PI - lipA) / step) * step;
  b.push(); b.translate(a0[0], a0[1], a0[2]);
  b.push(); b.rotZ(lip0);
  b.ringFace(lipR, lipT, lipC, lipP, 8, Math.round((lip1 - lip0) / step), lip1 - lip0);
  b.pop();
  for (const s of [1, -1]) {                 // s = +1 the start of the arc, -1 the end
    const e = s > 0 ? lip0 : lip1;
    b.push(); b.translate(Math.cos(e) * lipR, Math.sin(e) * lipR, 0);
    b.rotZ(e); b.rotX(s * Math.PI / 2);      // +Z -> off the end of the tube
    b.mesh(disc(lipT, 8), lipC, lipP); b.pop();
  }
  b.pop();
  // The plug is a fan over the whorl's OWN last ring, so the two share their rim
  // to the last float and no annulus can open up between them.  The whorl is a
  // closed tube with exactly one opening and this is what fills it.
  //
  // Every step of its history was measured.  It began as a disc at th = -0.20,
  // 1.43 m back down the tube; that much parallax opens the annulus between its
  // silhouette and the lip's inner edge, and the mouth showed the sky through it
  // — 7,987 rays of 1,089,952 taking a back face first, 7,927 of them finding no
  // front face at all, the worst direction 12.3 m2 of open mouth.  Widening it
  // instead is not an option: the disc lies in a half-plane through the axis, so
  // any radius past rho(th) breaks out through the shell wall.  Pulling it
  // forward to th = -0.05 closed the leak, but as a 20-sided closed CYLINDER:
  // 124 vertices, a quarter of them under the sand and the rest sealed inside a
  // solid nothing can enter — and its 20-gon rim stood proud of the 14-gon wall
  // it was meant to sit flush in.  Deleting just the plug from that geometry and
  // re-measuring the front-face silhouette, the stray rim was drawing 4.42 and
  // 1.39 m2 from two directions that cannot see into the mouth at all.  Standing
  // a lone disc at th = -0.05 is worse again: 0.19 m short of the rim and 0.16 m
  // narrower, it measured 334 back-face-first rays of 143,168.  The fan is 15
  // vertices, cannot poke through the wall because it IS the wall's last ring,
  // and measures 0 over 3,104,378 rays from 32 directions.
  {
    const ap = [a0[0], a0[1], a0[2]], api = [], an = [0, 0, 1];
    for (let j = 0; j < N; j++) {
      const q = surf(0, (j / N) * TAU);
      ap.push(q[0], q[1], q[2]); an.push(0, 0, 1);   // th = 0, so the ring is in XY
      api.push(0, j + 1, ((j + 1) % N) + 1);         // CCW seen from outside the mouth
    }
    const gp = new THREE.BufferGeometry();
    gp.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ap), 3));
    gp.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(an), 3));
    gp.setIndex(api);
    b.mesh(gp, 0x2b1d15, { p: 0, s: 1, g: 0.05, d: 0.3 });
  }
  // the front door stands in the aperture, on the ground.  doorArch is anchored
  // at its base, so it goes at y = 0, not at the aperture's centre height.
  b.push(); b.translate(a0[0], 0, a0[2] + 0.06);
  doorArch(b, 2.4, 3.6, 0x8a5a3a); b.pop();
  return top;
}

function towerCan(b, p, rng) {
  const r = Math.min(p.w, p.d) * 0.33, h = rng.range(13, 22);
  const col = rng.pick([0xb9c3c9, 0xd8c8a8, 0xa8bfd0, 0xcbb0b0]);
  b.push(); b.translate(0, h / 2, 0);
  b.cyl(r, r, h, 20, col, { p: 5, s: 0.7, g: 0.42, d: 0.95 }); b.pop();
  for (let i = 0; i <= 4; i++) {                 // rolling bands: ringFlat, not a raw torus
    b.push(); b.translate(0, (i / 4) * h, 0);
    b.ringFlat(r * 1.03, 0.16, tweak(col, 0, 0, -0.2), { p: 5, s: 2, g: 0.5, d: 0.9 }, 6, 20); b.pop();
  }
  b.push(); b.translate(0, h + 0.4, 0); b.cyl(r * 1.06, r * 1.06, 0.8, 20, tweak(col, 0, 0, -0.16), { p: 5, s: 1.4, g: 0.5, d: 0.9 }); b.pop();
  const floors = Math.floor(h / 3.4);
  for (let f = 1; f < floors; f++)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + f * 0.3;
      b.push(); b.translate(Math.sin(a) * r, f * 3.4 + 1.2, Math.cos(a) * r); b.rotY(a);
      porthole(b, 0.5); b.pop();
    }
  b.push(); b.translate(0, 0, r * 0.98); doorArch(b, 2.2, 3.5, 0x2e4a56); b.pop();
  const flue = rng.bool(0.6);
  if (flue) { b.push(); b.translate(0, h + 1.2, 0); chimneyPipe(b, 0.3, 3.2, 0x8a9298); b.pop(); }
  // The deck is the LID, r * 1.06 across (times the 20-gon's inradius factor,
  // or a prop's corner overhangs the flat of a segment) and 0.8 proud of the
  // drum.  The flue is the one thing already standing on it: 0.3 m of pipe plus
  // its 0.066 m cap ring.
  p.roof = {
    kind: 'disc', r: r * 1.06 * Math.cos(Math.PI / 20), top: h + 0.8,
    keepOut: flue ? [{ x: 0, z: 0, r: 0.45 }] : [],
  };
  return h;
}

function boxHouse(b, p, rng) {
  const w = Math.min(p.w, 18), d = Math.min(p.d, 16);
  const floors = rng.int(1, 2);
  const h = 4.2 + floors * 3.2;
  const col = rng.pick(PALETTE.wall);
  const trim = rng.pick(PALETTE.trim);
  const roofC = rng.pick(PALETTE.roof);
  const doorC = rng.pick([0x7a4a2c, 0x2e5a63, 0x8b3f3f, 0x3f6b4a, 0x6d3f6b]);
  const wallPat = rng.pickW([[0, 3], [2, 2.4], [3, 1.2], [9, 0.8]]);

  // plinth
  b.push(); b.translate(0, 0.35, 0);
  b.box(w + 0.9, 0.7, d + 0.9, 0xd8cdb0, { p: 4, s: 1.1, g: 0.06, d: 0.9 }); b.pop();
  // body
  b.push(); b.translate(0, 0.7 + h / 2, 0);
  b.box(w, h, d, col, { p: wallPat, s: 0.75, g: 0.08, d: 0.9 }); b.pop();
  // corner boards
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.push(); b.translate(sx * w / 2, 0.7 + h / 2, sz * d / 2);
    b.box(0.34, h, 0.34, trim, { p: 2, s: 3, g: 0.15, d: 0.6 }); b.pop();
  }
  // storey band
  if (floors > 1) {
    b.push(); b.translate(0, 0.7 + 3.9, 0);
    b.box(w + 0.35, 0.32, d + 0.35, trim, { p: 0, s: 1, g: 0.2, d: 0.5 }); b.pop();
  }
  // roof
  b.push(); b.translate(0, 0.7 + h, 0);
  gableRoof(b, w, d, rng.range(2.6, 4.0), roofC, trim, rng.bool() ? 'x' : 'z');
  b.pop();

  // Front door with a small porch canopy.  The canopy and its two posts are the
  // only parts of this archetype that reach past the plot's own front line, and
  // on three of the four road kinds that is nothing: makePlots sets setback =
  // k.w + k.walk + 1.2, so the line stands 1.2 m back from a pavement 2.3 to
  // 3.6 m wide.  ROAD_KIND.track has walk = 0, so there the 1.2 m verge is the
  // whole clearance — and measured over the full 12..24 x 12..21 range the
  // canopy reached +1.371 m past the line and the posts +1.280, i.e. 0.17 m of
  // canopy hanging over a track's carriageway at 4.8 m.  Both are pulled to
  // 0.75 of their projection on a track (measured after: +1.051 and +1.005),
  // which is the same call shopFront's awning already makes and leaves every
  // archetype in the file inside the verge on every road kind.
  const fz = d / 2 + 0.05, po = p.road === 'track' ? 0.75 : 1.0;
  b.push(); b.translate(-w * 0.20, 0.7, fz); doorArch(b, 2.3, 3.7, doorC); b.pop();
  b.push(); b.translate(-w * 0.20, 0.7 + 4.1, fz + 0.55 * po); b.rotX(-0.42);
  b.box(3.4, 0.2, 1.6 * po, roofC, { p: 9, s: 1.6, g: 0.2, d: 0.9 }); b.pop();
  for (const s of [-1, 1]) {
    // The posts have to reach the canopy they appear to carry.  A 4.0 m post
    // centred at 0.7 + 2.0 tops out at base + 4.700, while the canopy underside
    // at the post's own z sits at base + 4.936 (or 4.875 with the track's 0.75
    // projection) once rotX(-0.42) has tipped it — so each post ended 12 to 18 cm
    // short and showed a slot of daylight, on every boxHouse in town.  The
    // window is narrow at the other end too: the canopy is only 0.2 thick, so
    // its upper face at that z is base + 5.096, and a post reaching 5.200 pokes
    // out through the roof of the porch instead.  4.3 m centred at 0.7 + 2.15
    // tops out at base + 5.000 — 0.087 m into the canopy at full projection,
    // 0.138 at the track's 0.75, and 0.096 clear of punching through.
    b.push(); b.translate(-w * 0.20 + s * 1.5, 0.7 + 2.15, fz + 1.1 * po);
    b.cyl(0.11, 0.13, 4.3, 7, trim, { p: 2, s: 3, g: 0.15, d: 0.7 }); b.pop();
  }

  // windows
  const winY = [0.7 + 2.3, 0.7 + 5.6, 0.7 + 8.8];
  for (let f = 0; f < floors + 1 && winY[f] < 0.7 + h - 1.0; f++) {
    const cols = f === 0 ? [w * 0.22] : [-w * 0.26, w * 0.26];
    for (const cx of cols) {
      b.push(); b.translate(cx, winY[f], fz);
      windowSquare(b, 1.8, 1.9, trim);
      shutters(b, 1.8, 1.9, rng.pick([0x3f6b4a, 0x8b3f3f, 0x2e5a63, 0x6d3f33]));
      if (f > 0 && rng.bool(0.45)) flowerBox(b, 1.8, PALETTE.accent);
      b.pop();
    }
  }
  // side windows
  for (const s of [-1, 1]) {
    b.push(); b.translate(s * (w / 2 + 0.05), 0.7 + 2.4, 0); b.rotY(s * Math.PI / 2);
    porthole(b, 0.6); b.pop();
  }

  // chimney
  if (rng.bool(0.7)) {
    b.push(); b.translate(w * 0.28, 0.7 + h + 1.6, -d * 0.22);
    b.box(1.0, 3.2, 1.0, rng.pick([0x8a5a4a, 0x9a8878, 0x7a5a3a]), { p: 3, s: 0.8, g: 0.1, d: 1 });
    b.translate(0, 1.8, 0);
    b.box(1.25, 0.35, 1.25, 0x5f5348, { p: 4, s: 2, g: 0.1, d: 1 });
    b.pop();
  }
  return h + 0.7;
}

/** stacked shell roofs, like a little pagoda of scallop shells */
function shellPagoda(b, p, rng) {
  const r0 = Math.min(p.w, p.d) * 0.34;
  const tiers = rng.int(3, 5);
  const col = rng.pick(PALETTE.wall);
  const roofC = rng.pick([0xe89a6a, 0xf0c0d8, 0xf3c87a, 0xa8e0d0]);
  let y = 0, r = r0;
  for (let i = 0; i < tiers; i++) {
    const th = rng.range(3.0, 4.0);
    b.push(); b.translate(0, y + th / 2, 0);
    b.cyl(r * 0.92, r, th, 16, tweak(col, 0, 0, i * 0.04), { p: 0, s: 1, g: 0.1, d: 0.7 });
    b.pop();
    // scallop-shell eaves
    // The eaves get a soffit — the [0.90r, 0] point.  Without it the widest ring
    // of the scallop was an open rim 1.55*r across facing down, so from below
    // you looked up inside the roof: measured 28,462 of 143,843 hitting rays
    // taking a back face first over 24 view directions, 20,304 of them straight
    // through.  0.90, not 1.0: the drum below is r*0.92 at its top, so the
    // soffit's inner edge has to start inside it or a ring 0.35 m tall is left
    // open between the two.  That ring was a see-through slot all the way round
    // every tier — the drum stops at y + th and the eaves only began 0.35 m
    // higher — which the soffit alone does not close, because a near-level ray
    // enters under it and comes out inside the roof: 278 rays of 143,843 still
    // took a back face first, all of them at 2 deg above level, one cluster per
    // tier.  The skirt down to -0.45 (0.1 m inside the drum, which is 0.92*r
    // there) closes it.  The scallop's top rim needs nothing — it is 0.2*r wide
    // and sits inside the solid drum (or the finial cone) above it.
    b.push(); b.translate(0, y + th + 0.35, 0);
    b.mesh(lathe([[r * 0.90, -0.45], [r * 0.90, 0], [r * 1.55, 0],
      [r * 1.30, 0.55], [r * 0.85, 0.95], [r * 0.2, 1.15]], 18),
      roofC, { p: 9, s: 1.4, g: 0.25, d: 0.9 });
    b.pop();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      b.push(); b.translate(Math.cos(a) * r * 1.42, y + th + 0.42, Math.sin(a) * r * 1.42);
      b.sph(r * 0.10, tweak(roofC, 0, 0, -0.1), { p: 0, s: 1, g: 0.3, d: 0.5 }, 6, 5);
      b.pop();
    }
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + i * 0.6;
      b.push();
      b.translate(Math.sin(a) * r * 0.98, y + th * 0.55, Math.cos(a) * r * 0.98);
      b.rotY(a); porthole(b, Math.min(0.7, r * 0.18)); b.pop();
    }
    y += th + 0.9; r *= 0.86;
  }
  b.push(); b.translate(0, y + 1.2, 0);
  b.mesh(Prim.cone(r * 0.9, 2.4, 10), roofC, { p: 9, s: 1.6, g: 0.3, d: 0.9 }); b.pop();
  b.push(); b.translate(0, y + 2.8, 0);
  b.sph(0.42, 0xffd447, { p: 15, s: 1, g: 0.9, d: 0.3 }, 8, 6); b.pop();
  b.push(); b.translate(0, 0, r0 * 0.98); doorArch(b, 2.3, 3.7, 0x7a4a2c); b.pop();
  return y;
}

/* ------------------------------ dressing ---------------------------------- */

function dressPlot(b, p, rng, height) {
  // How much ground there is past the plot's own front line before the
  // carriageway.  makePlots sets setback = k.w + k.walk + 1.2, so the line
  // stands 1.2 m back from the pavement — and ROAD_KIND.track has walk = 0, so
  // on a track that 1.2 m is all of it.  Measured, the dressing was the worst
  // offender of anything on a track plot: a bin at p.d/2 + 2.4 with a 0.6 m
  // radius reached 3.00 m past the line and a crate 3.14 m, i.e. 1.94 m into
  // the roadway, on all ~40 track plots a town lays rather than on the ~1 that
  // draws a shopFront.  Every street-edge piece is now held inside `room`.
  const room = p.road === 'track' ? 1.2 : 3.5;
  // low garden wall / picket fence along the street edge
  if (rng.bool(0.35)) {
    const w = p.w * 0.9, z = p.d / 2 + Math.min(1.4, room - 0.1);
    const n = Math.floor(w / 1.1);
    const c = rng.pick([0xfdf6e6, 0xd8c8a8, 0x8fd3c7]);
    for (let i = 0; i <= n; i++) {
      const x = -w / 2 + (i / n) * w;
      if (Math.abs(x) < 1.8) continue;
      b.push(); b.translate(x, 0.7, z); b.box(0.18, 1.4, 0.18, c, { p: 2, s: 3, g: 0.1, d: 0.8 }); b.pop();
    }
    b.push(); b.translate(0, 1.15, z); b.box(w, 0.14, 0.14, c, { p: 2, s: 3, g: 0.1, d: 0.8 }); b.pop();
  }
  // mailbox
  if (rng.bool(0.4)) {
    const x = p.w * 0.36, z = p.d / 2 + Math.min(1.6, room - 0.3);
    b.push(); b.translate(x, 0.7, z);
    b.box(0.14, 1.4, 0.14, 0x7a5a3a, { p: 2, s: 3, g: 0.1, d: 0.8 });
    b.translate(0, 0.9, 0); b.rotZ(Math.PI / 2);
    b.cyl(0.26, 0.26, 0.66, 10, rng.pick(PALETTE.accent), { p: 5, s: 2, g: 0.5, d: 0.7 });
    b.pop();
  }
  // rubbish bin / crate / barrel clutter
  const clutter = rng.int(0, 2);
  for (let i = 0; i < clutter; i++) {
    const x = rng.range(-p.w * 0.42, p.w * 0.42);
    const z = p.d / 2 + Math.min(rng.range(0.8, 2.4), room - 0.75);   // 0.75: the crate's half-diagonal
    b.push(); b.translate(x, 0, z); b.rotY(rng.range(0, TAU));
    if (rng.bool(0.5)) {
      b.translate(0, 0.6, 0); b.cyl(0.55, 0.48, 1.2, 12, 0x5f6d74, { p: 5, s: 1.6, g: 0.4, d: 0.9 });
      b.translate(0, 0.68, 0); b.cyl(0.6, 0.6, 0.16, 12, 0x49555b, { p: 5, s: 2, g: 0.5, d: 0.9 });
    } else {
      b.translate(0, 0.5, 0); b.box(1.05, 1.0, 1.05, 0xa37b4a, { p: 2, s: 2.4, g: 0.1, d: 1 });
    }
    b.pop();
  }
  void height;
}

/* ------------------------------ dispatcher -------------------------------- */

const ARCH = [
  { fn: anchorHouse, w: { downtown: 1.0, conch: 1.4, outskirts: 1.2, krusty: 1.0 } },
  { fn: coralTube, w: { downtown: 2.4, conch: 1.2, outskirts: 1.0 } },
  { fn: tikiHouse, w: { downtown: 0.8, conch: 1.0, outskirts: 1.5, jellyfish: 2.0 } },
  { fn: shopFront, w: { downtown: 3.4, krusty: 2.0, gooLagoon: 1.6, outskirts: 0.6 } },
  { fn: hullHouse, w: { downtown: 1.0, conch: 1.4, outskirts: 1.4, gooLagoon: 1.6 } },
  { fn: barrelHouse, w: { downtown: 0.8, conch: 1.0, outskirts: 1.2, industrial: 2.2 } },
  { fn: bottleHouse, w: { downtown: 1.0, outskirts: 0.8, industrial: 1.4 } },
  { fn: shellHouse, w: { downtown: 0.7, conch: 1.3, outskirts: 1.1, gooLagoon: 1.4 } },
  { fn: towerCan, w: { downtown: 2.0, industrial: 2.6, outskirts: 0.5 } },
  { fn: boxHouse, w: { downtown: 1.6, acres: 3.2, outskirts: 2.0, kelpForest: 1.6, rockBottom: 1.2 } },
  { fn: shellPagoda, w: { downtown: 1.4, acres: 1.2, reef: 2.6, outskirts: 1.0, mariner: 1.6 } },
];

export function buildPlot(b, plot, rng, signMaker) {
  const weights = ARCH.map(a => [a.fn, (a.w[plot.district] ?? a.w.outskirts ?? 0.5)]);
  const fn = rng.pickW(weights);
  plot.arch = fn.name;      // recorded so a specific archetype can be found and inspected
  b.identity();
  b.translate(plot.x, plot.y - 0.15, plot.z);
  b.rotY(plot.angle);
  plot.roof = null;                 // an archetype may declare a round roof
  const h = fn(b, plot, rng, signMaker) || 10;
  b.identity();
  b.translate(plot.x, plot.y - 0.15, plot.z);
  b.rotY(plot.angle);
  dressPlot(b, plot, rng, h);
  // An archetype that declared a roof deck is one that can carry clutter, so the
  // list of three names this used to test is now the declaration itself.
  if (plot.roof && rng.bool(0.7)) {
    b.identity();
    b.translate(plot.x, plot.y - 0.15, plot.z);
    b.rotY(plot.angle);
    roofClutter(b, plot.roof, rng);
  }
  plot.height = h;
  return h;
}

export { porthole, windowSquare, doorArch, awning, chimneyPipe };

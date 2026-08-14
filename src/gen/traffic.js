// ---------------------------------------------------------------------------
//  Traffic and pedestrians.
//
//  A directed lane graph is derived from the road network.  Every lane is
//  offset to the RIGHT of its travel direction, so a→b and b→a are separate
//  lanes on opposite sides of the carriageway and everyone drives on the right.
//  Agents steer toward a look-ahead point on their route, which rounds the
//  corners automatically and keeps them inside the lane through junctions.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { Builder, Prim, lathe, warp, ribbon, slab } from '../core/builder.js';
import { TAU, clamp, lerp } from '../core/rng.js';

/* ============================== lane network ============================== */

/** right-hand normal of a direction in the XZ plane */
function rightOf(dx, dz) { return { x: -dz, z: dx }; }

export function buildLaneNetwork(world, city, { walk = false } = {}) {
  const { nodes, edges, ROAD_KIND } = city;
  const lanes = [];
  const out = nodes.map(() => []);

  for (const e of edges) {
    const k = ROAD_KIND[e.kind];
    if (walk && k.walk <= 0) continue;
    const A = nodes[e.a], B = nodes[e.b];
    const len = Math.hypot(B.x - A.x, B.z - A.z);
    if (len < 8) continue;

    for (const [from, to] of [[e.a, e.b], [e.b, e.a]]) {
      const P = nodes[from], Q = nodes[to];
      const dx = (Q.x - P.x) / len, dz = (Q.z - P.z) / len;
      const r = rightOf(dx, dz);
      // carriageway: half-way between centre line and kerb
      // pavement: out past the kerb
      const off = walk ? (k.w + k.walk * 0.55) : (k.w * 0.5);
      const id = lanes.length;
      lanes.push({
        id, from, to, kind: e.kind,
        ax: P.x + r.x * off, az: P.z + r.z * off,
        bx: Q.x + r.x * off, bz: Q.z + r.z * off,
        dx, dz, len, off,
      });
      out[from].push(id);
    }
  }
  return { lanes, out, nodes };
}

/* ================================= agents ================================= */

const _v = new THREE.Vector3();

class Agent {
  constructor(net, world, opts) {
    this.net = net;
    this.world = world;
    this.speed = opts.speed;
    this.cruise = opts.speed;
    this.turnRate = opts.turnRate ?? 2.2;
    this.lookAhead = opts.lookAhead ?? 7;
    this.ride = opts.ride ?? 0.4;
    this.radius = opts.radius ?? 2.2;
    this.route = [];
    this.wp = 0;
    this.lane = null;
    this.x = 0; this.z = 0; this.y = 0;
    this.heading = 0;
    this.bank = 0;
    this.pitch = 0;
    this.alive = true;
  }

  spawn(rng) {
    const { lanes } = this.net;
    for (let tries = 0; tries < 60; tries++) {
      const l = lanes[(rng.next() * lanes.length) | 0];
      if (!l) break;
      const t = rng.next();
      const x = lerp(l.ax, l.bx, t), z = lerp(l.az, l.bz, t);
      if (!this.world) break;
      this.lane = l;
      this.x = x; this.z = z;
      this.heading = Math.atan2(l.dx, l.dz);
      this.route = [{ x: l.bx, z: l.bz }];
      this.wp = 0;
      this._extend(rng, 5);
      this.y = this.world.height(x, z) + this.ride;
      return true;
    }
    return false;
  }

  _extend(rng, count = 1) {
    for (let c = 0; c < count; c++) {
      const l = this.lane;
      if (!l) return;
      const options = this.net.out[l.to];
      if (!options || !options.length) { this.lane = null; return; }
      // never immediately double back unless it is a dead end
      let picks = options.filter(id => this.net.lanes[id].to !== l.from);
      if (!picks.length) picks = options;
      const next = this.net.lanes[picks[(rng.next() * picks.length) | 0]];
      // entry point of the next lane, then its far end
      this.route.push({ x: next.ax, z: next.az });
      this.route.push({ x: next.bx, z: next.bz });
      this.lane = next;
    }
  }

  step(dt, rng, blockers) {
    if (!this.lane) { this.alive = false; return; }

    // advance the look-ahead target
    const L = this.lookAhead + this.speed * 0.35;
    while (this.wp < this.route.length - 1 &&
      Math.hypot(this.route[this.wp].x - this.x, this.route[this.wp].z - this.z) < L) this.wp++;
    if (this.route.length - this.wp < 4) this._extend(rng, 3);
    if (this.route.length > 64) { this.route.splice(0, 32); this.wp = Math.max(0, this.wp - 32); }

    const tgt = this.route[Math.min(this.wp, this.route.length - 1)];
    const desired = Math.atan2(tgt.x - this.x, tgt.z - this.z);
    let d = desired - this.heading;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    const maxTurn = this.turnRate * dt;
    const turn = clamp(d, -maxTurn, maxTurn);
    this.heading += turn;
    this.bank = lerp(this.bank, clamp(-turn / Math.max(dt, 1e-3) * 0.16, -0.32, 0.32), 0.12);

    // slow for whatever is directly ahead, and for sharp corners
    let target = this.cruise * (1 - Math.min(0.55, Math.abs(d) * 0.75));
    if (blockers) {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      for (const o of blockers) {
        if (o === this) continue;
        const ox = o.x - this.x, oz = o.z - this.z;
        const along = ox * fx + oz * fz;
        if (along < 0.5 || along > 11) continue;
        const side = Math.abs(ox * fz - oz * fx);
        if (side > this.radius * 1.5) continue;
        target = Math.min(target, o.speed * 0.82 * (along / 11));
      }
    }
    this.speed += clamp(target - this.speed, -14 * dt, 5 * dt);
    this.speed = Math.max(0, this.speed);

    const v = this.speed * dt;
    this.x += Math.sin(this.heading) * v;
    this.z += Math.cos(this.heading) * v;

    const g = this.world.height(this.x, this.z);
    // The ride height is followed softly so vehicles do not twitch over the
    // paving, but the lag is about nine frames and on the Sand Mountain and
    // trench grades that is enough to bury one.  Measured over 70 boatmobiles:
    // one at (1030, -845), pitch -0.497 rad (a 28 degree slope), sat 0.24 m
    // BELOW the terrain, i.e. buried to the gunwale.  Smoothed as before, then
    // clamped, so the suspension may lag upward but can never sink.
    this.y = Math.max(g + this.ride * 0.95,
      lerp(this.y, g + this.ride, 1 - Math.pow(0.001, dt)));
    // pitch with the gradient so vehicles climb the trench road convincingly
    const ahead = this.world.height(this.x + Math.sin(this.heading) * 3,
      this.z + Math.cos(this.heading) * 3);
    this.pitch = lerp(this.pitch, Math.atan2(g - ahead, 3), 0.15);
  }

  writeMatrix(m, scale = 1) {
    _v.set(this.x, this.y, this.z);
    m.makeRotationY(this.heading);
    const rx = new THREE.Matrix4().makeRotationX(this.pitch);
    const rz = new THREE.Matrix4().makeRotationZ(this.bank);
    m.multiply(rx).multiply(rz);
    if (scale !== 1) m.scale(new THREE.Vector3(scale, scale, scale));
    m.setPosition(_v);
  }
}

/* ============================== boatmobiles =============================== */

/**
 * A rectangular cross-section swept along +Z.  Each station is
 * `{ z, x0, x1, y0, y1 }` and the strip comes out as four quad runs plus end
 * caps, so it tracks a curve exactly instead of stepping.
 *
 * Runs of separate boxes size themselves from the value at each box's CENTRE
 * and lag a rising curve by half a segment.  That is exactly how the old
 * fore-deck ended up 0.157 half-wide standing over a bow the hull had already
 * closed to 0.084 — a cream tongue hanging off the stem with nothing under it.
 *
 * Winding rule used below: a quad run whose two per-station vertices are P0
 * then P1 faces  zhat x (P1 - P0).
 */
function sweepBox(b, st, col, p) {
  const pos = [], uv = [], idx = [];
  const N = st.length;
  const run = (pick) => {
    const base = pos.length / 3;
    for (let i = 0; i < N; i++) {
      const q = pick(st[i]);
      for (let k = 0; k < 2; k++) { pos.push(q[k][0], q[k][1], st[i].z); uv.push(k, st[i].z * 0.6); }
    }
    for (let i = 0; i < N - 1; i++) {
      const a = base + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  };
  run(s => [[s.x0, s.y1], [s.x1, s.y1]]);   // top     -> +Y
  run(s => [[s.x1, s.y0], [s.x0, s.y0]]);   // bottom  -> -Y
  run(s => [[s.x1, s.y1], [s.x1, s.y0]]);   // +X side
  run(s => [[s.x0, s.y0], [s.x0, s.y1]]);   // -X side
  for (const end of [0, N - 1]) {
    const s = st[end], base = pos.length / 3;
    for (const q of [[s.x0, s.y1], [s.x1, s.y1], [s.x1, s.y0], [s.x0, s.y0]]) {
      pos.push(q[0], q[1], s.z); uv.push(0, 0);
    }
    if (end === 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);   // -Z
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);             // +Z
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.identity();
  return b.mesh(g, col, p);
}

/**
 * The Bikini Bottom boatmobile — and, with kind === 'bus', the boat-bus.
 *
 * Both are the same boat: a swept hull with a rockered banana keel and rounded
 * sections, a flat transom closing the stern, a continuous rubbing strake on
 * the real sheer line, and a deck that follows the hull's own taper.  The car
 * gets an open cockpit on that deck; the bus gets a passenger cabin — window
 * band down each side, folding door on the kerb side, destination board over
 * the windscreen, benches, grab rails and a roof the length of the cabin.
 *
 * Agent.ride is 0.42 and the carriageway sits at terrain + 0.40, so the
 * instance origin lands 0.02 above the tarmac: the ROAD is y = -0.02 here.
 * The wheels are the only things allowed to reach it and nothing may go under.
 */
function boatCarGeometry(kind = 'car') {
  const b = new Builder('car');
  const bus = kind === 'bus';
  const LONG = bus ? 2.0 : 1;
  const BEAM = 2.4;                // full width amidships
  const LEN = 5.4 * LONG;          // stem to transom
  const DEPTH = 1.05;              // keel to sheer
  const BASE = 1.30;               // sheer height above the road

  // ---- hull section helpers, shared by the sweep and every fitting ----
  // t: 0 transom -> 1 stem
  const halfBeam = (t) => {
    const bow = 1 - Math.pow(Math.max(0, t - 0.58) / 0.42, 1.5) * 0.93;
    const stern = 1 - Math.pow(Math.max(0, 0.10 - t) / 0.10, 2) * 0.10;
    return (BEAM * 0.5) * bow * stern;
  };
  // sheer line: rises toward the bow
  const sheer = (t) => Math.pow(Math.max(0, t - 0.45) / 0.55, 2) * 0.46;
  // rockered keel: deepest amidships, lifting at both ends
  const keel = (t) => DEPTH * (0.35 + 0.65 * Math.sin(Math.min(1, Math.max(0, (t - 0.02) / 0.96)) * Math.PI) ** 0.7);
  const zAt = (t) => (t - 0.5) * LEN;
  /** world y of the shell at |x| = a * halfBeam(t) — for seating fittings ON it */
  const hullY = (t, a) => BASE + sheer(t) - Math.sqrt(Math.max(0, 1 - a * a)) * keel(t);

  /* ---- hull shell ---- */
  {
    const RINGS = 22, SIDE = 11;
    const pos = [], nrm = [], uv = [], idx = [];
    for (let i = 0; i < RINGS; i++) {
      const t = i / (RINGS - 1);
      const hb = halfBeam(t), ys = sheer(t), dep = keel(t), z = zAt(t);
      for (let s = 0; s < SIDE; s++) {
        const u = s / (SIDE - 1);
        const a = u * 2 - 1;                       // -1 port sheer .. +1 stbd sheer
        const x = a * hb;
        const y = -Math.sqrt(Math.max(0, 1 - a * a)) * dep + ys;
        pos.push(x, y, z);
        const nx = a / Math.max(hb, 1e-3);
        const ny = Math.sqrt(Math.max(0, 1 - a * a)) / Math.max(dep, 1e-3);
        const l = Math.hypot(nx, ny) || 1;
        nrm.push(nx / l, -ny / l, 0);
        uv.push(u, t * 3);
      }
    }
    for (let i = 0; i < RINGS - 1; i++)
      for (let s = 0; s < SIDE - 1; s++) {
        const a = i * SIDE + s, c = a + SIDE;
        idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    b.identity(); b.translate(0, BASE, 0);
    b.mesh(g, 0xffffff, { p: 2, s: 1.7, g: 0.42, d: 0.55, t: 1 });
  }

  /* ---- transom: a flat plate on the exact stern section ---- */
  {
    const t = 0, hb = halfBeam(t), dep = keel(t), ys = sheer(t);
    const N = 11, pos = [], idx = [];
    pos.push(0, ys, 0);                                    // fan centre at the sheer
    for (let s = 0; s < N; s++) {
      const a = (s / (N - 1)) * 2 - 1;
      pos.push(a * hb, -Math.sqrt(Math.max(0, 1 - a * a)) * dep + ys, 0);
    }
    for (let s = 1; s < N; s++) idx.push(0, s + 1, s);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(new Array((N + 1) * 2).fill(0)), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    b.identity(); b.translate(0, BASE, zAt(0) - 0.01);
    b.mesh(g, 0xffffff, { p: 2, s: 2.0, g: 0.42, d: 0.6, t: 1 });
  }

  /* ---- shared surface kits ---- */
  const BODY = { p: 0, s: 1, g: 0.35, d: 0.45, t: 1 };   // takes the instance colour
  const TRIM = { p: 0, s: 1, g: 0.5, d: 0.35, t: 0 };
  const DECK = { p: 2, s: 2.6, g: 0.2, d: 0.85, t: 0 };
  const GLASS = { p: 15, s: 1, g: 0.9, d: 0.2, t: 0 };
  const METAL = { p: 5, s: 2.4, g: 0.55, d: 0.85, t: 0 };
  const WOOD = { p: 2, s: 3, g: 0.15, d: 0.9, t: 0 };

  /* ---- rubbing strake, swept along the real sheer line.
         It was 20 loose beads of r = 0.052 at 0.284 spacing, i.e. 0.18 m of
         empty gap between each — 63% of the "rail" was air and it read as a
         string of pearls rather than a strake.  One swept section instead,
         which is also 4x cheaper than the beads it replaces. ---- */
  for (const s of [-1, 1]) {
    const N = bus ? 40 : 24, st = [];
    for (let i = 0; i <= N; i++) {
      const t = 0.005 + 0.99 * i / N, hb = halfBeam(t), y = BASE + sheer(t);
      st.push({ z: zAt(t), x0: s * hb - 0.055, x1: s * hb + 0.055, y0: y - 0.055, y1: y + 0.055 });
    }
    sweepBox(b, st, 0xf6efd8, TRIM);
  }

  /* ---- deck.  Inset 0.05 from the shell so the strake is always the widest
         thing on the boat, and 0.045 below the sheer so it tucks under it. ---- */
  const deck = (ta, tb, N) => {
    const st = [];
    for (let i = 0; i <= N; i++) {
      const t = ta + (tb - ta) * i / N;
      const hw = Math.max(0.03, halfBeam(t) - 0.05);
      const y = BASE + sheer(t) - 0.045;
      st.push({ z: zAt(t), x0: -hw, x1: hw, y0: y - 0.10, y1: y });
    }
    sweepBox(b, st, 0xd8c8a8, DECK);
  };

  /* =============================== the bus ================================ */
  if (bus) {
    const CT0 = 0.05, CT1 = 0.80;              // cabin extent along t
    // Sides run parallel to t = 0.52 then follow the bow in, so the skin is
    // always inside the shell: at t = 0.80 the cabin is 0.70 half-wide against
    // a hull half beam of 0.777, and at t = 0.05 it is 0.95 against 1.176.
    const cab = (t) => 0.95 - Math.max(0, t - 0.52) * (0.25 / 0.28);
    const SILL = BASE + 0.58;                  // 1.88
    const HEAD = BASE + 1.48;                  // 2.78
    const RTOP = HEAD + 0.13;                  // 2.91
    const NST = 18;
    const cabSt = (fn) => {
      const st = [];
      for (let i = 0; i <= NST; i++) st.push(fn(CT0 + (CT1 - CT0) * i / NST));
      return st;
    };

    deck(0.015, 0.965, 22);

    for (const s of [-1, 1]) {
      // body side, sheer to sill.  y0 dips 0.16 under the sheer so the panel is
      // buried in the deck slab everywhere instead of leaving a slot forward,
      // where sheer() has climbed to 0.186 by t = 0.80.
      sweepBox(b, cabSt(t => {
        const x = s * cab(t);
        return { z: zAt(t), x0: x - 0.045, x1: x + 0.045, y0: BASE + sheer(t) - 0.16, y1: SILL };
      }), 0xffffff, BODY);
      // window band
      sweepBox(b, cabSt(t => {
        const x = s * (cab(t) - 0.02);
        return { z: zAt(t), x0: x - 0.03, x1: x + 0.03, y0: SILL, y1: HEAD };
      }), 0x9fd8ea, GLASS);
      // Waist rail under the glass, standing 0.02 proud of the body side.
      // It has to break for the doorway: the rail runs |x| 0.675..1.005 and the
      // door reveal and leaves occupy |x| 0.846..0.978, so a continuous sweep
      // drove the rail straight across the door on the kerb side.  Split into
      // two runs that stop either side of the 0.88 m opening at t = 0.6594.
      const railSt = (t0, t1) => {
        const st = [];
        for (let i = 0; i <= NST; i++) st.push(rail(t0 + (t1 - t0) * i / NST));
        return st;
      };
      const rail = (t) => {
        const x = s * (cab(t) + 0.015);
        return { z: zAt(t), x0: x - 0.04, x1: x + 0.04, y0: SILL - 0.11, y1: SILL + 0.02 };
      };
      if (s < 0) {
        const DT = 0.055;                      // half the doorway, in t
        sweepBox(b, railSt(CT0, 0.6594 - DT), 0xf6efd8, TRIM);
        sweepBox(b, railSt(0.6594 + DT, CT1), 0xf6efd8, TRIM);
      } else {
        sweepBox(b, railSt(CT0, CT1), 0xf6efd8, TRIM);
      }
    }

    // roof, running the whole cabin with a 0.07 overhang each side and a longer
    // one fore and aft (t 0.03 .. 0.833 => z -5.08 .. +3.60 of a 10.8 m hull)
    {
      const N = 20, st = [];
      for (let i = 0; i <= N; i++) {
        const t = 0.03 + (0.833 - 0.03) * i / N, hw = cab(t) + 0.07;
        st.push({ z: zAt(t), x0: -hw, x1: hw, y0: HEAD, y1: RTOP });
      }
      sweepBox(b, st, 0xf6efd8, { p: 0, s: 1, g: 0.4, d: 0.4, t: 0 });
    }

    // pillars between the window bays
    for (let i = 0; i <= 8; i++) {
      const t = CT0 + (CT1 - CT0) * i / 8;
      for (const s of [-1, 1]) {
        b.identity(); b.translate(s * cab(t), (SILL + HEAD) / 2, zAt(t));
        b.box(0.10, HEAD - SILL + 0.10, 0.11, 0xffffff, BODY);
      }
    }

    /* ---- folding door.  Lanes are offset to the RIGHT of travel and travel
           is +Z, so rightOf(0,1) = (-1,0): the kerb is -X and the driver sits
           on +X. ---- */
    // t = 0.6594 puts the 0.88 m opening exactly in the bay between the
    // pillars at z = 1.215 and z = 2.228, and leaves 0.13 m of clearance to
    // the shell (door skin |x| 0.978 against halfBeam 1.108).
    {
      const t = 0.6594, hw = cab(t), z = zAt(t), y0 = BASE + sheer(t) + 0.02;
      const yc = (y0 + HEAD) / 2, x = -(hw + 0.02);
      b.identity(); b.translate(x - 0.03, yc, z);
      b.box(0.06, HEAD - y0 + 0.06, 0.88, 0x2f3640, METAL);          // reveal
      for (const dz of [-0.20, 0.20]) {
        b.identity(); b.translate(x - 0.075, yc, z + dz);
        b.box(0.06, HEAD - y0, 0.39, 0xf6efd8, TRIM);                // leaf
        b.identity(); b.translate(x - 0.115, HEAD - 0.42, z + dz);
        b.box(0.035, 0.62, 0.28, 0x9fd8ea, GLASS);                   // light
      }
    }

    /* ---- bow end: nose panel, raked windscreen, destination board ---- */
    {
      const hw = cab(CT1), z = zAt(CT1), dk = BASE + sheer(CT1) - 0.045;   // 1.441
      b.identity(); b.translate(0, (dk + SILL) / 2 + 0.03, z + 0.07);
      b.box(hw * 2 + 0.09, SILL - dk + 0.12, 0.14, 0xffffff, BODY);
      // screen centre 2.35 / rake -0.26 puts its bottom edge at y 1.925,
      // z 3.373 — inside the nose panel, which spans y 1.41..1.97, z 3.24..3.38
      b.identity(); b.translate(0, BASE + 1.05, z + 0.02); b.rotX(-0.26);
      b.box(hw * 1.88, 0.88, 0.05, 0x9fd8ea, GLASS);
      for (const s of [-1, 1]) {
        b.identity(); b.translate(s * hw * 0.94, BASE + 1.05, z + 0.02); b.rotX(-0.26);
        b.box(0.09, 0.94, 0.09, 0xffffff, BODY);
      }
      b.identity(); b.translate(0, BASE + 1.05, z + 0.02); b.rotX(-0.26);
      b.translate(0, 0.49, 0); b.box(hw * 2 + 0.06, 0.10, 0.10, 0xffffff, BODY);
      // board hangs off the roof's front overhang: its top (2.80) is inside the
      // roof slab (2.78..2.91) so it is carried, not floating
      b.identity(); b.translate(0, HEAD - 0.13, zAt(0.825));
      b.box(1.24, 0.30, 0.09, 0x2b3038, METAL);
      b.identity(); b.translate(0, HEAD - 0.13, zAt(0.825) + 0.050);
      b.box(1.06, 0.18, 0.02, 0xf3e6b0, { p: 0, s: 1, g: 0.5, d: 0.2, t: 0 });
    }

    /* ---- stern end of the cabin ---- */
    {
      const hw = cab(CT0), z = zAt(CT0), dk = BASE - 0.045;
      b.identity(); b.translate(0, (dk + SILL) / 2, z - 0.06);
      b.box(hw * 2 + 0.09, SILL - dk + 0.06, 0.12, 0xffffff, BODY);
      // 1.86 * hw and y 1.90..2.70 so the pane laps onto the rear pillars
      // (|x| 0.867) and onto the panel below it (top 1.910) — at 1.70 * hw it
      // left a 0.06 x 0.79 slot open on each side of the glass
      b.identity(); b.translate(0, BASE + 1.00, z - 0.055);
      b.box(hw * 1.86, 0.80, 0.05, 0x9fd8ea, GLASS);
      b.identity(); b.translate(0, HEAD - 0.02, z - 0.055);
      b.box(hw * 2 + 0.06, 0.12, 0.10, 0xffffff, BODY);
      for (const s of [-1, 1]) {
        b.identity(); b.translate(s * hw * 0.96, BASE + 1.03, z - 0.055);
        b.box(0.09, 0.98, 0.09, 0xffffff, BODY);
      }
    }

    /* ---- benches down each side.  Cushion 1.65..1.79, backrest 1.78..2.26,
           riser 1.23..1.71: each laps the next, and the cushion's outer edge
           (0.91) laps into the body side (inner face 0.9075 aft) so the seat
           is carried by the wall instead of hanging 0.05 clear of it.  The
           backrest top stands 0.38 above the sill, so it shows through the
           window band (1.88..2.78) from outside. ---- */
    for (const s of [-1, 1]) {
      b.identity(); b.translate(s * 0.61, BASE + 0.42, -1.90);
      b.box(0.60, 0.14, 5.40, 0x8a5a3a, WOOD);
      b.identity(); b.translate(s * 0.855, BASE + 0.72, -1.90);
      b.box(0.11, 0.48, 5.40, 0x6d4a2c, WOOD);
      b.identity(); b.translate(s * 0.335, BASE + 0.17, -1.90);
      b.box(0.09, 0.48, 5.40, 0x6d4a2c, WOOD);
      // grab rail under the roof, plus stanchions all the way down to the deck
      // (whose top is 1.255 amidships, so a foot at BASE = 1.30 floated 4.5 cm)
      // The rail has to STOP at the rear pane, whose front face is z = -4.890.
      // Centred on zAt(0.40) at LEN * 0.72 its aft end landed at -4.968: it ran
      // straight through the glass and left 0.028 of tube sticking out of the
      // back window on each side, in open air (the stern panel tops out at
      // 1.910 and the header starts at 2.700, so nothing hid it).
      const rA = -4.88, rF = zAt(0.40) + LEN * 0.36;   // -4.88 .. +2.808
      b.identity(); b.translate(s * 0.60, HEAD - 0.20, (rA + rF) / 2); b.rotX(Math.PI / 2);
      b.cyl(0.045, 0.045, rF - rA, 6, 0xd8dde0, { p: 5, s: 2, g: 0.7, d: 0.5, t: 0 });
      for (const zz of [-3.7, -1.4, 0.9, 2.6]) {
        b.identity(); b.translate(s * 0.60, (BASE - 0.08 + HEAD - 0.20) / 2, zz);
        b.cyl(0.042, 0.042, HEAD - 0.20 - BASE + 0.08, 6, 0xd8dde0, { p: 5, s: 2, g: 0.7, d: 0.5, t: 0 });
      }
    }

    /* ---- driver, on +X ---- */
    {
      const z = 2.50;
      // pedestal first: the deck top at this station is 1.376, so a cushion
      // face at 1.69 needs something under it
      b.identity(); b.translate(0.44, BASE + 0.28, z);
      b.box(0.30, 0.44, 0.34, 0x6d4a2c, WOOD);
      b.identity(); b.translate(0.44, BASE + 0.46, z);
      b.box(0.52, 0.14, 0.52, 0x8a5a3a, WOOD);
      b.identity(); b.translate(0.44, BASE + 0.78, z - 0.24);
      b.box(0.52, 0.50, 0.12, 0x6d4a2c, WOOD);
      b.identity(); b.translate(0.44, BASE + 0.92, z + 0.62); b.rotX(-0.36);
      b.ringFace(0.19, 0.035, 0x2b2b2f, { p: 0, s: 1, g: 0.6, d: 0.3, t: 0 }, 6, 14);
      b.identity(); b.translate(0.44, BASE + 0.80, z + 0.68); b.rotX(-0.36);
      b.cyl(0.04, 0.04, 0.26, 6, 0x2b2b2f, { p: 0, s: 1, g: 0.6, d: 0.3, t: 0 });
    }
  }

  /* =============================== the car ================================ */
  if (!bus) {
    const c0 = 0.20, c1 = 0.74;                     // cockpit extent along t
    deck(0.015, c0, 5);
    deck(c1, 0.965, 9);

    // cockpit floor, swept on the same taper as the coaming so its edge always
    // laps the coaming's inner face.  A constant 1.35 * halfBeam(0.47) box left
    // the floor 0.17 short of the lining at t = 0.47 and, being single sided,
    // that gap looked straight through the boat.
    const well = (t) => halfBeam(t) * 0.82;
    {
      const st = [];
      for (let i = 0; i <= 9; i++) {
        const t = c0 + (c1 - c0) * i / 9, hw = well(t);
        st.push({ z: zAt(t), x0: -hw, x1: hw, y0: BASE - 0.35, y1: BASE - 0.25 });
      }
      sweepBox(b, st, 0xd8c8a8, DECK);
    }
    // coaming / well lining, swept so it follows the sheer instead of stepping
    // in ten flat boxes, and carried down to the floor
    for (const s of [-1, 1]) {
      const st = [];
      for (let i = 0; i <= 9; i++) {
        const t = c0 + (c1 - c0) * i / 9, x = s * well(t), y = BASE + sheer(t);
        st.push({ z: zAt(t), x0: x - 0.05, x1: x + 0.05, y0: BASE - 0.26, y1: y + 0.17 });
      }
      sweepBox(b, st, 0xf6efd8, TRIM);
    }
    for (const t of [c0, c1]) {
      const y1 = BASE + sheer(t) + 0.17, y0 = BASE - 0.26;
      b.identity(); b.translate(0, (y0 + y1) / 2, zAt(t));
      b.box(well(t) * 2 + 0.10, y1 - y0, 0.10, 0xf6efd8, TRIM);
    }

    // bench, backrest, console.  The cushion is 0.24 deep so its underside
    // (1.01) laps the cockpit floor top (1.05) instead of floating 4 cm over it
    b.identity(); b.translate(0, BASE - 0.17, zAt(0.34));
    b.box(BEAM * 0.60, 0.24, 0.62, 0x8a5a3a, WOOD);
    b.identity(); b.translate(0, BASE + 0.10, zAt(0.27));
    b.box(BEAM * 0.60, 0.50, 0.14, 0x6d4a2c, WOOD);
    b.identity(); b.translate(0, BASE - 0.06, zAt(0.55));
    b.box(BEAM * 0.52, 0.42, 0.20, 0xf6efd8, { p: 0, s: 1, g: 0.4, d: 0.4, t: 0 });
    b.identity(); b.translate(0, BASE + 0.14, zAt(0.545)); b.rotX(-0.42);
    b.ringFace(0.21, 0.04, 0x2b2b2f, { p: 0, s: 1, g: 0.6, d: 0.3, t: 0 }, 6, 14);
    b.identity(); b.translate(0, BASE + 0.02, zAt(0.552)); b.rotX(-0.42);
    b.cyl(0.04, 0.04, 0.22, 6, 0x2b2b2f, { p: 0, s: 1, g: 0.6, d: 0.3, t: 0 });

    /* ---- windscreen.  The old one put a SOLID cream panel 0.50 x hb*2.0
           directly behind a 0.42 x hb*1.9 pane, 1.5 cm apart, so the window was
           an opaque white board from every angle.  Glass plus a real surround
           of four bars now. ---- */
    {
      const hb = well(c1), ys = sheer(c1), z = zAt(c1);
      const W = hb * 1.9, H = 0.44;
      // 0.22 above the sheer, not 0.26: the bottom rail then bottoms out at
      // 1.363, under the foredeck top of 1.399, instead of 4.5 mm clear of it
      const put = (dx, dy, w, h) => {
        b.identity(); b.translate(0, BASE + ys + 0.22, z + 0.07); b.rotX(-0.34);
        b.translate(dx, dy, 0); b.box(w, h, 0.07, 0xf6efd8, TRIM);
      };
      b.identity(); b.translate(0, BASE + ys + 0.22, z + 0.07); b.rotX(-0.34);
      b.box(W, H, 0.04, 0xbfe9f5, GLASS);
      put(0, H / 2 + 0.035, W + 0.14, 0.07);
      put(0, -H / 2 - 0.035, W + 0.14, 0.07);
      put(W / 2 + 0.035, 0, 0.07, H + 0.14);
      put(-W / 2 - 0.035, 0, 0.07, H + 0.14);
    }

    /* ---- outboard, actually clamped to the transom.  The old cowling was
           centred at z = zAt(0) - 0.26 and 0.34 deep, so its forward face
           stopped 0.09 CLEAR of the transom — a dark box and a black cylinder
           hanging in space behind the boat, prop reaching down to y = 0.51. ---- */
    const zT = zAt(0);
    b.identity(); b.translate(0, BASE + 0.02, zT - 0.09);
    b.box(0.26, 0.34, 0.24, 0x455058, METAL);                        // clamp bracket
    b.identity(); b.translate(0, BASE + 0.18, zT - 0.20);
    b.box(0.40, 0.52, 0.30, 0x455058, METAL);                        // cowling
    b.identity(); b.translate(0, BASE - 0.30, zT - 0.20);
    b.cyl(0.085, 0.085, 0.44, 8, 0x37474f, { p: 5, s: 2, g: 0.6, d: 0.9, t: 0 });
    b.identity(); b.translate(0, BASE - 0.52, zT - 0.20); b.rotX(Math.PI / 2);
    b.mesh(Prim.cone(0.15, 0.22, 8), 0x37474f, { p: 5, s: 2, g: 0.6, d: 0.9, t: 0 });
  }

  /* ---- wheels.
         Stations are picked so the TOP of each tyre is inside the hull section
         at its own station, which is the whole difference between a wheel and a
         floating dumbbell.  The old pair at t = 0.80 sat where halfBeam is only
         0.777 with their inner face at |x| = 0.888 and their centre 0.32 BELOW
         the hull bottom (0.663) — entirely outside the boat.  Measured, tyre
         top vs hull bottom / hull half width at that height vs tyre outer face:
         bus t=0.16  0.888 vs 0.542   1.007 vs 0.98
             t=0.42  0.888 vs 0.266   1.101 vs 0.98
             t=0.66  0.888 vs 0.384   0.967 vs 0.98  (0.013 proud, a fender)
         car t=0.22  0.730 vs 0.448   0.892 vs 0.92  (0.028 proud)
             t=0.62  0.730 vs 0.330   0.930 vs 0.92
         A 14-gon tyre's lowest vertex is r*(1-cos(pi/14)) = 0.0115r above its
         centre-minus-radius, so the centre is dropped by that much AND by the
         0.02 between this origin and the tarmac: the flat of the tyre lands on
         the road instead of hovering 3 cm over it. ---- */
  const wr = bus ? 0.46 : 0.38;
  const wx = bus ? 0.84 : 0.80;
  const ww = bus ? 0.28 : 0.24;
  const wy = wr * Math.cos(Math.PI / 14) - 0.02;
  for (const t of (bus ? [0.16, 0.42, 0.66] : [0.22, 0.62])) for (const s of [-1, 1]) {
    const z = zAt(t);
    b.identity(); b.translate(s * wx, wy, z); b.rotZ(Math.PI / 2);
    b.cyl(wr, wr, ww, 14, 0x22262a, { p: 5, s: 3.2, g: 0.25, d: 0.9, t: 0 });
    // hub cap sits ON the outer face; the old one was 0.27 long against a
    // 0.24 tyre and 0.02 further out, so it stuck out as a stub axle
    b.identity(); b.translate(s * (wx + ww * 0.5), wy, z); b.rotZ(Math.PI / 2);
    b.cyl(wr * 0.44, wr * 0.44, 0.06, 10, 0xd8dde0, { p: 5, s: 2, g: 0.7, d: 0.6, t: 0 });
  }

  /* ---- lamps, seated on the shell itself.  The old pair were pinned at
         0.85 * halfBeam but at sheer - 0.16, which on the bow's taper is 0.07
         clear of the surface — two balls floating beside the stem. ---- */
  for (const s of [-1, 1]) {
    const t = 0.86, a = 0.86;
    b.identity(); b.translate(s * a * halfBeam(t), hullY(t, a) + 0.03, zAt(t));
    b.sph(0.13, 0xfff3c4, GLASS, 8, 6);
  }
  // stern light, a dome standing on the afterdeck (top 1.255) not above it
  b.identity(); b.translate(0, BASE - 0.02, zAt(0.03));
  b.sph(0.10, 0xff5a4a, GLASS, 7, 5);

  return b.build();
}

/* ============================== townsfolk ================================= */

/**
 * A Bikini Bottom fish person.
 *
 * Every joint is closed with a sphere and every limb starts inside the body
 * surface, because the previous version tapered the torso to a point and hung
 * the arms just off the shoulders, so the limbs read as detached sticks.
 */
function townsfolkGeometry(rng) {
  const b = new Builder('folk');
  b.declareExtra('apart', 2, [0, 0]);

  const HIP = 0.92, SHO = 1.70;
  const SKIN = { p: 9, s: 5.5, g: 0.42, d: 0.5, t: 1 };
  const FIN = { p: 0, s: 1, g: 0.4, d: 0.45, t: 1 };
  const DARK = { p: 0, s: 1, g: 0.5, d: 0.4, t: 0 };

  b.extra('apart', 0, 0);

  // ---- torso: pear-shaped, and it does NOT taper to a point at the hips ----
  b.identity(); b.translate(0, 0, 0.02); b.scale(1, 1, 1.18);
  b.mesh(lathe([
    [0.235, 0.84], [0.315, 0.96], [0.385, 1.14], [0.420, 1.34],
    [0.405, 1.54], [0.345, 1.70], [0.270, 1.82], [0.190, 1.90],
  ], 18), 0xffffff, SKIN);
  // hip cap closes the bottom of the lathe
  b.identity(); b.translate(0, 0.86, 0.02); b.scale(1, 0.6, 1.18);
  b.sph(0.235, 0xffffff, SKIN, 14, 9);

  // ---- head, sitting on a short neck that overlaps the shoulders ----
  b.identity(); b.translate(0, 1.90, 0.02);
  b.cyl(0.175, 0.20, 0.16, 12, 0xffffff, SKIN);
  b.identity(); b.translate(0, 2.14, 0.03); b.scale(1.03, 1.0, 1.10);
  b.sph(0.305, 0xffffff, SKIN, 16, 11);
  // snout and lips
  b.identity(); b.translate(0, 2.07, 0.30); b.scale(1.3, 0.78, 1);
  b.sph(0.135, 0xffffff, SKIN, 11, 8);
  b.identity(); b.translate(0, 2.03, 0.385); b.scale(1.55, 0.5, 1);
  b.sph(0.088, 0xffffff, { p: 0, s: 1, g: 0.5, d: 0.4, t: 1 }, 10, 7);
  // eyes, set into the head so no gap shows
  for (const s of [-1, 1]) {
    b.identity(); b.translate(s * 0.135, 2.235, 0.195);
    b.sph(0.115, 0xfdfdf8, { p: 0, s: 1, g: 0.8, d: 0.1, t: 0 }, 11, 8);
    b.identity(); b.translate(s * 0.150, 2.230, 0.275);
    b.sph(0.052, 0x1a1a1a, DARK, 8, 6);
    b.identity(); b.translate(s * 0.132, 2.320, 0.175); b.rotX(-0.35); b.scale(1, 0.45, 1);
    b.sph(0.122, 0xffffff, SKIN, 11, 7);
  }

  // ---- fins ----
  // A 3-sided cone squashed on one axis reads as a paper card from every angle.
  // These are extruded outlines with a swept trailing edge, so they hold a fin
  // silhouette and take a proper ink line.
  const finGeo = (len, h) => {
    const pts = [[0, 0]];
    for (let i = 0; i <= 6; i++) {
      const u = i / 6;
      pts.push([len * Math.sin(u * 1.35), h * (0.10 + 0.90 * Math.sin(u * Math.PI * 0.55))]);
    }
    pts.push([len * 0.18, -h * 0.06]);
    return slab(pts, 0.055);
  };
  // dorsal: on the back centre line, in the fore-aft plane
  b.identity(); b.translate(0, 1.52, -0.26); b.rotY(Math.PI / 2); b.rotZ(0.25);
  b.mesh(finGeo(0.34, 0.46), 0xffffff, FIN);
  // caudal: lower back, swept further aft
  b.identity(); b.translate(0, 1.00, -0.30); b.rotY(Math.PI / 2); b.rotZ(1.15);
  b.mesh(finGeo(0.30, 0.40), 0xffffff, FIN);
  // Pectorals: the blade grows along its own +X, and rotY(t) sends +X to
  // (cos t, 0, -sin t).  Mirroring the left fin with rotY(PI) also mirrors the
  // sweep, so it pointed forwards and upwards while the right one pointed back
  // and down.  Each side gets its angle computed instead.
  for (const s of [-1, 1]) {
    b.identity(); b.translate(s * 0.34, 1.36, 0.04);
    b.rotY(s > 0 ? 0.79 : Math.PI - 0.79);   // out and aft on both sides
    b.rotZ(-0.45);                            // droop, applied in the fin's frame
    b.mesh(finGeo(0.30, 0.26), 0xffffff, FIN);
  }

  // ---- shirt, following the torso radius exactly ----
  b.identity(); b.translate(0, 0, 0.02); b.scale(1, 1, 1.18);
  b.mesh(lathe([[0.395, 1.10], [0.428, 1.30], [0.414, 1.52], [0.352, 1.68]], 18),
    0xf6efd8, { p: 8, s: 1.6, g: 0.2, d: 0.6, t: 0 });
  b.identity(); b.translate(0, 1.80, 0.02);
  b.cyl(0.235, 0.275, 0.10, 14, 0xfdf6e6, { p: 0, s: 1, g: 0.25, d: 0.5, t: 0 });

  // ---- legs: hip ball, thigh, knee ball, shin, foot ----
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1;
    b.extra('apart', i === 0 ? 1 : 2, HIP);
    b.identity(); b.translate(s * 0.145, HIP - 0.02, 0);
    b.sph(0.105, 0xffffff, SKIN, 9, 7);
    b.identity(); b.translate(s * 0.145, HIP - 0.24, 0);
    b.cyl(0.088, 0.094, 0.44, 9, 0xffffff, SKIN);
    b.identity(); b.translate(s * 0.145, HIP - 0.46, 0);
    b.sph(0.086, 0xffffff, SKIN, 9, 7);
    b.identity(); b.translate(s * 0.145, HIP - 0.66, 0);
    b.cyl(0.072, 0.082, 0.40, 9, 0xffffff, SKIN);
    b.identity(); b.translate(s * 0.145, HIP - 0.855, 0.02);
    b.sph(0.075, 0xffffff, SKIN, 8, 6);
    b.identity(); b.translate(s * 0.145, HIP - 0.90, 0.09);
    b.box(0.185, 0.115, 0.31, 0x2b2b2f, DARK);
    b.identity(); b.translate(s * 0.145, HIP - 0.855, 0.225); b.scale(1, 0.5, 1);
    b.sph(0.092, 0x2b2b2f, DARK, 8, 6);
  }

  // ---- arms: shoulder ball inside the torso, then upper arm, elbow, hand ----
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1;
    b.extra('apart', i === 0 ? 3 : 4, SHO);
    b.identity(); b.translate(s * 0.315, SHO - 0.03, 0);
    b.sph(0.108, 0xffffff, SKIN, 9, 7);
    b.identity(); b.translate(s * 0.352, SHO - 0.22, 0); b.rotZ(s * 0.14);
    b.cyl(0.072, 0.082, 0.36, 8, 0xffffff, SKIN);
    b.identity(); b.translate(s * 0.392, SHO - 0.40, 0);
    b.sph(0.072, 0xffffff, SKIN, 8, 6);
    b.identity(); b.translate(s * 0.410, SHO - 0.57, 0); b.rotZ(s * 0.06);
    b.cyl(0.060, 0.068, 0.32, 8, 0xffffff, SKIN);
    b.identity(); b.translate(s * 0.420, SHO - 0.76, 0.01); b.scale(1.15, 1, 0.62);
    b.sph(0.088, 0xffffff, SKIN, 9, 7);
  }
  void rng;
  return b.build();
}

/* ================================ manager ================================= */

export class Traffic {
  constructor({ world, city, rng, staticMat, walkerMat, counts }) {
    this.world = world;
    this.rng = rng;
    this.meshes = [];
    this.cars = [];
    this.buses = [];
    this.folk = [];
    this.heroes = [];
    this.enabled = true;

    this.roadNet = buildLaneNetwork(world, city, { walk: false });
    this.walkNet = buildLaneNetwork(world, city, { walk: true });

    const nCars = counts.cars | 0;
    const nBuses = Math.max(0, Math.round(counts.cars / 14));
    const nFolk = counts.folk | 0;

    /* ---- boatmobiles ---- */
    if (nCars > 0) {
      const geo = boatCarGeometry('car');
      const mesh = new THREE.InstancedMesh(geo, staticMat, nCars);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const palette = [0xe8483c, 0x2f8fd0, 0xffc94d, 0x7ec86a, 0xf07ab0, 0xf6efd8,
        0x9a86c8, 0x4fc4b8, 0xff8a4c, 0xc85a5a, 0x6f7f96];
      const c = new THREE.Color();
      for (let i = 0; i < nCars; i++) {
        const a = new Agent(this.roadNet, world, {
          speed: rng.range(7, 13), turnRate: 1.9, lookAhead: 8, ride: 0.42, radius: 1.6,
        });
        if (!a.spawn(rng)) continue;
        this.cars.push(a);
        mesh.setColorAt(i, c.set(rng.pick(palette)));
      }
      mesh.count = this.cars.length;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.carMesh = mesh;
      this.meshes.push(mesh);
    }

    /* ---- boat buses ---- */
    if (nBuses > 0) {
      const geo = boatCarGeometry('bus');
      const mesh = new THREE.InstancedMesh(geo, staticMat, nBuses);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const c = new THREE.Color();
      for (let i = 0; i < nBuses; i++) {
        const a = new Agent(this.roadNet, world, {
          speed: rng.range(5.5, 8), turnRate: 1.35, lookAhead: 12, ride: 0.42, radius: 2.4,
        });
        if (!a.spawn(rng)) continue;
        this.buses.push(a);
        mesh.setColorAt(i, c.set(rng.pick([0xffc94d, 0xf0a030, 0xe8dcc0])));
      }
      mesh.count = this.buses.length;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.busMesh = mesh;
      this.meshes.push(mesh);
    }

    /* ---- townsfolk ---- */
    if (nFolk > 0 && this.walkNet.lanes.length) {
      const geo = townsfolkGeometry(rng);
      const phase = new Float32Array(nFolk * 2);
      const mesh = new THREE.InstancedMesh(geo, walkerMat, nFolk);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const palette = [0xf2b06a, 0x7fc4e8, 0xa8d88a, 0xf28ab0, 0xc9a8e2, 0xf2d76a,
        0x8fd3c7, 0xe89a6a, 0xb8c4d8, 0xd8b48a];
      const c = new THREE.Color();
      for (let i = 0; i < nFolk; i++) {
        const a = new Agent(this.walkNet, world, {
          speed: rng.range(1.1, 1.9), turnRate: 3.0, lookAhead: 3.2, ride: 0.88, radius: 0.5,
        });
        if (!a.spawn(rng)) continue;
        a.scale = rng.range(0.82, 1.18);
        this.folk.push(a);
        phase[i * 2] = rng.range(0, TAU);
        phase[i * 2 + 1] = rng.range(5.5, 8.0);
        mesh.setColorAt(i, c.set(rng.pick(palette)));
      }
      mesh.count = this.folk.length;
      geo.setAttribute('aphase', new THREE.InstancedBufferAttribute(phase, 2));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.folkMesh = mesh;
      this.meshes.push(mesh);
    }

    this._m = new THREE.Matrix4();
  }

  /** put a hand-built character rig onto the pavement network */
  addHero(rig, opts = {}) {
    const a = new Agent(this.walkNet, this.world, {
      speed: opts.speed ?? 1.5, turnRate: 3.0, lookAhead: 3.0,
      ride: opts.ride ?? 0.88, radius: 0.6,
    });
    if (opts.near) {
      // Find the closest *point* on the closest lane, not the closest lane
      // midpoint — and start there rather than at the lane's beginning.
      // Starting at `ax` put every resident whose house snapped to the same
      // lane on exactly the same spot, so they stood inside one another.
      let best = null, bd = 1e9, bt = 0;
      for (const l of this.walkNet.lanes) {
        const vx = l.bx - l.ax, vz = l.bz - l.az;
        const L2 = vx * vx + vz * vz;
        if (L2 < 1e-6) continue;
        let t = ((opts.near.x - l.ax) * vx + (opts.near.z - l.az) * vz) / L2;
        t = Math.max(0.05, Math.min(0.95, t));
        const cx = l.ax + vx * t, cz = l.az + vz * t;
        const d = Math.hypot(cx - opts.near.x, cz - opts.near.z);
        if (d < bd) { bd = d; best = l; bt = t; }
      }
      if (best) {
        a.lane = best;
        a.x = lerp(best.ax, best.bx, bt);
        a.z = lerp(best.az, best.bz, bt);
        a.heading = Math.atan2(best.dx, best.dz);
        a.route = [{ x: best.bx, z: best.bz }];
        a.wp = 0;
        a._extend(this.rng, 5);
        a.y = this.world.height(a.x, a.z) + a.ride;
      }
    }
    // even so, never let two of them occupy the same metre of pavement
    for (const other of this.heroes) {
      let guard = 0;
      while (Math.hypot(other.agent.x - a.x, other.agent.z - a.z) < 3 && guard++ < 12) {
        a.x += Math.sin(a.heading) * 3.2;
        a.z += Math.cos(a.heading) * 3.2;
        a.y = this.world.height(a.x, a.z) + a.ride;
      }
    }
    if (!a.lane && !a.spawn(this.rng)) return null;
    const hero = { agent: a, rig, phaseRate: opts.phaseRate ?? 7.2, phase: this.rng.range(0, TAU) };
    this.heroes.push(hero);
    return hero;
  }

  update(dt) {
    if (!this.enabled) return;
    const rng = this.rng;
    const d = Math.min(dt, 0.05);

    if (this.carMesh) {
      for (let i = 0; i < this.cars.length; i++) {
        const a = this.cars[i];
        a.step(d, rng, this.cars);
        a.writeMatrix(this._m);
        this.carMesh.setMatrixAt(i, this._m);
      }
      this.carMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.busMesh) {
      for (let i = 0; i < this.buses.length; i++) {
        const a = this.buses[i];
        a.step(d, rng, this.cars);
        a.writeMatrix(this._m);
        this.busMesh.setMatrixAt(i, this._m);
      }
      this.busMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.folkMesh) {
      for (let i = 0; i < this.folk.length; i++) {
        const a = this.folk[i];
        a.step(d, rng, null);
        a.writeMatrix(this._m, a.scale || 1);
        this.folkMesh.setMatrixAt(i, this._m);
      }
      this.folkMesh.instanceMatrix.needsUpdate = true;
    }
    for (const h of this.heroes) {
      h.agent.step(d, rng, null);
      h.rig.group.position.set(h.agent.x, h.agent.y, h.agent.z);
      h.rig.group.rotation.y = h.agent.heading;
      h.phase += d * h.phaseRate * (h.agent.speed / Math.max(h.agent.cruise, 0.1));
      h.rig.animate(h.phase, h.agent.speed);
    }
  }

  dispose() {
    for (const m of this.meshes) { m.geometry.dispose(); }
  }
}

export { boatCarGeometry, townsfolkGeometry, Agent };

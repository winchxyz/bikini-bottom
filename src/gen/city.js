// ---------------------------------------------------------------------------
//  City layout.
//
//  Conch Street is the spine: one road from downtown out to the outskirts,
//  carrying the Reef Cinema, the Krusty Krab, the Chum Bucket and Residents'
//  Row.  Everything else hangs off a downtown grid, a ring boulevard and
//  region spurs — including a switchback descending into the trench to reach
//  Rock Bottom.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { REGIONS, TRENCH, policyOf } from './world.js';
import { lerp, clamp, TAU } from '../core/rng.js';
import { Prim } from '../core/builder.js';

const ROAD_KIND = {
  boulevard: { w: 7.6, walk: 3.6, color: 0x8b8474, kerb: 0xece3cd },
  street: { w: 5.6, walk: 2.9, color: 0x8f8877, kerb: 0xece3cd },
  lane: { w: 4.2, walk: 2.3, color: 0x9a917c, kerb: 0xe7dcc5 },
  track: { w: 3.4, walk: 0.0, color: 0xa89772, kerb: 0xe7dcc5 },
};

export function layoutCity(world, rng) {
  const nodes = [];
  const edges = [];
  const nodeAt = (x, z, snap = 16) => {
    for (let i = 0; i < nodes.length; i++)
      if (Math.hypot(nodes[i].x - x, nodes[i].z - z) < snap) return i;
    nodes.push({ x, z, w: 0 });
    return nodes.length - 1;
  };
  const link = (a, b, kind) => {
    if (a === b) return;
    for (const e of edges) if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return;
    edges.push({ a, b, kind });
    nodes[a].w = Math.max(nodes[a].w, ROAD_KIND[kind].w);
    nodes[b].w = Math.max(nodes[b].w, ROAD_KIND[kind].w);
  };

  /* ---------------- downtown grid ---------------- */
  const GX = [-232, -158, -84, -8, 68, 144, 218];
  const GZ = [-222, -148, -74, 2, 78, 154, 226];
  const grid = [];
  for (let j = 0; j < GZ.length; j++) {
    grid[j] = [];
    for (let i = 0; i < GX.length; i++)
      grid[j][i] = nodeAt(GX[i] + rng.gauss() * 10, GZ[j] + rng.gauss() * 10);
  }
  for (let j = 0; j < GZ.length; j++)
    for (let i = 0; i < GX.length; i++) {
      const mainRow = j === 3, mainCol = i === 3;
      if (i < GX.length - 1 && !(rng.bool(0.10) && !mainRow))
        link(grid[j][i], grid[j][i + 1], mainRow ? 'boulevard' : rng.bool(0.35) ? 'street' : 'lane');
      if (j < GZ.length - 1 && !(rng.bool(0.10) && !mainCol))
        link(grid[j][i], grid[j + 1][i], mainCol ? 'boulevard' : rng.bool(0.35) ? 'street' : 'lane');
    }

  /* ---------------- ring boulevard ---------------- */
  const ringN = 20, ring = [];
  for (let i = 0; i < ringN; i++) {
    const a = (i / ringN) * TAU;
    const r = 350 + Math.sin(a * 3.1 + 1.2) * 34 + rng.gauss() * 14;
    ring.push(nodeAt(Math.cos(a) * r, Math.sin(a) * r));
  }
  for (let i = 0; i < ringN; i++) link(ring[i], ring[(i + 1) % ringN], 'boulevard');

  const perim = [grid[0][2], grid[0][4], grid[6][2], grid[6][4],
  grid[2][0], grid[4][0], grid[2][6], grid[4][6]];
  for (const p of perim) {
    const n = nodes[p];
    let best = -1, bd = 1e9;
    for (const r of ring) {
      const d = Math.hypot(nodes[r].x - n.x, nodes[r].z - n.z);
      if (d < bd) { bd = d; best = r; }
    }
    if (best >= 0 && bd < 340) link(p, best, rng.bool(0.5) ? 'street' : 'lane');
  }

  /* =================== CONCH STREET =====================================
     One continuous road from downtown to the outskirts.  Everything the show
     puts "on Conch Street" is positioned by parameter along this polyline.  */
  const conchNodes = [];
  const conchPts = [];
  {
    const { ax, az, bx, bz } = world.conch;
    const STEPS = 11;
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      // a lazy S-curve so it does not read as a ruler line
      const px = lerp(ax, bx, t) + Math.sin(t * 2.6) * 46;
      const pz = lerp(az, bz, t) - Math.sin(t * 3.4 + 0.6) * 38;
      conchPts.push({ x: px, z: pz, t });
      const n = nodeAt(px, pz, 12);
      conchNodes.push(n);
      if (i > 0) link(conchNodes[i - 1], n, t < 0.75 ? 'boulevard' : 'street');
    }
    // hook the inner end into the downtown grid
    let best = -1, bd = 1e9;
    for (let j = 0; j < GZ.length; j++)
      for (let i = 0; i < GX.length; i++) {
        const n = nodes[grid[j][i]];
        const d = Math.hypot(n.x - ax, n.z - az);
        if (d < bd) { bd = d; best = grid[j][i]; }
      }
    if (best >= 0) link(best, conchNodes[0], 'boulevard');
  }

  /** point + tangent at parameter t (0 = downtown end, 1 = outskirts) */
  function pointOnConch(t) {
    const f = clamp(t, 0, 1) * (conchPts.length - 1);
    const i = Math.min(conchPts.length - 2, Math.floor(f));
    const k = f - i;
    const a = conchPts[i], b = conchPts[i + 1];
    const x = lerp(a.x, b.x, k), z = lerp(a.z, b.z, k);
    const dx = b.x - a.x, dz = b.z - a.z;
    const L = Math.hypot(dx, dz) || 1;
    return { x, z, dx: dx / L, dz: dz / L };
  }

  /* ---------------- spurs out to the regions ----------------
     Which regions get a road, of what class, and how far in it goes is stated
     once, on the region itself (REGIONS[name].access in world.js).  What may
     then be built at the end of it comes from REGIONS[name].build, the single
     field that this function and makePlots BOTH read — they used to keep two
     separate exclusion lists and the lists had drifted apart, which is how
     Jellyfish Fields ended up with 1.7 km of street and 60 houses in it.     */
  const regionEnds = {};
  const approaches = [];
  for (const name in REGIONS) {
    const d = REGIONS[name];
    const acc = d.access;
    if (!acc) continue;                       // no road runs to this region
    const pol = policyOf(name);
    let start = ring[0], bd = 1e9;
    for (const r of ring) {
      const dd = Math.hypot(nodes[r].x - d.x, nodes[r].z - d.z);
      if (dd < bd) { bd = dd; start = r; }
    }
    // the spur aims at the region centre but may terminate `stop` metres short
    // of it, so an approach road arrives at the site instead of driving over it
    const ux = (d.x - nodes[start].x) / (bd || 1), uz = (d.z - nodes[start].z) / (bd || 1);
    const stop = Math.min(acc.stop || 0, bd - 60);
    const tx = d.x - ux * stop, tz = d.z - uz * stop;
    let prev = start;
    const steps = Math.max(2, Math.round((bd - stop) / 210));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = lerp(nodes[start].x, tx, t) + rng.gauss() * 46 * (1 - t);
      const pz = lerp(nodes[start].z, tz, t) + rng.gauss() * 46 * (1 - t);
      const n = nodeAt(px, pz, 24);
      link(prev, n, acc.kind);
      prev = n;
    }
    regionEnds[name] = prev;
    if (pol.ring) {
      // a short loop of local streets inside the region — town and settlement
      // only.  An approach road ends in a car park; open country gets nothing.
      const loop = [];
      const ln = 5;
      for (let i = 0; i < ln; i++) {
        const a = (i / ln) * TAU + rng.next();
        const r = d.r * 0.55;
        loop.push(nodeAt(d.x + Math.cos(a) * r, d.z + Math.sin(a) * r, 24));
      }
      for (let i = 0; i < ln; i++) link(loop[i], loop[(i + 1) % ln], pol.ring);
      link(prev, loop[0], pol.ring);
    } else if (acc.park) {
      approaches.push({
        region: name, node: prev, half: acc.park,
        x: nodes[prev].x, z: nodes[prev].z, ux, uz,
      });
    }
  }

  /* =================== THE TRENCH ROAD → ROCK BOTTOM =================== */
  const rockBottom = { nodes: [], descent: [] };
  {
    const rb = REGIONS.rockBottom;
    // Start from the spur that heads toward Jellyfish Fields and carry on past
    // it — the fields are the way to the trench, which is why their track runs
    // through open country rather than stopping at a landmark.
    //
    // That spur only exists while Jellyfish Fields carries an `access` road,
    // and nothing said so: zoning the fields genuinely roadless indexed
    // nodes[undefined] and took the whole layout down with
    // "TypeError: Cannot read properties of undefined (reading 'x')", stranding
    // Rock Bottom, its grid, its houses and the switchback road with it.  Rock
    // Bottom is an inhabited town — it stays reachable however the country
    // between it and downtown is zoned, so the descent falls back to its own
    // run out from the ring boulevard.
    let prev = regionEnds.jellyfish;
    if (prev === undefined) {
      let start = ring[0], bd = 1e9;
      for (const r of ring) {
        const d = Math.hypot(nodes[r].x - TRENCH.ax, nodes[r].z - TRENCH.az);
        if (d < bd) { bd = d; start = r; }
      }
      // stepped at the same ~210 m pitch as the region spurs, so the fallback
      // reads as a road and not as a ruler line drawn across the seabed
      prev = start;
      const steps = Math.max(2, Math.round(bd / 210));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const px = lerp(nodes[start].x, TRENCH.ax, t) + rng.gauss() * 46 * (1 - t);
        const pz = lerp(nodes[start].z, TRENCH.az, t) + rng.gauss() * 46 * (1 - t);
        const n = nodeAt(px, pz, 24);
        link(prev, n, 'track');
        prev = n;
      }
    }
    const rimX = lerp(nodes[prev].x, TRENCH.ax, 0.75);
    const rimZ = lerp(nodes[prev].z, TRENCH.az, 0.75);
    const rim = nodeAt(rimX, rimZ, 24);
    link(prev, rim, 'track');
    rockBottom.descent.push(rim);

    // switchbacks down the trench wall
    const SW = 7;
    prev = rim;
    for (let i = 1; i <= SW; i++) {
      const t = i / SW;
      const side = (i % 2 === 0) ? 1 : -1;
      const bx = lerp(rimX, rb.x, t);
      const bz = lerp(rimZ, rb.z, t);
      // fan out perpendicular so the road hairpins rather than plunging
      const dx = rb.x - rimX, dz = rb.z - rimZ;
      const L = Math.hypot(dx, dz) || 1;
      const px = -dz / L, pz = dx / L;
      const spread = Math.sin(t * Math.PI) * 130 * side;
      const n = nodeAt(bx + px * spread, bz + pz * spread, 20);
      link(prev, n, 'track');
      rockBottom.descent.push(n);
      prev = n;
    }

    // Rock Bottom's own little grid on the trench floor
    const RX = [-90, -30, 30, 90], RZ = [-70, -10, 50];
    const rgrid = [];
    for (let j = 0; j < RZ.length; j++) {
      rgrid[j] = [];
      for (let i = 0; i < RX.length; i++)
        rgrid[j][i] = nodeAt(rb.x + RX[i] + rng.gauss() * 7, rb.z + RZ[j] + rng.gauss() * 7, 14);
    }
    for (let j = 0; j < RZ.length; j++)
      for (let i = 0; i < RX.length; i++) {
        if (i < RX.length - 1) link(rgrid[j][i], rgrid[j][i + 1], 'lane');
        if (j < RZ.length - 1) link(rgrid[j][i], rgrid[j + 1][i], 'lane');
        rockBottom.nodes.push(rgrid[j][i]);
      }
    link(prev, rgrid[0][0], 'track');
  }

  /* --------------------- lay the roads into the terrain ------------------ */
  for (const e of edges) {
    const A = nodes[e.a], B = nodes[e.b];
    const k = ROAD_KIND[e.kind];
    world.addFlatSeg(A.x, A.z, B.x, B.z, k.w + k.walk + 3.5, 22);
  }
  // a car park is a 2·half × half slab, so its corners reach half·1.118 out;
  // the flat has to cover them or the deck floats at the corners
  for (const a of approaches)
    world.addFlat(a.x, a.z, a.half * 1.2, world.roadFloor(a.x, a.z, world.base(a.x, a.z)), 14);
  for (const n of nodes) {
    n.y = world.height(n.x, n.z);
    world.addFlat(n.x, n.z, n.w + 5.5, n.y, 20);
  }
  for (const n of nodes) n.y = world.height(n.x, n.z);

  return {
    nodes, edges, ring, conchNodes, conchPts, pointOnConch,
    regionEnds, rockBottom, approaches, ROAD_KIND, grid,
  };
}

/* -------------------------------------------------------------------------- */
/*  paving geometry                                                            */
/* -------------------------------------------------------------------------- */

function samplePath(world, A, B, step = 5) {
  const len = Math.hypot(B.x - A.x, B.z - A.z);
  const n = Math.max(2, Math.round(len / step));
  const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len;
  const px = -dz, pz = dx;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(A.x, B.x, t), z = lerp(A.z, B.z, t);
    pts.push({ x, z, y: lerp(A.y, B.y, t), px, pz, t });
  }
  return { pts, len, dx, dz, px, pz };
}

function stripGeo(pts, o1, o2, y1, y2, uvScale = 0.1) {
  // The winding below assumes o1 < o2; called the other way round the quad
  // faces downward and is culled, which is exactly how the carriageway and one
  // of the two pavements went missing.
  if (o1 > o2) { const t = o1; o1 = o2; o2 = t; const ty = y1; y1 = y2; y2 = ty; }
  const n = pts.length;
  const pos = new Float32Array(n * 2 * 3);
  const nrm = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const Idx = n * 2 > 65535 ? Uint32Array : Uint16Array;
  const idx = new Idx((n - 1) * 6);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (i > 0) acc += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    for (let s = 0; s < 2; s++) {
      const o = s ? o2 : o1, dy = s ? y2 : y1;
      const k = (i * 2 + s) * 3;
      pos[k] = p.x + p.px * o; pos[k + 1] = p.y + dy; pos[k + 2] = p.z + p.pz * o;
      nrm[k] = 0; nrm[k + 1] = 1; nrm[k + 2] = 0;
      uv[(i * 2 + s) * 2] = s;
      uv[(i * 2 + s) * 2 + 1] = acc * uvScale;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx[i * 6] = a; idx[i * 6 + 1] = b; idx[i * 6 + 2] = c;
    idx[i * 6 + 3] = b; idx[i * 6 + 4] = d; idx[i * 6 + 5] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

function faceGeo(pts, o, yLo, yHi, flip) {
  const g = stripGeo(pts, o, o, yLo, yHi);
  const nn = g.attributes.normal.array;
  for (let i = 0; i < nn.length; i += 3) {
    const j = (i / 3) | 0;
    const pt = pts[(j / 2) | 0];
    nn[i] = pt.px * (flip ? -1 : 1); nn[i + 1] = 0; nn[i + 2] = pt.pz * (flip ? -1 : 1);
  }
  // a vertical wall only faces one way, so its winding has to follow `flip`
  if (!flip) {
    const ia = g.index.array;
    for (let i = 0; i < ia.length; i += 3) { const t = ia[i + 1]; ia[i + 1] = ia[i + 2]; ia[i + 2] = t; }
    g.index.needsUpdate = true;
  }
  return g;
}

/** flat annular sector centred on the origin, in the XZ plane at height y */
function arcStrip(r0, r1, a0, a1, y, segs) {
  const n = Math.max(2, segs) + 1;
  const pos = new Float32Array(n * 2 * 3);
  const nrm = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx = new Uint16Array((n - 1) * 6);
  for (let i = 0; i < n; i++) {
    const a = lerp(a0, a1, i / (n - 1));
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let s = 0; s < 2; s++) {
      const r = s ? r1 : r0;
      const k = (i * 2 + s) * 3;
      pos[k] = ca * r; pos[k + 1] = y; pos[k + 2] = sa * r;
      nrm[k] = 0; nrm[k + 1] = 1; nrm[k + 2] = 0;
      uv[(i * 2 + s) * 2] = ca * r * 0.25;
      uv[(i * 2 + s) * 2 + 1] = sa * r * 0.25;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b2 = a + 1, c = a + 2, d = a + 3;
    idx[i * 6] = a; idx[i * 6 + 1] = c; idx[i * 6 + 2] = b2;
    idx[i * 6 + 3] = b2; idx[i * 6 + 4] = c; idx[i * 6 + 5] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** vertical kerb face following an arc */
function arcFace(r, a0, a1, yLo, yHi, segs) {
  const n = Math.max(2, segs) + 1;
  const pos = new Float32Array(n * 2 * 3);
  const nrm = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx = new Uint16Array((n - 1) * 6);
  for (let i = 0; i < n; i++) {
    const a = lerp(a0, a1, i / (n - 1));
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let s = 0; s < 2; s++) {
      const k = (i * 2 + s) * 3;
      pos[k] = ca * r; pos[k + 1] = s ? yHi : yLo; pos[k + 2] = sa * r;
      nrm[k] = -ca; nrm[k + 1] = 0; nrm[k + 2] = -sa;
      uv[(i * 2 + s) * 2] = a * r * 0.25;
      uv[(i * 2 + s) * 2 + 1] = s;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b2 = a + 1, c = a + 2, d = a + 3;
    idx[i * 6] = a; idx[i * 6 + 1] = b2; idx[i * 6 + 2] = c;
    idx[i * 6 + 3] = b2; idx[i * 6 + 4] = d; idx[i * 6 + 5] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/**
 * Paving.  Carriageways stop short of every junction and the junction itself is
 * built as a proper crossing: a round pad of road surface, with pavement
 * corners filling the gaps between the roads that leave it.  Previously each
 * road drew its own kerbs all the way to the node centre, so the pavements
 * crossed straight through one another and ended in mid-air.
 */
export function buildRoads(b, world, city) {
  const { nodes, edges, ROAD_KIND } = city;

  const junc = nodes.map(() => ({ r: 0, walk: 0, arms: [], paved: false }));
  for (const e of edges) {
    const k = ROAD_KIND[e.kind];
    const A = nodes[e.a], B = nodes[e.b];
    for (const [i, from, to] of [[e.a, A, B], [e.b, B, A]]) {
      const j = junc[i];
      j.r = Math.max(j.r, k.w + 1.4);
      j.walk = Math.max(j.walk, k.walk);
      if (k.walk > 0) j.paved = true;
      j.arms.push({ ang: Math.atan2(to.z - from.z, to.x - from.x), w: k.w });
    }
  }

  // Only a real crossing gets the widened pad.  `j.r` is the radius the
  // carriageways are trimmed back to and the pad is then drawn at, and the
  // +1.4 m was being added at EVERY node — including the ones where a road
  // merely bends or ends.  Measured on the shipped seed: of 140 nodes, 63 have
  // three or more arms, 9 are dead ends and 68 have exactly two, so half the
  // network was drawing a junction where the road only turns, which is why the
  // streets read as a chain of intersections.  A two-arm node now gets a pad
  // exactly as wide as its road, so it reads as a bend.
  for (const j of junc) if (j.arms.length <= 2) j.r = Math.max(0.4, j.r - 1.4);

  /* ---- carriageways and pavements, trimmed back to the junctions ---- */
  for (const e of edges) {
    const A = nodes[e.a], B = nodes[e.b];
    const k = ROAD_KIND[e.kind];
    const len = Math.hypot(B.x - A.x, B.z - A.z);
    const cutA = Math.min(len * 0.42, junc[e.a].r);
    const cutB = Math.min(len * 0.42, junc[e.b].r);
    if (len - cutA - cutB < 2.5) continue;

    const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len;
    const P = { x: A.x + dx * cutA, z: A.z + dz * cutA, y: 0 };
    const Q = { x: B.x - dx * cutB, z: B.z - dz * cutB, y: 0 };
    P.y = world.height(P.x, P.z); Q.y = world.height(Q.x, Q.z);
    const { pts } = samplePath(world, P, Q);
    for (const p of pts) p.y = world.height(p.x, p.z);

    b.identity();
    b.mesh(stripGeo(pts, -k.w, k.w, 0.40, 0.40, 0.06), k.color, { p: 11, s: 0.5, g: 0.05, d: 0.85 });
    // skirt: drops the carriageway edge into the sand so it never floats
    for (const s2 of [-1, 1])
      b.mesh(faceGeo(pts, s2 * k.w, -0.9, 0.40, s2 < 0), 0x7d7768, { p: 4, s: 1, g: 0.04, d: 0.9 });
    if (k.walk > 0) {
      for (const s of [-1, 1]) {
        b.mesh(stripGeo(pts, s * k.w, s * (k.w + k.walk), 0.86, 0.86, 0.25), k.kerb,
          { p: 14, s: 1.2, g: 0.06, d: 0.75 });
        b.mesh(faceGeo(pts, s * k.w, 0.40, 0.86, s < 0), 0xf3ecd8, { p: 11, s: 1, g: 0.05, d: 0.6 });
        b.mesh(faceGeo(pts, s * (k.w + k.walk), -0.9, 0.86, s > 0), 0xd8cdb0, { p: 4, s: 1, g: 0.04, d: 0.9 });
      }
      if (e.kind === 'boulevard') {
        const run = len - cutA - cutB;
        for (let d = 5; d < run - 5; d += 7) {
          const t = d / run;
          const x = lerp(P.x, Q.x, t), z = lerp(P.z, Q.z, t);
          b.push();
          b.translate(x, world.height(x, z) + 0.43, z);
          b.rotY(Math.atan2(Q.x - P.x, Q.z - P.z));
          b.box(0.42, 0.03, 3.0, 0xfff0c0, { p: 0, s: 1, g: 0.1, d: 0.3 });
          b.pop();
        }
      }
    } else {
      const run = len - cutA - cutB;
      for (let d = 4; d < run; d += 9) {
        const t = d / run;
        const x = lerp(P.x, Q.x, t), z = lerp(P.z, Q.z, t);
        for (const s of [-1, 1]) {
          const ox = x - dz * s * (k.w + 0.8), oz = z + dx * s * (k.w + 0.8);
          b.push(); b.translate(ox, world.height(ox, oz) + 0.3, oz); b.rotY(d);
          b.sph(0.42, 0x9a9284, { p: 4, s: 2, g: 0.05, d: 1 }); b.pop();
        }
      }
    }
  }

  /* ---- car parks at the end of the approach roads ----
     Goo Lagoon is a beach people drive to, Glove World is an amusement park:
     the access road ends in a parking slab instead of a housing estate.  The
     slab replaces the junction pad it stands on — both decks sit at +0.40, so
     drawing the pad as well would leave two coplanar surfaces fighting — but
     the junction's pavement corners are kept, because they are what caps the
     open ends of the pavement strips running into it.                        */
  const parkNode = new Set();
  for (const a of city.approaches || []) {
    parkNode.add(a.node);
    const y = world.height(a.x, a.z);
    const W = a.half * 2, D = a.half;
    b.identity();
    b.translate(a.x, y, a.z);
    b.rotY(Math.atan2(a.ux, a.uz));            // local +Z carries on up the road
    b.push(); b.translate(0, -0.25, 0);        // deck at +0.40, base at -0.90
    b.box(W, 1.3, D, 0x8b8474, { p: 11, s: 0.5, g: 0.05, d: 0.85 });
    b.pop();
    // painted bays down both edges, a 2.7 m pitch either side of the aisle
    for (const s of [-1, 1])
      for (let x = -W / 2 + 2.4; x <= W / 2 - 2.4; x += 2.7) {
        b.push(); b.translate(x, 0.43, s * (D / 2 - 3.4));
        b.box(0.24, 0.03, 5.4, 0xfff0c0, { p: 0, s: 1, g: 0.1, d: 0.3 });
        b.pop();
      }
    // a kerb along the far edge, so it reads as a car park and not a plaza
    b.push(); b.translate(0, 0.61, D / 2 - 0.45);
    b.box(W, 0.42, 0.9, 0xece3cd, { p: 14, s: 1.2, g: 0.06, d: 0.75 });
    b.pop();
  }

  /* ---- the junctions ---- */
  nodes.forEach((n, i) => {
    const j = junc[i];
    if (!j.arms.length) return;
    const R = j.r;
    b.identity(); b.translate(n.x, n.y, n.z);
    if (!parkNode.has(i)) {
      b.push(); b.translate(0, -0.25, 0);
      b.mesh(Prim.cyl(R, R, 1.3, 28), 0x8b8474, { p: 11, s: 0.5, g: 0.05, d: 0.85 });
      b.pop();
    }
    if (!j.paved || j.walk <= 0) return;

    const arms = j.arms.slice().sort((p, q) => p.ang - q.ang);
    for (let a = 0; a < arms.length; a++) {
      const cur = arms[a], nxt = arms[(a + 1) % arms.length];
      const hCur = Math.min(1.3, Math.atan2(cur.w + 0.5, R));
      const hNxt = Math.min(1.3, Math.atan2(nxt.w + 0.5, R));
      let a0 = cur.ang + hCur;
      let a1 = nxt.ang - hNxt;
      while (a1 < a0) a1 += TAU;
      const span = a1 - a0;
      if (span < 0.08 || span > TAU - 0.05) continue;
      const segs = Math.max(2, Math.round(span * 5));
      b.mesh(arcStrip(R, R + j.walk, a0, a1, 0.86, segs), 0xece3cd,
        { p: 14, s: 1.2, g: 0.06, d: 0.75 });
      b.mesh(arcFace(R, a0, a1, 0.40, 0.86, segs), 0xf3ecd8,
        { p: 11, s: 1, g: 0.05, d: 0.6 });
      for (const ea of [a0, a1]) {
        b.push();
        b.translate(Math.cos(ea) * (R + j.walk * 0.5), 0.63, Math.sin(ea) * (R + j.walk * 0.5));
        b.rotY(-ea);
        b.box(0.18, 0.46, j.walk, 0xf3ecd8, { p: 11, s: 1, g: 0.05, d: 0.6 });
        b.pop();
      }
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  plots                                                                      */
/* -------------------------------------------------------------------------- */

export function districtOf(world, x, z) {
  return world.regionAt(x, z) || 'outskirts';
}

/**
 * True when a plot's rectangle clears every road corridor by `slack`.
 *
 * Plots are laid out edge by edge, each set back from ITS OWN road — but nothing
 * ever checked the others.  `world.isFree` cannot help: it only knows about the
 * discs that landmarks and earlier buildings reserve, and the roads reserve
 * nothing at all (the single `reserve` call in this file tags buildings).  So a
 * house set back correctly from its own lane could sit squarely on a boulevard
 * running past behind it.  Measured before this existed: 69 of 527 buildings had
 * their footprint over a carriageway and 10 more over a pavement, the worst a
 * towerCan whose centre was 1.3 m from a boulevard centreline — in the road.
 *
 * A disc test would not do.  A plot is a rectangle up to 24 x 21, so its
 * circumscribed radius is ~16 m while its setback is only ~12 m; testing discs
 * would reject nearly every plot in town.  This walks each nearby road and tests
 * its samples against the plot's own rotated rectangle, expanded by the road's
 * half-width plus its pavement.
 */
function clearsRoads(city, cx, cz, w, d, ang, slack = 0.6) {
  // world -> the plot's own frame.  For rotY(ang) the inverse is
  //   lx = px·cos(ang) − pz·sin(ang),  lz = px·sin(ang) + pz·cos(ang)
  // Writing it as cos(−ang)/sin(−ang) and then subtracting flips one term's
  // sign and reflects the rectangle, which rejected 90 % of the town (527 → 57)
  // the first time this was written.
  const c = Math.cos(ang), sn = Math.sin(ang);
  const reach = Math.hypot(w, d) * 0.5 + 14;          // widest corridor + margin
  for (const e of city.edges) {
    const a = city.nodes[e.a], b = city.nodes[e.b];
    // cheap reject: is the segment's bounding box anywhere near?
    if (Math.min(a.x, b.x) - reach > cx || Math.max(a.x, b.x) + reach < cx ||
        Math.min(a.z, b.z) - reach > cz || Math.max(a.z, b.z) + reach < cz) continue;
    const k = city.ROAD_KIND[e.kind];
    const need = k.w + k.walk + slack;
    const hx = w * 0.5 + need, hz = d * 0.5 + need;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(len / 2.5));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = a.x + (b.x - a.x) * t - cx, pz = a.z + (b.z - a.z) * t - cz;
      // into the plot's own frame, then test the Minkowski-expanded rectangle
      const lx = px * c - pz * sn, lz = px * sn + pz * c;
      if (Math.abs(lx) < hx && Math.abs(lz) < hz) return false;
    }
  }
  return true;
}

export function makePlots(world, city, rng, density = 1) {
  const plots = [];
  const { nodes, edges } = city;

  for (const e of edges) {
    const A = nodes[e.a], B = nodes[e.b];
    const k = city.ROAD_KIND[e.kind];
    const len = Math.hypot(B.x - A.x, B.z - A.z);
    if (len < 30) continue;
    const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len;
    const px = -dz, pz = dx;
    const setback = k.w + k.walk + 1.2;

    for (const side of [-1, 1]) {
      let d = 12 + rng.range(0, 10);
      while (d < len - 12) {
        const base = e.kind === 'boulevard' ? 0.92 : e.kind === 'street' ? 0.82
          : e.kind === 'lane' ? 0.62 : 0.24;
        const width = rng.range(12, 24);
        const depth = rng.range(12, 21);
        const gap = rng.range(1.5, 8);
        const cx = A.x + dx * (d + width / 2) + px * side * (setback + depth / 2);
        const cz = A.z + dz * (d + width / 2) + pz * side * (setback + depth / 2);
        d += width + gap;
        if (!rng.bool(clamp(base * density, 0, 1))) continue;
        const rad = Math.max(width, depth) * 0.52;
        if (!world.isFree(cx, cz, rad)) continue;
        const nrm = world.normal(cx, cz);
        if (nrm.y < 0.86) continue;
        const region = world.regionAt(cx, cz);
        // Houses go where the region's own build policy allows houses — the
        // same field layoutCity reads for its local streets, so a region can
        // never again get an estate of houses on a road that was never meant
        // to be there.  'town' and 'settlement' build; 'approach' and 'wild'
        // do not, which is every region that is a place rather than a suburb:
        // the beach, the funfair, the fields, the forest, the reef, the ruins,
        // the mountain, the graveyard and the dome standing on its own.
        if (!policyOf(region).plots) continue;
        // …and nothing below the surface of Goo Lagoon.  The goo is a real
        // surface at height(centre) + 7.5, so a plot zoned in the bottom of the
        // basin is under it: measured, three of them sat 4.2, 6.6 and 11.4 m
        // below the goo plane, and the goo had to carve dry pockets round them.
        // Unreachable while Goo Lagoon's policy is 'approach' — kept as the
        // guard it always was, in case the beach is ever zoned buildable again.
        if (region === 'gooLagoon') {
          const g = REGIONS.gooLagoon;
          // base(), not height(): height() includes the flatten field, which is
          // still being written while plots are laid, so it is not stable here.
          if (world.height(cx, cz) < world.base(g.x, g.z) + g.gooLift + 1.0) continue;
        }
        if (Math.hypot(cx, cz) > 1250 && region !== 'trench') continue;
        const ang = Math.atan2(-px * side, -pz * side);
        if (!clearsRoads(city, cx, cz, width, depth, ang)) continue;
        world.reserve(cx, cz, rad, 'bldg');
        plots.push({
          x: cx, z: cz, y: world.height(cx, cz),
          w: width, d: depth,
          angle: ang,
          district: region || 'outskirts',
          road: e.kind,
        });
      }
    }
  }
  return plots;
}

export function sidewalkPoints(world, city, rng, spacing = 28) {
  const out = [];
  const { nodes, edges } = city;
  for (const e of edges) {
    const A = nodes[e.a], B = nodes[e.b];
    const k = city.ROAD_KIND[e.kind];
    if (k.walk <= 0) continue;
    const len = Math.hypot(B.x - A.x, B.z - A.z);
    const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len;
    const px = -dz, pz = dx;
    for (let d = 10; d < len - 10; d += spacing * rng.range(0.75, 1.3)) {
      const side = rng.bool() ? 1 : -1;
      const o = k.w + k.walk * 0.55;
      const x = A.x + dx * d + px * side * o;
      const z = A.z + dz * d + pz * side * o;
      out.push({ x, z, y: world.height(x, z) + 0.86, angle: Math.atan2(-px * side, -pz * side), kind: e.kind });
    }
  }
  return out;
}

export { ROAD_KIND };

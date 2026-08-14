// ---------------------------------------------------------------------------
//  Builder — a turtle-graphics style geometry batcher.
//
//  Everything static in the city is baked into a handful of giant interleaved
//  buffers so the whole town renders in ~4 draw calls.  Surface identity travels
//  per-vertex: an sRGB colour byte triple plus a 4-byte "material" attribute
//  (pattern id, pattern scale, gloss, detail amount) that the shader decodes.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';

/* -------------------------- shared primitive cache ------------------------ */
const cache = new Map();
function cached(key, make) {
  let g = cache.get(key);
  if (!g) { g = make(); g.deleteAttribute?.('tangent'); cache.set(key, g); }
  return g;
}
export const Prim = {
  box: (w = 1, h = 1, d = 1, sw = 1, sh = 1, sd = 1) =>
    cached(`b${w},${h},${d},${sw},${sh},${sd}`, () => new THREE.BoxGeometry(w, h, d, sw, sh, sd)),
  cyl: (rt = 1, rb = 1, h = 1, rs = 16, hs = 1, open = false) =>
    cached(`c${rt},${rb},${h},${rs},${hs},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, rs, hs, open)),
  sph: (r = 1, w = 16, h = 12) =>
    cached(`s${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h)),
  hemi: (r = 1, w = 18, h = 9) =>
    cached(`hs${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h, 0, Math.PI * 2, 0, Math.PI * 0.5)),
  cone: (r = 1, h = 1, rs = 16) =>
    cached(`k${r},${h},${rs}`, () => new THREE.ConeGeometry(r, h, rs)),
  torus: (r = 1, t = 0.3, rs = 10, ts = 20, arc = Math.PI * 2) =>
    cached(`t${r},${t},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc)),
  plane: (w = 1, h = 1, sw = 1, sh = 1) =>
    cached(`p${w},${h},${sw},${sh}`, () => new THREE.PlaneGeometry(w, h, sw, sh)),
  capsule: (r = 1, l = 1, cs = 6, rs = 14) =>
    cached(`ca${r},${l},${cs},${rs}`, () => new THREE.CapsuleGeometry(r, l, cs, rs)),
  /** open-ended cylinder — no caps, which halves the cost of stalks */
  tube: (rt = 1, rb = 1, h = 1, rs = 6) =>
    cached(`tu${rt},${rb},${h},${rs}`, () => new THREE.CylinderGeometry(rt, rb, h, rs, 1, true)),
};

/**
 * A flat tapering blade in the XY plane, growing along +Y, facing +Z.
 * Leaves are the single biggest geometry cost in a kelp forest, so they are
 * ribbons of a handful of triangles rather than squashed cylinders.
 */
export function ribbon(len = 1, wid = 0.2, segs = 3, curl = 0.5, twist = 0.6) {
  const key = `rb${len},${wid},${segs},${curl},${twist}`;
  let g = cache.get(key);
  if (g) return g;
  const n = segs + 1;
  const pos = new Float32Array(n * 2 * 3);
  const nrm = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx = new Uint16Array(segs * 6);
  for (let i = 0; i < n; i++) {
    const t = i / segs;
    // fat near the base, tapering to a point
    const w = wid * Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5) * (1 - t * t * 0.9);
    const y = len * t;
    const z = Math.pow(t, 1.8) * len * curl * 0.5;
    const tw = Math.sin(t * Math.PI) * twist;
    for (let s = 0; s < 2; s++) {
      const k = (i * 2 + s) * 3;
      const sx = (s ? 1 : -1) * Math.max(w, 0.004);
      pos[k] = sx * Math.cos(tw);
      pos[k + 1] = y;
      pos[k + 2] = z + sx * Math.sin(tw);
      nrm[k] = -Math.sin(tw); nrm[k + 1] = 0.25; nrm[k + 2] = Math.cos(tw);
      uv[(i * 2 + s) * 2] = s;
      uv[(i * 2 + s) * 2 + 1] = t;
    }
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b2 = a + 1, c = a + 2, d = a + 3;
    idx[i * 6] = a; idx[i * 6 + 1] = c; idx[i * 6 + 2] = b2;
    idx[i * 6 + 3] = b2; idx[i * 6 + 4] = c; idx[i * 6 + 5] = d;
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  cache.set(key, g);
  return g;
}

/** lathe from a 2-D silhouette; pts = [[x,y],…] bottom→top */
export function lathe(pts, seg = 24) {
  const v = pts.map(p => new THREE.Vector2(Math.max(p[0], 1e-4), p[1]));
  return new THREE.LatheGeometry(v, seg);
}

/** solid extrusion of a closed 2-D outline along +Y (with flat caps) */
export function prism(outline, height, { bevel = 0 } = {}) {
  const shape = new THREE.Shape();
  shape.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i++) shape.lineTo(outline[i][0], outline[i][1]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: height, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 8,
  });
  g.rotateX(-Math.PI / 2);            // extrude along +Y
  g.translate(0, 0, 0);
  return g;
}

/* ------------------------------- the builder ------------------------------ */
const _c = new THREE.Color();
const _v = new THREE.Vector3();

export class Builder {
  constructor(name = 'batch') {
    this.name = name;
    this.pos = []; this.nrm = []; this.uv = [];
    this.col = []; this.mat = []; this.idx = [];
    this.count = 0;
    this.m = new THREE.Matrix4();
    this.stack = [];
    this._nm = new THREE.Matrix3();
    this._t = new THREE.Matrix4();
    this.extras = new Map();     // name -> { size, arr, cur }
  }

  /** register an extra per-vertex attribute (e.g. sway parameters) */
  declareExtra(name, size, initial) {
    this.extras.set(name, { size, arr: [], cur: initial || new Array(size).fill(0) });
    return this;
  }
  /** set the value written for every vertex appended from now on */
  extra(name, ...vals) {
    const e = this.extras.get(name);
    if (e) e.cur = vals.length === 1 && Array.isArray(vals[0]) ? vals[0] : vals;
    return this;
  }

  /* ---- transform stack ---- */
  push() { this.stack.push(this.m.clone()); return this; }
  pop() { this.m = this.stack.pop() || new THREE.Matrix4(); return this; }
  identity() { this.m.identity(); return this; }
  setMatrix(m) { this.m.copy(m); return this; }
  translate(x, y = 0, z = 0) { this.m.multiply(this._t.makeTranslation(x, y, z)); return this; }
  rotX(a) { this.m.multiply(this._t.makeRotationX(a)); return this; }
  rotY(a) { this.m.multiply(this._t.makeRotationY(a)); return this; }
  rotZ(a) { this.m.multiply(this._t.makeRotationZ(a)); return this; }
  scale(x, y = x, z = x) { this.m.multiply(this._t.makeScale(x, y, z)); return this; }

  /* ---- core append ---- */
  /**
   * @param geo   BufferGeometry (position/normal/uv, indexed or not)
   * @param color hex number or css string
   * @param p     {p:patternId, s:patternScale(world units per tile), g:gloss 0..1, d:detail 0..1}
   */
  mesh(geo, color = 0xffffff, p = null) {
    const pa = geo.attributes.position.array;
    const na = geo.attributes.normal ? geo.attributes.normal.array : null;
    const ua = geo.attributes.uv ? geo.attributes.uv.array : null;
    const n = pa.length / 3;
    const base = this.count;
    const m = this.m.elements;
    this._nm.setFromMatrix4(this.m).invert().transpose();
    const nm = this._nm.elements;

    for (let i = 0; i < n; i++) {
      const x = pa[i * 3], y = pa[i * 3 + 1], z = pa[i * 3 + 2];
      const w = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15] || 1);
      this.pos.push(
        (m[0] * x + m[4] * y + m[8] * z + m[12]) * w,
        (m[1] * x + m[5] * y + m[9] * z + m[13]) * w,
        (m[2] * x + m[6] * y + m[10] * z + m[14]) * w);
      if (na) {
        let nx = nm[0] * na[i * 3] + nm[3] * na[i * 3 + 1] + nm[6] * na[i * 3 + 2];
        let ny = nm[1] * na[i * 3] + nm[4] * na[i * 3 + 1] + nm[7] * na[i * 3 + 2];
        let nz = nm[2] * na[i * 3] + nm[5] * na[i * 3 + 1] + nm[8] * na[i * 3 + 2];
        const l = Math.hypot(nx, ny, nz) || 1;
        this.nrm.push(nx / l, ny / l, nz / l);
      } else this.nrm.push(0, 1, 0);
      if (ua) this.uv.push(ua[i * 2], ua[i * 2 + 1]); else this.uv.push(0, 0);
    }

    // Colour is stored as sRGB bytes and decoded to linear in the shader.
    // THREE.Color.set() already converts hex (sRGB) into its linear working
    // space, so it has to be converted back before writing, or the shader's
    // decode is applied twice and every surface ends up ~colour^2.2 too dark.
    _c.set(color).convertLinearToSRGB();
    const r = Math.round(Math.min(1, Math.max(0, _c.r)) * 255) | 0;
    const g = Math.round(Math.min(1, Math.max(0, _c.g)) * 255) | 0;
    const b = Math.round(Math.min(1, Math.max(0, _c.b)) * 255) | 0;
    const pid = p && p.p !== undefined ? p.p : 0;
    // pattern scale is stored logarithmically: 0..255 → 0.25 … 8 tiles/unit
    const ps = Math.max(0, Math.min(255, Math.round(
      ((Math.log2(p && p.s ? p.s : 1) + 2) / 5) * 255)));
    const gl = Math.round(Math.max(0, Math.min(1, p && p.g !== undefined ? p.g : 0.08)) * 255);
    const dt = Math.round(Math.max(0, Math.min(1, p && p.d !== undefined ? p.d : 1)) * 255);
    // colour alpha doubles as an "instance tint" mask: 255 = this surface takes
    // the per-instance colour, 0 = it keeps its own (wheels, glass, chrome…)
    const tn = Math.round(Math.max(0, Math.min(1, p && p.t !== undefined ? p.t : 1)) * 255);
    for (let i = 0; i < n; i++) {
      this.col.push(r, g, b, tn);
      this.mat.push(pid, ps, gl, dt);
    }
    for (const e of this.extras.values()) {
      for (let i = 0; i < n; i++) for (let k = 0; k < e.size; k++) e.arr.push(e.cur[k] || 0);
    }

    if (geo.index) {
      const ia = geo.index.array;
      for (let i = 0; i < ia.length; i++) this.idx.push(base + ia[i]);
    } else {
      for (let i = 0; i < n; i++) this.idx.push(base + i);
    }
    this.count += n;
    return this;
  }

  /* ---- convenience primitives (use the current transform) ---- */
  box(w, h, d, color, p, sw, sh, sd) { return this.mesh(Prim.box(w, h, d, sw, sh, sd), color, p); }
  cyl(rt, rb, h, seg, color, p, hs) { return this.mesh(Prim.cyl(rt, rb, h, seg, hs), color, p); }
  sph(r, color, p, w = 16, h = 12) { return this.mesh(Prim.sph(r, w, h), color, p); }
  cone(r, h, seg, color, p) { return this.mesh(Prim.cone(r, h, seg), color, p); }
  torus(r, t, color, p, rs = 10, ts = 22, arc) { return this.mesh(Prim.torus(r, t, rs, ts, arc), color, p); }

  /**
   * Rings, with the orientation stated instead of implied.
   *
   * THREE.TorusGeometry already lies in the XY plane with its axis along +Z —
   * it is *already* facing forward. Treating it like a cylinder and adding
   * rotX(90°) lays it flat, which is how every porthole on this map ended up
   * as a horizontal slot. Use ringFace for anything mounted on a wall
   * (portholes, lifebuoys, wheels) and ringFlat for anything banding a
   * vertical object (chimney caps, tower rims, rope coils).
   */
  /** ring standing upright, facing +Z */
  ringFace(r, t, color, p, rs = 8, ts = 20, arc) {
    return this.mesh(Prim.torus(r, t, rs, ts, arc), color, p);
  }
  /** ring lying flat in the XZ plane, axis +Y */
  ringFlat(r, t, color, p, rs = 8, ts = 20, arc) {
    this.push();
    this.rotX(Math.PI / 2);
    this.mesh(Prim.torus(r, t, rs, ts, arc), color, p);
    this.pop();
    return this;
  }
  plane(w, h, color, p) { return this.mesh(Prim.plane(w, h), color, p); }

  /** box placed by centre + euler, without touching the transform stack */
  at(x, y, z, fn) { this.push(); this.translate(x, y, z); fn(this); this.pop(); return this; }

  /** a thin plate parallel to XY, pushed slightly out along +Z (windows, signs) */
  panel(w, h, t, color, p) { return this.mesh(Prim.box(w, h, t), color, p); }

  /** straight beam between two points */
  beam(a, b, r, color, p, seg = 8) {
    const dir = _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = dir.length();
    if (len < 1e-5) return this;
    this.push();
    this.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.m.multiply(new THREE.Matrix4().makeRotationFromQuaternion(q));
    this.cyl(r, r, len, seg, color, p);
    this.pop();
    return this;
  }

  /** current transform applied to a point (for placing things later) */
  point(x = 0, y = 0, z = 0) { return _v.set(x, y, z).applyMatrix4(this.m).clone(); }

  isEmpty() { return this.count === 0; }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('acolor', new THREE.BufferAttribute(new Uint8Array(this.col), 4, true));
    g.setAttribute('mparam', new THREE.BufferAttribute(new Uint8Array(this.mat), 4, true));
    for (const [name, e] of this.extras)
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(e.arr), e.size));
    const Idx = this.count > 65535 ? Uint32Array : Uint16Array;
    g.setIndex(new THREE.BufferAttribute(new Idx(this.idx), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** clone a geometry and push every vertex through `fn(v, i)` */
export function warp(geo, fn) {
  const g = geo.clone();
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v, i);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/**
 * Lumpy boulder built from a subdivided icosahedron.
 *
 * This used to `warp` a NON-INDEXED IcosahedronGeometry at absolute noise
 * frequencies, and read as a cut crystal rather than a rock.  Measured over the
 * 2693 rocks the town actually places (nature.js boulders, spires and brain
 * coral; landmarks.js pebbles): the worst normal discontinuity at a shared
 * position was 105.5°, the worst dihedral 94.9°, and 52.7 % of interior edges
 * crossed the ink pass's 18.19° crease threshold with 14.7 % over the 36.87°
 * "fully inked" one.  Three fixes, in order of how much they bought:
 *
 *  1. Weld the duplicated corners into an index.  Non-indexed,
 *     `computeVertexNormals` can only give one normal per FACET, so every edge
 *     is a hard crease and the G-buffer normal the ink pass samples jumps by up
 *     to 105.5° across it.  Welded that spread is 0.00°, and the vertex count
 *     drops ~4× (721 620 → 168 156 across the town) because the builder no
 *     longer stores position/normal/uv/colour/material three times per triangle.
 *  2. Take the noise on the UNIT sphere.  At absolute frequency a 5 m sea stack
 *     got a pebble's lump spacing.  The fine term is additionally held to a
 *     constant ~1.07 rad of phase per facet: at level 1 a facet spans 0.55 rad
 *     of the sphere and the 5.1 rad⁻¹ term turned over 2.8 rad across it, past
 *     Nyquist, which is what drove the 94.9° worst dihedral.  Band-limiting the
 *     *whole* field instead flattens the rock — measured 7.6 % radial roughness
 *     against 10.1 % before — so only the fine term is scaled.
 *  3. Let the subdivision follow the rock's own size, so a pebble stays cheap.
 *
 * Result over the same 2693 rocks: worst dihedral 94.9° → 44.3°, mean
 * 21.18° → 17.35°, over-18.19° 52.7 % → 45.4 %, over-36.87° 14.7 % → 1.1 %,
 * at +35 % triangles, the same radial roughness (10.1 % → 10.7 %) and a mean
 * bounding box 0.99× the old one.
 */
const _rockCache = new Map();
export function rockGeo(r = 1, seed = 0, detail = 2, amp = 0.26, squash = 1) {
  const key = `${r},${seed},${detail},${amp},${squash}`;
  let g = _rockCache.get(key);
  if (g) return g;
  const rr = Math.max(r, 1e-4);
  // A level-1 icosphere's facets are 0.55–0.62 r across, so past r ≈ 3.2 m they
  // are over 1.8 m wide and the silhouette reads as a crystal.  One extra level
  // there costs +35 % triangles town-wide (240 540 → 325 540 over 2693 rocks);
  // going to level 3 instead would cost +88 %, so it is capped at one.
  const lvl = Math.max(detail, rr < 3.2 ? 1 : 2);

  // weld by position.  The quantum is 1e-4 r and the shortest icosphere edge is
  // 0.35 r at level 2 and still 0.16 r at level 5, so nothing merges that should
  // not; the check is that the welded vertex count comes out at exactly
  // F/2 + 2 (closed, genus 0), which it does at every level and radius used.
  const src = new THREE.IcosahedronGeometry(rr, lvl);
  const sp = src.attributes.position.array;
  const map = new Map(), pos = [], idx = [], q = 1e4 / rr;
  for (let i = 0; i < sp.length; i += 3) {
    const k = `${Math.round(sp[i] * q)},${Math.round(sp[i + 1] * q)},${Math.round(sp[i + 2] * q)}`;
    let v = map.get(k);
    if (v === undefined) { v = pos.length / 3; map.set(k, v); pos.push(sp[i], sp[i + 1], sp[i + 2]); }
    idx.push(v);
  }
  src.dispose();

  const s = seed * 0.7311, w = Math.min(1, (lvl + 1) / 5), uv = [];
  for (let i = 0; i < pos.length; i += 3) {
    const px = pos[i], py = pos[i + 1], pz = pos[i + 2];
    const ux = px / rr, uy = py / rr, uz = pz / rr;   // unit sphere, not metres
    const n = Math.sin(ux * 1.7 + s) * Math.cos(uz * 1.3 - s * 1.7) +
      0.6 * Math.sin(uy * 2.6 - s * 2.1) * Math.cos(ux * 2.2 + s);
    const n2 = Math.sin(ux * w * 5.1 + s * 3) * Math.sin(uy * w * 4.3 + s) *
      Math.sin(uz * w * 4.9 - s * 2);
    const k = 1 + amp * n * 0.5 + amp * 0.35 * n2;
    pos[i] = px * k; pos[i + 1] = py * k * squash; pos[i + 2] = pz * k;
    // spherical uv.  Both rock patterns in the atlas (4 stone, 7 coral) are
    // world-space triplanar, so the wrap seam is never sampled.
    uv.push(Math.atan2(pz, px) / (Math.PI * 2) + 0.5, py / (rr * 2) + 0.5);
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  _rockCache.set(key, g);
  return g;
}

/** a flat 2-D outline swept to a solid slab of thickness `t` along Z */
export function slab(outline, t) {
  const shape = new THREE.Shape();
  shape.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i++) shape.lineTo(outline[i][0], outline[i][1]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -t / 2);
  return g;
}

/* ------------------------------ tiny helpers ------------------------------ */

/** blend two hex colours */
export function mixHex(a, b, t) {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return ca.lerp(cb, t).getHex();
}
/** shift a hex colour in HSL */
export function tweak(hex, dh = 0, ds = 0, dl = 0) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL((hsl.h + dh + 1) % 1, THREE.MathUtils.clamp(hsl.s + ds, 0, 1), THREE.MathUtils.clamp(hsl.l + dl, 0, 1));
  return c.getHex();
}

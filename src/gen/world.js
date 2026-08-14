// ---------------------------------------------------------------------------
//  World — the seabed and its regions.
//
//  The layout follows what the show actually establishes:
//    · Conch Street is a single road running from downtown out to the
//      outskirts, and the Krusty Krab, the Chum Bucket, the Reef Cinema and
//      Residents' Row (124 / 122 / 120) all sit on it.
//    · Rock Bottom is a small city in a deep-sea trench *below* Bikini Bottom,
//      reached past Jellyfish Fields through the Trench of Advanced Darkness.
//    · The Flying Dutchman's Graveyard is grey-and-green waste ground full of
//      shipwrecks, gravestones and pools of goo.
//    · Around all of it: mountains, kelp forest, reefs, valleys and desert.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { RNG, fbm2, ridge2, noise2, clamp, lerp, smoothstep } from '../core/rng.js';

/** half-extent of the terrain mesh, in metres */
export let WORLD_HALF = 2400;
export function setWorldHalf(v) { WORLD_HALF = v; }

/* ------------------------------- the regions ------------------------------ */
/*  r      = core radius            falloff = how far the influence reaches
    lift   = height offset at the core
    rough  = extra fbm amplitude
    build  = what the generator may put here (see BUILD_POLICY below)
    access = how the region is reached, or null for "no road at all"          */
export const REGIONS = {
  downtown: { x: 0, z: 0, r: 235, falloff: 300, lift: 0, rough: 0, build: 'town', access: null, label: 'Downtown Bikini Bottom' },
  acres: { x: 340, z: -450, r: 190, falloff: 200, lift: 6, rough: 4, build: 'settlement', access: { kind: 'street' }, label: 'Tentacle Acres' },
  // gooLift: how far the goo surface stands above the floor of the basin.
  // Shared, because both the goo mesh and the plot zoning have to agree on
  // it — they used to hold the number separately and drifted apart.
  // Measured against the bowl below: +3.0 wets 39% of r<=265, i.e. a real
  // lagoon with a beach round it.  +7.5 wets 71% and drowns the town.
  // stop 150: the beach is dry from 55 m out from the centre (measured along
  // the incoming ray: base -32.26 at the centre, goo surface -29.26, ground
  // above it from s = 55 m), and the snack bar stands at 105 m, so the car
  // park goes in at 150 m — on real sand, clear of the shack, no housing.
  gooLagoon: { x: -700, z: 720, r: 265, falloff: 320, lift: -26, rough: 3, gooLift: 3.0, build: 'approach', access: { kind: 'street', stop: 150, park: 34 }, label: 'Goo Lagoon' },
  // The track through the fields is the road to Rock Bottom; it stops 150 m
  // short of the middle so it skirts the coral arches instead of crossing them.
  // layoutCity continues its descent to the trench from the end of this spur,
  // so clearing `access` here diverts the whole Rock Bottom road (city.js keeps
  // a fallback run out from the ring boulevard for exactly that case).
  jellyfish: { x: -800, z: -560, r: 300, falloff: 340, lift: 26, rough: 15, build: 'wild', access: { kind: 'track', stop: 150 }, label: 'Jellyfish Fields' },
  kelpForest: { x: 640, z: -720, r: 310, falloff: 320, lift: -14, rough: 9, build: 'wild', access: { kind: 'track', stop: 26 }, label: 'Kelp Forest' },
  // stop 420: the lodge and the foot of the chairlift are at centre+(-300,+300),
  // which is 423 m back along the incoming ray and 30 m off it.  The track used
  // to run to the region centre — which is the 338 m summit — and graded a ramp
  // up the mountain to get there.
  sandMountain: { x: 1240, z: -1080, r: 330, falloff: 520, lift: 300, rough: 14, build: 'approach', access: { kind: 'track', stop: 420 }, label: 'Sand Mountain' },
  graveyard: { x: 1160, z: 1020, r: 320, falloff: 340, lift: 22, rough: 10, build: 'wild', access: { kind: 'track' }, label: "Flying Dutchman's Graveyard" },
  // nothing is built on the reef and no landmark stands there, so no road runs
  // to it either: the nearest structure is 700 m away
  reef: { x: 1080, z: -160, r: 210, falloff: 240, lift: 34, rough: 13, build: 'wild', access: null, label: 'Make Out Reef' },
  mariner: { x: -1140, z: 230, r: 235, falloff: 300, lift: -18, rough: 12, build: 'wild', access: { kind: 'track', stop: 40 }, label: 'Ancient Mariner Valley' },
  industrial: { x: -330, z: 900, r: 210, falloff: 240, lift: 4, rough: 6, build: 'town', access: { kind: 'street' }, label: 'Bikini Bottom Industrial' },
  gloveWorld: { x: -560, z: 640, r: 200, falloff: 230, lift: 3, rough: 3, build: 'approach', access: { kind: 'street', stop: 105, park: 30 }, label: 'Glove World' },
  treedome: { x: -430, z: -250, r: 115, falloff: 150, lift: 14, rough: 3, build: 'approach', access: { kind: 'street', stop: 46 }, label: "Sandy's Treedome" },
  // reached by the switchback road down the trench, which city.js builds itself
  rockBottom: { x: -770, z: -1170, r: 170, falloff: 200, lift: 0, rough: 0, build: 'settlement', access: null, label: 'Rock Bottom' },
};

/* ------------------------------ build policy ------------------------------
 * What the generator is allowed to put in a region.
 *
 * There used to be two ad-hoc exclusion lists — one in layoutCity, guarding the
 * ring of local streets, one in makePlots, guarding the plots — and they had
 * drifted apart from each other, so every region except Sand Mountain and the
 * graveyard got a full estate of houses and a kilometre or two of street:
 * measured, 78 houses in the Kelp Forest, 72 on the beach at Goo Lagoon, 69 in
 * Glove World, 60 in Jellyfish Fields.  Both readers now take the single
 * `build` field on the region above, so they cannot disagree again.
 *
 *   town        full street grid and plots      downtown, industrial, outskirts
 *   settlement  its own loop of lanes, plots     Rock Bottom, Tentacle Acres
 *   approach    one access road in to the site, a car park where it needs one,
 *               and stop                        Goo Lagoon, Glove World,
 *                                               Sand Mountain, the Treedome
 *   wild        open country: no loop, no plots  the fields, the forest, the
 *                                               reef, the valley, the graveyard
 *
 * `build` governs what is BUILT in a region — its own local streets and its
 * houses.  It is deliberately NOT the same question as whether a road reaches
 * the region, which is what `access` below answers, and the two must not be
 * read as one: a 'wild' region is open country, not necessarily roadless.
 * Measured inside the Kelp Forest's 310 m disc, 796 m of road: 284 m is its own
 * access track arriving at the camp, 475 m is the Sand Mountain track crossing
 * the forest on its way somewhere else, and 37 m is Tentacle Acres lanes in the
 * 96 m overlap of the two discs.  Jellyfish Fields is the clearest case — it is
 * 'wild', it has never had a house on it, and it still carries a track, because
 * that track is the road to Rock Bottom and the fields are what it crosses.
 * Only Make Out Reef and Sand Mountain's summit have no road near them at all
 * (measured 506 m and 420 m to the nearest centreline).
 *
 * `ring` is the road class of the loop of local streets, or null for none;
 * `plots` is whether makePlots may zone building plots here.
 *
 * The companion `access` field on the region is read only by layoutCity:
 *   kind  road class of the spur off the ring boulevard
 *   stop  metres short of the region centre at which the spur terminates, so
 *         an approach road arrives at the site instead of driving over it
 *   park  half-width of the car park at the terminus; absent = no car park
 */
export const BUILD_POLICY = {
  town: { ring: 'street', plots: true },
  settlement: { ring: 'lane', plots: true },
  approach: { ring: null, plots: false },
  wild: { ring: null, plots: false },
};

/**
 * The policy for a region name as `regionAt` reports it, including the two
 * names that are not keys of REGIONS: null (the un-named outskirts, which are
 * ordinary town) and 'trench' (the floor of the Trench of Advanced Darkness,
 * which is Rock Bottom's own ground and keeps Rock Bottom's houses).
 */
export function policyOf(region) {
  if (region === 'trench') region = 'rockBottom';
  const g = region ? REGIONS[region] : null;
  return BUILD_POLICY[(g && g.build) || 'town'] || BUILD_POLICY.town;
}

/** the Trench of Advanced Darkness: a capsule gouged out of the seabed */
export const TRENCH = {
  ax: -1090, az: -960, bx: -430, bz: -1370,
  r: 190,          // half width of the flat floor
  rim: 330,        // where the walls meet the surrounding seabed
  floor: -265,     // depth of the trench floor
};

/** back-compat alias used by the older modules */
export const DISTRICTS = REGIONS;

const GRID_HALF = 1500;   // the flatten grid only needs to cover built-up areas
const CELL = 4.0;
const GDIM = Math.ceil((GRID_HALF * 2) / CELL) + 1;

/** distance from p to segment ab, in the XZ plane */
function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const wx = px - ax, wz = pz - az;
  const L2 = vx * vx + vz * vz;
  const t = L2 > 0 ? clamp((wx * vx + wz * vz) / L2, 0, 1) : 0;
  const cx = ax + vx * t, cz = az + vz * t;
  return { d: Math.hypot(px - cx, pz - cz), t };
}

export class World {
  constructor(seed, opts = {}) {
    this.seed = seed;
    this.rng = new RNG(seed);
    this.ns = (this.rng.next() * 65535) | 0;
    this.scale = opts.scale ?? 1;          // world-size multiplier
    this.flatH = new Float32Array(GDIM * GDIM);
    this.flatW = new Float32Array(GDIM * GDIM);
    this.occupied = new Map();
    this.cellSize = 30;

    // Conch Street: from the edge of downtown out to the far outskirts.
    // Everything canonical that sits "on Conch Street" is placed along it.
    this.conch = {
      ax: 92, az: 128,
      bx: 690, bz: 880,
    };
  }

  /* ------------------------------ base shape ----------------------------- */
  base(x, z) {
    const s = this.ns;
    const d = Math.hypot(x, z);

    // broad seabed swell
    let h = (fbm2(x * 0.0011, z * 0.0011, 4, 2.0, 0.5, s) - 0.5) * 34;
    h += (fbm2(x * 0.0052, z * 0.0052, 3, 2.0, 0.5, s + 11) - 0.5) * 7;

    // ---- outer badlands and the rock wall that rings the whole basin ----
    // (ridged noise is the most expensive thing here, so it only runs where it
    //  actually contributes — most of the map never touches it)
    if (d > 1250) {
      const badlands = smoothstep(1250, 1780, d);
      h += badlands * (34 + ridge2(x * 0.0026, z * 0.0026, 3, s + 31) * 150);
      if (d > 1780) {
        const wall = smoothstep(1780, 2350, d);
        h += wall * (90 + ridge2(x * 0.0016, z * 0.0016, 4, s + 3) * 420);
      }
    }

    // ---- regional shaping ----
    let regionIdx = 0;
    for (const k in REGIONS) {
      const g = REGIONS[k];
      regionIdx++;
      if (!g.falloff || (g.lift === 0 && g.rough === 0)) continue;
      // cheap rejection before the square root, then before any noise
      const ddx = x - g.x, ddz = z - g.z;
      const reach = g.r + g.falloff;
      if (ddx * ddx + ddz * ddz > reach * reach) continue;
      const gd = Math.sqrt(ddx * ddx + ddz * ddz);
      const w = 1 - smoothstep(g.r, reach, gd);
      if (w <= 0.0005) continue;
      if (k === 'sandMountain') {
        // a genuine peak, not a bump: steep cone with a rounded summit
        const t = clamp(1 - gd / (g.r + g.falloff), 0, 1);
        h += Math.pow(t, 1.7) * g.lift;
        h += w * g.rough * (fbm2(x * 0.0030, z * 0.0030, 2, 2, 0.5, s + 61) - 0.5) * 2;
      } else if (k === 'gooLagoon') {
        // A lagoon is a bowl, not a plateau.  `lift` is applied flat across the
        // whole 265 m core, so the basin came out dead level: measured mean
        // height -22.51 at the centre and -23.82 at r = 260, a variation of one
        // metre over a quarter of a kilometre.  There was therefore no shore at
        // all, and a goo surface anywhere above the floor drowned the entire
        // district — 787 of 790 sampled points sat under it, taking the road,
        // the plots and the buildings with them.  The dish now deepens toward
        // the middle: -26 at the centre, about -21 at r = 130, -13 at the rim,
        // which leaves a genuine beach for the town to stand on.
        h += w * g.lift * (1 - 0.5 * Math.pow(Math.min(1, gd / g.r), 1.4));
        h += w * g.rough * (fbm2(x * 0.0032, z * 0.0032, 2, 2, 0.5, s + 21 + regionIdx * 37) - 0.5) * 2;
      } else {
        h += w * g.lift;
        // NB: the seed must be constant across the region.  It used to include
        // `gd`, the distance to the centre, so the seed changed every metre and
        // the "noise" was white rather than coherent — the seabed came out as a
        // field of one-triangle spikes.
        h += w * g.rough * (fbm2(x * 0.0032, z * 0.0032, 2, 2, 0.5, s + 21 + regionIdx * 37) - 0.5) * 2;
      }
    }

    // ---- the Trench of Advanced Darkness ----
    const t = (Math.abs(x - TRENCH.ax) < 1400 && Math.abs(z - TRENCH.az) < 1400)
      ? segDist(x, z, TRENCH.ax, TRENCH.az, TRENCH.bx, TRENCH.bz)
      : { d: 1e9, t: 0 };
    if (t.d < TRENCH.rim + 130) {
      // 1 on the trench floor, 0 out on the seabed
      const inFloor = 1 - smoothstep(TRENCH.r * 0.55, TRENCH.rim, t.d);
      // ends taper so it reads as a gash, not a canal
      const endFade = smoothstep(0.0, 0.09, t.t) * smoothstep(1.0, 0.91, t.t);
      const k = Math.pow(inFloor, 1.5) * endFade;
      const wallNoise = 1 + 0.18 * (fbm2(x * 0.012, z * 0.012, 3, 2, 0.5, s + 77) - 0.5);
      h = lerp(h, TRENCH.floor + (fbm2(x * 0.02, z * 0.02, 2, 2, 0.5, s + 5) - 0.5) * 10, k * wallNoise);
      // a lip of raised rock either side of the gash
      h += (1 - endFade * 0) * endFade * smoothstep(TRENCH.rim + 120, TRENCH.rim, t.d) *
        (1 - inFloor) * 26;
    }

    // ---- downtown sits on a broad level plain ----
    const dt = REGIONS.downtown;
    h = lerp(h, h * 0.16, smoothstep(430, 140, Math.hypot(x - dt.x, z - dt.z)));

    // ---- the Conch Street corridor stays gently graded all the way out ----
    const c = segDist(x, z, this.conch.ax, this.conch.az, this.conch.bx, this.conch.bz);
    h = lerp(h, h * 0.35, (1 - smoothstep(60, 210, c.d)) * 0.85);

    return h;
  }

  /** how far below the surface a point is, 0 near the town, 1 deep in the trench */
  deepness(y) { return clamp((-40 - y) / 200, 0, 1); }

  /* --------------------------- flattening system ------------------------- */
  _gi(gx, gz) { return gz * GDIM + gx; }

  addFlat(x, z, r, h, soft = 8, strength = 1) {
    const x0 = Math.max(0, Math.floor((x - r - soft + GRID_HALF) / CELL));
    const x1 = Math.min(GDIM - 1, Math.ceil((x + r + soft + GRID_HALF) / CELL));
    const z0 = Math.max(0, Math.floor((z - r - soft + GRID_HALF) / CELL));
    const z1 = Math.min(GDIM - 1, Math.ceil((z + r + soft + GRID_HALF) / CELL));
    for (let gz = z0; gz <= z1; gz++) {
      const wz = gz * CELL - GRID_HALF;
      for (let gx = x0; gx <= x1; gx++) {
        const wx = gx * CELL - GRID_HALF;
        const d = Math.hypot(wx - x, wz - z);
        const w = (1 - smoothstep(r, r + soft, d)) * strength;
        if (w <= 0.001) continue;
        const i = this._gi(gx, gz);
        if (w > this.flatW[i]) { this.flatW[i] = w; this.flatH[i] = h; }
        else if (w > 0.001) { this.flatH[i] = lerp(this.flatH[i], h, w * 0.35); }
      }
    }
  }

  /**
   * The lowest a road may be stamped at a given point.
   *
   * Only Goo Lagoon needs one.  The goo is a real surface at
   * base(centre) + gooLift, and a road crossing the basin was stamped at the
   * natural ground, which measured 7.57 m BELOW it — so the carriageway lay
   * under the goo and the goo sheet had to be cut thirty metres back from it,
   * leaving the road at the bottom of a dry canyon with a half-opaque goo shelf
   * hanging up to 9.95 m in the air on either bank.  Lifting the road instead
   * turns it into a causeway, and the goo's own "is the seabed below me" test
   * then draws the shoreline against the embankment with nothing to cut.
   *
   * It is now a GUARD rather than a load-bearing lift, and it is worth knowing
   * which: since Goo Lagoon was zoned 'approach' its road stops 150 m short of
   * the centre, up on dry sand, so on the shipped seed it never needs lifting
   * at all.  Measured over the 117 road samples that fall inside the 265 m
   * basin: seed 'bikini-bottom' lifts 0 of them, and the car park at the
   * terminus stands 11.16 m clear above the goo on its own.  It has NOT become
   * dead code — the spur's gaussian jitter can still drop the approach into a
   * low patch of the shore, and seed 'seed-2' lifts 23 of its 117 samples by up
   * to 1.02 m.  So: 1 of 8 seeds sampled uses it, and the day someone shortens
   * `stop` or widens the basin it goes back to carrying the road.
   */
  roadFloor(x, z, h) {
    const g = REGIONS.gooLagoon;
    if (!g.gooLift) return h;
    const d = Math.hypot(x - g.x, z - g.z);
    if (d > g.r) return h;
    const lvl = this.base(g.x, g.z) + g.gooLift + 1.4;   // 1.4 m of freeboard
    const k = 1 - smoothstep(g.r * 0.70, g.r, d);        // ramp down to the shore
    return Math.max(h, lerp(h, lvl, k));
  }

  addFlatSeg(ax, az, bx, bz, r, soft = 7) {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / (CELL * 0.9)));
    const ha = this.base(ax, az), hb = this.base(bx, bz);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = lerp(ax, bx, t), z = lerp(az, bz, t);
      this.addFlat(x, z, r, this.roadFloor(x, z, lerp(ha, hb, t)), soft);
    }
  }

  smoothFlat(passes = 3) {
    const H = this.flatH, W = this.flatW;
    const th = new Float32Array(H.length), tw = new Float32Array(W.length);
    for (let p = 0; p < passes; p++) {
      th.set(H); tw.set(W);
      for (let gz = 1; gz < GDIM - 1; gz++) {
        for (let gx = 1; gx < GDIM - 1; gx++) {
          const i = gz * GDIM + gx;
          let sh = 0, n = 0, sw = 0;
          for (let dz = -1; dz <= 1; dz++)
            for (let dx = -1; dx <= 1; dx++) {
              const j = i + dz * GDIM + dx;
              sw += W[j];
              if (W[j] > 0.01) { sh += H[j]; n++; }
            }
          th[i] = n ? sh / n : H[i];
          tw[i] = sw / 9;
        }
      }
      H.set(th); W.set(tw);
    }
  }

  _flatAt(x, z) {
    const fx = (x + GRID_HALF) / CELL, fz = (z + GRID_HALF) / CELL;
    if (fx < 0 || fz < 0 || fx >= GDIM - 1 || fz >= GDIM - 1) return null;
    const x0 = fx | 0, z0 = fz | 0, tx = fx - x0, tz = fz - z0;
    const i00 = this._gi(x0, z0), i10 = i00 + 1, i01 = i00 + GDIM, i11 = i01 + 1;
    const w = lerp(lerp(this.flatW[i00], this.flatW[i10], tx),
      lerp(this.flatW[i01], this.flatW[i11], tx), tz);
    if (w <= 0.0015) return null;
    const h = lerp(lerp(this.flatH[i00], this.flatH[i10], tx),
      lerp(this.flatH[i01], this.flatH[i11], tx), tz);
    return { h, w };
  }

  height(x, z) {
    const b = this.base(x, z);
    const f = this._flatAt(x, z);
    if (!f) return b;
    return lerp(b, f.h, clamp(f.w, 0, 1));
  }

  normal(x, z, e = 1.6) {
    const hL = this.height(x - e, z), hR = this.height(x + e, z);
    const hD = this.height(x, z - e), hU = this.height(x, z + e);
    return new THREE.Vector3(hL - hR, 2 * e, hD - hU).normalize();
  }

  /** which named region a point belongs to, or null out in open water */
  regionAt(x, z) {
    let best = null, bw = 0.18;
    for (const k in REGIONS) {
      const g = REGIONS[k];
      const w = 1 - smoothstep(g.r * 0.6, g.r + (g.falloff || 200) * 0.5, Math.hypot(x - g.x, z - g.z));
      if (w > bw) { bw = w; best = k; }
    }
    const t = segDist(x, z, TRENCH.ax, TRENCH.az, TRENCH.bx, TRENCH.bz);
    if (t.d < TRENCH.rim && t.t > 0.05 && t.t < 0.95) best = 'trench';
    return best;
  }

  /** 0..1 how far inside the trench a point is */
  trenchAt(x, z) {
    const t = segDist(x, z, TRENCH.ax, TRENCH.az, TRENCH.bx, TRENCH.bz);
    const endFade = smoothstep(0.0, 0.09, t.t) * smoothstep(1.0, 0.91, t.t);
    return (1 - smoothstep(TRENCH.r * 0.55, TRENCH.rim, t.d)) * endFade;
  }

  /* --------------------------- occupancy helpers ------------------------- */
  _key(x, z) { return `${Math.floor(x / this.cellSize)},${Math.floor(z / this.cellSize)}`; }
  reserve(x, z, r, tag = '') {
    const c = this.cellSize;
    const n = Math.ceil(r / c);
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const k = `${cx + i},${cz + j}`;
        let a = this.occupied.get(k);
        if (!a) { a = []; this.occupied.set(k, a); }
        a.push([x, z, r, tag]);
      }
  }
  isFree(x, z, r) {
    const c = this.cellSize;
    const n = Math.ceil(r / c);
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const a = this.occupied.get(`${cx + i},${cz + j}`);
        if (!a) continue;
        for (const o of a) {
          const dx = o[0] - x, dz = o[1] - z;
          if (dx * dx + dz * dz < (o[2] + r) * (o[2] + r)) return false;
        }
      }
    return true;
  }

  /* ------------------------------ terrain mesh --------------------------- */
  /**
   * Generator so the loading screen keeps animating: yields progress 0..1 and
   * returns the finished BufferGeometry.
   */
  * buildTerrain(SEG = 576) {
    const HALF = WORLD_HALF;
    const a = 0.5;                       // grading: finer near town, coarser out
    const map = (u) => HALF * (a * u + (1 - a) * u * u * u);
    const n = SEG + 1;
    const pos = new Float32Array(n * n * 3);
    const uv = new Float32Array(n * n * 2);
    const col = new Uint8Array(n * n * 4);
    const par = new Uint8Array(n * n * 4);

    const C = {
      sandA: new THREE.Color(0xe8d9a8), sandB: new THREE.Color(0xd6bf82),
      sandC: new THREE.Color(0xbfa96e), meadow: new THREE.Color(0x86c07a),
      rock: new THREE.Color(0x6d7a80), waste: new THREE.Color(0x7c8479),
      wasteGreen: new THREE.Color(0x6f8a56), deep: new THREE.Color(0x2b3a48),
      trenchRock: new THREE.Color(0x39434f), reef: new THREE.Color(0xd9a98c),
      pale: new THREE.Color(0xf0e6c4), goo: new THREE.Color(0x9fd36a),
      kelpFloor: new THREE.Color(0x9aa877),
    };
    const tmp = new THREE.Color();

    const R = REGIONS;
    const wAt = (x, z, g, mul = 1) =>
      1 - smoothstep(g.r * 0.5, (g.r + (g.falloff || 200)) * mul, Math.hypot(x - g.x, z - g.z));

    for (let j = 0; j < n; j++) {
      const v = (j / SEG) * 2 - 1;
      const z = map(v);
      for (let i = 0; i < n; i++) {
        const u = (i / SEG) * 2 - 1;
        const x = map(u);
        const idx = j * n + i;
        const h = this.height(x, z);
        pos[idx * 3] = x; pos[idx * 3 + 1] = h; pos[idx * 3 + 2] = z;
        uv[idx * 2] = x * 0.02; uv[idx * 2 + 1] = z * 0.02;

        const m = fbm2(x * 0.009, z * 0.009, 3, 2, 0.5, this.ns + 55);
        tmp.copy(C.sandA).lerp(C.sandB, m * 0.7);
        tmp.lerp(C.sandC, smoothstep(0.55, 0.95, m) * 0.4);

        // meadow around Jellyfish Fields
        tmp.lerp(C.meadow, wAt(x, z, R.jellyfish, 0.7) * (0.55 + 0.35 * noise2(x * 0.03, z * 0.03, this.ns)));
        // olive floor under the Kelp Forest
        tmp.lerp(C.kelpFloor, wAt(x, z, R.kelpForest, 0.7) * 0.6);
        // goo-stained shore
        tmp.lerp(C.goo, wAt(x, z, R.gooLagoon, 0.55) * 0.4);
        // bleached sand on Sand Mountain
        tmp.lerp(C.pale, wAt(x, z, R.sandMountain, 0.55) * 0.75);
        // reef
        tmp.lerp(C.reef, wAt(x, z, R.reef, 0.6) * 0.5);
        // grey-green waste ground at the Dutchman's Graveyard
        const gw = wAt(x, z, R.graveyard, 0.7);
        tmp.lerp(C.waste, gw * 0.8);
        tmp.lerp(C.wasteGreen, gw * smoothstep(0.5, 0.85, fbm2(x * 0.02, z * 0.02, 3, 2, 0.5, this.ns + 9)) * 0.7);

        // the trench: cold dark rock
        const tr = this.trenchAt(x, z);
        tmp.lerp(C.trenchRock, smoothstep(0.15, 0.75, tr) * 0.85);
        tmp.lerp(C.deep, smoothstep(-60, -200, h) * 0.6);

        // the badlands / outer rock walls
        const d = Math.hypot(x, z);
        tmp.lerp(C.rock, smoothstep(1250, 1900, d) * 0.7);

        // the blends above happen in linear space; convert back to sRGB bytes
        // because the shader decodes them (see Builder.mesh)
        tmp.convertLinearToSRGB();
        col[idx * 4] = Math.min(255, tmp.r * 255) | 0;
        col[idx * 4 + 1] = Math.min(255, tmp.g * 255) | 0;
        col[idx * 4 + 2] = Math.min(255, tmp.b * 255) | 0;
        col[idx * 4 + 3] = 255;
        par[idx * 4] = 6;                                    // sand pattern
        par[idx * 4 + 1] = Math.round(((Math.log2(0.42) + 2) / 5) * 255);
        par[idx * 4 + 2] = 10;
        par[idx * 4 + 3] = 255;
      }
      if ((j & 31) === 0) yield j / n * 0.8;
    }

    const idxArr = new Uint32Array(SEG * SEG * 6);
    let p = 0;
    for (let j = 0; j < SEG; j++) {
      for (let i = 0; i < SEG; i++) {
        const a0 = j * n + i, b0 = a0 + 1, c0 = a0 + n, d0 = c0 + 1;
        idxArr[p++] = a0; idxArr[p++] = c0; idxArr[p++] = b0;
        idxArr[p++] = b0; idxArr[p++] = c0; idxArr[p++] = d0;
      }
      if ((j & 63) === 0) yield 0.8 + (j / SEG) * 0.1;
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('acolor', new THREE.BufferAttribute(col, 4, true));
    g.setAttribute('mparam', new THREE.BufferAttribute(par, 4, true));
    g.setIndex(new THREE.BufferAttribute(idxArr, 1));
    yield 0.95;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    yield 1;
    return g;
  }
}

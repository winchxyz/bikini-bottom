// ---------------------------------------------------------------------------
//  Camera: a cinematic tour on a closed spline, a free-fly mode, and an orbit
//  mode.  All three share one transition system so switching never cuts.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { clamp, smoothstep } from './rng.js';

export class CameraRig {
  constructor(camera, dom, world) {
    this.cam = camera;
    this.dom = dom;
    this.world = world;
    this.mode = 'tour';

    this.pos = new THREE.Vector3(0, 40, 200);
    this.target = new THREE.Vector3(0, 12, 0);
    this.yaw = Math.PI; this.pitch = -0.15;
    this.vel = new THREE.Vector3();
    this.keys = new Set();
    this.speed = 34;
    this.locked = false;

    this.tourT = 0;
    this.tourMetresPerSec = 26;
    this.tourSpeed = 0.0062;
    this.tourLength = 1;
    this.curvePos = null;
    this.curveTgt = null;
    this._tp = new THREE.Vector3();
    this._tt = new THREE.Vector3();
    this._smoothP = null;
    this._smoothT = null;

    this.blend = 0;              // 0..1 transition weight
    this.blendFrom = { p: new THREE.Vector3(), t: new THREE.Vector3() };
    this.blendTo = null;

    this.orbit = { r: 90, phi: 0.9, theta: 0.6, centre: new THREE.Vector3() };
    this._drag = null;

    // look settings
    this.sensitivity = 1.0;
    this.invertY = false;
    this.invertX = false;

    this._bind();
  }

  _look(dx, dy, scale) {
    const s = scale * this.sensitivity;
    this.yaw -= dx * s * (this.invertX ? -1 : 1);
    this.pitch = clamp(this.pitch - dy * s * (this.invertY ? -1 : 1), -1.45, 1.45);
  }

  /* ------------------------------- input --------------------------------- */
  _bind() {
    const d = this.dom;
    const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Space',
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft']);
    addEventListener('keydown', (e) => {
      const t = document.activeElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyF') this.setMode('fly');
      if (e.code === 'KeyT') this.setMode('tour');
      if (e.code === 'KeyO') this.setMode('orbit');
      // touching WASD always means "let me drive" — waiting for the user to
      // find the mode buttons first is just a trap
      if (MOVE.has(e.code) && this.mode !== 'fly') this.setMode('fly');
      if (MOVE.has(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    d.addEventListener('click', () => {
      if (this.mode === 'fly' && !this.locked) d.requestPointerLock?.();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === d;
      document.getElementById('cross')?.classList.toggle('on', this.locked);
    });
    addEventListener('mousemove', (e) => {
      if (this.locked) {
        this._look(e.movementX, e.movementY, 0.0022);
      } else if (this._drag) {
        const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y;
        this._drag.x = e.clientX; this._drag.y = e.clientY;
        if (this.mode === 'orbit') {
          this.orbit.theta -= dx * 0.005 * this.sensitivity;
          this.orbit.phi = clamp(this.orbit.phi - dy * 0.005 * this.sensitivity, 0.08, 1.5);
        } else if (this.mode === 'fly') {
          this._look(dx, dy, 0.004);
        }
      }
    });
    d.addEventListener('mousedown', (e) => {
      if (this.mode === 'tour') this.setMode('fly');
      this._drag = { x: e.clientX, y: e.clientY };
    });
    addEventListener('mouseup', () => { this._drag = null; });
    d.addEventListener('wheel', (e) => {
      if (this.mode === 'orbit') this.orbit.r = clamp(this.orbit.r * (1 + Math.sign(e.deltaY) * 0.1), 12, 700);
      else this.speed = clamp(this.speed * (1 - Math.sign(e.deltaY) * 0.12), 3, 400);
      e.preventDefault();
    }, { passive: false });

    // touch: one finger looks, two fingers move forward
    let touch = null;
    d.addEventListener('touchstart', (e) => {
      touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, n: e.touches.length };
      if (this.mode === 'tour') this.setMode('fly');
    }, { passive: true });
    d.addEventListener('touchmove', (e) => {
      if (!touch) return;
      const dx = e.touches[0].clientX - touch.x, dy = e.touches[0].clientY - touch.y;
      touch.x = e.touches[0].clientX; touch.y = e.touches[0].clientY;
      this._look(dx, dy, 0.006);
      touch.n = e.touches.length;
    }, { passive: true });
    d.addEventListener('touchend', () => { touch = null; });
    this._touch = () => touch;
  }

  /* ------------------------------- modes --------------------------------- */
  setMode(m) {
    if (m === this.mode) return;
    this.blendFrom.p.copy(this.pos);
    this.blendFrom.t.copy(this.target);
    this.blend = 0;
    if (m === 'fly') {
      const dir = new THREE.Vector3().subVectors(this.target, this.pos).normalize();
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = Math.asin(clamp(dir.y, -1, 1));
    }
    if (m === 'orbit') {
      this.orbit.centre.copy(this.target);
      this.orbit.r = Math.max(30, this.pos.distanceTo(this.target));
      const off = new THREE.Vector3().subVectors(this.pos, this.target);
      this.orbit.phi = clamp(Math.asin(clamp(off.y / off.length(), -1, 1)), 0.08, 1.5);
      this.orbit.theta = Math.atan2(off.z, off.x);
    }
    this.mode = m;
    document.querySelectorAll('#tl button').forEach(b => {
      if (b.id === 'mTour' || b.id === 'mFly' || b.id === 'mOrbit')
        b.classList.toggle('on', b.id.toLowerCase().includes(m));
    });
    if (m !== 'fly' && document.pointerLockElement) document.exitPointerLock();
  }

  /* ------------------------------- tour ---------------------------------- */
  /**
   * Build the flythrough.  Two things matter: the path must not dive through
   * the seabed (the old version clamped Y per frame, which read as stuttering),
   * and it must be travelled at a constant speed in metres rather than a
   * constant fraction of the curve.
   */
  buildTour(landmarks) {
    const list = landmarks.filter(Boolean);
    if (list.length < 4) return;
    const order = list.slice().sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));

    const pts = [], tgts = [];
    for (const l of order) {
      const v = l.view || { d: 60, h: 22, a: 0 };
      pts.push(new THREE.Vector3(l.x + Math.sin(v.a) * v.d, l.y + v.h, l.z + Math.cos(v.a) * v.d));
      tgts.push(new THREE.Vector3(l.x, l.y + v.h * 0.32, l.z));
    }

    let cp = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.3);
    let ct = new THREE.CatmullRomCurve3(tgts, true, 'catmullrom', 0.3);

    // resample, lift anything that would clip the ground, then rebuild the
    // curve from the lifted samples so the whole path is smooth again
    if (this.world) {
      const N = Math.max(120, order.length * 12);
      const lifted = [], lookAt = [];
      const p = new THREE.Vector3(), t = new THREE.Vector3();
      for (let i = 0; i < N; i++) {
        const u = i / N;
        cp.getPointAt(u, p);
        ct.getPointAt(u, t);
        const g = this.world.height(p.x, p.z) + 16;
        lifted.push(new THREE.Vector3(p.x, Math.max(p.y, g), p.z));
        lookAt.push(t.clone());
      }
      // two smoothing passes over the lifted heights kills the kinks
      for (let pass = 0; pass < 3; pass++)
        for (let i = 0; i < N; i++) {
          const a = lifted[(i - 1 + N) % N], b = lifted[i], c = lifted[(i + 1) % N];
          b.y = (a.y + b.y * 2 + c.y) * 0.25;
        }
      const keep = [], keepT = [];
      const stride = Math.max(1, Math.round(N / (order.length * 4)));
      for (let i = 0; i < N; i += stride) { keep.push(lifted[i]); keepT.push(lookAt[i]); }
      cp = new THREE.CatmullRomCurve3(keep, true, 'catmullrom', 0.25);
      ct = new THREE.CatmullRomCurve3(keepT, true, 'catmullrom', 0.25);
    }

    this.curvePos = cp;
    this.curveTgt = ct;
    this.tourLandmarks = order;
    // constant ground speed regardless of how long the loop turned out
    this.tourLength = cp.getLength();
    this.tourSpeed = this.tourMetresPerSec / Math.max(this.tourLength, 1);
  }

  flyTo(landmark, instant = false) {
    const v = landmark.view || { d: 60, h: 22, a: 0 };
    const p = new THREE.Vector3(
      landmark.x + Math.sin(v.a) * v.d,
      landmark.y + v.h,
      landmark.z + Math.cos(v.a) * v.d);
    const t = new THREE.Vector3(landmark.x, landmark.y + v.h * 0.32, landmark.z);
    if (instant) { this.pos.copy(p); this.target.copy(t); return; }
    this.setMode('fly');
    this.blendFrom.p.copy(this.pos);
    this.blendFrom.t.copy(this.target);
    this.blendTo = { p, t };
    this.blend = 0;
  }

  /* ------------------------------- update -------------------------------- */
  update(dt, time) {
    const p = new THREE.Vector3(), t = new THREE.Vector3();

    if (this.mode === 'tour' && this.curvePos) {
      this.tourT = (this.tourT + dt * this.tourSpeed) % 1;
      this.curvePos.getPointAt(this.tourT, this._tp);
      this.curveTgt.getPointAt((this.tourT + 0.010) % 1, this._tt);
      this._tp.y += Math.sin(time * 0.27) * 1.1;
      // critically-damped follow: the raw curve is already smooth, this just
      // takes the edge off any remaining direction changes
      if (!this._smoothP) {
        this._smoothP = this._tp.clone();
        this._smoothT = this._tt.clone();
      }
      const k = 1 - Math.pow(0.0025, dt);
      this._smoothP.lerp(this._tp, k);
      this._smoothT.lerp(this._tt, k * 0.75);
      p.copy(this._smoothP);
      t.copy(this._smoothT);
    } else if (this.mode === 'orbit') {
      const o = this.orbit;
      p.set(
        o.centre.x + Math.cos(o.theta) * Math.cos(o.phi) * o.r,
        o.centre.y + Math.sin(o.phi) * o.r,
        o.centre.z + Math.sin(o.theta) * Math.cos(o.phi) * o.r);
      t.copy(o.centre);
      o.theta += dt * 0.03;
    } else {
      // free fly
      const fwd = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch));
      // right = cross(forward, up).  This was negated, which is why strafing
      // went the wrong way: A pushed you right and D pushed you left.
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
      const acc = new THREE.Vector3();
      const K = this.keys;
      if (K.has('KeyW') || K.has('ArrowUp')) acc.add(fwd);
      if (K.has('KeyS') || K.has('ArrowDown')) acc.sub(fwd);
      if (K.has('KeyD') || K.has('ArrowRight')) acc.add(right);
      if (K.has('KeyA') || K.has('ArrowLeft')) acc.sub(right);
      if (K.has('KeyE') || K.has('Space')) acc.y += 1;
      if (K.has('KeyQ') || K.has('ShiftRight')) acc.y -= 1;
      if (this._touch && this._touch() && this._touch().n >= 2) acc.add(fwd);
      const boost = (K.has('ShiftLeft') ? 3.4 : 1) * (K.has('ControlLeft') ? 0.28 : 1);
      if (acc.lengthSq() > 0) acc.normalize().multiplyScalar(this.speed * boost);
      this.vel.lerp(acc, 1 - Math.pow(0.0012, dt));
      this.pos.addScaledVector(this.vel, dt);
      const g = this.world ? this.world.height(this.pos.x, this.pos.z) + 2.2 : -1e9;
      if (this.pos.y < g) { this.pos.y = g; this.vel.y = Math.max(0, this.vel.y); }
      if (this.pos.y > 620) { this.pos.y = 620; this.vel.y = Math.min(0, this.vel.y); }
      p.copy(this.pos);
      t.copy(this.pos).add(fwd.multiplyScalar(20));
    }

    // one-shot fly-to
    if (this.blendTo) {
      this.blend = Math.min(1, this.blend + dt * 0.62);
      const k = smoothstep(0, 1, this.blend);
      p.copy(this.blendFrom.p).lerp(this.blendTo.p, k);
      t.copy(this.blendFrom.t).lerp(this.blendTo.t, k);
      if (this.blend >= 1) {
        this.pos.copy(this.blendTo.p);
        const dir = new THREE.Vector3().subVectors(this.blendTo.t, this.blendTo.p).normalize();
        this.yaw = Math.atan2(-dir.x, -dir.z);
        this.pitch = Math.asin(clamp(dir.y, -1, 1));
        this.blendTo = null;
      }
    } else if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt * 1.1);
      const k = smoothstep(0, 1, this.blend);
      p.lerp(this.blendFrom.p, 1 - k);
      t.lerp(this.blendFrom.t, 1 - k);
      if (this.mode === 'fly') this.pos.copy(p);
    }

    if (this.mode !== 'fly') this.pos.copy(p);
    this.target.copy(t);
    this.cam.position.copy(p);
    this.cam.lookAt(t);
  }

  /** landmark nearest the camera, for the on-screen caption */
  nearest(landmarks) {
    let best = null, bd = 1e9;
    for (const l of landmarks) {
      const d = Math.hypot(l.x - this.pos.x, l.z - this.pos.z);
      const score = d - (l.r || 10) * 1.4;
      if (score < bd) { bd = score; best = l; }
    }
    return bd < 90 ? best : null;
  }
}

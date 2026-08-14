// ---------------------------------------------------------------------------
//  Signage.  Text is the one thing that genuinely wants a raster, so every sign
//  in town is painted into a <canvas> at generation time and uploaded once.
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';

const FONT = '900 italic {S}px "Trebuchet MS", "Segoe UI", Impact, sans-serif';
const FONT_PLAIN = '800 {S}px "Trebuchet MS", "Segoe UI", sans-serif';

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/**
 * @param {string[]} lines
 * @param {object}   o  { w,h, bg, border, ink, shape, accent, italic, pad, glow }
 * @returns {THREE.CanvasTexture}
 */
export function makeSignTexture(lines, o = {}) {
  const w = o.w || 640, h = o.h || 256;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c = cv.getContext('2d');
  const shape = o.shape || 'plank';
  const bg = o.bg ?? '#f6efd8';
  const border = o.border ?? '#2b1a0e';
  const ink = o.ink ?? '#2b1a0e';
  const bw = o.bw ?? Math.round(h * 0.045);

  c.clearRect(0, 0, w, h);

  if (shape !== 'none') {
    c.fillStyle = bg;
    c.strokeStyle = border;
    c.lineWidth = bw;
    const m = bw;
    if (shape === 'oval') {
      c.beginPath();
      c.ellipse(w / 2, h / 2, w / 2 - m, h / 2 - m, 0, 0, Math.PI * 2);
      c.fill(); c.stroke();
    } else if (shape === 'round') {
      roundRect(c, m, m, w - m * 2, h - m * 2, h * 0.22); c.fill(); c.stroke();
    } else if (shape === 'plank') {
      roundRect(c, m, m, w - m * 2, h - m * 2, h * 0.06); c.fill(); c.stroke();
      // wood grain
      c.save(); c.globalAlpha = 0.16; c.strokeStyle = border; c.lineWidth = 1.5;
      for (let i = 0; i < 22; i++) {
        const y = m + Math.random() * (h - m * 2);
        c.beginPath(); c.moveTo(m, y);
        for (let x = m; x < w - m; x += 26)
          c.lineTo(x, y + Math.sin(x * 0.03 + i) * 2.4);
        c.stroke();
      }
      c.restore();
    } else if (shape === 'banner') {
      c.beginPath();
      c.moveTo(m, m); c.lineTo(w - m, m); c.lineTo(w - m, h - m);
      c.lineTo(w / 2, h - m - h * 0.16); c.lineTo(m, h - m);
      c.closePath(); c.fill(); c.stroke();
    }
    if (o.accent) {                      // decorative inner rule
      c.strokeStyle = o.accent; c.lineWidth = bw * 0.6;
      const k = bw * 2.4;
      if (shape === 'oval') {
        c.beginPath(); c.ellipse(w / 2, h / 2, w / 2 - k, h / 2 - k, 0, 0, Math.PI * 2); c.stroke();
      } else { roundRect(c, k, k, w - k * 2, h - k * 2, h * 0.1); c.stroke(); }
    }
  }

  // ---- text ----
  const pad = o.pad ?? 0.14;
  const boxW = w * (1 - pad * 2), boxH = h * (1 - pad * 2);
  const n = lines.length;
  const lineH = boxH / n;
  const fontTpl = o.italic === false ? FONT_PLAIN : FONT;

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  lines.forEach((line, i) => {
    let size = Math.floor(lineH * (o.tight ? 0.98 : 0.86));
    c.font = fontTpl.replace('{S}', size);
    while (c.measureText(line).width > boxW && size > 8) {
      size -= 2;
      c.font = fontTpl.replace('{S}', size);
    }
    const y = h * pad + lineH * (i + 0.5);
    if (o.glow) {
      c.save(); c.shadowColor = o.glow; c.shadowBlur = size * 0.55;
      c.fillStyle = o.glow; c.fillText(line, w / 2, y); c.restore();
    }
    c.lineWidth = Math.max(3, size * 0.13);
    c.strokeStyle = o.outline ?? border;
    c.lineJoin = 'round';
    c.strokeText(line, w / 2, y);
    c.fillStyle = Array.isArray(ink) ? ink[i % ink.length] : ink;
    c.fillText(line, w / 2, y);
  });

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** A quad carrying a sign texture, sized to the texture's aspect. */
export function signMesh(texture, width, material) {
  const img = texture.image;
  const aspect = img.height / img.width;
  const g = new THREE.PlaneGeometry(width, width * aspect);
  const m = new THREE.Mesh(g, material);
  m.userData.signWidth = width;
  return m;
}

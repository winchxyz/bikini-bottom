// ---------------------------------------------------------------------------
//  Post stack.
//
//    main pass ──► [ HDR colour | normal·ink·depth ]
//                        │            │
//                        │            ├─► ink outline (screen-space edges)
//                        │            └─► god rays (radial blur of the sky mask)
//                        └─► bright pass ─► 2-level separable bloom
//                                   │
//                        composite ─┴─► tone map, grade, vignette, sRGB
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';

const VERT = /* glsl */`
out vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

function quad(fragment, uniforms) {
  const g = new THREE.PlaneGeometry(2, 2);
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false, depthWrite: false,
    uniforms,
    vertexShader: `precision highp float;
      in vec3 position; in vec2 uv;
      ${VERT}`,
    fragmentShader: `precision highp float;
      layout(location = 0) out vec4 fragColor;
      in vec2 vUv;
      ${fragment}`,
  });
  return new THREE.Mesh(g, m);
}

export class PostFX {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.enabled = true;
    this.quality = 1;

    const rtOpts = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    };
    this.rtScene = new THREE.WebGLRenderTarget(width, height, { ...rtOpts, count: 2 });
    this.rtScene.textures[0].name = 'colour';
    this.rtScene.textures[1].name = 'gbuffer';

    const half = (w, h, s) => new THREE.WebGLRenderTarget(
      Math.max(2, Math.floor(w / s)), Math.max(2, Math.floor(h / s)),
      { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });

    this.rtA = half(width, height, 2);
    this.rtB = half(width, height, 2);
    this.rtC = half(width, height, 4);
    this.rtD = half(width, height, 4);
    this.rtGod = half(width, height, 4);
    this.rtGod2 = half(width, height, 4);

    /* ------------------------------ bright ------------------------------- */
    this.uBright = {
      tSrc: { value: this.rtScene.textures[0] },
      uThreshold: { value: 1.02 },
      uSoft: { value: 0.65 },
    };
    this.pBright = quad(/* glsl */`
      uniform sampler2D tSrc; uniform float uThreshold; uniform float uSoft;
      void main(){
        vec3 c = texture(tSrc, vUv).rgb;
        float l = dot(c, vec3(0.2126,0.7152,0.0722));
        float k = smoothstep(uThreshold, uThreshold+uSoft, l);
        fragColor = vec4(c*k, 1.0);
      }`, this.uBright);

    /* ------------------------------- blur -------------------------------- */
    this.uBlur = { tSrc: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uTexel: { value: new THREE.Vector2() } };
    this.pBlur = quad(/* glsl */`
      uniform sampler2D tSrc; uniform vec2 uDir; uniform vec2 uTexel;
      void main(){
        vec2 o = uDir*uTexel;
        vec3 s = texture(tSrc, vUv).rgb*0.2270270270;
        s += texture(tSrc, vUv + o*1.3846153846).rgb*0.3162162162;
        s += texture(tSrc, vUv - o*1.3846153846).rgb*0.3162162162;
        s += texture(tSrc, vUv + o*3.2307692308).rgb*0.0702702703;
        s += texture(tSrc, vUv - o*3.2307692308).rgb*0.0702702703;
        fragColor = vec4(s, 1.0);
      }`, this.uBlur);

    /* ------------------------------ downsample --------------------------- */
    this.uCopy = { tSrc: { value: null } };
    this.pCopy = quad(`uniform sampler2D tSrc;
      void main(){ fragColor = vec4(texture(tSrc,vUv).rgb,1.0); }`, this.uCopy);

    /* ------------------------------ god rays ----------------------------- */
    this.uGodMask = {
      tG: { value: this.rtScene.textures[1] },
      tC: { value: this.rtScene.textures[0] },
      uSunUV: { value: new THREE.Vector2(0.5, 0.5) },
    };
    this.pGodMask = quad(/* glsl */`
      uniform sampler2D tG; uniform sampler2D tC; uniform vec2 uSunUV;
      void main(){
        vec4 g = texture(tG, vUv);
        float sky = smoothstep(0.985, 0.999, g.a);
        vec3 c = texture(tC, vUv).rgb;
        float l = dot(c, vec3(0.2126,0.7152,0.0722));
        float near = 1.0 - smoothstep(0.0, 0.85, length((vUv-uSunUV)*vec2(1.0,0.62)));
        fragColor = vec4(c*sky*min(l,6.0)*near, 1.0);
      }`, this.uGodMask);

    this.uGod = {
      tSrc: { value: null }, uSunUV: { value: new THREE.Vector2(0.5, 0.5) },
      uDensity: { value: 0.62 }, uDecay: { value: 0.955 }, uWeight: { value: 0.30 },
    };
    this.pGod = quad(/* glsl */`
      uniform sampler2D tSrc; uniform vec2 uSunUV;
      uniform float uDensity; uniform float uDecay; uniform float uWeight;
      void main(){
        vec2 uv = vUv;
        vec2 delta = (uv - uSunUV) * (uDensity/24.0);
        float illum = 1.0;
        vec3 acc = vec3(0.0);
        for(int i=0;i<24;i++){
          uv -= delta;
          // textureLod: sampling inside a loop must not rely on implicit derivatives
          acc += textureLod(tSrc, clamp(uv, vec2(0.001), vec2(0.999)), 0.0).rgb * illum * uWeight;
          illum *= uDecay;
        }
        fragColor = vec4(acc, 1.0);
      }`, this.uGod);

    /* ----------------------------- composite ----------------------------- */
    this.uComp = {
      tColour: { value: this.rtScene.textures[0] },
      tG: { value: this.rtScene.textures[1] },
      tBloomA: { value: this.rtA.texture },
      tBloomB: { value: this.rtC.texture },
      tGod: { value: this.rtGod2.texture },
      uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
      uTime: { value: 0 },
      uInk: { value: 1.0 },
      uInkColor: { value: new THREE.Color(0x0a2334) },
      uBloom: { value: 1.0 },
      uGodStrength: { value: 1.0 },
      uSunUV: { value: new THREE.Vector2(0.5, 0.5) },
      uSunColor: { value: new THREE.Color(0xfff2c4) },
      uExposure: { value: 0.92 },
      uSat: { value: 1.20 },
      uVignette: { value: 0.34 },
      uDistort: { value: 1.0 },
      uAspect: { value: width / height },
      uFar: { value: 2400 },
    };
    this.pComp = quad(/* glsl */`
      uniform sampler2D tColour, tG, tBloomA, tBloomB, tGod;
      uniform vec2 uTexel, uSunUV;
      uniform float uTime, uInk, uBloom, uGodStrength, uExposure, uSat, uVignette, uDistort, uAspect, uFar;
      uniform vec3 uInkColor, uSunColor;

      vec3 octDecode(vec2 e){
        e = e*2.0-1.0;
        vec3 n = vec3(e.xy, 1.0-abs(e.x)-abs(e.y));
        float t = max(-n.z, 0.0);
        n.x += n.x >= 0.0 ? -t : t;
        n.y += n.y >= 0.0 ? -t : t;
        return normalize(n);
      }
      float h12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*0.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }

      // ACES-ish filmic curve
      vec3 tonemap(vec3 x){
        const float a=2.51,b=0.03,c=2.43,d=0.59,e=0.14;
        return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0);
      }

      void main(){
        // gentle underwater refraction of the whole frame
        vec2 w = vec2(
          sin(vUv.y*11.0 + uTime*0.55)*0.0012 + sin(vUv.y*3.1 - uTime*0.31)*0.0016,
          cos(vUv.x*9.0  - uTime*0.47)*0.0011 + cos(vUv.x*2.7 + uTime*0.26)*0.0014);
        w *= uDistort;
        vec2 uv = vUv + w;

        vec4 g0 = texture(tG, uv);
        float d0 = g0.a;
        vec3  n0 = octDecode(g0.rg);

        /* ---------------- ink lines from depth + normal + id -------------
           Three independent tests, each compared against its own threshold
           and combined with max() — summing them inks whole surfaces.       */
        float wpx = mix(1.0, 2.4, clamp(uInk - 1.0, 0.0, 1.0));
        vec2 t = uTexel*wpx;
        vec2 offs[4] = vec2[4](vec2(1,0), vec2(-1,0), vec2(0,1), vec2(0,-1));

        float zc = d0*uFar;                 // this fragment, in metres
        float depthEdge = 0.0;              // relative step away from the camera
        float normEdge  = 0.0;              // crease between facets
        float idEdge    = 0.0;              // boundary between two flat colours
        for(int i=0;i<4;i++){
          vec4 gs = textureLod(tG, uv + offs[i]*t, 0.0);
          float zn = gs.a*uFar;
          depthEdge = max(depthEdge, (zn - zc)/max(zc, 1.5));
          normEdge  = max(normEdge, 1.0 - clamp(dot(octDecode(gs.rg), n0), 0.0, 1.0));
          if(gs.a < 0.995) idEdge = max(idEdge, step(0.035, abs(gs.b - g0.b)));
        }

        float silhouette = smoothstep(0.010, 0.030, depthEdge);
        // ~18°–36°: enough to catch a moai's nose, not enough to ink a sphere
        float crease     = smoothstep(0.050, 0.200, normEdge);
        float colourLine = idEdge*0.72;
        float ink = max(silhouette, max(crease*0.9, colourLine));
        ink *= smoothstep(0.999, 0.985, d0);          // never ink the open water
        ink *= uInk;
        ink *= 1.0 - smoothstep(0.22, 0.60, d0);      // lines dissolve into the murk

        vec3 col = texture(tColour, uv).rgb;
        col = mix(col, uInkColor*mix(0.6,1.4,h12(vUv*713.0)), clamp(ink,0.0,1.0)*0.92);

        /* ---------------------------- bloom ------------------------------ */
        vec3 bl = texture(tBloomA, uv).rgb*0.62 + texture(tBloomB, uv).rgb*0.85;
        col += bl*uBloom*0.55;

        /* --------------------------- god rays ---------------------------- */
        vec3 gr = texture(tGod, uv).rgb;
        col += gr*uGodStrength*0.9*uSunColor;

        /* ------------------------- grade + output ------------------------ */
        col *= uExposure;
        col = tonemap(col);
        float l = dot(col, vec3(0.2126,0.7152,0.0722));
        col = clamp(mix(vec3(l), col, uSat), 0.0, 1.0);
        // cool the shadows, warm the highlights a touch
        col = mix(col*vec3(0.93,0.99,1.06), col*vec3(1.05,1.0,0.95), smoothstep(0.25,0.85,l));

        vec2 vc = (vUv-0.5)*vec2(uAspect,1.0);
        col *= 1.0 - uVignette*dot(vc,vc)*0.9;

        // dither to kill banding in the big smooth water gradients
        col += (h12(vUv*1024.0+uTime)-0.5)*0.004;

        col = pow(max(col,0.0), vec3(1.0/2.2));
        fragColor = vec4(col, 1.0);
      }`, this.uComp);

    this.setSize(width, height);
  }

  setSize(w, h) {
    this.width = w; this.height = h;
    this.rtScene.setSize(w, h);
    this.rtA.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.rtB.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.rtC.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.rtD.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.rtGod.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.rtGod2.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.uComp.uTexel.value.set(1 / w, 1 / h);
    this.uComp.uAspect.value = w / h;
  }

  _draw(mesh, target) {
    this.scene.clear();
    this.scene.add(mesh);
    this.renderer.setRenderTarget(target);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.scene, this.cam);
  }

  _blur(src, tmp, dst, radius = 1) {
    const w = dst.width, h = dst.height;
    this.pBlur.material.uniforms.tSrc.value = src.texture ? src.texture : src;
    this.pBlur.material.uniforms.uDir.value.set(radius, 0);
    this.pBlur.material.uniforms.uTexel.value.set(1 / w, 1 / h);
    this._draw(this.pBlur, tmp);
    this.pBlur.material.uniforms.tSrc.value = tmp.texture;
    this.pBlur.material.uniforms.uDir.value.set(0, radius);
    this._draw(this.pBlur, dst);
  }

  render(sunUV, sunVisible, time) {
    const r = this.renderer;
    this.uComp.uTime.value = time;
    this.uComp.uSunUV.value.copy(sunUV);
    this.uGod.uSunUV.value.copy(sunUV);
    this.uGodMask.uSunUV.value.copy(sunUV);
    this.uComp.uGodStrength.value = this._godBase * sunVisible;

    // bloom: bright → separable blur at 1/2, downsample, wider blur at 1/4.
    // every pass reads one target and writes a different one — never both.
    this.uBright.tSrc.value = this.rtScene.textures[0];
    this._draw(this.pBright, this.rtA);
    this._blur(this.rtA, this.rtB, this.rtA, 1.35);
    this.uCopy.tSrc.value = this.rtA.texture;
    this._draw(this.pCopy, this.rtC);
    this._blur(this.rtC, this.rtD, this.rtC, 2.4);
    this._blur(this.rtC, this.rtD, this.rtC, 4.2);

    // god rays
    if (this._godBase * sunVisible > 0.001) {
      this._draw(this.pGodMask, this.rtGod);
      this.uGod.tSrc.value = this.rtGod.texture;
      this._draw(this.pGod, this.rtGod2);
    }

    // composite to screen
    r.setRenderTarget(null);
    this.scene.clear();
    this.scene.add(this.pComp);
    r.render(this.scene, this.cam);
  }

  set godStrength(v) { this._godBase = v; }
  get godStrength() { return this._godBase ?? 1; }
}

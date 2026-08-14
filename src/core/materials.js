// ---------------------------------------------------------------------------
//  Materials.  One surface shader generator drives every lit object in the
//  world; variants only differ by a couple of #defines and an optional snippet
//  of vertex animation.  All of them render into a 2-attachment G-buffer:
//     0 : HDR colour
//     1 : rg = octahedral world normal, b = ink id, a = linear depth / far
// ---------------------------------------------------------------------------

import * as THREE from '../../vendor/three.module.js';
import { NOISE, PATTERNS, WATER, SHADOW, TOON } from './glsl.js';

/* ------------------------- globally shared uniforms ----------------------- */
export const U = {
  uTime: { value: 0 },
  uFar: { value: 2400 },
  uCamPos: { value: new THREE.Vector3() },
  uSunDir: { value: new THREE.Vector3(-0.42, -0.78, -0.46).normalize() },
  uSunColor: { value: new THREE.Color(0xfff2c4) },
  uSkyColor: { value: new THREE.Color(0x51d7ef) },
  uHorizonColor: { value: new THREE.Color(0x1e93c4) },
  uDeepColor: { value: new THREE.Color(0x0a4a70) },
  uAmbGround: { value: new THREE.Color(0x2c6f7a) },
  uMurk: { value: 1.0 },
  uCaustic: { value: 1.0 },
  uBands: { value: 4 },
  uRimPower: { value: 3.0 },
  uShadowMap: { value: null },
  uShadowMat: { value: new THREE.Matrix4() },
  uShadowTexel: { value: 1 / 2048 },
  uShadowOn: { value: 1 },
  uNight: { value: 0 },
  uFogPatch: { value: new THREE.Vector4(0, 0, 1, 0) },
  uFogPatchColor: { value: new THREE.Color(0x63705c) },
};

// three's GLSL3 path deliberately declares no fragment outputs, so we own both.
const COMMON_OUT = /* glsl */`
layout(location = 0) out vec4 fragColor;
layout(location = 1) out vec4 gBuf;
vec2 octEncode(vec3 n){
  n /= (abs(n.x)+abs(n.y)+abs(n.z));
  vec2 e = n.z >= 0.0 ? n.xy
         : (1.0-abs(n.yx))*vec2(n.x>=0.0?1.0:-1.0, n.y>=0.0?1.0:-1.0);
  return e*0.5+0.5;
}
`;

const VERT_HEAD = /* glsl */`
attribute vec4 acolor;
attribute vec4 mparam;
out vec3 vWorld;
out vec3 vNrm;
out vec2 vUv;
out vec4 vCol;
out vec4 vPar;
out vec3 vInst;
out float vDepth;
`;

const FRAG_HEAD = /* glsl */`
in vec3 vWorld;
in vec3 vNrm;
in vec2 vUv;
in vec4 vCol;
in vec4 vPar;
in vec3 vInst;
in float vDepth;
uniform float uFar;
uniform float uNight;
vec3 srgb2lin(vec3 c){ return pow(c, vec3(2.2)); }
`;

/**
 * Build a lit surface material.
 * @param opts.vertex     extra GLSL executed in the vertex stage; may modify
 *                        `pos` (object space) and `nrm`.
 * @param opts.fragment   extra GLSL executed after albedo is resolved; may
 *                        modify `albedo`, `alpha`, `gloss`.
 */
export function makeSurfaceMaterial(opts = {}) {
  const {
    vertex = '', fragment = '', defines = {}, uniforms = {},
    transparent = false, side = THREE.FrontSide, depthWrite = true,
    instanced = false, declarations = '', fragDeclarations = '',
    // Ink ids separate adjacent flat colours.  Anything whose vertex colour
    // varies *continuously* must pin this, or the fract() wrap paints contour
    // lines across it.
    inkId = 'fract(dot(vCol.rgb, vec3(0.3137,0.5231,0.7717))*6.0 + patId*0.137)',
    terrace = 1.0,
  } = opts;

  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent, side, depthWrite,
    defines: { ...defines },
    uniforms: THREE.UniformsUtils.merge ? Object.assign({}, U, uniforms) : Object.assign({}, U, uniforms),
    vertexShader: /* glsl */`
      ${VERT_HEAD}
      ${NOISE}
      uniform float uTime;
      uniform vec3 uCamPos;
      ${declarations}
      void main(){
        vec3 pos = position;
        vec3 nrm = normal;
        vUv  = uv;
        vCol = acolor;
        vPar = mparam;
        ${vertex}
        mat3 nrmMat = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          pos = (instanceMatrix * vec4(pos, 1.0)).xyz;
          nrm = mat3(instanceMatrix) * nrm;
        #endif
        // three writes instanceColor in linear space, so it is applied to the
        // albedo *after* the sRGB decode rather than multiplied into vCol
        vInst = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vInst = instanceColor;
        #endif
        vec4 world = modelMatrix * vec4(pos,1.0);
        vWorld = world.xyz;
        vNrm   = normalize(nrmMat * nrm);
        vec4 mv = viewMatrix * world;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      ${COMMON_OUT}
      ${FRAG_HEAD}
      ${NOISE}
      ${PATTERNS}
      ${WATER}
      ${SHADOW}
      ${TOON}
      ${fragDeclarations}
      void main(){
        vec3 N = normalize(vNrm);
        if(!gl_FrontFacing) N = -N;
        vec3 V = normalize(uCamPos - vWorld);

        vec3  albedo = srgb2lin(vCol.rgb) * mix(vec3(1.0), vInst, vCol.a);
        float patId  = floor(vPar.x*255.0+0.5);
        float patScl = exp2(vPar.y*5.0-2.0);
        float gloss  = vPar.z;
        float detail = vPar.w;
        float alpha  = 1.0;

        vec4 pat = patternSample(patId, vWorld, N, vUv, patScl, detail);
        albedo *= pat.rgb;
        gloss   = clamp(gloss + pat.a, 0.0, 1.0);

        float ao = 1.0;
        ${fragment}

        float ndl = dot(N,-uSunDir);
        float sh  = shadowAt(vWorld, ndl);
        vec3 col  = toonShade(albedo, N, V, vWorld, gloss, ao, sh, float(${terrace}));
        // lit windows, lamps and neon
        if(patId > 14.5 && patId < 15.5){
          col += albedo*(0.55 + 3.2*uNight) + vec3(0.05,0.04,0.01)*uNight;
        }
        col = waterMedium(col, vDepth, vWorld, -V);

        fragColor = vec4(col, alpha);
        float inkId = ${inkId};
        gBuf = vec4(octEncode(N), inkId, clamp(vDepth/uFar,0.0,1.0));
      }`,
  });
}

/* ------------------------------ the variants ------------------------------ */

/** everything static: city, terrain, landmarks */
export function staticMaterial() {
  return makeSurfaceMaterial({});
}

/** seabed — sand that turns to rock on steep slopes, wetter in hollows */
export function terrainMaterial() {
  return makeSurfaceMaterial({
    inkId: '0.5',          // the seabed is one continuous surface: no inner lines
    terrace: 0.12,         // almost smooth shading — see toonBand()
    fragment: /* glsl */`
      float slope = 1.0 - clamp(N.y,0.0,1.0);
      float rocky = smoothstep(0.30,0.62,slope);
      if(rocky > 0.004){        // the stone pattern is expensive; flats skip it
        vec4 rockPat = patternSample(4.0, vWorld, N, vUv, 0.35, 1.0);
        vec3 rockCol = srgb2lin(vec3(0.36,0.42,0.47))*rockPat.rgb;
        albedo = mix(albedo, rockCol, rocky);
      }
      // scattered patches of turquoise algae
      float algae = smoothstep(0.52,0.95, fbm2b(vWorld.xz*0.030,4)) * (1.0-rocky);
      albedo = mix(albedo, albedo*vec3(0.74,1.00,0.84), algae*0.24);
      gloss = mix(gloss, 0.02, rocky);
      ao = 1.0 - 0.25*smoothstep(0.2,0.8,slope);
    `,
  });
}

/** kelp, sea grass, palm-ish fronds — bends with a travelling current */
export function foliageMaterial() {
  return makeSurfaceMaterial({
    side: THREE.DoubleSide,
    declarations: /* glsl */`
      attribute vec4 asway;   // x seed, y stiffness, z height, w phase
      uniform float uSway;
    `,
    vertex: /* glsl */`
      float h = clamp(pos.y/max(asway.z,0.001), 0.0, 1.0);
      float k = pow(h, 1.5)*asway.y;
      float t = uTime*0.9 + asway.w;
      vec3 wp = (modelMatrix*vec4(pos,1.0)).xyz;
      float big = sin(t*0.55 + wp.x*0.035 + wp.z*0.028);
      float rip = sin(t*2.1 + wp.y*0.35 + asway.x*6.28)*0.35;
      pos.x += (big*1.9 + rip)*k*uSway;
      pos.z += (cos(t*0.47 + wp.z*0.04)*1.6 + rip*0.7)*k*uSway;
      pos.y -= k*k*0.35;
    `,
    uniforms: { uSway: { value: 1 } },
  });
}

/** instanced creatures: jellyfish bells, fish, drifting anemones */
export function creatureMaterial(kind = 0) {
  return makeSurfaceMaterial({
    side: THREE.DoubleSide,
    defines: { KIND: kind },
    declarations: /* glsl */`
      attribute vec4 ainst;   // x seed, y scale, z phase, w variant
      attribute vec3 aorigin;
      attribute vec3 atint;
      out vec3 vTint;
      uniform float uDrift;
      mat3 rotY3(float a){ float c=cos(a),s=sin(a); return mat3(c,0,-s, 0,1,0, s,0,c); }
    `,
    vertex: /* glsl */`
      vTint = atint;
      float t = uTime + ainst.z*20.0;
      float s = ainst.y;
      #if KIND == 0
        // jellyfish: bell pulses, tentacles trail, whole body bobs
        float pulse = sin(t*1.5)*0.5+0.5;
        float bell  = clamp(pos.y,0.0,1.0);
        pos.xz *= 1.0 + pulse*0.20*(1.0-bell) - 0.10*bell;
        pos.y  *= 1.0 - pulse*0.16;
        pos.y  += (pos.y<0.0) ? sin(t*2.0+pos.y*2.2+ainst.x*6.0)*0.10*(-pos.y) : 0.0;
        pos.x  += (pos.y<0.0) ? sin(t*1.7+ainst.x*9.0)*0.07*(-pos.y) : 0.0;
      #elif KIND == 1
        // fish: body wave along +Z
        float wave = sin(t*6.0 + pos.z*2.2 + ainst.x*6.28);
        pos.x += wave*0.11*smoothstep(-0.1,0.9,pos.z);
      #else
        // sky flowers: slow breathing
        pos *= 1.0 + sin(t*0.5+ainst.x*6.28)*0.03;
      #endif
      pos *= s;
      pos = rotY3(ainst.x*6.2831 + t*uDrift*0.05*(ainst.w-0.5)) * pos;
      pos += aorigin;
      #if KIND == 0
        pos.y += sin(t*0.8+ainst.x*6.28)*1.6*uDrift;
        pos.x += sin(t*0.31+ainst.x*11.0)*3.0*uDrift;
        pos.z += cos(t*0.27+ainst.x*7.0)*3.0*uDrift;
      #elif KIND == 1
        float sp = 2.0+ainst.w*3.0;
        float ang = t*0.12*sp/max(ainst.y,0.4) + ainst.x*6.2831;
        float rad = 10.0+ainst.w*22.0;
        pos.x += cos(ang)*rad; pos.z += sin(ang)*rad;
        pos.y += sin(t*0.6+ainst.x*6.28)*1.2;
      #else
        pos.x += sin(t*0.06+ainst.x*6.28)*9.0;
        pos.z += cos(t*0.05+ainst.x*4.0)*9.0;
      #endif
    `,
    fragDeclarations: 'in vec3 vTint;',
    fragment: /* glsl */`
      albedo *= vTint;
      #if KIND == 0
        // jellyfish read as glassy: translucent, brighter at the silhouette,
        // but keep enough of the tint that they stay pink instead of white
        float fres = pow(1.0 - abs(dot(N, V)), 2.2);
        alpha  = 0.74 + 0.24*fres;      // mostly opaque, or the water bleaches them
        albedo  = vTint*vTint*1.15;
        albedo += vTint*fres*0.55;
        gloss   = 0.55;
      #endif`,
    uniforms: { uDrift: { value: 1 } },
  });
}

/**
 * Walking townsfolk.  Limbs are rotated about their own pivot in the vertex
 * shader from a per-instance walk phase, so a whole crowd is one draw call.
 *   apart  = (part id, pivot height)   0 body · 1 L leg · 2 R leg · 3 L arm · 4 R arm
 *   aphase = (phase offset, stride rate)  — per instance
 */
export function walkerMaterial() {
  return makeSurfaceMaterial({
    side: THREE.DoubleSide,
    declarations: /* glsl */`
      attribute vec2 apart;
      attribute vec2 aphase;
      uniform float uWalk;
    `,
    vertex: /* glsl */`
      float part = apart.x;
      float pivot = apart.y;
      float ph = uTime*aphase.y*uWalk + aphase.x;
      float swing = sin(ph);
      float ang = 0.0;
      if(part > 0.5 && part < 2.5)      ang = (part < 1.5 ?  swing : -swing) * 0.62;
      else if(part > 2.5)               ang = (part < 3.5 ? -swing :  swing) * 0.46;
      if(part > 0.5){
        vec3 q = pos - vec3(0.0, pivot, 0.0);
        float c = cos(ang), s = sin(ang);
        q = vec3(q.x, c*q.y - s*q.z, s*q.y + c*q.z);
        pos = q + vec3(0.0, pivot, 0.0);
        nrm = vec3(nrm.x, c*nrm.y - s*nrm.z, s*nrm.y + c*nrm.z);
      }
      pos.y += abs(sin(ph))*0.045;
      pos.x += sin(ph*2.0)*0.012;
    `,
    uniforms: { uWalk: { value: 1 } },
  });
}

/* -------------------------- non-surface materials ------------------------- */

/** treedome glass / windows: fresnel shell, additive-ish, no shadow */
export function glassMaterial(color = 0xbdf3ff, opacity = 0.20) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: Object.assign({}, U, {
      uTint: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    }),
    vertexShader: `
      out vec3 vW; out vec3 vN; out float vD;
      void main(){
        vec4 w = modelMatrix*vec4(position,1.0);
        vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal);
        vec4 mv = viewMatrix*w; vD=-mv.z;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      precision highp float;
      ${COMMON_OUT}
      in vec3 vW; in vec3 vN; in float vD;
      uniform vec3 uTint; uniform float uOpacity; uniform float uFar;
      ${NOISE}
      ${WATER}
      void main(){
        vec3 N=normalize(vN); vec3 V=normalize(uCamPos-vW);
        float f = pow(1.0-abs(dot(N,V)), 2.4);
        float sheen = pow(max(dot(reflect(-V,N), -uSunDir),0.0), 40.0);
        vec3 col = uTint*(0.35+1.5*f) + uSunColor*sheen*0.9;
        col += uSkyColor*0.25*f;
        float a = clamp(uOpacity + f*0.55 + sheen*0.5, 0.0, 0.92);
        col = waterMedium(col, vD, vW, -V);
        fragColor = vec4(col, a);
        gBuf = vec4(0.5,0.5,0.0,1.0);   // glass leaves no ink line
      }`,
  });
}

/** flat cartoon signage driven by a canvas texture */
export function signMaterial(map, { emissive = 0.55, alphaTest = 0.5 } = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true, side: THREE.DoubleSide, alphaTest,
    uniforms: Object.assign({}, U, {
      map: { value: map }, uEmissive: { value: emissive },
    }),
    vertexShader: `
      out vec2 vUv; out vec3 vW; out vec3 vN; out float vD;
      void main(){
        vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz;
        vN=normalize(mat3(modelMatrix)*normal);
        vec4 mv=viewMatrix*w; vD=-mv.z; gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      precision highp float;
      ${COMMON_OUT}
      in vec2 vUv; in vec3 vW; in vec3 vN; in float vD;
      uniform sampler2D map; uniform float uEmissive; uniform float uFar; uniform float uNight;
      ${NOISE}
      ${WATER}
      ${SHADOW}
      void main(){
        vec4 tex = texture(map, vUv);
        if(tex.a < 0.04) discard;
        vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N;
        vec3 V=normalize(uCamPos-vW);
        vec3 base = tex.rgb;   // sampled from an sRGB texture — already linear
        float ndl = max(dot(N,-uSunDir),0.0);
        float sh = shadowAt(vW, ndl);
        vec3 col = base*(0.55 + 0.55*(0.3+0.7*ndl)*sh) + base*(uEmissive + uNight*0.9);
        col = waterMedium(col, vD, vW, -V);
        fragColor = vec4(col, tex.a);
        gBuf = vec4(0.5,0.5, 0.87, clamp(vD/uFar,0.0,1.0));
      }`,
  });
}

/** rising bubbles — instanced, GPU-animated, cheap refraction cheat */
export function bubbleMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    uniforms: Object.assign({}, U, { uSpeed: { value: 1 } }),
    vertexShader: `
      attribute vec4 ainst;    // x seed, y scale, z speed, w wobble
      attribute vec3 aorigin;
      out vec3 vW; out vec3 vN; out float vD; out float vFade;
      uniform float uSpeed; uniform float uTime;
      void main(){
        float t = uTime*uSpeed*ainst.z + ainst.x*90.0;
        float span = 120.0;
        float y = mod(t*4.0, span);
        vec3 o = aorigin;
        o.y += y;
        o.x += sin(t*1.7+ainst.x*6.28)*ainst.w;
        o.z += cos(t*1.3+ainst.x*3.14)*ainst.w;
        vFade = smoothstep(0.0,6.0,y)*smoothstep(span,span-30.0,y);
        vec3 p = position*ainst.y*(1.0+y*0.004);
        vec4 w = modelMatrix*vec4(p+o,1.0);
        vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal);
        vec4 mv=viewMatrix*w; vD=-mv.z; gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      precision highp float;
      ${COMMON_OUT}
      in vec3 vW; in vec3 vN; in float vD; in float vFade;
      uniform float uFar;
      ${NOISE}
      ${WATER}
      void main(){
        vec3 N=normalize(vN); vec3 V=normalize(uCamPos-vW);
        float f = pow(1.0-abs(dot(N,V)), 3.0);
        float hi = pow(max(dot(reflect(-V,N),-uSunDir),0.0), 60.0);
        vec3 col = uSkyColor*(0.25+1.9*f) + uSunColor*hi*1.6 + vec3(0.10,0.18,0.22);
        float a = (0.10 + f*0.72 + hi*0.6)*vFade;
        fragColor = vec4(col, a);
        gBuf = vec4(0.5,0.5,0.0,1.0);
      }`,
  });
}

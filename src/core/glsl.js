// ---------------------------------------------------------------------------
//  Shared GLSL.  All surface detail in this world is generated on the GPU from
//  world-space coordinates + a per-vertex pattern id — there is not a single
//  image file anywhere in the project.
// ---------------------------------------------------------------------------

/* ------------------------------ noise toolbox ---------------------------- */
export const NOISE = /* glsl */`
float hash11(float p){ p=fract(p*0.1031); p*=p+33.33; p*=p+p; return fract(p); }
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*0.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2  hash22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973));
                      p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float hash13(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }

float vnoise2(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=hash12(i), b=hash12(i+vec2(1,0)), c=hash12(i+vec2(0,1)), d=hash12(i+vec2(1,1));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float vnoise3(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float n000=hash13(i),               n100=hash13(i+vec3(1,0,0));
  float n010=hash13(i+vec3(0,1,0)),   n110=hash13(i+vec3(1,1,0));
  float n001=hash13(i+vec3(0,0,1)),   n101=hash13(i+vec3(1,0,1));
  float n011=hash13(i+vec3(0,1,1)),   n111=hash13(i+vec3(1,1,1));
  return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y),
             mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y),f.z);
}
float fbm2(vec2 p){
  float s=0.0,a=0.5; mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<4;i++){ s+=a*vnoise2(p); p=m*p; a*=0.5; }
  return s*1.0667;
}
float fbm2b(vec2 p, int oct){
  float s=0.0,a=0.5,n=0.0; mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<6;i++){ if(i>=oct) break; s+=a*vnoise2(p); n+=a; p=m*p; a*=0.5; }
  return s/max(n,0.0001);
}
float fbm3(vec3 p){
  float s=0.0,a=0.5;
  for(int i=0;i<3;i++){ s+=a*vnoise3(p); p*=2.03; a*=0.5; }
  return s*1.1428;
}
// F1 / cell id
vec3 voro(vec2 p){
  vec2 n=floor(p), f=fract(p);
  float md=8.0; vec2 mr=vec2(0.0), mg=vec2(0.0);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g=vec2(float(i),float(j));
    vec2 o=hash22(n+g);
    vec2 r=g+o-f;
    float d=dot(r,r);
    if(d<md){ md=d; mr=r; mg=g; }
  }
  return vec3(sqrt(md), hash12(n+mg), hash12(n+mg+17.3));
}
// F2-F1: small near a cell border, large in the middle — cracks and grout
float voroEdge(vec2 p){
  vec2 n=floor(p), f=fract(p);
  float f1=8.0, f2=8.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g=vec2(float(i),float(j));
    float d=length(g+hash22(n+g)-f);
    if(d<f1){ f2=f1; f1=d; } else if(d<f2){ f2=d; }
  }
  return f2-f1;
}
`;

/* --------------------------- procedural patterns -------------------------- */
// id legend:
//  0 flat      1 pineapple  2 planks    3 brick     4 stone     5 metal
//  6 sand      7 coral      8 stripes   9 shingle  10 rope     11 concrete
// 12 foliage  13 moai      14 checker  15 emissive 16 mesh/grate 17 sponge
export const PATTERNS = /* glsl */`
vec2 triPlane(vec3 wp, vec3 N){
  vec3 a=abs(N);
  if(a.y>=max(a.x,a.z)) return wp.xz;
  if(a.x>=a.z)          return vec3(wp.z,wp.y,0.0).xy;
  return wp.xy;
}

// returns: rgb = albedo multiplier, a = extra gloss
vec4 patternSample(float id, vec3 wp, vec3 N, vec2 uv, float scl, float amt){
  vec2 tp = triPlane(wp,N)*scl;
  vec3 t  = vec3(1.0);
  float gl = 0.0;
  int  i  = int(id+0.5);

  if(i==1){                                   // ---- pineapple diamond quilt --
    vec2 q = vec2(uv.x*13.0, uv.y*9.0);
    vec2 r = vec2(q.x+q.y, q.x-q.y);
    vec2 c = abs(fract(r)-0.5);
    float d = max(c.x,c.y);
    float lattice = smoothstep(0.30,0.50,d);          // dark seam
    float dimple  = smoothstep(0.22,0.0,d);           // bright pip
    float grain   = vnoise2(uv*vec2(60.0,40.0));
    t = mix(vec3(1.0), vec3(0.62,0.45,0.13), lattice*0.85);
    t += dimple*vec3(0.16,0.13,0.02);
    t *= 0.94+0.12*grain;
    gl = dimple*0.35;
  } else if(i==2){                            // ---- weathered planks --------
    float pw = 0.42;
    float row = floor(tp.y*pw);
    float off = hash11(row)*3.0;
    // distance from the middle of a plank: 0 at the centre, 0.5 at the joint
    float dRow = abs(fract(tp.y*pw)-0.5);
    float dCol = abs(fract((tp.x+off)*0.30)-0.5);
    float line = smoothstep(0.44,0.50,dRow);
    float seam = smoothstep(0.455,0.50,dCol);
    float grain = fbm2b(vec2(tp.x*1.4, tp.y*11.0+row*7.0),4);
    t  = vec3(1.0)*(0.90+0.20*grain);
    t *= mix(vec3(1.0), vec3(0.52,0.40,0.29), max(line,seam)*0.9);
    t *= 0.94+0.12*hash11(row*1.7);
    gl = 0.05;
  } else if(i==3){                            // ---- bricks ------------------
    vec2 b = vec2(tp.x*0.55, tp.y*1.1);
    float row = floor(b.y);
    b.x += mod(row,2.0)*0.5 + hash11(row)*0.06;
    vec2 f = fract(b);
    float m = min(min(f.x,1.0-f.x)*2.0, min(f.y,1.0-f.y)*4.2);
    float mortar = smoothstep(0.16,0.30,m);
    float v = hash12(floor(b));
    t = mix(vec3(0.93,0.90,0.86), vec3(0.86+0.28*v,0.74+0.2*v,0.66+0.18*v), mortar);
    t *= 0.92+0.16*fbm2b(tp*6.0,3);
  } else if(i==4){                            // ---- stone blocks ------------
    float e = voroEdge(tp*0.5);
    float crack = smoothstep(0.0,0.07,e);
    vec3 cell = voro(tp*0.5);
    t = vec3(0.86+0.26*cell.y);
    t *= mix(vec3(0.42,0.44,0.48), vec3(1.0), crack);
    t *= 0.88+0.24*fbm2b(tp*4.0,4);
    t *= 1.0-0.18*smoothstep(0.55,0.9,fbm2b(tp*1.3,3));
  } else if(i==5){                            // ---- riveted metal -----------
    float brush = fbm2b(vec2(tp.x*40.0, tp.y*1.5),3);
    t = vec3(0.86+0.3*brush);
    vec2 rp = fract(tp*0.5)-0.5;
    float riv = smoothstep(0.16,0.11,length(rp));
    t += riv*0.22;
    float rust = smoothstep(0.62,0.86,fbm2b(tp*0.7,4));
    t = mix(t, t*vec3(0.78,0.44,0.26), rust*0.8);
    gl = 0.55*(1.0-rust);
  } else if(i==6){                            // ---- rippled sand ------------
    vec2 w = tp + vec2(fbm2b(tp*0.11,3)*7.0, fbm2b(tp*0.09+9.0,3)*7.0);
    float rip = sin(w.x*1.9 + sin(w.y*0.7)*2.2);
    t = vec3(1.0)*(0.93+0.10*rip);
    t *= 0.95+0.11*vnoise2(tp*22.0);
    float shell = smoothstep(0.86,0.93,hash12(floor(tp*3.0)));
    t += shell*vec3(0.10,0.09,0.07);
  } else if(i==7){                            // ---- coral / living rock -----
    vec3 c = voro(tp*1.6);
    float pore = smoothstep(0.34,0.05,c.x);
    t = vec3(0.85+0.32*c.y);
    t = mix(t, t*vec3(0.72,0.55,0.62), pore*0.7);
    t *= 0.9+0.2*fbm3(wp*1.3);
    gl = 0.1;
  } else if(i==8){                            // ---- awning stripes ----------
    float s = step(0.5, fract(uv.x*6.0));
    t = mix(vec3(1.0), vec3(0.55,0.20,0.22), s*0.85);
    t *= 0.95+0.08*vnoise2(uv*40.0);
    gl = 0.12;
  } else if(i==9){                            // ---- scale shingles ----------
    vec2 q = vec2(uv.x*16.0, uv.y*11.0);
    q.x += mod(floor(q.y),2.0)*0.5;
    vec2 f = fract(q)-vec2(0.5,0.0);
    float d = length(vec2(f.x, (f.y-0.55)*0.85));
    float sc = smoothstep(0.52,0.44,d);
    t = mix(vec3(0.58,0.60,0.66), vec3(1.02), sc);
    t *= 0.9+0.2*hash12(floor(q));
    gl = sc*0.28;
  } else if(i==10){                           // ---- rope / twine ------------
    float a = tp.x+tp.y, b2 = fract(a*2.4);
    float cord = sin(b2*6.2831)*0.5+0.5;
    t = vec3(0.72+0.44*cord);
    t *= 0.94+0.12*vnoise2(tp*30.0);
  } else if(i==11){                           // ---- concrete ----------------
    t = vec3(0.94+0.14*fbm2b(tp*3.0,4));
    float sp = smoothstep(0.9,0.98,hash12(floor(tp*14.0)));
    t -= sp*0.10;
    float seam = smoothstep(0.478,0.50,abs(fract(tp.x*0.25)-0.5));
    t *= 1.0-seam*0.22;
  } else if(i==12){                           // ---- leaf canopy -------------
    vec3 c = voro(tp*2.2);
    t = vec3(0.74+0.5*c.y);
    t *= mix(vec3(0.7,0.85,0.6), vec3(1.05,1.0,0.9), smoothstep(0.1,0.6,c.x));
    t *= 0.9+0.22*fbm3(wp*2.2);
  } else if(i==13){                           // ---- moai basalt -------------
    float pit = smoothstep(0.80,0.97,hash12(floor(tp*7.0)+floor(tp*7.0).yx*0.37));
    t = vec3(0.9+0.16*fbm2b(tp*2.2,4));
    t -= pit*0.2;
    float chisel = smoothstep(0.42,0.50,abs(fract(tp.y*1.6+fbm2b(tp*0.9,3)*0.6)-0.5));
    t *= 1.0-chisel*0.16;
  } else if(i==14){                           // ---- paving slabs ------------
    vec2 q = floor(tp*1.0);
    float ck = mod(q.x+q.y,2.0);
    t = mix(vec3(1.03), vec3(0.90,0.90,0.92), ck);
    t *= 0.96+0.08*hash12(q);
    float grout = smoothstep(0.03,0.07,min(min(fract(tp.x),1.0-fract(tp.x)),
                                           min(fract(tp.y),1.0-fract(tp.y))));
    t *= mix(0.80,1.0,grout);
    gl = 0.14;
  } else if(i==16){                           // ---- grate / mesh ------------
    vec2 f = abs(fract(tp*2.0)-0.5);
    float bar = smoothstep(0.36,0.46,max(f.x,f.y));
    t = mix(vec3(0.55), vec3(1.0), bar);
    gl = 0.3;
  } else if(i==17){                           // ---- sponge pores ------------
    vec3 c = voro(tp*3.0);
    float pore = smoothstep(0.30,0.02,c.x);
    t = vec3(1.0) - pore*vec3(0.34,0.30,0.10);
    t *= 0.93+0.14*fbm3(wp*3.0);
  } else {                                    // ---- flat, gently mottled ----
    t = vec3(0.96+0.09*fbm3(wp*0.55));
  }

  // global hand-painted wash so nothing reads as plastic
  t *= 0.965 + 0.07*fbm3(wp*0.13);
  return vec4(mix(vec3(1.0), t, amt), gl*amt);
}
`;

/* ------------------------- caustics + water medium ------------------------ */
export const WATER = /* glsl */`
uniform vec3  uSunDir;
uniform vec3  uSunColor;
uniform vec3  uSkyColor;
uniform vec3  uHorizonColor;
uniform vec3  uDeepColor;
uniform float uTime;
uniform float uMurk;
uniform float uCaustic;
uniform vec3  uCamPos;

// thin animated ridge network — reads as light refracted by the surface
float caustics(vec3 wp){
  vec2 p = wp.xz*0.075 + wp.y*0.012;
  float s = 0.0;
  for(int i=0;i<2;i++){
    float fi = float(i);
    vec2 q = p*(1.0+fi*0.77) + vec2(sin(uTime*0.21+fi*2.3), cos(uTime*0.17+fi*1.1))*1.3;
    float w = fbm2b(q*0.55 + uTime*0.045, 3);
    float n = fbm2b(q + w*1.6, 3);
    s += pow(1.0-abs(n*2.0-1.0), 8.0);
  }
  return clamp(s*0.5, 0.0, 1.0);
}

uniform vec4 uFogPatch;        // xz centre, radius, strength
uniform vec3 uFogPatchColor;

// Beer-Lambert absorption + forward-scattered haze, tinted by depth below sea level
vec3 waterMedium(vec3 color, float dist, vec3 wp, vec3 viewDir){
  // real sea water eats red within ~20 m; that is far too aggressive for a
  // cartoon, so the extinction here is roughly a third of physical
  vec3 ext = vec3(0.0112, 0.0052, 0.0040) * uMurk;
  float depthT = clamp((150.0 - wp.y)/230.0, 0.0, 1.0);
  vec3 tint = mix(uSkyColor, uDeepColor, depthT*0.85);

  // a local pall of a different colour — the Dutchman's graveyard is grey-green
  // and stays that way instead of being washed to open-water cyan
  float fp = (1.0 - smoothstep(uFogPatch.z*0.35, uFogPatch.z, length(wp.xz - uFogPatch.xy)))
             * uFogPatch.w;
  tint = mix(tint, uFogPatchColor, fp);
  ext *= mix(1.0, 0.55, fp);

  vec3 T = exp(-dist*ext);
  float phase = 0.55 + 0.45*pow(max(dot(viewDir, -uSunDir),0.0), 5.0);
  vec3 inscatter = tint*phase + uSunColor*0.10*pow(max(dot(viewDir,-uSunDir),0.0),22.0)*(1.0-fp);
  return color*T + inscatter*(1.0-T);
}
`;

/* --------------------------- shadows (single map) ------------------------- */
export const SHADOW = /* glsl */`
uniform sampler2D uShadowMap;
uniform mat4  uShadowMat;
uniform float uShadowTexel;
uniform float uShadowOn;

float shadowAt(vec3 wp, float ndl){
  if(uShadowOn < 0.5) return 1.0;
  vec4 lp = uShadowMat*vec4(wp,1.0);
  vec3 pc = lp.xyz/lp.w*0.5+0.5;
  if(pc.x<0.004||pc.x>0.996||pc.y<0.004||pc.y>0.996||pc.z>0.999) return 1.0;
  float bias = mix(0.0030, 0.0007, clamp(ndl,0.0,1.0));
  float s = 0.0;
  for(int y=-1;y<=1;y++)
    for(int x=-1;x<=1;x++){
      vec2 o = vec2(float(x),float(y))*uShadowTexel;
      float d = texture2D(uShadowMap, pc.xy+o).r;
      s += step(pc.z-bias, d);
    }
  return s*0.11111;
}
`;

/* ------------------------------ toon lighting ----------------------------- */
export const TOON = /* glsl */`
uniform float uBands;
uniform float uRimPower;
uniform vec3  uAmbGround;

/**
 * Cartoon terracing.  The terrace argument picks how hard the steps are: objects want 1.0
 * (crisp cel bands), but a big smooth surface like the seabed must stay near 0
 * — a 3° undulation crossing a band threshold otherwise paints an enormous
 * hard-edged contour across the sand.
 */
float toonBand(float d, float terrace){
  float b1 = smoothstep(0.46,0.53,d);
  float b2 = smoothstep(0.60,0.66,d);
  float b3 = smoothstep(0.78,0.84,d);
  float hard = 0.44 + 0.24*b1 + 0.20*b2 + 0.12*b3;
  float soft = 0.44 + 0.56*smoothstep(0.42,0.92,d);
  return mix(soft, hard, terrace);
}

vec3 toonShade(vec3 albedo, vec3 N, vec3 V, vec3 wp, float gloss, float ao, float shadow, float terrace){
  float ndl = dot(N, -uSunDir);

  float d = ndl*0.5+0.5;
  float band = toonBand(d, terrace);
  band = mix(0.44, band, shadow*0.85+0.15);
  band *= mix(0.68, 1.0, shadow);

  // sky/ground hemisphere ambient keeps shadows coloured, never black
  float up = N.y*0.5+0.5;
  vec3 amb = mix(uAmbGround, uSkyColor, up)*ao;

  vec3 lit = albedo*(amb*0.42 + uSunColor*band*0.78);

  // stepped specular — a single bright cartoon glint
  vec3 H = normalize(-uSunDir + V);
  float sp = pow(max(dot(N,H),0.0), mix(24.0,140.0,gloss));
  lit += uSunColor*smoothstep(0.32,0.46,sp)*gloss*0.85*shadow;

  // rim light: the wet, backlit edge that sells "underwater"
  float rim = pow(1.0-max(dot(N,V),0.0), uRimPower);
  lit += mix(uHorizonColor,uSkyColor,0.4)*rim*0.30*(0.35+0.65*ao);

  // caustic net crawling over up-facing surfaces
  float cau = caustics(wp)*uCaustic*max(N.y,0.0)*shadow;
  lit += uSunColor*cau*0.22*(0.20+0.55*albedo);

  return lit;
}
`;

/** convenience: everything a lit surface shader needs, in dependency order */
export const SURFACE_LIB = NOISE + PATTERNS + WATER + SHADOW + TOON;

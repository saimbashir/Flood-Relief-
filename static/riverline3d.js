/* Riverline 3D v2 — FloodRelief360's WebGL layer.
   Written against the browser's own WebGL: no downloaded library, image or video, so it works offline.

   1. "rescue valley" — a fixed, full-page 3D river valley behind the public website (#floodScene).
      A green valley with deodar forests, fields, villages and snow peaks is flooded by the monsoon.
      Scrolling flies the camera on a tour of the whole valley: eleven stops (a flooded village, the
      rescue boat, the river gauge, three relief camps, the mosque shelter, a ferry, fallen power
      lines, the supply boat and the collapsed bridge). Between stops the camera lifts like a crane
      and swings round to a new bearing, so every stop is seen from a different direction. At each
      stop one colour-coded 3D label rises out of the scene and flips away before the next appears.
      Ferries and a supply boat keep running up and down the channel. Afterwards the storm clears to
      golden light and the water drains.
   2. "diorama" — a draggable relief-logistics model (Receive → Allocate → Deliver), used in the
      homepage panel and every portal overview.

   The camera follows the scroll position (eased, so it glides); boats, people, water and weather keep
      moving on their own clock. The valley draws at up to 60 frames a second and lowers resolution if a device struggles.
   Honours body.motion-paused and prefers-reduced-motion: automatic motion stops, deliberate
   controls (drag, rotate buttons, step tabs) still work. */
(() => {
  'use strict';
  const reducedQ = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => document.body.classList.contains('motion-paused') || reducedQ.matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
  const ease = t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const easeIO = t => { t = clamp(t); return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
  const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
  const yawOf = (dx, dz) => Math.atan2(dx, dz);

  /* ---------- matrices (column-major) ---------- */
  function perspective(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); }
  function lookAt(e, c) { const z = norm(sub(e, c)), x = norm(cross([0, 1, 0], z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]); }
  function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; } return o; }
  const M = {
    T: (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]),
    S: (x, y = x, z = x) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]),
    Ry: a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); },
    Rx: a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
    Rz: a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
    chain: (...m) => m.reduce(mul),
    pt: (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
  };
  function trs(t, ry = 0, s = [1, 1, 1], rz = 0) {
    const c = Math.cos(ry), n = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    return new Float32Array([s[0] * c * cz, s[0] * sz, -s[0] * n * cz, 0, -s[1] * c * sz, s[1] * cz, s[1] * n * sz, 0, s[2] * n, 0, s[2] * c, 0, t[0], t[1], t[2], 1]);
  }
  const IDENT = M.T(0, 0, 0);
  function project(vp, p, w, h) { const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], q = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; return q <= 0 ? null : [(x / q * .5 + .5) * w, (1 - (y / q * .5 + .5)) * h]; }

  /* ---------- deterministic noise ---------- */
  const rnd = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = (x, z) => { const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf); return lerp(lerp(rnd(xi, zi), rnd(xi + 1, zi), u), lerp(rnd(xi, zi + 1), rnd(xi + 1, zi + 1), u), v); };
  const fbm = (x, z) => vnoise(x, z) * .55 + vnoise(x * 2.1, z * 2.1) * .28 + vnoise(x * 4.3, z * 4.3) * .17;
  function prng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

  /* ---------- palette ---------- */
  const C = {
    silt: hex('#6A5B3E'), field: hex('#5A8A48'), field2: hex('#86A048'), olive: hex('#6A8A50'), rock: hex('#7A786A'),
    tent: hex('#E9E3D2'), tentOrange: hex('#E9873A'), wall: hex('#D8D0BE'), roof: hex('#8C4B3A'), roof2: hex('#4F6B73'),
    boat: hex('#F07A24'), white: hex('#F2F4F1'), crate: hex('#CDB78A'), gauge: hex('#FFC93C'), indus: hex('#3FB6B0'),
    slab: hex('#2B5238'), pad: hex('#3A6A48'), truck: hex('#E6E8E3'), tyre: hex('#1A2226'), shelf: hex('#5C7A80')
  };
  const W1 = [1, 1, 1];

  /* ---------- geometry (pos3 normal3 colour3 sway1) ---------- */
  class Geo {
    constructor(cap = 2048) { this.a = new Float32Array(cap * 10); this.n = 0; this.sw = 0; this.swBase = 0; this.ctr = null; }
    vert(p, nn, c) {
      if (this.n + 10 > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; }
      const a = this.a; let i = this.n; const s = this.sw ? this.sw * Math.max(0, p[1] - this.swBase) : 0;
      a[i] = p[0]; a[i + 1] = p[1]; a[i + 2] = p[2]; a[i + 3] = nn[0]; a[i + 4] = nn[1]; a[i + 5] = nn[2]; a[i + 6] = c[0]; a[i + 7] = c[1]; a[i + 8] = c[2]; a[i + 9] = s; this.n = i + 10;
    }
    tri(a, b, c, col, cb, cc) {
      let n = norm(cross(sub(b, a), sub(c, a)));
      if (this.ctr) { const m = [(a[0] + b[0] + c[0]) / 3 - this.ctr[0], (a[1] + b[1] + c[1]) / 3 - this.ctr[1], (a[2] + b[2] + c[2]) / 3 - this.ctr[2]]; if (dot(n, m) < 0) n = [-n[0], -n[1], -n[2]]; }
      this.vert(a, n, col); this.vert(b, n, cb || col); this.vert(c, n, cc || col);
    }
    triN(a, b, c, na, nb, nc, ca, cb, cc) { this.vert(a, na, ca); this.vert(b, nb, cb || ca); this.vert(c, nc, cc || ca); }
    quad(a, b, c, d, col, col2) { this.tri(a, b, c, col, col, col2 || col); this.tri(a, c, d, col, col2 || col, col2 || col); return this; }
    withCtr(ctr, fn) { const o = this.ctr; this.ctr = ctr; fn(); this.ctr = o; return this; }
    box(cx, cy, cz, sx, sy, sz, col, top, bottom) {
      const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
      const P = (i, j, k) => [i ? x1 : x0, j ? y1 : y0, k ? z1 : z0];
      return this.withCtr([cx, cy, cz], () => {
        this.quad(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1), col); this.quad(P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0), col);
        this.quad(P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), top || col); if (bottom !== false) this.quad(P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1), col);
        this.quad(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1), col); this.quad(P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), P(1, 0, 0), col);
      });
    }
    // tapered box: bottom (y0, w0, d0) → top (y1, w1, d1)
    hexa(y0, w0, d0, y1, w1, d1, col, topCol) {
      const B = [[-w0 / 2, y0, -d0 / 2], [w0 / 2, y0, -d0 / 2], [w0 / 2, y0, d0 / 2], [-w0 / 2, y0, d0 / 2]], T = [[-w1 / 2, y1, -d1 / 2], [w1 / 2, y1, -d1 / 2], [w1 / 2, y1, d1 / 2], [-w1 / 2, y1, d1 / 2]];
      return this.withCtr([0, (y0 + y1) / 2, 0], () => { for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(B[i], B[j], T[j], T[i], col); } this.quad(T[0], T[1], T[2], T[3], topCol || col); this.quad(B[0], B[1], B[2], B[3], col); });
    }
    cyl(cx, cy, cz, r0, r1, h, seg, col, topCol, caps = true, colTop) {
      const k = (r0 - r1) / h;
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const p00 = [cx + c0 * r0, cy, cz + s0 * r0], p01 = [cx + c1 * r0, cy, cz + s1 * r0], p10 = [cx + c0 * r1, cy + h, cz + s0 * r1], p11 = [cx + c1 * r1, cy + h, cz + s1 * r1];
        const n0 = norm([c0, k, s0]), n1 = norm([c1, k, s1]), ct = colTop || col;
        this.triN(p00, p10, p11, n0, n0, n1, col, ct, ct); if (r1 > 0) this.triN(p00, p11, p01, n0, n1, n1, col, ct, col); else this.triN(p00, p11, p01, n0, n1, n1, col, ct, col);
        if (caps && r1 > 0) this.triN([cx, cy + h, cz], p11, p10, [0, 1, 0], [0, 1, 0], [0, 1, 0], topCol || col);
        if (caps === 'both') this.triN([cx, cy, cz], p00, p01, [0, -1, 0], [0, -1, 0], [0, -1, 0], col);
      }
      return this;
    }
    // elliptical, tapered cylinder along y with smooth normals (limbs, torsos)
    ecyl(y0, rx0, rz0, y1, rx1, rz1, seg, col, caps = true, ox = 0, oz = 0) {
      const dy = y1 - y0;
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
        const P = (a, y, rx, rz) => [ox + Math.cos(a) * rx, y, oz + Math.sin(a) * rz];
        const N = a => norm([Math.cos(a) / ((rx0 + rx1) / 2), -((rx1 - rx0)) / dy * .5, Math.sin(a) / ((rz0 + rz1) / 2)]);
        const p00 = P(a0, y0, rx0, rz0), p01 = P(a1, y0, rx0, rz0), p10 = P(a0, y1, rx1, rz1), p11 = P(a1, y1, rx1, rz1);
        this.triN(p00, p10, p11, N(a0), N(a0), N(a1), col); this.triN(p00, p11, p01, N(a0), N(a1), N(a1), col);
        if (caps) { const up = dy > 0 ? 1 : -1; this.triN([ox, y1, oz], p11, p10, [0, up, 0], [0, up, 0], [0, up, 0], col); this.triN([ox, y0, oz], p00, p01, [0, -up, 0], [0, -up, 0], [0, -up, 0], col); }
      }
      return this;
    }
    sphere(cx, cy, cz, rx, ry, rz, seg, rings, col, o = {}) {
      const phiMax = o.phiMax ?? Math.PI, jit = o.jit || 0, seed = o.seed || 0, colFn = o.colFn;
      const P = (i, j) => {
        const th = i / seg * Math.PI * 2, ph = j / rings * phiMax, n = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)];
        const d = jit ? 1 + (rnd(seed + (i % seg) * 1.7, j * 2.3 + seed) - .5) * jit * (j === 0 || j === rings ? 0 : 1) : 1;
        return [[cx + n[0] * rx * d, cy + n[1] * ry * d, cz + n[2] * rz * d], norm([n[0] / rx, n[1] / ry, n[2] / rz]), colFn ? colFn(n) : col];
      };
      for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
        const a = P(i, j), b = P(i + 1, j), c = P(i, j + 1), d = P(i + 1, j + 1);
        if (j > 0) this.triN(a[0], d[0], b[0], a[1], d[1], b[1], a[2], d[2], b[2]);
        this.triN(a[0], c[0], d[0], a[1], c[1], d[1], a[2], c[2], d[2]);
      }
      return this;
    }
    // transform the vertices written since `start` by a rigid matrix
    xform(start, m) {
      const a = this.a;
      for (let i = start; i < this.n; i += 10) {
        const p = M.pt(m, [a[i], a[i + 1], a[i + 2]]), nx = a[i + 3], ny = a[i + 4], nz = a[i + 5];
        a[i] = p[0]; a[i + 1] = p[1]; a[i + 2] = p[2];
        a[i + 3] = m[0] * nx + m[4] * ny + m[8] * nz; a[i + 4] = m[1] * nx + m[5] * ny + m[9] * nz; a[i + 5] = m[2] * nx + m[6] * ny + m[10] * nz;
      }
      return this;
    }
    place(x, y, z, yaw, fn) { const s = this.n; fn(); return this.xform(s, mul(M.T(x, y, z), M.Ry(yaw))); }
    // legacy helpers used by the diorama
    pyramid(cx, cy, cz, w, h, col) {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - w / 2, z1 = cz + w / 2, a = [cx, cy + h, cz], c = [[x0, cy, z1], [x1, cy, z1], [x1, cy, z0], [x0, cy, z0]];
      return this.withCtr([cx, cy + h / 3, cz], () => { for (let i = 0; i < 4; i++) this.tri(c[i], c[(i + 1) % 4], a, col); });
    }
    house(cx, cy, cz, w, d, h, wall, roof) {
      this.box(cx, cy + h / 2, cz, w, h, d, wall);
      const o = .08, x0 = cx - w / 2 - o, x1 = cx + w / 2 + o, z0 = cz - d / 2 - o, z1 = cz + d / 2 + o, y1 = cy + h, y2 = y1 + h * .62;
      return this.withCtr([cx, cy + h * .5, cz], () => {
        this.quad([x0, y1, z0], [x0, y2, cz], [x1, y2, cz], [x1, y1, z0], roof); this.quad([x0, y1, z1], [x1, y1, z1], [x1, y2, cz], [x0, y2, cz], roof);
        this.tri([x1, y1, z0], [x1, y2, cz], [x1, y1, z1], wall); this.tri([x0, y1, z0], [x0, y1, z1], [x0, y2, cz], wall);
      });
    }
  }

  /* ---------- shaders ---------- */
  const PREC = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
  const GRADE = `vec3 grade(vec3 c){c=clamp(c,0.0,1.0);c=mix(c,c*c*(3.0-2.0*c),0.16);float l=dot(c,vec3(0.299,0.587,0.114));return mix(vec3(l),c,1.11);}`;
  const LIT_VS = `attribute vec3 aPos;attribute vec3 aNor;attribute vec3 aCol;attribute float aSway;uniform mat4 uVP;uniform mat4 uModel;uniform float uT;uniform float uWind;varying vec3 vN;varying vec3 vC;varying vec3 vW;
void main(){vec4 w=uModel*vec4(aPos,1.0);float s=aSway*uWind;w.x+=sin(uT*1.7+w.x*0.35+w.z*0.21)*s;w.z+=cos(uT*1.3+w.x*0.27+w.z*0.33)*s*0.6;
vW=w.xyz;vN=normalize((uModel*vec4(aNor,0.0)).xyz);vC=aCol;gl_Position=uVP*w;}`;
  const LIT_FS = PREC + `varying vec3 vN;varying vec3 vC;varying vec3 vW;
uniform vec3 uLight;uniform vec3 uLightCol;uniform vec3 uAmb;uniform vec3 uGnd;uniform vec3 uTint;uniform float uEmit;uniform vec3 uEmitCol;uniform vec3 uCam;uniform vec3 uFog;uniform vec2 uFogR;uniform float uWater;uniform vec3 uWaterTint;uniform float uAlpha;uniform float uShore;uniform vec3 uFoam;uniform float uMist;
${GRADE}
void main(){vec3 n=normalize(vN);float d=max(dot(n,uLight),0.0);vec3 v=normalize(uCam-vW);float rim=pow(1.0-max(dot(n,v),0.0),3.0);
vec3 amb=mix(uGnd,uAmb,n.y*0.5+0.5);vec3 h=normalize(uLight+v);float sp=pow(max(dot(n,h),0.0),32.0)*0.12*d;
vec3 c=vC*uTint*(amb+uLightCol*d)+uLightCol*(rim*0.05+sp);
float dep=uWater-vW.y;float wet=(1.0-smoothstep(0.0,0.55,-dep))*step(dep,0.0)*uShore;c*=1.0-0.32*wet;
c=mix(c,uWaterTint,clamp(dep*0.7,0.0,1.0)*0.82);
c=mix(c,uFoam,(1.0-smoothstep(0.0,0.09,abs(dep)))*0.55*uShore);
c+=uEmitCol*uEmit;c=grade(c);float dist=distance(uCam,vW);float f=smoothstep(uFogR.x,uFogR.y,dist);c=mix(c,uFog,uMist*exp(-max(vW.y-uWater,0.0)*0.45)*smoothstep(8.0,70.0,dist)*0.6);gl_FragColor=vec4(mix(c,uFog,f),uAlpha);}`;
  const WATER_VS = `attribute vec2 aXZ;uniform mat4 uVP;uniform float uT;uniform float uLevel;uniform float uAmp;uniform vec2 uOff;uniform float uSize;varying vec3 vW;varying vec3 vN;
float h(vec2 p){return sin(p.x*0.35+uT*1.1)*0.5+sin(p.y*0.42-uT*0.9)*0.4+sin((p.x+p.y)*0.9+uT*1.7)*0.18+sin(p.x*1.7-p.y*1.3+uT*2.3)*0.1;}
void main(){vec2 p=aXZ*uSize+uOff;float e=0.2;float dx=(h(p+vec2(e,0.0))-h(p-vec2(e,0.0)))/(2.0*e)*uAmp;float dz=(h(p+vec2(0.0,e))-h(p-vec2(0.0,e)))/(2.0*e)*uAmp;
vN=normalize(vec3(-dx,1.0,-dz));vW=vec3(p.x,uLevel+h(p)*uAmp,p.y);gl_Position=uVP*vec4(vW,1.0);}`;
  const NOISE = `float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hs(i),hs(i+vec2(1.0,0.0)),f.x),mix(hs(i+vec2(0.0,1.0)),hs(i+vec2(1.0,1.0)),f.x),f.y);}`;
  const WATER_FS = PREC + `varying vec3 vW;varying vec3 vN;uniform vec3 uCam;uniform vec3 uLight;uniform vec3 uLightCol;uniform vec3 uDeep;uniform vec3 uShallow;uniform vec3 uSkyTop;uniform vec3 uSkyHor;uniform vec3 uFog;uniform vec2 uFogR;uniform float uAlpha;uniform float uT;uniform vec3 uFoam;uniform float uChop;uniform float uSpec;uniform float uMist;
${NOISE}
${GRADE}
void main(){vec2 p=vW.xz;vec2 q1=p*0.55+vec2(0.0,-uT*0.9);vec2 q2=p*1.35+vec2(uT*0.25,-uT*1.6);float e=0.12;
float n0=ns(q1)+0.5*ns(q2);float nx=ns(q1+vec2(e,0.0))+0.5*ns(q2+vec2(e,0.0))-n0;float nz=ns(q1+vec2(0.0,e))+0.5*ns(q2+vec2(0.0,e))-n0;
vec3 n=normalize(vN+vec3(-nx,0.0,-nz)*uChop);vec3 v=normalize(uCam-vW);float fr=0.04+0.86*pow(1.0-max(dot(n,v),0.0),4.0);
vec3 rf=reflect(-v,n);vec3 sky=mix(uSkyHor,uSkyTop,clamp(rf.y*1.6,0.0,1.0));vec3 base=mix(uDeep,uShallow,ns(p*0.07+vec2(0.0,uT*0.02))*0.7);
vec3 c=mix(base,sky,fr);float sd=max(dot(rf,uLight),0.0);c+=uLightCol*(pow(sd,260.0)*2.6+pow(sd,24.0)*0.18)*uSpec;
float st=ns(vec2(p.x*1.4,p.y*0.22-uT*1.3));c+=uFoam*smoothstep(0.74,0.92,st)*0.1;
c=grade(c);float dist=distance(uCam,vW);float f=smoothstep(uFogR.x,uFogR.y,dist);c=mix(c,uFog,uMist*smoothstep(8.0,70.0,dist)*0.55);gl_FragColor=vec4(mix(c,uFog,f),uAlpha);}`;
  const LINE_VS = `attribute vec3 aPos;attribute float aT;uniform mat4 uVP;uniform mat4 uModel;varying float vT;void main(){vT=aT;gl_Position=uVP*uModel*vec4(aPos,1.0);}`;
  const LINE_FS = PREC + `varying float vT;uniform vec3 uColor;uniform float uAlpha;uniform float uProgress;uniform float uDash;uniform float uT;uniform float uFade;
void main(){if(vT>uProgress)discard;float a=uAlpha;if(uDash>0.0)a*=0.25+0.75*step(0.5,fract(vT*uDash-uT*0.9));if(uFade>0.0)a*=pow(1.0-vT,1.6);gl_FragColor=vec4(uColor,a);}`;
  const TRAIL_VS = `attribute vec3 aPos;attribute float aA;uniform mat4 uVP;varying float vA;varying vec3 vW;void main(){vA=aA;vW=aPos;gl_Position=uVP*vec4(aPos,1.0);}`;
  const TRAIL_FS = PREC + `varying float vA;varying vec3 vW;uniform vec3 uColor;uniform vec3 uCam;uniform vec3 uFog;uniform vec2 uFogR;void main(){float f=smoothstep(uFogR.x,uFogR.y,distance(uCam,vW));gl_FragColor=vec4(mix(uColor,uFog,f),vA*(1.0-f));}`;
  const RAIN_VS = `attribute vec3 aSeed;attribute float aEnd;uniform mat4 uVP;uniform float uT;uniform vec3 uCenter;uniform vec3 uBox;varying float vA;
void main(){float sp=16.0+aSeed.z*12.0;float y=mod(aSeed.y*uBox.y-uT*sp,uBox.y);vec3 p=uCenter+vec3((aSeed.x-0.5)*uBox.x,y-uBox.y*0.35,(fract(aSeed.x*7.13+aSeed.z*3.7)-0.5)*uBox.z);
p+=vec3(0.18,0.85,0.0)*aEnd;vA=(0.3+0.7*aSeed.z)*(0.25+0.75*aEnd);gl_Position=uVP*vec4(p,1.0);}`;
  const RAIN_FS = PREC + `varying float vA;uniform float uAlpha;uniform vec3 uColor;void main(){gl_FragColor=vec4(uColor,vA*uAlpha);}`;
  const SKY_VS = `attribute vec2 aP;varying vec2 vUv;void main(){vUv=aP*0.5+0.5;gl_Position=vec4(aP,0.999,1.0);}`;
  const SKY_FS = PREC + `varying vec2 vUv;uniform vec3 uTop;uniform vec3 uHor;uniform vec3 uFwd;uniform vec3 uRight;uniform vec3 uUp;uniform float uTan;uniform float uAsp;uniform vec3 uSun;uniform vec3 uSunCol;uniform float uSunAmt;
uniform float uT;uniform float uCloud;uniform float uFlash;uniform vec3 uCloudLit;uniform vec3 uCloudDark;
${NOISE}
float fb(vec2 p){return ns(p)*0.5+ns(p*2.03)*0.25+ns(p*4.1)*0.15+ns(p*8.3)*0.1;}
void main(){vec2 s=vUv*2.0-1.0;vec3 rd=normalize(uFwd+uRight*s.x*uTan*uAsp+uUp*s.y*uTan);float y=rd.y;
vec3 c=mix(uHor,uTop,smoothstep(-0.05,0.6,y));float sd=max(dot(rd,uSun),0.0);
c+=uSunCol*uSunAmt*(pow(sd,900.0)*3.0+pow(sd,14.0)*0.32+pow(sd,3.0)*0.12);
if(y>-0.02){vec2 cp=rd.xz/(max(y,0.0)+0.09)*0.9+vec2(uT*0.018,uT*0.03);float n=fb(cp*0.55);
float cov=smoothstep(0.62-uCloud*0.36,0.98-uCloud*0.22,n)*smoothstep(-0.02,0.16,y);
vec3 cc=mix(uCloudLit,uCloudDark,smoothstep(0.45,1.0,n)*(0.35+uCloud*0.65));cc+=uSunCol*uSunAmt*pow(sd,5.0)*0.55;
c=mix(c,cc,cov*0.92);c+=vec3(0.55,0.66,0.78)*uFlash*cov;}
gl_FragColor=vec4(c,1.0);}`;

  /* ---------- GL helpers ---------- */
  function compile(gl, vs, fs) {
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const cache = {}, acache = {}; p.u = n => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n))); p.a = n => (n in acache ? acache[n] : (acache[n] = gl.getAttribLocation(p, n)));
    return p;
  }
  function buffer(gl, data, type = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) { const b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, data, usage); return b; }
  function attribs(gl, prog, buf, layout) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); const stride = layout.reduce((s, l) => s + l[1], 0) * 4; let off = 0;
    for (const [name, size] of layout) { const loc = prog.a(name); if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); } off += size * 4; }
    return () => layout.forEach(([name]) => { const loc = prog.a(name); if (loc >= 0) gl.disableVertexAttribArray(loc); });
  }
  const LIT_LAYOUT = [['aPos', 3], ['aNor', 3], ['aCol', 3], ['aSway', 1]];
  class Renderer {
    constructor(canvas, preserve) {
      const o = { antialias: true, alpha: false, preserveDrawingBuffer: !!preserve, powerPreference: 'high-performance' };
      const gl = canvas.getContext('webgl2', o) || canvas.getContext('webgl', o) || canvas.getContext('experimental-webgl', o);
      if (!gl) throw Error('WebGL unavailable');
      this.gl = gl;
      this.lit = compile(gl, LIT_VS, LIT_FS); this.water = compile(gl, WATER_VS, WATER_FS); this.line = compile(gl, LINE_VS, LINE_FS);
      this.rain = compile(gl, RAIN_VS, RAIN_FS); this.sky = compile(gl, SKY_VS, SKY_FS); this.trail = compile(gl, TRAIL_VS, TRAIL_FS);
      this.skyBuf = buffer(gl, new Float32Array([-1, -1, 3, -1, -1, 3]));
      this.bound = null;
    }
    mesh(geo) { return { buf: buffer(this.gl, geo.a.subarray(0, geo.n)), count: geo.n / 10 }; }
    indexed(verts, idx) { return { buf: buffer(this.gl, verts), ibuf: buffer(this.gl, idx, this.gl.ELEMENT_ARRAY_BUFFER), icount: idx.length }; }
    lines(arr) { return { buf: buffer(this.gl, new Float32Array(arr)), count: arr.length / 4 }; }
    waterGrid(n) {
      const v = [], idx = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push(i / n - .5, j / n - .5);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      return { buf: buffer(this.gl, new Float32Array(v)), ibuf: buffer(this.gl, new Uint16Array(idx), this.gl.ELEMENT_ARRAY_BUFFER), count: idx.length };
    }
    setLit(env) {
      const gl = this.gl, p = this.lit; gl.useProgram(p); this.bound = null;
      gl.uniformMatrix4fv(p.u('uVP'), false, env.vp); gl.uniform3fv(p.u('uLight'), env.light); gl.uniform3fv(p.u('uLightCol'), env.lightCol); gl.uniform3fv(p.u('uAmb'), env.amb);
      gl.uniform3fv(p.u('uGnd'), env.gnd || env.amb); gl.uniform1f(p.u('uT'), env.t); gl.uniform1f(p.u('uWind'), env.wind || 0);
      gl.uniform3fv(p.u('uCam'), env.cam); gl.uniform3fv(p.u('uFog'), env.fog); gl.uniform2fv(p.u('uFogR'), env.fogR); gl.uniform1f(p.u('uWater'), env.water); gl.uniform3fv(p.u('uWaterTint'), env.waterTint);
      gl.uniform1f(p.u('uShore'), env.shore || 0); gl.uniform3fv(p.u('uFoam'), env.foam || [1, 1, 1]); gl.uniform1f(p.u('uAlpha'), 1); gl.uniform1f(p.u('uMist'), env.mist || 0);
    }
    drawLit(mesh, model = IDENT, tint = W1, emit = 0, emitCol = W1) {
      const gl = this.gl, p = this.lit; gl.uniformMatrix4fv(p.u('uModel'), false, model); gl.uniform3fv(p.u('uTint'), tint); gl.uniform1f(p.u('uEmit'), emit); gl.uniform3fv(p.u('uEmitCol'), emitCol);
      if (this.bound !== mesh) { if (this.unbind) this.unbind(); this.unbind = attribs(gl, p, mesh.buf, LIT_LAYOUT); this.bound = mesh; if (mesh.ibuf) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibuf); }
      if (mesh.ibuf) gl.drawElements(gl.TRIANGLES, mesh.icount, gl.UNSIGNED_SHORT, 0); else gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    endLit() { if (this.unbind) this.unbind(); this.unbind = null; this.bound = null; }
    drawWater(grid, env, w) {
      const gl = this.gl, p = this.water; this.endLit(); gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uVP'), false, env.vp); gl.uniform1f(p.u('uT'), env.t); gl.uniform1f(p.u('uLevel'), w.level); gl.uniform1f(p.u('uAmp'), w.amp); gl.uniform2fv(p.u('uOff'), w.off); gl.uniform1f(p.u('uSize'), w.size);
      gl.uniform3fv(p.u('uCam'), env.cam); gl.uniform3fv(p.u('uLight'), env.light); gl.uniform3fv(p.u('uLightCol'), env.lightCol); gl.uniform3fv(p.u('uDeep'), w.deep); gl.uniform3fv(p.u('uShallow'), w.shallow || w.deep);
      gl.uniform3fv(p.u('uSkyTop'), w.skyTop || w.sky); gl.uniform3fv(p.u('uSkyHor'), w.skyHor || w.sky); gl.uniform1f(p.u('uChop'), w.chop ?? 1); gl.uniform1f(p.u('uSpec'), w.spec ?? 1); gl.uniform1f(p.u('uMist'), env.mist || 0);
      gl.uniform3fv(p.u('uFog'), env.fog); gl.uniform2fv(p.u('uFogR'), env.fogR); gl.uniform1f(p.u('uAlpha'), w.alpha); gl.uniform3fv(p.u('uFoam'), w.foam);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      const off = attribs(gl, p, grid.buf, [['aXZ', 2]]); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, grid.ibuf); gl.drawElements(gl.TRIANGLES, grid.count, gl.UNSIGNED_SHORT, 0); off();
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    drawLines(lines, env, o) {
      const gl = this.gl, p = this.line; this.endLit(); gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uVP'), false, env.vp); gl.uniformMatrix4fv(p.u('uModel'), false, o.model || IDENT); gl.uniform3fv(p.u('uColor'), o.color); gl.uniform1f(p.u('uAlpha'), o.alpha);
      gl.uniform1f(p.u('uProgress'), o.progress ?? 1); gl.uniform1f(p.u('uDash'), o.dash || 0); gl.uniform1f(p.u('uT'), env.t); gl.uniform1f(p.u('uFade'), o.fade || 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, o.normal ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE); gl.depthMask(false);
      const off = attribs(gl, p, lines.buf, [['aPos', 3], ['aT', 1]]); gl.drawArrays(gl.LINES, 0, lines.count); off();
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    drawSky(env, s) {
      const gl = this.gl, p = this.sky; this.endLit(); gl.useProgram(p); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.uniform3fv(p.u('uTop'), s.top); gl.uniform3fv(p.u('uHor'), s.hor); gl.uniform1f(p.u('uT'), env.t);
      gl.uniform3fv(p.u('uFwd'), s.fwd); gl.uniform3fv(p.u('uRight'), s.right); gl.uniform3fv(p.u('uUp'), s.up); gl.uniform1f(p.u('uTan'), s.tan); gl.uniform1f(p.u('uAsp'), env.asp);
      gl.uniform3fv(p.u('uSun'), s.sun); gl.uniform3fv(p.u('uSunCol'), s.sunCol); gl.uniform1f(p.u('uSunAmt'), s.sunAmt);
      gl.uniform1f(p.u('uCloud'), s.cloud); gl.uniform1f(p.u('uFlash'), s.flash); gl.uniform3fv(p.u('uCloudLit'), s.cloudLit); gl.uniform3fv(p.u('uCloudDark'), s.cloudDark);
      const off = attribs(gl, p, this.skyBuf, [['aP', 2]]); gl.drawArrays(gl.TRIANGLES, 0, 3); off(); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    }
  }

  /* ---------- shared view plumbing ---------- */
  const views = [];
  class View {
    constructor(canvas, { preserve = false, maxDpr = 2, fps = 60 } = {}) {
      this.canvas = canvas; this.box = canvas.parentElement; this.maxDpr = maxDpr; this.inView = true; this.dirty = true; this.t = 0; this.acc = 0;
      this.minStep = 1 / fps; // high-refresh screens (120/144 Hz) no longer redraw the 3D more often than needed
      try { this.r = new Renderer(canvas, preserve); } catch (e) { console.warn('Riverline 3D fallback:', e.message); this.r = null; this.ctx = canvas.getContext('2d'); }
      new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
      new IntersectionObserver(es => es.forEach(e => { this.inView = e.isIntersecting; this.dirty = true; })).observe(canvas);
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.r = null; this.ctx = null; });
      views.push(this);
    }
    resize() {
      const dpr = Math.min(devicePixelRatio || 1, this.maxDpr), w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; this.dirty = true; }
    }
    visible() { return this.inView && this.canvas.getClientRects().length > 0 && this.canvas.clientWidth > 0; }
    fallback() {
      const c = this.ctx; if (!c) return; const w = this.canvas.width, h = this.canvas.height;
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0E2530'); g.addColorStop(1, '#173C46'); c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.lineWidth = 2; for (let k = 0; k < 7; k++) { c.strokeStyle = `rgba(63,182,176,${.15 + k * .08})`; c.beginPath(); for (let x = 0; x <= w; x += 8) c.lineTo(x, h * (.45 + k * .07) + Math.sin(x * .02 + this.t * 1.5 + k) * 6); c.stroke(); }
    }
  }
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now; const calm = still();
    for (const v of views) {
      if (!v.visible()) { v.acc = 0; continue; }
      if (!calm || v.animating) { if (!calm) v.t += dt; v.dirty = true; }
      if (!v.dirty) { v.acc = 0; continue; }
      v.acc += dt;
      if (!calm && v.acc < v.minStep - .004) continue; // not due yet: stay dirty, draw on a later frame
      const step = Math.min(.1, v.acc); v.acc = 0; v.dirty = false;
      if (v.r) v.frame(step, calm); else v.fallback();
    }
    requestAnimationFrame(loop);
  }

  /* ======================================================================
     Scene 1: the rescue valley
     ====================================================================== */
  const riverX = z => Math.sin(z * .042) * 11 + Math.sin(z * .016 + 1.3) * 8;
  const riverDX = z => (riverX(z + .5) - riverX(z - .5));
  const SHOW_BOATS = false; // landing-to-rooftop rescue rounds stay off; the travelling boats below are drawn instead
  // the rescue boat travels down the river as the page scrolls (z runs 46 → -134 between these points)
  // background loop: the story plays from the opening shot to just before the water drains,
  // then dips out and starts the next rescue run. Seconds per run:
  const BOAT_P0 = .075, BOAT_P1 = .79, BOAT_Z0 = 46, BOAT_Z1 = -134, BOAT_LANE = 0, LOOP_LANE = 2.7;
  const boatZ = p => { const u = clamp((p - BOAT_P0) / (BOAT_P1 - BOAT_P0)); return lerp(BOAT_Z0, BOAT_Z1, lerp(u, smooth(u), .35)); };
  const FLOOD_HIGH = 3.0, FLOOD_LOW = -1.35;
  const CAMPS = [[-24, -16], [19, -50], [-22, -86]];
  const CAMP_TOP = 8.2;
  // the valley tour: the rescue section's scroll is split into eleven equal stops (see buildLabels)
  const TOUR_P0 = .095, TOUR_P1 = .735, TOUR_N = 11, TOUR_W = (TOUR_P1 - TOUR_P0) / TOUR_N;
  // label: when the stop's 3D label is shown · banner: when its fact card is shown (enters a moment later, leaves first)
  const tourWin = i => { const s = TOUR_P0 + i * TOUR_W; return { s, e: s + TOUR_W, label: [s + TOUR_W * .14, s + TOUR_W * .93], banner: [s + TOUR_W * .24, s + TOUR_W * .88] }; };
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
  function baseH(x, z) {
    const d = Math.abs(x - riverX(z));
    let h = -2.7 + smooth((d - 2.6) / 6.5) * 3.5;
    h += (fbm(x * .07 + 3, z * .07) - .5) * 1.5 * smooth((d - 7) / 8);
    const w = smooth((d - 34) / 52);
    h += Math.pow(w, 1.25) * 64 * (.5 + .9 * fbm(x * .016 + 7, z * .016 - 2));
    h += w * (fbm(x * .085, z * .085) - .5) * 11;
    const g = smooth((-z - 215) / 95);
    h += g * 78 * (.6 + .6 * fbm(x * .02, z * .02)) * smooth((d - 5) / 18);
    const b = smooth((z - 95) / 60);
    h += b * 26 * smooth((d - 12) / 20) * (.6 + .6 * fbm(x * .03, z * .03));
    return h;
  }
  function height(x, z) {
    let h = baseH(x, z);
    for (let i = 0; i < CAMPS.length; i++) { const c = CAMPS[i], dx = x - c[0], dz = z - c[1], a = Math.atan2(dz, dx), r = Math.hypot(dx, dz) / (1 + .13 * Math.sin(3 * a + i * 2) + .07 * Math.sin(5 * a + i)); if (r < 17) { const k = smooth((17 - r) / 7); h = lerp(h, CAMP_TOP + (fbm(x * .4, z * .4) - .5) * .3 - smooth((r - 9) / 8) * (fbm(x * .3 + 5, z * .3) - .5) * 1.6, k); } }
    return h;
  }
  const levelAt = p => lerp(FLOOD_HIGH, FLOOD_LOW, ease((p - .76) / .17));
  const drainAt = p => ease((p - .76) / .17);

  // cubic Bézier in the xz plane
  const bez = (P, u) => { const v = 1 - u; return [v * v * v * P[0][0] + 3 * v * v * u * P[1][0] + 3 * v * u * u * P[2][0] + u * u * u * P[3][0], v * v * v * P[0][1] + 3 * v * v * u * P[1][1] + 3 * v * u * u * P[2][1] + u * u * u * P[3][1]]; };
  const bezT = (P, u) => { const a = bez(P, Math.max(0, u - .004)), b = bez(P, Math.min(1, u + .004)); return [b[0] - a[0], b[1] - a[1]]; };

  /* ----- person parts: white meshes tinted per person ----- */
  function personMeshes(r) {
    const w = W1, P = {};
    P.leg = r.mesh(new Geo().sphere(0, -.02, 0, .085, .07, .09, 8, 4, w).ecyl(0, .085, .09, -.8, .052, .058, 8, w).box(0, -.83, .045, .11, .07, .25, hex('#3A332E')));
    P.arm = r.mesh(new Geo().sphere(0, 0, 0, .066, .066, .066, 8, 4, w).ecyl(0, .062, .066, -.54, .045, .048, 8, w));
    P.hand = r.mesh(new Geo().sphere(0, -.6, 0, .048, .062, .04, 7, 4, w));
    const shoulders = g => g.ecyl(.46, .215, .125, .58, .13, .085, 10, w, false).ecyl(.56, .05, .05, .66, .048, .048, 6, w);
    P.torso = r.mesh(shoulders(new Geo().ecyl(-.04, .165, .11, .46, .215, .125, 10, w)));
    P.dress = r.mesh(shoulders(new Geo().ecyl(-.56, .26, .19, -.05, .19, .13, 10, w, false).ecyl(-.05, .19, .13, .46, .21, .125, 10, w)));
    P.head = r.mesh(new Geo().sphere(0, 0, 0, .115, .13, .118, 10, 7, w));
    P.hair = r.mesh(new Geo().sphere(0, .012, -.012, .124, .135, .126, 10, 4, w, { phiMax: Math.PI * .55 }));
    P.scarf = r.mesh(new Geo().sphere(0, .01, -.01, .145, .15, .145, 10, 5, w, { phiMax: Math.PI * .62 }).box(0, -.2, -.08, .3, .34, .06, w));
    const silver = hex('#D9DEE0'), vest = col => r.mesh(new Geo().ecyl(-.04, .2, .14, .14, .235, .165, 10, col).ecyl(.14, .238, .168, .19, .24, .17, 10, silver).ecyl(.19, .24, .17, .32, .245, .172, 10, col).ecyl(.32, .247, .174, .37, .247, .174, 10, silver).ecyl(.37, .247, .174, .5, .24, .165, 10, col).ecyl(.5, .24, .165, .6, .15, .11, 10, col, false).ecyl(.56, .05, .05, .66, .048, .048, 6, hex('#B97A4F')));
    P.vestOrange = vest(hex('#F26B1D')); P.vestBlue = vest(hex('#2D6FB4'));
    P.helmet = r.mesh(new Geo().sphere(0, .02, 0, .145, .14, .15, 10, 4, w, { phiMax: Math.PI * .5 }).cyl(0, .02, .02, .17, .17, .02, 10, w));
    P.cap = r.mesh(new Geo().sphere(0, .03, 0, .128, .12, .13, 10, 4, w, { phiMax: Math.PI * .5 }).box(0, .03, .13, .2, .02, .12, w));
    P.shadow = (() => { const g = new Geo(); for (let i = 0; i < 14; i++) { const a0 = i / 14 * Math.PI * 2, a1 = (i + 1) / 14 * Math.PI * 2; g.triN([0, 0, 0], [Math.cos(a1), 0, Math.sin(a1)], [Math.cos(a0), 0, Math.sin(a0)], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 0, 0]); } return r.mesh(g); })();
    P.plate = r.mesh(new Geo().cyl(0, 0, 0, .16, .18, .03, 12, hex('#EDEAE2'), hex('#F4F2EC')).sphere(-.04, .03, 0, .07, .035, .06, 8, 3, hex('#D9A441'), { phiMax: Math.PI * .5 }).sphere(.05, .03, .02, .065, .035, .055, 8, 3, hex('#F3EEDF'), { phiMax: Math.PI * .5 }));
    P.face = r.mesh(new Geo().sphere(-.042, .025, .104, .017, .02, .012, 6, 4, w).sphere(.042, .025, .104, .017, .02, .012, 6, 4, w).box(-.043, .055, .106, .045, .009, .012, w).box(.043, .055, .106, .045, .009, .012, w).box(0, -.05, .107, .045, .008, .012, w));
    P.beard = r.mesh(new Geo().sphere(0, -.088, .045, .082, .058, .072, 9, 5, w, { jit: .1, seed: 3 }));
    P.puff = r.mesh(new Geo().sphere(0, 0, 0, 1, .85, 1, 8, 5, w, { jit: .2, seed: 7 }));
    P.crateHeld = r.mesh(new Geo().box(0, 0, 0, .42, .32, .32, hex('#C9A66B'), hex('#D8BC88')));
    return P;
  }
  const SKIN = ['#C68B59', '#B97A4F', '#D19A6A', '#A8714A', '#8D5B3C', '#C9926A'].map(hex);
  const CLOTH = ['#C8553D', '#2F6690', '#E0B33A', '#8E5572', '#3A7D44', '#E8E2D2', '#6C4F3D', '#4F6D7A', '#B23A48', '#D98E5F', '#7B5EA7', '#9DB4C0', '#F2E8CF', '#556B2F'].map(hex);
  const HAIR = hex('#1C1815');
  function makeLook(rand, kind = 'civ') {
    const pick = a => a[Math.floor(rand() * a.length) % a.length];
    if (kind === 'crew' || kind === 'staff') return { kind, beard: rand() < .4 ? HAIR : null, scale: .98 + rand() * .06, skin: pick(SKIN), shirt: kind === 'crew' ? hex('#1F2A44') : hex('#E7E3D8'), pants: hex('#22293A'), head: kind === 'crew' ? (rand() > .5 ? hex('#F2C230') : hex('#F4F4F0')) : hex('#2D6FB4') };
    const kid = rand() < .3, female = rand() < .5, cloth = pick(CLOTH);
    const elder = !kid && rand() < .22, grey = hex('#D8D5CE'), beard = !kid && !female && (elder || rand() < .45) ? (elder ? grey : HAIR) : null;
    return { kind: 'civ', kid, female, elder, beard, scale: kid ? .58 + rand() * .1 : elder ? .92 + rand() * .05 : .95 + rand() * .1, skin: pick(SKIN), shirt: cloth, pants: rand() < .6 ? cloth : pick(CLOTH), head: female ? pick(CLOTH) : elder ? grey : HAIR };
  }

  /* pose: joint angles and offsets */
  function poseOf(mode, ph, t, seed = 0) {
    const P = { legL: 0, legR: 0, armL: .04, armR: .04, armLz: -.06, armRz: .06, lean: 0, bob: 0, sit: false, carry: false, head: Math.sin(t * .45 + seed * 1.7) * .35 };
    const talk = () => { P.armR = -.55 + Math.sin(t * 3.1 + seed) * .32; P.armRz = .12 + Math.sin(t * 1.9 + seed) * .1; P.armL = -.25 + Math.sin(t * 2.3 + seed * 2) * .22; P.head = Math.sin(t * .9 + seed) * .45; P.bob = Math.abs(Math.sin(t * 2.6 + seed)) * .012; };
    switch (mode) {
      case 'walk': { const s = Math.sin(ph); P.legL = s * .55; P.legR = -s * .55; P.armL = -s * .45; P.armR = s * .45; P.bob = Math.abs(Math.cos(ph)) * .035; P.lean = .04; P.head = Math.sin(t * .6 + seed) * .15; break; }
      case 'run': { const s = Math.sin(ph); P.legL = s * .95; P.legR = -s * .95; P.armL = -s * .9 - .35; P.armR = s * .9 - .35; P.bob = Math.abs(Math.cos(ph)) * .08; P.lean = .22; P.head = 0; break; }
      case 'carry': { const s = Math.sin(ph); P.legL = s * .5; P.legR = -s * .5; P.armL = P.armR = -1.05; P.armLz = .12; P.armRz = -.12; P.bob = Math.abs(Math.cos(ph)) * .03; P.carry = true; P.head = 0; break; }
      case 'wave': { P.armR = -2.75; P.armRz = .3 + Math.sin(t * 7 + seed) * .38; P.armL = -2.75; P.armLz = -.3 - Math.sin(t * 7 + seed + 1.3) * .38; P.lean = -.05; P.bob = Math.abs(Math.sin(t * 3.5 + seed)) * .05; P.head = Math.sin(t * 1.2 + seed) * .2; break; }
      case 'wave1': { P.armR = -2.7; P.armRz = .35 + Math.sin(t * 6 + seed) * .4; P.armL = .05; P.head = Math.sin(t * 1.1 + seed) * .25; break; }
      case 'sit': P.sit = true; P.legL = P.legR = -1.42; P.armL = -.5 + Math.sin(t * .8 + seed) * .06; P.armR = -.5 + Math.sin(t * .7 + seed + 1) * .06; P.lean = .08 + Math.sin(t * 1.1 + seed) * .03; break;
      case 'sitPoint': P.sit = true; P.legL = P.legR = -1.42; P.armR = -1.6 + Math.sin(t * 2 + seed) * .12; P.armRz = -.15; P.armL = -.5; P.lean = .12; P.head = Math.sin(t * .7 + seed) * .12; break;
      case 'sitGround': P.sit = true; P.legL = -1.5; P.legR = -1.3; talk(); P.armL = -.6 + Math.sin(t * 1.7 + seed) * .15; P.lean = .1; break;
      case 'steer': P.sit = true; P.legL = P.legR = -1.42; P.armR = -.9; P.armRz = .25; P.armL = -.45; P.lean = .05; P.head = Math.sin(t * .5 + seed) * .5; break;
      case 'reach': P.armL = P.armR = -1.25 + Math.sin(t * 2 + seed) * .08; P.armLz = .1; P.armRz = -.1; P.lean = .32; P.legL = .25; P.legR = -.15; P.head = 0; break;
      case 'hop': P.legL = -.55; P.legR = -.35; P.armL = -1.1; P.armR = -1.2; P.lean = .12; P.head = 0; break;
      case 'talk': talk(); break;
      case 'receive': P.armL = P.armR = -1.15 + Math.sin(t * 1.7 + seed) * .05; P.armLz = .12; P.armRz = -.12; P.lean = .14; P.head = 0; P.plate = 'hands'; break;
      case 'walkPlate': { const s2 = Math.sin(ph); P.legL = s2 * .45; P.legR = -s2 * .45; P.armL = P.armR = -1.0; P.armLz = .12; P.armRz = -.12; P.bob = Math.abs(Math.cos(ph)) * .025; P.plate = 'hands'; P.head = 0; break; }
      case 'standPlate': P.armL = P.armR = -1.0; P.armLz = .12; P.armRz = -.12; P.plate = 'hands'; break;
      case 'eat': { P.sit = true; P.legL = -1.5; P.legR = -1.3; const c2 = Math.max(0, Math.sin(t * 1.6 + seed)); P.armR = lerp(-.75, -2.25, smooth(c2 * 1.4)); P.armRz = lerp(-.05, -.35, c2); P.armL = -.7; P.armLz = .1; P.lean = .16; P.head = Math.sin(t * .5 + seed) * .35 * (1 - c2); P.plate = 'lap'; break; }
      case 'serve': { const c2 = (Math.sin(t * 1.2 + seed) + 1) / 2; P.armR = lerp(-.6, -1.35, c2); P.armL = lerp(-.5, -1.25, c2); P.armLz = .12; P.armRz = -.12; P.lean = lerp(.04, .2, c2); P.plate = c2 > .45 ? 'hands' : false; P.head = 0; break; }
      case 'stir': P.armR = -1.0 + Math.sin(t * 3.2 + seed) * .22; P.armRz = -.2 + Math.cos(t * 3.2 + seed) * .22; P.armL = -.7; P.armLz = .2; P.lean = .22; P.head = Math.sin(t * .6 + seed) * .3; break;
      case 'point': { const k = (Math.sin(t * .8 + seed) + 1) / 2; P.armR = lerp(-.5, -1.75, smooth(k * 1.6 - .3)); P.armRz = .1; P.armL = -.35 + Math.sin(t * 2.1 + seed) * .15; P.head = lerp(.3, 0, k); P.lean = .06; break; }
      case 'radio': P.armR = -2.45; P.armRz = 1.05; P.armL = -.3 + Math.sin(t * 1.3 + seed) * .1; P.head = Math.sin(t * .6 + seed) * .4; break;
      case 'call': P.armR = -1.95; P.armRz = -.45; P.armL = -1.85; P.armLz = .45; P.lean = .05 + Math.sin(t * 1.4 + seed) * .04; P.head = Math.sin(t * .5 + seed) * .5; break;
      case 'give': P.armL = P.armR = -.95 + Math.sin(t * 1.5 + seed) * .12; P.armLz = .1; P.armRz = -.1; P.lean = .12; P.carry = Math.sin(t * .75 + seed) > -.2; P.head = Math.sin(t * .4 + seed) * .2; break;
      default: P.armL = .05 + Math.sin(t * 1.3 + seed) * .03; P.armR = .05 + Math.sin(t * 1.1 + seed + 2) * .03; P.bob = Math.sin(t * 1.6 + seed) * .006; P.lean = Math.sin(t * .35 + seed) * .025;
    }
    return P;
  }

  class FloodView extends View {
    constructor(canvas) {
      super(canvas, { maxDpr: /[?&]hq/.test(location.search) ? 1.5 : 1, fps: 60 }); this.target = null; this.p = null; this.mx = 0; this.my = 0; this.flash = 0; this.nextFlash = 3; this.ready = false; this.slow = 0;
      addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { this.mx = e.clientX / innerWidth - .5; this.my = e.clientY / innerHeight - .5; } }, { passive: true });
      this.small = Math.min(innerWidth, innerHeight) < 700 || (navigator.hardwareConcurrency || 8) <= 4;
      if (this.r) { const go = () => { try { this.build(); this.ready = true; this.dirty = true; } catch (e) { console.warn('Riverline 3D build failed:', e); this.r = null; } }; setTimeout(go, 30); }
    }

    /* ---------------- world building ---------------- */
    build() {
      const r = this.r, rand = prng(20260608);
      this.excl = []; // [x, z, radius] keep-out circles for trees
      this.buildVillages(rand);
      this.buildCamps(rand);
      this.buildMissions(rand);
      this.buildHouses(rand);
      this.buildLandmarks(rand);
      this.buildAmbient(rand);
      this.buildTrees(rand);
      this.buildTerrain();
      this.buildBoats();
      this.P = personMeshes(r);
      this.water = r.waterGrid(150);
      const rain = []; for (let k = 0; k < (this.small ? 1600 : 3200); k++) { const a = Math.random(), b = Math.random(), c = Math.random(); rain.push(a, b, c, 0, a, b, c, 1); }
      this.rainBuf = { buf: buffer(r.gl, new Float32Array(rain)), count: rain.length / 4 };
      const ring = []; for (let i = 0; i < 40; i++) for (const u of [i / 40, (i + 1) / 40]) ring.push(Math.cos(u * Math.PI * 2), 0, Math.sin(u * Math.PI * 2), u);
      this.ring = r.lines(ring);
      this.trailBuf = r.gl.createBuffer();
      this.buildLabels();
    }
    /* ---------------- the valley tour: eleven stops, one label each ----------------
       Scrolling flies the camera from stop to stop across the whole valley. At every stop exactly one
       colour-coded label rises out of the scene, stays while the camera circles that place, then flips
       away before the camera moves on and the next one appears. */
    buildLabels() {
      const TONES = { camp: '#3DDB84', danger: '#FF5D4F', warn: '#FFC93C', rescue: '#4FB3FF', shelter: '#3FD6C6', supply: '#FF9A3D' };
      this.labelTones = Object.fromEntries(Object.entries(TONES).map(([k, v]) => [k, hex(v)]));
      const at = (x, y, z) => () => [x, y, z], lvl = () => (this.state ? this.state.level : FLOOD_HIGH);
      const S = {};
      // a flooded village upstream, seen as the flight begins
      const fz = this.houses.filter(h => h.z > 8 && h.z < 44 && FLOOD_HIGH - h.g > 1.2).sort((a, b) => Math.abs(a.x - riverX(a.z)) - Math.abs(b.x - riverX(b.z)))[0] || { x: riverX(30) + 10, z: 30 };
      S.flood = { tone: 'danger', tag: 'Flood zone', title: 'Homes under 2 m of water', sub: 'Families moved out before the peak', anchor: at(fz.x, FLOOD_HIGH + 3.2, fz.z), ring: [fz.x, FLOOD_HIGH + .08, fz.z, 7], focus: () => [fz.x, FLOOD_HIGH + .5, fz.z], view: { yaw: -1.05, dist: 34, h: 17, swing: .55 } };
      // the rescue boat moves down the river with the scroll; the camera swings round it from behind
      S.boat = { tone: 'rescue', tag: 'Rescue boat', title: 'Family of 4 on board', sub: 'Heading down river to the camps', anchor: () => { const m = this.ferryM; return m ? [m[12], m[13] + 3.3, m[14]] : null; }, ringFn: () => { const m = this.ferryM; return m ? [m[12], m[13] + .38, m[14], 3.6] : null; }, focus: st => [st.ferry.pos[0], st.level + .8, st.ferry.pos[1]], view: { yaw: st => Math.atan2(-st.ferry.f[0], -st.ferry.f[2]) + .55, dist: 25, h: 12, swing: 1.3 } };
      const g = this.gauge || { x: riverX(-16) - 4, z: -16, y: 1 };
      S.gauge = { tone: 'warn', tag: 'River gauge', title: '8.3 m · danger level', sub: 'The river is above its red mark', anchor: at(g.x, g.y + 6.4, g.z), ring: [g.x, FLOOD_HIGH + .08, g.z, 2.4], focus: () => [g.x, g.y + 2.2, g.z], view: { yaw: 1.3, dist: 24, h: 10, swing: .5 } };
      const campTxt = [['Relief camp A', 'Hot meals twice a day', 'Kitchen · water tank · 11 tents'], ['Relief camp B', 'Supply kits handed out', 'Food · clean water · bedding'], ['Relief camp C', 'Safe on high ground', '5 m above the flood line']];
      const campView = [{ yaw: .8, dist: 34, h: 17, swing: .6 }, { yaw: -1.25, dist: 36, h: 17, swing: .6 }, { yaw: 1.95, dist: 36, h: 17, swing: .6 }];
      this.camps.forEach((c, i) => { S['camp' + i] = { tone: 'camp', tag: campTxt[i][0], title: campTxt[i][1], sub: campTxt[i][2], anchor: at(c.x, CAMP_TOP + 3.2, c.z), ring: [c.x, CAMP_TOP + .35, c.z, 12.5], focus: () => [c.x, CAMP_TOP + .6, c.z], view: campView[i] }; });
      const [mx, mz] = this.mosque || [-40, -34], mg = height(mx, mz);
      S.mosque = { tone: 'shelter', tag: 'Shelter point', title: 'Mosque open to families', sub: 'Dry floor, water and first aid', anchor: at(mx, mg + 10.8, mz), ring: [mx, Math.max(mg, FLOOD_HIGH) + .25, mz, 6], focus: () => [mx, mg + 4, mz], view: { yaw: 2.3, dist: 34, h: 20, swing: .6 } };
      const pt = (this.poles && this.poles.length) ? this.poles[Math.min(4, this.poles.length - 1)] : [riverX(-90) + 20, 7, -90];
      S.power = { tone: 'warn', tag: 'Danger', title: 'Power lines down', sub: 'Keep away from wires and poles', anchor: at(pt[0], pt[1] + 1.6, pt[2]), ring: [pt[0], height(pt[0], pt[2]) + .2, pt[2], 3.5], focus: () => [pt[0], pt[1] - 1.5, pt[2]], view: { yaw: .35, dist: 27, h: 12, swing: .6 } };
      const [bx, bz] = this.bridge || [riverX(-116), -116], ba = Math.atan(riverDX(bz));
      S.bridge = { tone: 'danger', tag: 'Road cut', title: 'Bridge span collapsed', sub: 'Boats are the only way through', anchor: at(bx - Math.cos(ba) * 6.3, 6.4, bz + Math.sin(ba) * 6.3), ring: [bx, FLOOD_HIGH + .08, bz, 9], focus: () => [bx, 3.6, bz], view: { yaw: Math.PI - .45, dist: 36, h: 16, swing: .7 } };
      // boats on the channel run on their own clock; the stop locks on to one and follows it
      const boatAt = i => { const sb = this.supply && this.supply[i]; if (!sb || !this.loop) return null; return this.loopAt(this.t * 2.6 + sb.off * this.loop.len).pos; };
      const follow = (kinds, near) => l => {
        if (l.pick == null) { let best = kinds[0], bd = 1e9; for (const i of kinds) { const q = boatAt(i); if (!q) continue; const d = Math.hypot(q[0] - near[0], q[1] - near[1]); if (d < bd) { bd = d; best = i; } } l.pick = best; }
        return boatAt(l.pick);
      };
      S.ferry = { tone: 'rescue', tag: 'Ferry', title: 'Families going to camp', sub: 'Life jackets for everyone aboard', boat: follow([1, 2], [riverX(-40), -40]), view: { yaw: -2.3, dist: 26, h: 12, swing: .7 } };
      S.supply = { tone: 'supply', tag: 'Supply boat', title: 'Food and clean water', sub: 'Runs between the three camps', boat: follow([0], [riverX(-100), -100]), view: { yaw: 2.6, dist: 27, h: 13, swing: .7 } };
      for (const k of ['ferry', 'supply']) { const l = S[k]; l.anchor = () => { const q = l.boat(l); return q ? [q[0], lvl() + 3.1, q[1]] : null; }; l.ringFn = () => { const q = l.boat(l); return q ? [q[0], lvl() + .3, q[1], 3.4] : null; }; l.focus = st => { const q = l.boat(l) || [riverX(-60), -60]; return [q[0], st.level + .8, q[1]]; }; }
      // the order of the flight: down the valley, crossing from bank to bank
      const L = ['flood', 'boat', 'gauge', 'camp0', 'mosque', 'ferry', 'camp1', 'power', 'camp2', 'supply', 'bridge'].map(k => S[k]).filter(Boolean);
      L.forEach((l, i) => { l.stop = i; l.win = tourWin(i); });
      // DOM: one fixed layer above the canvas and veil, below the page content
      let box = document.querySelector('.valley-labels');
      if (!box) { box = document.createElement('div'); box.className = 'valley-labels'; box.setAttribute('aria-hidden', 'true'); this.canvas.insertAdjacentElement('afterend', box); }
      box.innerHTML = '';
      const legend = document.createElement('div'); legend.className = 'valley-legend';
      legend.innerHTML = [['camp', 'Relief camp'], ['rescue', 'Rescue on the water'], ['supply', 'Supplies'], ['shelter', 'Shelter'], ['warn', 'Warning'], ['danger', 'Danger']].map(([k, n]) => `<span data-tone="${k}"><i></i>${n}</span>`).join('');
      box.appendChild(legend);
      const n2 = n => String(n).padStart(2, '0');
      L.forEach(l => {
        const el = document.createElement('div'); el.className = 'vlabel'; el.dataset.tone = l.tone; el.style.setProperty('--tone', TONES[l.tone]);
        el.innerHTML = `<i class="vl-dot"><i class="vl-wave"></i></i><span class="vl-stem"></span><div class="vl-tilt"><div class="vl-card"><span class="vl-shine"></span><div class="vl-head"><small>${l.tag}</small><span class="vl-step">${n2(l.stop + 1)}<i>/${n2(L.length)}</i></span></div><b>${l.title}</b><em>${l.sub}</em><span class="vl-bar"><i></i></span></div></div>`;
        box.appendChild(el); l.el = el; l.a = 0; l.state = '';
      });
      this.labels = L; this.tour = L; this.labelBox = box; this.legend = legend;
    }
    setLabelState(l, s) {
      if (l.state === s) return;
      const el = l.el; l.state = s; clearTimeout(l.outT);
      el.classList.toggle('is-in', s === 'in'); el.classList.toggle('is-out', s === 'out');
      if (s === 'out') l.outT = setTimeout(() => { if (l.state === 'out') { el.classList.remove('is-out'); l.state = ''; } }, 900);
    }
    updateLabels(env, dt, calm) {
      if (!this.labels) return;
      const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight, p = env.p, narrow = cw < 700;
      const live = document.body.classList.contains('in-rescue') && !document.querySelector('#publicSite.hidden');
      this.labelBox.classList.toggle('is-live', live && p > TOUR_P0 - .01 && p < TOUR_P1 + .03);
      // page panels a label must not sit behind (re-measured a few times a second)
      const now = performance.now();
      if (!this.blockAt || now - this.blockAt > 250) { this.blockAt = now; this.blocks = live ? [...document.querySelectorAll('.fact-banner.is-on, .rescue-captions li.is-active, .river-gauge, .valley-legend, .public-header, .public-motion, .rescue-head')].filter(e => getComputedStyle(e).opacity > .2).map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0).map(r => [r.left - 12, r.top - 12, r.right + 12, r.bottom + 12]) : []; }
      const blocks = this.blocks || [], hit = c => blocks.some(b => c[0] < b[2] && c[2] > b[0] && c[1] < b[3] && c[3] > b[1]);
      let moving = false;
      for (const l of this.labels) {
        const w = l.win, want = live && p >= w.label[0] && p < w.label[1];
        // a stop re-chooses which channel boat to follow only when it is well out of view
        if (l.boat && (p < w.s - TOUR_W * 1.2 || p > w.e + TOUR_W * .6)) l.pick = null;
        const goal = want ? 1 : 0;
        l.a = calm || dt === 0 ? goal : l.a + (goal - l.a) * (1 - Math.exp(-dt * 5));
        if (Math.abs(goal - l.a) < .01) l.a = goal; else moving = true;
        if (!want && l.a <= 0 && l.state !== 'out') { if (l.state) this.setLabelState(l, ''); continue; }
        const a = l.anchor(), sc = a && project(env.vp, a, cw, ch);
        if (!sc) { this.setLabelState(l, want ? '' : 'out'); continue; }
        // keep the card on screen and clear of the page's own panels: above the place, else below or to a side
        const hw = narrow ? 92 : 130, chh = narrow ? 104 : 150;
        const spot = [[0, 0], [-110, 0], [110, 0], [0, 1], [-110, 1], [110, 1]].find(([o, below]) => {
          const c = below ? [sc[0] + o - hw, sc[1] + 10, sc[0] + o + hw, sc[1] + chh] : [sc[0] + o - hw, sc[1] - chh, sc[0] + o + hw, sc[1] - 10];
          return c[0] > 6 && c[2] < cw - 6 && c[1] > 60 && c[3] < ch - 10 && !hit(c);
        }) || [0, 0];
        l.dx = l.dx == null || calm || dt === 0 || l.state !== 'in' ? spot[0] : l.dx + (spot[0] - l.dx) * (1 - Math.exp(-dt * 6));
        const el = l.el;
        if (el.classList.contains('is-below') !== !!spot[1]) el.classList.toggle('is-below', !!spot[1]);
        el.style.setProperty('--dx', l.dx.toFixed(1) + 'px');
        // the card leans a little towards the middle of the screen, so it reads as a panel standing in the 3D scene
        el.style.setProperty('--ry', clamp((sc[0] / cw - .5) * -22, -14, 14).toFixed(2) + 'deg');
        el.style.setProperty('--rx', clamp((sc[1] / ch - .45) * 16, -8, 10).toFixed(2) + 'deg');
        el.style.setProperty('--lp', clamp((p - w.label[0]) / (w.label[1] - w.label[0])).toFixed(3));
        el.style.transform = `translate3d(${sc[0].toFixed(1)}px,${sc[1].toFixed(1)}px,0)`;
        this.setLabelState(l, want ? 'in' : (l.state === 'in' || l.state === 'out' ? 'out' : ''));
      }
      if (moving && !calm) this.dirty = true;
    }
    drawLabelRings(env) {
      if (!this.labels) return;
      for (const l of this.labels) {
        if (!(l.a > .02)) continue;
        const rg = l.ringFn ? l.ringFn() : l.ring; if (!rg) continue;
        const col = this.labelTones[l.tone], y = l.ringFn ? rg[1] : Math.max(rg[1], env.water + .08);
        for (let k = 0; k < 3; k++) {
          const ph = ((env.t * .45 + k / 3) % 1 + 1) % 1, rad = rg[3] * (.55 + ph * .7);
          this.r.drawLines(this.ring, env, { model: M.chain(M.T(rg[0], y, rg[2]), M.S(rad, 1, rad)), color: col, alpha: (1 - ph) * .9 * l.a, normal: true });
        }
        this.r.drawLines(this.ring, env, { model: M.chain(M.T(rg[0], y, rg[2]), M.S(rg[3] * .55, 1, rg[3] * .55)), color: col, alpha: .55 * l.a, normal: true });
      }
    }
    keepOut(x, z, rad) { this.excl.push([x, z, rad]); }
    blocked(x, z, pad = 0) { for (const [a, b, rr] of this.excl) if ((x - a) ** 2 + (z - b) ** 2 < (rr + pad) ** 2) return true; return false; }

    buildVillages(rand) {
      this.houses = [];
      const centres = [];
      for (let z = 46; z > -142; z -= 15) for (const side of [-1, 1]) { if (rand() < .18) continue; centres.push([riverX(z) + side * (13 + rand() * 13), z + (rand() - .5) * 8]); }
      for (const [vx, vz] of centres) {
        const yaw0 = rand() * Math.PI, n = 4 + Math.floor(rand() * 6);
        for (let k = 0, made = 0; k < 40 && made < n; k++) {
          const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * 8, x = vx + Math.cos(a) * rr, z = vz + Math.sin(a) * rr, g = height(x, z), d = Math.abs(x - riverX(z));
          if (g < -.15 || g > 1.65 || d < 9 || CAMPS.some(c => Math.hypot(x - c[0], z - c[1]) < 19)) continue;
          if (this.houses.some(h => Math.hypot(h.x - x, h.z - z) < 4.2)) continue;
          const wdt = 3 + rand() * 1.6, dep = 2.8 + rand() * 1.4;
          this.houses.push({ x, z, g, w: wdt, d: dep, yaw: yaw0 + (rand() < .7 ? 0 : Math.PI / 2) + (rand() - .5) * .25, h: 2.7 + rand() * .9, style: rand() < .22 ? 'tin' : 'flat', wall: rand(), mission: null, wallRing: rand() < .35 });
          made++;
        }
      }
    }
    buildCamps(rand) {
      this.camps = CAMPS.map(([cx, cz], ci) => {
        const toRiver = Math.sign(riverX(cz) - cx) || 1, gapYaw = yawOf(toRiver, 0) + (ci === 1 ? .35 : -.25);
        const camp = { x: cx, z: cz, y: height(cx, cz), gap: gapYaw, landings: [], tents: [] };
        for (let k = 0; k < 11; k++) { const a = gapYaw + .62 + k / 10 * (Math.PI * 2 - 1.24), x = cx + Math.sin(a) * 7.2, z = cz + Math.cos(a) * 7.2; camp.tents.push({ x, z, yaw: a + Math.PI, kind: k % 4 }); }
        this.keepOut(cx, cz, 10.8);
        // camp kitchen on one side of the assembly ground, with eating mats in front of it
        const af = gapYaw - 1.4, rad = [Math.sin(af), Math.cos(af)], tan = [Math.cos(af), -Math.sin(af)];
        const fx = cx + rad[0] * 4.9, fz = cz + rad[1] * 4.9;
        camp.food = { x: fx, z: fz, a: af, rad, tan, front: [fx - rad[0] * 1.15, fz - rad[1] * 1.15] };
        camp.mats = []; camp.seats = [];
        for (const da of [-.55, .55]) {
          const ma = af + da, mr = [Math.sin(ma), Math.cos(ma)], mt = [Math.cos(ma), -Math.sin(ma)], mc = [cx + mr[0] * 2.55, cz + mr[1] * 2.55];
          camp.mats.push({ x: mc[0], z: mc[1], yaw: ma });
          for (const sz of [-.62, .62]) for (const sx of [-.62, 0, .62]) { const x = mc[0] + mt[0] * sx + mr[0] * sz, z = mc[1] + mt[1] * sx + mr[1] * sz; camp.seats.push({ x, z, yaw: yawOf(mc[0] - x, mc[1] - z) }); }
        }
        return camp;
      });
      // two boat landings per camp on the shoreline facing the river
      const land = (camp, off) => {
        const a = camp.gap + off, dx = Math.sin(a), dz = Math.cos(a);
        let stop = null, shore = null;
        for (let s = 8; s < 40; s += .1) { const x = camp.x + dx * s, z = camp.z + dz * s, h = height(x, z); if (!shore && h < FLOOD_HIGH + .3) shore = [x, z]; if (h < FLOOD_HIGH - .75) { stop = [x, z]; break; } }
        if (!stop) return null;
        const pos = [stop[0] + dx * 2.2, stop[1] + dz * 2.2];
        return { pos, yaw: yawOf(-dx, -dz), shore, dir: [dx, dz], camp };
      };
      // pick open-water landings: deep water behind the boat and no houses crowding the approach
      const good = L => { if (!L) return false; for (let k = 0; k <= 10; k++) if (height(L.pos[0] - Math.sin(L.yaw) * k, L.pos[1] - Math.cos(L.yaw) * k) > FLOOD_HIGH - .9) return false; return !this.houses.some(h => Math.hypot(h.x - L.pos[0], h.z - L.pos[1]) < 8); };
      const pickTwo = camp => { const out = []; for (const off of [-.42, .48, -.8, .85, -.1, .2, -1.15, 1.2]) { if (out.length === 2) break; if (out.some(o => Math.abs(o.off - off) < .5)) continue; const L = land(camp, off); if (good(L)) out.push({ off, L }); } return out.map(o => o.L); };
      const per = this.camps.map(pickTwo);
      this.landings = [per[0][0], per[1][0], per[2][0], per[0][1], per[1][1], per[2][1]].filter(Boolean);
      this.landings.forEach(L => { this.keepOut(L.pos[0], L.pos[1], 4); this.keepOut(L.shore[0], L.shore[1], 3); });
    }
    houseRay(hs, from) { // distance from house centre to its wall along direction (unit) from centre toward `from`
      const dx = from[0] - hs.x, dz = from[1] - hs.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
      const c = Math.cos(hs.yaw), s = Math.sin(hs.yaw), lx = ux * c - uz * s, lz = ux * s + uz * c; // into house-local
      return Math.min(hs.w / 2 / Math.max(1e-3, Math.abs(lx)), hs.d / 2 / Math.max(1e-3, Math.abs(lz)));
    }
    pathOk(P, target, own) {
      for (let i = 1; i < 60; i++) {
        const q = bez(P, i / 60);
        if (height(q[0], q[1]) > FLOOD_HIGH - .75) return false;
        if (i > 2 && i < 58) for (let d = 0; d < 8; d++) if (height(q[0] + Math.cos(d * .785) * 2.25, q[1] + Math.sin(d * .785) * 2.25) > FLOOD_HIGH - .4) return false;
        for (const h of this.houses) { if (h === target && i > 48) continue; if (Math.hypot(h.x - q[0], h.z - q[1]) < Math.max(h.w, h.d) * .5 + 1.5) return false; }
        for (const c of this.camps) if (Math.hypot(c.x - q[0], c.z - q[1]) < 12) return false;
        for (let li = 0; li < this.landings.length; li++) if (li !== own && Math.hypot(this.landings[li].pos[0] - q[0], this.landings[li].pos[1] - q[1]) < 5) return false;
        if (this.avoid) for (const a of this.avoid) if (a[3] !== own && (a[0] - q[0]) ** 2 + (a[1] - q[1]) ** 2 < a[2] * a[2]) return false;
        if (Math.abs(q[1] + 116) < 4 && Math.abs(q[0] - riverX(-116)) < 20) return false;
      }
      return true;
    }
    buildMissions(rand) {
      // One cinematic rescue is tied to scrolling (the camera follows it). Every other boat runs
      // continuous, time-driven rescue rounds so the valley is always alive, even when nobody scrolls.
      this.missions = [];
      const make = (bi, want, n, extra) => {
        const L = this.landings[bi]; if (!L) return null;
        const cands = this.houses.filter(h => !h.mission && h.g < 1.35 && FLOOD_HIGH - h.g > 1.6 && !(this.hero && Math.hypot(h.x - this.hero.house.x, h.z - this.hero.house.z) < 11)).map(h => ({ h, d: Math.hypot(h.x - L.pos[0], h.z - L.pos[1]) })).filter(c => c.d > 10 && c.d < 46).sort((a, b) => Math.abs(a.d - want) - Math.abs(b.d - want));
        let made = null;
        for (const { h } of cands) {
          const fx0 = h.x - L.pos[0], fz0 = h.z - L.pos[1], fl = Math.hypot(fx0, fz0), fwd = [fx0 / fl, fz0 / fl];
          const stopD = this.houseRay(h, [L.pos[0], L.pos[1]]) + .5 + 2.15, Hb = [h.x - fwd[0] * stopD, h.z - fwd[1] * stopD];
          const Lf = [Math.sin(L.yaw), Math.cos(L.yaw)];
          for (const k of [7, 5, 9, 4]) {
            const out = [L.pos, [L.pos[0] - Lf[0] * k, L.pos[1] - Lf[1] * k], [Hb[0] - fwd[0] * k, Hb[1] - fwd[1] * k], Hb];
            const back = [Hb, [Hb[0] - fwd[0] * k, Hb[1] - fwd[1] * k], [L.pos[0] - Lf[0] * (k + 1), L.pos[1] - Lf[1] * (k + 1)], L.pos];
            if (this.pathOk(out, h, bi) && this.pathOk(back, h, bi)) { made = { h, fwd, Hb, out, back }; break; }
          }
          if (made) break;
        }
        if (!made) return null;
        const { h, fwd } = made;
        this.keepOut(h.x, h.z, 7.5); h.mission = true; h.h = clamp(FLOOD_HIGH + .95 - h.g, 2.6, 4.4); h.style = 'flat'; h.wallRing = false;
        const cY = Math.cos(h.yaw), sY = Math.sin(h.yaw);
        { const lx = -fwd[0] * cY + fwd[1] * sY, lz = -fwd[0] * sY - fwd[1] * cY; h.mumty = [-Math.sign(lx) || 1, -Math.sign(lz) || 1]; }
        const roofY = h.g + h.h + .18, inR = this.houseRay(h, [made.Hb[0], made.Hb[1]]);
        const mlx = h.mumty[0] * (h.w / 2 - .72), mlz = h.mumty[1] * (h.d / 2 - .65), mumty = [h.x + cY * mlx + sY * mlz, roofY, h.z - sY * mlx + cY * mlz];
        const m = { boat: bi, L, house: h, fwd, Hb: made.Hb, out: made.out, back: made.back, yawH: yawOf(fwd[0], fwd[1]), people: [], roofY, mumty, walkDur: .14, ...extra };
        m.edge = [h.x - fwd[0] * (inR - .45), roofY, h.z - fwd[1] * (inR - .45)];
        const side = [-fwd[1], fwd[0]], camp = L.camp;
        for (let k = 0; k < n; k++) {
          const look = makeLook(rand); if (k === 0 && look.kid) { look.kid = false; look.scale = 1; }
          const slot = [m.edge[0] + fwd[0] * k * .58 + side[0] * (k % 2 ? .3 : -.2), roofY, m.edge[2] + fwd[1] * k * .58 + side[1] * (k % 2 ? .3 : -.2)];
          const gather = [h.x + side[0] * (k - (n - 1) / 2) * .62 - fwd[0] * .35, roofY, h.z + side[1] * (k - (n - 1) / 2) * .62 - fwd[1] * .35];
          const seat = [[-.34, .42], [.34, .42], [-.34, -.32], [.34, -.32]][k];
          // step ashore on dry ground, then walk up via a point inland on the camp hill
          const inw = [-L.dir[0], -L.dir[1]], perp = [-L.dir[1], L.dir[0]], shore = [L.shore[0] + perp[0] * (k - 1) * .55, L.shore[1] + perp[1] * (k - 1) * .55];
          for (let q = 0; q < 60 && height(shore[0], shore[1]) < FLOOD_HIGH + .25; q++) { shore[0] += inw[0] * .1; shore[1] += inw[1] * .1; }
          const mid = [L.shore[0] + inw[0] * 4.5 + perp[0] * (k - 1) * .45, L.shore[1] + inw[1] * 4.5 + perp[1] * (k - 1) * .45];
          const seat2 = camp.seats[extra.hero ? k : (4 + ((this.missions.length * 3 + k) % 8))], F = camp.food;
          const dest = [F.front[0] + F.tan[0] * (k - (n - 1) / 2) * .5, F.front[1] + F.tan[1] * (k - (n - 1) / 2) * .5];
          const walk = [shore, mid, dest], wl = [0, Math.hypot(mid[0] - shore[0], mid[1] - shore[1])]; wl.push(wl[1] + Math.hypot(dest[0] - mid[0], dest[1] - mid[1]));
          // the family's tent: they walk to its door and go inside
          const tent = camp.tents.map(tt => [Math.hypot(tt.x - camp.food.x, tt.z - camp.food.z), tt]).sort((a, b) => a[0] - b[0])[k % 3][1];
          const tdx = camp.x - tent.x, tdz = camp.z - tent.z, tdl = Math.hypot(tdx, tdz) || 1, door = [tent.x + tdx / tdl * 1.25, tent.z + tdz / tdl * 1.25], inside = [tent.x, tent.z];
          m.people.push({ look, slot, gather, seat, shore, dest, walk, wl, door, inside, mat: seat2, food: [F.x, F.z], campC: [camp.x, camp.z], seed: rand() * 10, st: { prev: null, ph: rand() * 6, spd: 0 } });
        }
        this.missions.push(m);
        // keep later routes clear of this docking spot, and of the whole cinematic route
        this.avoid = this.avoid || []; this.avoid.push([m.Hb[0], m.Hb[1], 4.5]);
        if (!m.hero) for (let i = 4; i <= 20; i++) { const q = bez(m.out, i / 24), q2 = bez(m.back, (24 - i) / 24); this.avoid.push([q[0], q[1], 3.4, bi], [q2[0], q2[1], 3.4, bi]); }
        if (m.hero) for (let i = 6; i <= 24; i++) { const q = bez(m.out, i / 24), q2 = bez(m.back, (24 - i) / 24); this.avoid.push([q[0], q[1], 3.6], [q2[0], q2[1], 3.6]); }
        return m;
      };
      let hero = null;
      for (const want of [36, 30, 24, 18]) { for (let bi = 0; bi < this.landings.length && !hero; bi++) hero = make(bi, want, 4, { hero: true, start: .12, dur: .38, walkDur: .19 }); if (hero) break; }
      this.hero = hero;
      this.avoid = this.avoid.filter(a => Math.hypot(a[0] - hero.L.pos[0], a[1] - hero.L.pos[1]) > 3); // the hero crew may reuse its own landing
      this.loops = this.landings.map((L, bi) => {
        const list = [], wants = bi === hero.boat ? [28, 38] : [24, 32, 40];
        for (const w of wants) { const m = make(bi, w, 2 + (rand() < .55 ? 1 : 0), { loop: true, walkDur: .3, j: list.length, heroLoop: bi === hero.boat }); if (m) list.push(m); }
        const C = Math.max(list.length + .45, 2.3); list.forEach(m => m.C = C);
        return { list, C, D: 46 + rand() * 8, phase: bi === hero.boat ? 0 : rand() * C };
      });
      this.missions.forEach(m => { const rr = m.hero ? 9 : 2.6; for (let i = 0; i <= 30; i++) { const q = bez(m.out, i / 30), q2 = bez(m.back, i / 30); this.keepOut(q[0], q[1], rr); this.keepOut(q2[0], q2[1], rr); } if (m.hero) this.keepOut(m.house.x, m.house.z, 12); });
    }
    buildHouses(rand) {
      const g = new Geo(64000), walls = ['#C9AE87', '#E3DED2', '#D9B8A8', '#B7C9CC', '#BFA27A', '#E8D9B5', '#A9B79A'].map(hex), dark = hex('#2A2522'), door = ['#2F6E8A', '#6B8F3E', '#8A3B2E', '#3A5A8C'].map(hex);
      const roofTin = hex('#8C9396'), roofSlab = hex('#9A9285');
      for (const h of this.houses) {
        const wc = walls[Math.floor(h.wall * walls.length)], wl = h.w, dp = h.d, H = h.h;
        this.keepOut(h.x, h.z, Math.max(wl, dp) * .62 + .6);
        g.place(h.x, h.g - .3, h.z, h.yaw, () => {
          g.box(0, (H + .3) / 2, 0, wl, H + .3, dp, wc, null, false);
          // windows and door on each long side
          for (const s of [-1, 1]) { g.box(s * wl / 2, .3 + H * .38, 0, .06, H * .22 > .6 ? .62 : H * .22, .9, dark); if (H > 3.3) g.box(s * wl / 2, .3 + H * .78, dp * .25, .06, .55, .7, dark); }
          g.box(0, .3 + .95, dp / 2, .9, 1.9, .07, door[Math.floor(h.wall * 17) % 4]); g.box(wl * .3, .3 + H * .55, dp / 2, .7, .55, .06, dark);
          if (H > 3.3) g.box(0, .3 + H * .62, -dp / 2, .06 + 2, .08, .06, wc);
          if (h.style === 'tin') {
            const y1 = H + .3, y2 = y1 + .9, o = .25;
            g.withCtr([0, y1 - .2, 0], () => { g.quad([-wl / 2 - o, y1, -dp / 2 - o], [-wl / 2 - o, y2, 0], [wl / 2 + o, y2, 0], [wl / 2 + o, y1, -dp / 2 - o], roofTin); g.quad([-wl / 2 - o, y1, dp / 2 + o], [wl / 2 + o, y1, dp / 2 + o], [wl / 2 + o, y2, 0], [-wl / 2 - o, y2, 0], roofTin); });
            g.withCtr([0, y1 - .2, 0], () => { g.tri([wl / 2, y1, -dp / 2], [wl / 2, y2, 0], [wl / 2, y1, dp / 2], wc); g.tri([-wl / 2, y1, -dp / 2], [-wl / 2, y1, dp / 2], [-wl / 2, y2, 0], wc); });
          } else {
            const y = H + .3; g.box(0, y + .08, 0, wl + .2, .18, dp + .2, roofSlab, mix3(roofSlab, [1, 1, 1], .15));
            for (const s of [-1, 1]) { g.box(s * (wl / 2 + .05), y + .4, 0, .12, .45, dp + .2, wc); g.box(0, y + .4, s * (dp / 2 + .05), wl + .2, .45, .12, wc); }
            if (h.mumty) { const mx = h.mumty[0] * (wl / 2 - .72), mz = h.mumty[1] * (dp / 2 - .65); g.box(mx, y + 1.2, mz, 1.3, 2.1, 1.2, wc); g.box(mx, y + 2.3, mz, 1.4, .1, 1.3, roofSlab); g.cyl(mx, y + 2.35, mz, .38, .38, .55, 9, hex('#1E1E1E')); g.box(mx - h.mumty[0] * .66, y + .95, mz, .05, 1.6, .7, hex('#3A3028')); }
            else if (rand() < .5) g.cyl(-wl / 2 + .55, y + .17, -dp / 2 + .55, .36, .36, .6, 9, hex('#1E1E1E'));
          }
        });
        if (h.wallRing) g.place(h.x, h.g - .3, h.z, h.yaw, () => { const R = Math.max(wl, dp) / 2 + 1.6, c = mix3(wc, [.5, .45, .4], .25); for (const s of [-1, 1]) { g.box(s * R, .75, 0, .22, 1.5, R * 2, c); g.box(0, .75, -R, R * 2, 1.5, .22, c); } g.box(-R * .55, .75, R, R * .9, 1.5, .22, c); g.box(R * .55, .75, R, R * .9, 1.5, .22, c); });
      }
      this.houseMesh = this.r.mesh(g);
    }
    buildLandmarks(rand) {
      const g = new Geo(40000), stone = hex('#D8D2C4'), green = hex('#3E8E5A'), white = hex('#EEEAE0');
      // village mosque with a green dome and minaret
      const v = this.houses.filter(h => !h.mission && Math.abs(h.x - riverX(h.z)) > 13).sort((a, b) => Math.abs(a.z + 30) - Math.abs(b.z + 30))[0];
      if (v) {
        let mx = v.x + 6, mz = v.z; for (let k = 0; k < 40 && (this.houses.some(h => Math.hypot(h.x - mx, h.z - mz) < 6.5) || height(mx, mz) > 2.2 || this.blocked(mx, mz, 3) || CAMPS.some(c => Math.hypot(c[0] - mx, c[1] - mz) < 20)); k++) { mx = v.x + Math.cos(k) * (6 + k * .4); mz = v.z + Math.sin(k) * (6 + k * .4); }
        const my = height(mx, mz) - .3; this.mosque = [mx, mz]; this.keepOut(mx, mz, 6);
        g.place(mx, my, mz, v.yaw, () => {
          g.box(0, 2.1, 0, 6, 4.2, 5, stone); g.box(0, 4.3, 0, 6.2, .25, 5.2, white);
          g.sphere(0, 4.4, 0, 1.9, 2.1, 1.9, 14, 7, green, { phiMax: Math.PI * .5 }); g.cyl(0, 6.4, 0, .08, .02, .9, 6, hex('#D9B44A'));
          g.cyl(3.4, 0, 2.4, .42, .34, 9.5, 10, white); g.cyl(3.4, 9.5, 2.4, .55, .55, .2, 10, white); g.sphere(3.4, 9.7, 2.4, .42, .55, .42, 10, 5, green, { phiMax: Math.PI * .5 });
          for (const s of [-1.6, 0, 1.6]) g.box(s, 1.3, 2.52, .9, 2.2, .06, hex('#2B3A3A'));
        });
      }
      // a road bridge across the channel; one span has collapsed into the flood
      const bz = -116, bx = riverX(bz), span = [], deck = hex('#8F8A80'), rail = hex('#C9C2B4');
      this.bridge = [bx, bz]; this.keepOut(bx, bz, 14);
      g.place(bx, 0, bz, Math.atan(riverDX(bz)), () => {
        for (let i = -3; i <= 3; i++) { const x = i * 4.2; if (i !== 0) g.box(x, 1.6, 0, 1, 8.4, 1.6, hex('#7D786E')); span.push(x); }
        for (let i = -3; i < 3; i++) {
          const x0 = i * 4.2, x1 = x0 + 4.2, cx = (x0 + x1) / 2;
          if (i === -2) { g.place(cx, 4.1, 0, 0, () => { const s = g.n; g.box(0, 0, 0, 4.4, .4, 3.4, deck, mix3(deck, [1, 1, 1], .12)); g.xform(s, M.Rz(.42)); }); continue; }
          g.box(cx, 6, 0, 4.4, .4, 3.4, deck, mix3(deck, [1, 1, 1], .12)); for (const s of [-1, 1]) { g.box(cx, 6.65, s * 1.6, 4.4, .1, .1, rail); g.box(cx, 6.4, s * 1.6, .1, .5, .1, rail); }
        }
        g.box(-15, 6, 0, 4, .4, 3.4, deck); g.box(15, 6, 0, 4, .4, 3.4, deck); g.box(-17.5, 3, 0, 1.4, 6.4, 3.4, hex('#7D786E')); g.box(17.5, 3, 0, 1.4, 6.4, 3.4, hex('#7D786E'));
      });
      // leaning power poles with sagging wires through the flood
      const wires = [], pc = hex('#5A4E44');
      for (let k = 0; k < 9; k++) {
        const z = -10 - k * 10, x = riverX(z) + 20 + Math.sin(k) * 2, y = height(x, z), lean = (rand() - .5) * .3;
        if (this.blocked(x, z, 1)) continue;
        const s = g.n; g.cyl(0, 0, 0, .14, .1, 7, 6, pc).box(0, 6.6, 0, 1.6, .12, .12, pc); g.xform(s, M.chain(M.T(x, y - .3, z), M.Rz(lean)));
        const top = M.pt(M.chain(M.T(x, y - .3, z), M.Rz(lean)), [0, 6.65, 0]);
        if (this.lastPole) for (const off of [-.7, .7]) { const a = [this.lastPole[0] + off, this.lastPole[1], this.lastPole[2]], b = [top[0] + off, top[1], top[2]]; for (let q = 0; q < 16; q++) for (const u of [q / 16, (q + 1) / 16]) wires.push(lerp(a[0], b[0], u), lerp(a[1], b[1], u) - Math.sin(u * Math.PI) * 1.2, lerp(a[2], b[2], u), u); }
        this.lastPole = top; this.keepOut(x, z, 1.5); (this.poles = this.poles || []).push(top);
      }
      this.wires = this.r.lines(wires);
      // relief camps: ring of tents, hall tent, flag pole, water tank, supply crates, lamps
      const tentCols = [hex('#ECE8DD'), hex('#4E86B8'), hex('#ECE8DD'), hex('#E07B39')], canvas = hex('#ECE8DD');
      this.lamps = []; this.flags = [];
      for (const c of this.camps) {
        for (const t of c.tents) {
          const y = height(t.x, t.z) - .05, col = tentCols[t.kind], Lh = 2.6, Wd = 2.1, Hh = 1.55;
          g.place(t.x, y, t.z, t.yaw, () => g.withCtr([0, .5, 0], () => {
            g.quad([-Wd / 2, 0, -Lh / 2], [0, Hh, -Lh / 2], [0, Hh, Lh / 2], [-Wd / 2, 0, Lh / 2], col); g.quad([Wd / 2, 0, -Lh / 2], [Wd / 2, 0, Lh / 2], [0, Hh, Lh / 2], [0, Hh, -Lh / 2], mix3(col, [0, 0, 0], .08));
            g.tri([-Wd / 2, 0, -Lh / 2], [Wd / 2, 0, -Lh / 2], [0, Hh, -Lh / 2], mix3(col, [0, 0, 0], .05)); g.tri([-Wd / 2, 0, Lh / 2], [0, Hh, Lh / 2], [Wd / 2, 0, Lh / 2], mix3(col, [0, 0, 0], .05));
            g.tri([-.42, 0, Lh / 2 + .01], [0, Hh * .72, Lh / 2 + .01], [.42, 0, Lh / 2 + .01], hex('#2C2A27'));
          }));
        }
        const back = c.gap + Math.PI, hx = c.x + Math.sin(back) * 4.3, hz = c.z + Math.cos(back) * 4.3;
        g.place(hx, height(hx, hz) - .05, hz, back + Math.PI, () => {
          g.box(0, .9, 0, 5, 1.8, 3, canvas, null, false);
          g.withCtr([0, 1, 0], () => { g.quad([-2.65, 1.8, -1.65], [-2.65, 2.8, 0], [2.65, 2.8, 0], [2.65, 1.8, -1.65], hex('#E07B39')); g.quad([-2.65, 1.8, 1.65], [2.65, 1.8, 1.65], [2.65, 2.8, 0], [-2.65, 2.8, 0], hex('#E07B39')); g.tri([2.5, 1.8, -1.5], [2.5, 2.8, 0], [2.5, 1.8, 1.5], canvas); g.tri([-2.5, 1.8, -1.5], [-2.5, 1.8, 1.5], [-2.5, 2.8, 0], canvas); });
          g.box(0, .8, 1.51, 1.6, 1.6, .03, hex('#3A3631'));
          for (let i = 0; i < 6; i++) g.box(-3.3 + (i % 2) * .5, .22 + Math.floor(i / 2) * .42, -.6 + (i % 3) * .5, .45, .4, .45, hex('#C9A66B'), hex('#D8BC88'));
          g.cyl(3.4, 0, -.5, .65, .65, 1.4, 12, hex('#2C6FB0'), hex('#3A82C4'));
        });
        // relief kitchen: serving table under a shade canopy, cooking pots, wood stove, water cooler, eating mats
        { const F = c.food, fy = height(F.x, F.z) - .03, alu = hex('#B9BDC0'), daal = hex('#D9A441'), rice = hex('#F1ECDD'), cloth = hex('#E9E4D6'), tarp = hex('#7FB2D9'), pole = hex('#8A8F93');
          c.kitchen = { steam: [], fire: null };
          const W2 = (lx, ly, lz) => [F.x + F.tan[0] * lx + F.rad[0] * lz, fy + ly, F.z + F.tan[1] * lx + F.rad[1] * lz];
          g.place(F.x, fy, F.z, F.a, () => {
            g.box(0, .78, 0, 2.8, .07, .85, cloth, hex('#F2EEE4')); g.box(0, .62, -.43, 2.8, .3, .02, hex('#C0392B'));
            for (const lx of [-1.3, 1.3]) for (const lz of [-.36, .36]) g.box(lx, .38, lz, .06, .76, .06, hex('#5A4E44'));
            g.cyl(-.75, .815, .05, .3, .3, .42, 14, alu, daal); g.cyl(.75, .815, .05, .3, .3, .42, 14, alu, rice); g.cyl(0, .815, .1, .14, .14, .14, 12, hex('#F4F2EC'));
            g.cyl(1.85, 0, 0, .05, .05, .7, 6, pole); g.cyl(1.85, .7, 0, .23, .23, .55, 12, hex('#2C6FB0'), hex('#3A82C4'));
            g.box(0, .25, 1.95, 1.0, .5, .75, hex('#7A4A3A'), hex('#5E3A2E')); g.cyl(0, .5, 1.95, .42, .38, .5, 14, hex('#3A3A3A'), daal);
            for (const lx of [-1.65, 1.65]) for (const lz of [-.8, 1.9]) g.cyl(lx, 0, lz, .04, .04, 2.45, 5, pole);
            g.box(0, 2.47, .55, 3.5, .04, 2.95, tarp); g.box(0, 2.3, -.83, 3.5, .3, .02, hex('#E9E4D6'));
          });
          c.kitchen.steam = [W2(-.75, 1.25, .05), W2(.75, 1.25, .05), W2(0, 1.02, 1.95)]; c.kitchen.fire = W2(0, .28, 1.56);
          for (const mt of c.mats) g.place(mt.x, height(mt.x, mt.z) - .02, mt.z, mt.yaw, () => { g.box(0, .03, 0, 2.1, .04, 1.55, hex('#A8343F')); for (const sx of [-.7, 0, .7]) g.box(sx, .052, 0, .12, .01, 1.5, hex('#E0B33A')); g.box(0, .052, 0, 2.05, .01, .1, hex('#2F6690')); });
        }
        g.cyl(c.x, c.y - .1, c.z, .06, .05, 6, 6, hex('#D9D9D9'));
        this.flags.push([c.x, c.y + 5.6, c.z]);
        for (let k = 0; k < 4; k++) { const a = c.gap + .3 + k * 1.57, x = c.x + Math.sin(a) * 9.4, z = c.z + Math.cos(a) * 9.4, y = height(x, z); g.cyl(x, y - .1, z, .07, .05, 3.6, 6, hex('#4A4A4A')); g.box(x, y + 3.55, z, .5, .08, .2, hex('#4A4A4A')); this.lamps.push([x, y + 3.45, z]); }
        // track down to the landings
        this.landings.filter(L => L.camp === c).forEach(L => { for (let s = 0; s <= 1; s += .1) { const x = lerp(L.shore[0], c.x, s * .72), z = lerp(L.shore[1], c.z, s * .72); this.keepOut(x, z, 2); } });
      }
      this.landmarks = this.r.mesh(g);
      const lamp = new Geo().box(0, 0, 0, .3, .12, .16, hex('#FFE3A0')), flag = new Geo();
      flag.withCtr([.6, 0, 0], () => flag.quad([0, -.4, 0], [1.3, -.4, 0], [1.3, .4, 0], [0, .4, 0], hex('#2D6FB4')));
      flag.withCtr([.6, 0, 0.1], () => flag.quad([0, -.4, 0], [0, .4, 0], [1.3, .4, 0], [1.3, -.4, 0], hex('#2D6FB4')));
      this.lampMesh = this.r.mesh(lamp); this.flagMesh = this.r.mesh(flag);
    }
    buildTrees(rand) {
      const g = new Geo(400000), far = new Geo(60000), trunk = hex('#4A3828'), pineCols = ['#23593A', '#2A6440', '#33703E', '#1F4E33', '#2F683B'].map(hex), leafCols = ['#55962F', '#6CAA38', '#45822C', '#86B848', '#5FA03C', '#78AA3E'].map(hex), popCols = ['#86B442', '#9CC452', '#7AA844'].map(hex);
      this.trees = [];
      const dens = this.small ? .55 : 1;
      const pine = (G, x, y, z, s, col, rich) => {
        G.sw = .06 / s; G.swBase = 1.2 * s;
        const st = G.n;
        if (rich) G.cyl(0, -.3, 0, .2 * s, .14 * s, 1.8 * s, 5, trunk, null, false);
        const layers = rich ? 3 : 2;
        for (let i = 0; i < layers; i++) { const r0 = (1.75 - i * .42) * s, base = (1.1 + i * 1.45) * s, hh = (2.4 - i * .25) * s; G.cyl(0, base, 0, r0, 0, hh, rich ? 7 : 5, mix3(col, [0, 0, 0], .32), null, false, mix3(col, [1, 1, 1], .1)); }
        G.xform(st, M.chain(M.T(x, y, z), M.Ry(rand() * 6.28)));
        G.sw = 0;
      };
      const broad = (G, x, y, z, s, col) => {
        G.sw = .05 / s; G.swBase = 1.4 * s; const st = G.n;
        G.cyl(0, -.3, 0, .22 * s, .15 * s, 2.3 * s, 5, trunk, null, false);
        const n = 3 + (rand() < .5 ? 1 : 0);
        for (let i = 0; i < n; i++) { const a = i / n * 6.28 + rand(), ox = i ? Math.cos(a) * .75 * s : 0, oz = i ? Math.sin(a) * .75 * s : 0, oy = (i ? 2.5 + rand() * .7 : 3.2) * s, rr = (i ? .85 + rand() * .3 : 1.2) * s, cc = mix3(col, leafCols[(i + 2) % leafCols.length], .25);
          G.sphere(ox, oy, oz, rr, rr * .82, rr, 7, 5, cc, { jit: .28, seed: rand() * 50, colFn: n2 => mix3(mix3(cc, [0, 0, 0], .38), mix3(cc, [1, 1, .8], .12), n2[1] * .5 + .5) }); }
        G.xform(st, M.chain(M.T(x, y, z), M.Ry(rand() * 6.28))); G.sw = 0;
      };
      const poplar = (G, x, y, z, s, col) => {
        G.sw = .05 / s; G.swBase = 1 * s; const st = G.n;
        G.cyl(0, -.3, 0, .14 * s, .1 * s, 1.6 * s, 5, trunk, null, false);
        G.sphere(0, 3.6 * s, 0, .75 * s, 2.6 * s, .75 * s, 7, 6, col, { jit: .18, seed: rand() * 50, colFn: n2 => mix3(mix3(col, [0, 0, 0], .35), col, n2[1] * .5 + .5) });
        G.xform(st, M.T(x, y, z)); G.sw = 0;
      };
      // near valley
      for (let z = -150; z < 62; z += 2.3) for (let x = -64; x < 64; x += 2.3) {
        const px = x + (rand() - .5) * 2.1, pz = z + (rand() - .5) * 2.1, y = height(px, pz), d = Math.abs(px - riverX(pz));
        if (d < 6.5 || this.blocked(px, pz)) continue;
        const grove = fbm(px * .07 + 11, pz * .07 - 4);
        let p = 0;
        if (y < 2.6) p = grove > .58 ? .5 : .07; else if (y < 40) p = .42 + grove * .5; else p = .05;
        if (CAMPS.some(c => Math.hypot(px - c[0], pz - c[1]) < 17)) p = .3;
        if (rand() > p * dens) continue;
        const s = .75 + rand() * .6;
        if (y < 3.2) { if (rand() < .22) poplar(g, px, y, pz, s, popCols[rand() < .5 ? 0 : 1]); else broad(g, px, y, pz, s, leafCols[Math.floor(rand() * leafCols.length)]); }
        else if (rand() < .85) pine(g, px, y, pz, s * 1.25, pineCols[Math.floor(rand() * pineCols.length)], true); else broad(g, px, y, pz, s, leafCols[Math.floor(rand() * leafCols.length)]);
        this.trees.push([px, pz]);
      }
      // far mountains: simplified deodar forests below the snowline
      for (let k = 0; k < (this.small ? 1200 : 2600); k++) {
        const x = (rand() - .5) * 520, z = -420 + rand() * 560;
        if (Math.abs(x) < 64 && z > -150 && z < 62) continue;
        const y = height(x, z); if (y < 4 || y > 46 + fbm(x * .05, z * .05) * 10) continue;
        if (fbm(x * .03, z * .03) < .38) continue;
        pine(far, x, y, z, 1.6 + rand() * 1.2, pineCols[Math.floor(rand() * pineCols.length)], false);
        this.trees.push([x, z]);
      }
      // bushes on dry ground
      for (let k = 0; k < (this.small ? 300 : 700); k++) {
        const x = (rand() - .5) * 124, z = -148 + rand() * 208, y = height(x, z);
        if (y < 2.4 || y > 36 || this.blocked(x, z, -.5)) continue;
        const c = leafCols[k % leafCols.length], s = .4 + rand() * .45;
        g.sphere(x, y + s * .35, z, s * 1.2, s * .8, s, 5, 3, c, { jit: .3, seed: k, colFn: n2 => mix3(mix3(c, [0, 0, 0], .35), c, n2[1] * .5 + .5) });
      }
      for (let k = 0; k < (this.small ? 60 : 140); k++) {
        const c = CAMPS[k % 3], a = rand() * 6.28, rr = 11 + rand() * 6, x = c[0] + Math.cos(a) * rr, z = c[1] + Math.sin(a) * rr, y = height(x, z);
        if (y < FLOOD_HIGH + .2 || this.blocked(x, z, -2.5)) continue;
        const sz = .3 + rand() * .55, col = mix3(hex('#77736A'), hex('#9A958A'), rand());
        g.sphere(x, y, z, sz * 1.3, sz * .75, sz, 6, 4, col, { jit: .35, seed: k * 3.1 });
      }
      this.treeMesh = this.r.mesh(g); this.farTreeMesh = this.r.mesh(far);
      const gr = new Geo(120000), base = hex('#3F6C28'), tips = ['#8FB84E', '#A4C45A', '#7CAC44', '#B2CA66'].map(hex), flowers = ['#E8C547', '#F1EFE6', '#A889D6', '#E08A3C', '#E9A0B6'].map(hex);
      const N = this.small ? 2600 : 7000;
      for (let k = 0, made = 0; k < N * 6 && made < N; k++) {
        const near = k % 3 === 0, c = CAMPS[k % 3], a = rand() * 6.28, rr = 9 + rand() * 16;
        const x = near ? c[0] + Math.cos(a) * rr : (rand() - .5) * 124, z = near ? c[1] + Math.sin(a) * rr : -148 + rand() * 208, y = height(x, z);
        if (y < FLOOD_HIGH + .15 || y > 26 || Math.abs(x) > 63 || z < -149 || z > 61) continue;
        const sl = Math.abs(height(x + .6, z) - height(x - .6, z)) + Math.abs(height(x, z + .6) - height(x, z - .6)); if (sl > 1.2) continue;
        if (CAMPS.some(cc => Math.hypot(x - cc[0], z - cc[1]) < 9.2) || this.blocked(x, z, -1.2)) continue;
        made++;
        gr.sw = .55; gr.swBase = y;
        const tip = tips[(k * 7) % tips.length], hgt = .32 + rand() * .32;
        for (let b = 0; b < 3; b++) { const ang = rand() * 6.28, lx = Math.cos(ang), lz = Math.sin(ang), px = -lz * .045, pz = lx * .045, ox = x + lx * .07 * b, oz = z + lz * .07 * b, lean = .12 + rand() * .15;
          gr.triN([ox - px, y - .03, oz - pz], [ox + px, y - .03, oz + pz], [ox + lx * lean, y + hgt, oz + lz * lean], [0, 1, 0], [0, 1, 0], [0, 1, 0], base, base, tip); }
        if (rand() < .22) { const fc = flowers[Math.floor(rand() * flowers.length)], fy = y + hgt * .8, f = .07; gr.triN([x - f, fy, z], [x + f, fy, z], [x, fy + f, z + f * .3], [0, 1, 0], [0, 1, 0], [0, 1, 0], fc); gr.triN([x, fy, z - f], [x, fy, z + f], [x + f * .3, fy + f, z], [0, 1, 0], [0, 1, 0], [0, 1, 0], fc); }
      }
      gr.sw = 0; this.grassMesh = this.r.mesh(gr);
      const grid = new Map(); for (const [x, z] of this.trees) { const k = Math.floor(x / 4) + ',' + Math.floor(z / 4); (grid.get(k) || grid.set(k, []).get(k)).push([x, z]); }
      this.treeGrid = grid;
    }
    treeShade(x, z) {
      let s = 0; const gx = Math.floor(x / 4), gz = Math.floor(z / 4);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = this.treeGrid.get((gx + i) + ',' + (gz + j)); if (a) for (const [tx, tz] of a) { const d = Math.hypot(tx - x, tz - z); if (d < 2.6) s += (1 - d / 2.6) * .45; } }
      return Math.min(.5, s);
    }
    terrainColour(x, z, h, ny, far) {
      const d = Math.abs(x - riverX(z)), slope = 1 - ny, n = fbm(x * .12, z * .12);
      let c;
      if (h < FLOOD_LOW + .25) c = mix3(hex('#4B4130'), hex('#5A4E36'), n);
      else if (h < 2.7) {
        const cx = Math.floor(x / 4.6 + .4 * Math.floor(z / 3.9)), cz = Math.floor(z / 3.9), r = rnd(cx * 1.3, cz * 2.1);
        c = r < .28 ? hex('#74AE40') : r < .52 ? hex('#5E9636') : r < .62 ? hex('#D4BC48') : r < .76 ? hex('#A8B04E') : r < .9 ? hex('#4E8A3A') : hex('#9C9452');
        c = scl(c, .92 + vnoise(x * .25, z * .25) * .16);
        const fx = Math.abs((x / 4.6 + .4 * Math.floor(z / 3.9)) % 1 - .5), fz = Math.abs((z / 3.9) % 1 - .5);
        if (Math.max(fx, fz) > .44) c = mix3(c, hex('#456036'), .45);
        c = mix3(c, hex('#5C5236'), smooth((11 - d) / 5) * .8);
      } else if (h < 44) {
        c = mix3(hex('#3B7330'), hex('#63A03A'), n); c = mix3(c, hex('#88AC44'), smooth((fbm(x * .05 + 9, z * .05) - .5) * 3) * .35); c = scl(c, .9 + vnoise(x * .55, z * .55) * .2);
        if (h < 22 && slope < .35 && (h * .9) % 1 < .14) c = mix3(c, hex('#2E5426'), .5);
        c = mix3(c, hex('#6E6A5E'), smooth((slope - .42) / .2));
      } else c = mix3(hex('#6C9048'), hex('#7C786E'), smooth((h - 44) / 10));
      for (const cp of CAMPS) { const r = Math.hypot(x - cp[0], z - cp[1]); if (r < 18 && h > FLOOD_HIGH - .2) { c = mix3(c, mix3(hex('#4A8232'), hex('#8CB24C'), vnoise(x * .38, z * .38)), .55 * smooth((r - 8) / 3)); c = scl(c, .88 + fbm(x * .9, z * .9) * .24); } if (r < 11) c = mix3(c, hex('#8A7B58'), smooth((11 - r) / 4) * .55); }
      if (!far && this.landings) for (const L of this.landings) { const ax = L.shore[0], az = L.shore[1], bx = L.camp.x, bz = L.camp.z, vx = bx - ax, vz = bz - az, t2 = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)), d2 = Math.hypot(x - ax - vx * t2, z - az - vz * t2); if (d2 < 1.3 && t2 < .8) c = mix3(c, hex('#7B6A48'), smooth((1.3 - d2) / .6) * .75); }
      const snow = 52 + (fbm(x * .05, z * .05) - .5) * 14;
      if (h > snow && slope < .62) c = mix3(c, hex('#EEF2F4'), smooth((h - snow) / 5));
      else if (h > 44) c = mix3(c, hex('#7A766C'), smooth((slope - .3) / .3));
      if (!far) c = scl(c, 1 - this.treeShade(x, z));
      return c;
    }
    terrainMesh(x0, x1, z0, z1, step, far, skip, drop) {
      const nx = Math.round((x1 - x0) / step) + 1, nz = Math.round((z1 - z0) / step) + 1, v = new Float32Array(nx * nz * 10), H = new Float32Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = height(x0 + i * step, z0 + j * step);
      const hAt = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz) ? H[j * nx + i] : height(x0 + i * step, z0 + j * step);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = x0 + i * step, z = z0 + j * step, h = H[j * nx + i], n = norm([hAt(i - 1, j) - hAt(i + 1, j), 2 * step, hAt(i, j - 1) - hAt(i, j + 1)]);
        const c = this.terrainColour(x, z, h, n[1], far), o = (j * nx + i) * 10, dd = drop && drop(x, z) ? .35 : 0;
        v.set([x, h - dd, z, n[0], n[1], n[2], c[0], c[1], c[2], 0], o);
      }
      const idx = [];
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const xa = x0 + i * step, za = z0 + j * step; if (skip && skip(xa, za, xa + step, za + step)) continue;
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d);
      }
      return this.r.indexed(v, new Uint16Array(idx));
    }
    buildTerrain() {
      const N = [-64, 64, -150, 62];
      this.terrain = this.terrainMesh(N[0], N[1], N[2], N[3], this.small ? 1.25 : 1, false);
      this.farTerrain = this.terrainMesh(-300, 300, -440, 180, 7.5, true, (a, b, c, d) => a > N[0] + 2 && c < N[1] - 2 && b > N[2] + 2 && d < N[3] - 2, (x, z) => x > N[0] - 9 && x < N[1] + 9 && z > N[2] - 9 && z < N[3] + 9);
    }
    buildBoats() {
      const g = new Geo(), orange = hex('#F26B1D'), grey = hex('#3B4146'), rim = hex('#2A2E31'), inner = hex('#8D9396'), floor = hex('#6F767A');
      // hull from stations: z, half width, keel y, gunwale y
      const ST = [[-2.15, .74, .05, .66], [-1.4, .8, 0, .66], [-.3, .82, 0, .67], [.8, .76, .05, .7], [1.5, .58, .16, .75], [1.95, .3, .32, .8], [2.2, .03, .52, .84]];
      const sec = s => { const [z, w, k, gy] = s, cy = k + (gy - k) * .32; return { K: [0, k, z], CL: [-w * .86, cy, z], CR: [w * .86, cy, z], GL: [-w, gy, z], GR: [w, gy, z], IL: [-w + .07, gy, z], IR: [w - .07, gy, z], FL: [-w * .78, .26, z], FR: [w * .78, .26, z], z, w, gy }; };
      const S = ST.map(sec);
      g.withCtr([0, .45, 0], () => {
        for (let i = 0; i < S.length - 1; i++) {
          const a = S[i], b = S[i + 1];
          g.quad(a.K, b.K, b.CL, a.CL, grey); g.quad(a.K, a.CR, b.CR, b.K, grey);
          g.quad(a.CL, b.CL, b.GL, a.GL, orange); g.quad(a.CR, a.GR, b.GR, b.CR, orange);
        }
        const t = S[0]; g.quad(t.K, t.CL, t.GL, t.GR, orange); g.tri(t.K, t.GR, t.CR, orange); g.tri(t.K, t.CL, t.GL, orange);
      });
      for (let i = 0; i < S.length - 1; i++) {
        const a = S[i], b = S[i + 1];
        g.triN(a.IL, b.IL, b.FL, [1, 0, 0], [1, 0, 0], [1, 0, 0], inner); g.triN(a.IL, b.FL, a.FL, [1, 0, 0], [1, 0, 0], [1, 0, 0], inner);
        g.triN(a.IR, b.FR, b.IR, [-1, 0, 0], [-1, 0, 0], [-1, 0, 0], inner); g.triN(a.IR, a.FR, b.FR, [-1, 0, 0], [-1, 0, 0], [-1, 0, 0], inner);
        g.triN(a.FL, b.FL, b.FR, [0, 1, 0], [0, 1, 0], [0, 1, 0], floor); g.triN(a.FL, b.FR, a.FR, [0, 1, 0], [0, 1, 0], [0, 1, 0], floor);
        g.triN(a.GL, b.GL, b.IL, [0, 1, 0], [0, 1, 0], [0, 1, 0], rim); g.triN(a.GL, b.IL, a.IL, [0, 1, 0], [0, 1, 0], [0, 1, 0], rim);
        g.triN(a.GR, b.IR, b.GR, [0, 1, 0], [0, 1, 0], [0, 1, 0], rim); g.triN(a.GR, a.IR, b.IR, [0, 1, 0], [0, 1, 0], [0, 1, 0], rim);
      }
      // rubber fender stripe, benches, outboard motor, light mast
      for (let i = 0; i < S.length - 2; i++) { const a = S[i], b = S[i + 1]; for (const s of [-1, 1]) { const za = a.z, zb = b.z, wa = a.w * s, wb = b.w * s; g.withCtr([0, a.gy - .5, (za + zb) / 2], () => g.quad([wa * 1.04, a.gy - .05, za], [wb * 1.04, b.gy - .05, zb], [wb * 1.04, b.gy - .2, zb], [wa * 1.04, a.gy - .2, za], hex('#E8E6DF'))); } }
      const hw = z => { for (let i = 0; i < ST.length - 1; i++) if (z <= ST[i + 1][0]) return lerp(ST[i][1], ST[i + 1][1], (z - ST[i][0]) / (ST[i + 1][0] - ST[i][0])); return .05; };
      for (const z of [-1.65, -.95, -.3, .45, 1.3]) g.box(0, .44, z, hw(z) * 1.72, .07, .32, hex('#B8B2A6'));
      const mot = hex('#24292D');
      g.ecyl(.72, .17, .24, 1.08, .19, .27, 12, mot, false, 0, -2.36).ecyl(1.08, .19, .27, 1.2, .13, .2, 12, mot, true, 0, -2.36).ecyl(.98, .195, .275, 1.02, .195, .275, 12, hex('#E8E6DF'), false, 0, -2.36);
      g.box(0, .32, -2.42, .12, .8, .16, mot).box(0, -.12, -2.42, .17, .17, .34, mot).box(0, -.12, -2.6, .02, .34, .1, hex('#8C9196')).box(0, .9, -2.06, .05, .05, .5, mot);
      g.cyl(.55, .66, -1.95, .03, .03, 1.3, 5, hex('#BFC5C8'));
      this.boatMesh = this.r.mesh(g);
      this.beaconMesh = this.r.mesh(new Geo().box(0, 0, 0, .16, .14, .16, hex('#FF8A2A')));
      const cr = new Geo(); for (let i = 0; i < 5; i++) cr.box(-.3 + (i % 2) * .6, .55 + Math.floor(i / 2) * .4, -.4 + Math.floor(i / 2) * .35, .5, .38, .5, hex('#C9A66B'), hex('#D8BC88'));
      cr.box(0, .52, .65, .6, .32, .45, hex('#2D6FB4')); this.cargoMesh = this.r.mesh(cr);
      this.boats = this.landings.map((L, i) => ({ i, L, pos: [L.pos[0], L.pos[1]], yaw: L.yaw, prev: null, trail: [], spd: 0, crew: i % 2 ? 2 : 3, looks: [makeLook(prng(91 + i), 'crew'), makeLook(prng(57 + i), 'crew'), makeLook(prng(33 + i), 'crew')], st: {} }));
      // supply boats loop the main channel (time driven)
      const loopPts = []; for (let z = 50; z >= -140; z -= 2) loopPts.push([riverX(z) - LOOP_LANE, z]); for (let a = 0; a <= 1; a += .1) loopPts.push([riverX(-140) - LOOP_LANE * Math.cos(a * Math.PI), -140 - 2.6 * Math.sin(a * Math.PI)]);
      for (let z = -140; z <= 50; z += 2) loopPts.push([riverX(z) + LOOP_LANE, z]); for (let a = 0; a <= 1; a += .1) loopPts.push([riverX(50) + LOOP_LANE * Math.cos(a * Math.PI), 50 + 2.6 * Math.sin(a * Math.PI)]);
      const cum = [0]; for (let i = 1; i < loopPts.length; i++) cum.push(cum[i - 1] + Math.hypot(loopPts[i][0] - loopPts[i - 1][0], loopPts[i][1] - loopPts[i - 1][1]));
      this.loop = { pts: loopPts, cum, len: cum[cum.length - 1] };
      // time-driven boats on the channel loop: one supply boat with crates, two ferries carrying families
      const fam = (seed, n) => { const rr = prng(seed); return Array.from({ length: n }, (_, k) => { const l = makeLook(rr); if (k === 0 && l.kid) { l.kid = false; l.scale = 1; } return l; }); };
      this.supply = [[0, 'cargo'], [.34, 'ferry'], [.67, 'ferry']].map(([o, kind], i) => ({ off: o, kind, trail: [], prev: null, spd: 0, looks: [makeLook(prng(301 + i), 'crew'), makeLook(prng(401 + i), 'staff')], pass: kind === 'ferry' ? fam(511 + i * 7, 3 + (i % 2)) : [], st: {} }));
      // the scroll-driven rescue boat: driver, bow lookout, and a rescued family of four on the benches
      this.ferry = { looks: [makeLook(prng(77), 'crew'), makeLook(prng(78), 'crew')], pass: fam(20261211, 4), spd: 0, prevZ: null };
    }
    // position and heading of the scroll-driven rescue boat; heading is smoothed over a look-ahead
    ferryAt(p) {
      const z = boatZ(p), x = riverX(z) + BOAT_LANE, za = z - 6, zb = z + 4;
      const hx = riverX(za) - riverX(zb), hz = za - zb, hl = Math.hypot(hx, hz) || 1;
      return { pos: [x, z], yaw: yawOf(hx, hz), f: [hx / hl, 0, hz / hl] };
    }
    loopAt(s) {
      const L = this.loop; s = ((s % L.len) + L.len) % L.len; let i = 1; while (L.cum[i] < s) i++;
      const a = L.pts[i - 1], b = L.pts[i], u = (s - L.cum[i - 1]) / (L.cum[i] - L.cum[i - 1] || 1);
      return { pos: [lerp(a[0], b[0], u), lerp(a[1], b[1], u)], yaw: yawOf(b[0] - a[0], b[1] - a[1]) };
    }
    buildAmbient(rand) {
      // camp residents, volunteers carrying supplies, children running, people walking the paths
      this.agents = [];
      this.camps.forEach((c, ci) => {
        const back = c.gap + Math.PI, hall = [c.x + Math.sin(back) * 2.3, c.z + Math.cos(back) * 2.3];
        for (let k = 0; k < (this.small ? 6 : 11); k++) {
          const look = makeLook(rand, k < 2 ? 'staff' : 'civ'), type = k < 2 ? 'carry' : look.kid && rand() < .7 ? 'run' : rand() < .45 ? 'stand' : 'loop';
          const a0 = type === 'stand' ? c.gap - .3 + rand() * 1.6 : rand() * 6.28, rad = type === 'run' ? 10 + rand() * .6 : type === 'loop' ? .9 + rand() * .6 : 2 + rand() * 2.5;
          const dest = [c.x + Math.sin(c.gap + (rand() - .5) * 1.6) * (2.5 + rand() * 1.5), c.z + Math.cos(c.gap + (rand() - .5) * 1.6) * (2.5 + rand() * 1.5)];
          this.agents.push({ look, type, c, a0, rad, dir: rand() < .5 ? 1 : -1, speed: type === 'run' ? 2.6 + rand() * .6 : .7 + rand() * .3, hall, dest, seed: rand() * 10, st: { prev: null, ph: rand() * 6, spd: 0 }, yaw0: rand() * 6.28 });
        }
      });
      // ---- people who make the rescue work: shore teams, a gauge reader, a coordinator, a relief queue
      const P2 = (a, w) => { const pts = a.concat([a[0]]), cw = [0]; for (let i = 0; i < w.length; i++) cw.push(cw[i] + w[i]); return { pts, cw, tot: cw[cw.length - 1] }; };
      const staff = k => makeLook(rand, k), static_ = (look, x, z, yaw, mode, extra = {}) => this.agents.push({ look, type: 'static', x, z, yaw0: yaw, role: mode, seed: rand() * 10, st: { prev: null, ph: 0, spd: 0 }, ...extra });
      // river gauge in the shallows below the hero camp; the water is already at the red danger band
      const H = this.hero, Lh = H.L, inw = [-Lh.dir[0], -Lh.dir[1]], perp = [-Lh.dir[1], Lh.dir[0]];
      const gp = [Lh.shore[0] + perp[0] * 3.8, Lh.shore[1] + perp[1] * 3.8];
      for (let q = 0; q < 120 && height(gp[0], gp[1]) > FLOOD_HIGH - 2.05; q++) { gp[0] += Lh.dir[0] * .1; gp[1] += Lh.dir[1] * .1; }
      this.gauge = { x: gp[0], z: gp[1], y: height(gp[0], gp[1]), yaw: yawOf(inw[0], inw[1]) };
      const tp = [gp[0], gp[1]]; for (let q = 0; q < 150 && height(tp[0], tp[1]) < FLOOD_HIGH + .45; q++) { tp[0] += inw[0] * .1; tp[1] += inw[1] * .1; }
      tp[0] += inw[0] * .7; tp[1] += inw[1] * .7;
      const toG = yawOf(gp[0] - tp[0], gp[1] - tp[1]);
      static_(staff('crew'), tp[0], tp[1], toG, 'point');
      static_(staff('staff'), tp[0] - perp[0] * 1.05 + inw[0] * .45, tp[1] - perp[1] * 1.05 + inw[1] * .45, toG - .9, 'talk');
      static_(staff('crew'), tp[0] + perp[0] * 1.0 + inw[0] * .5, tp[1] + perp[1] * 1.0 + inw[1] * .5, toG + .8, 'radio');
      this.keepOut(tp[0], tp[1], 2.5);
      const gg = new Geo(), gW = hex('#F2F1EC'), gY = hex('#F2C230'), gR = hex('#D8432F'), gK = hex('#1E1E1E');
      gg.box(0, 2.9, -.08, .12, 5.8, .12, hex('#6B6E70'));
      for (let i = 0; i < 17; i++) { const y0 = i * .2, col = y0 >= 2.4 ? gR : y0 >= 2.0 ? gY : gW; gg.box(0, y0 + .1, 0, .46, .2, .05, col); gg.box(-.12, y0 + .1, .03, .22, .03, .02, gK); }
      gg.withCtr([.4, 5.4, 0], () => gg.quad([.06, 5.1, 0], [.86, 5.25, 0], [.86, 5.65, 0], [.06, 5.75, 0], gR));
      this.gaugeMesh = this.r.mesh(gg);
      // shore teams at every landing help families step out of the boats
      this.landings.forEach((L, bi) => {
        const iw = [-L.dir[0], -L.dir[1]], pr = [-L.dir[1], L.dir[0]];
        for (const sgn of [-1, 1]) {
          const x0 = L.shore[0] + pr[0] * sgn * 1.7, z0 = L.shore[1] + pr[1] * sgn * 1.7; let x = x0, z = z0;
          for (let q = 0; q < 60 && height(x, z) < FLOOD_HIGH + .3; q++) { x += iw[0] * .1; z += iw[1] * .1; }
          this.keepOut(x, z, 1.6); this.agents.push({ look: staff(sgn < 0 ? 'crew' : 'staff'), type: 'landing', boat: bi, x, z, yaw0: yawOf(L.dir[0], L.dir[1]) - sgn * .35, seed: rand() * 10, st: { prev: null, ph: 0, spd: 0 } });
        }
      });
      this.camps.forEach(c => {
        const back = [Math.sin(c.gap + Math.PI), Math.cos(c.gap + Math.PI)], toC = [-back[0], -back[1]], sd = [-back[1], back[0]];
        const at = (b, tc, sv) => [c.x + back[0] * b + toC[0] * tc + sd[0] * sv, c.z + back[1] * b + toC[1] * tc + sd[1] * sv];
        // coordinator with a loud-hailer at the camp entrance, facing the water
        const g = [c.x + Math.sin(c.gap) * 6.2, c.z + Math.cos(c.gap) * 6.2]; static_(staff('staff'), g[0], g[1], c.gap, 'call');
        // cooks: one serving plates across the table, one stirring the pots, one at the wood stove
        { const F = c.food, out2 = yawOf(-F.rad[0], -F.rad[1]);
          static_(staff('staff'), F.x + F.rad[0] * .75 - F.tan[0] * .45, F.z + F.rad[1] * .75 - F.tan[1] * .45, out2, 'serve');
          static_(staff('staff'), F.x + F.rad[0] * .75 + F.tan[0] * .85, F.z + F.rad[1] * .75 + F.tan[1] * .85, out2, 'stir');
          static_(staff('staff'), F.x + F.rad[0] * 2.85, F.z + F.rad[1] * 2.85, out2, 'stir'); }
        // relief queue at the supply tent: a volunteer hands out packages at the door
        static_(staff('staff'), ...at(2.95, 0, 0), yawOf(toC[0], toC[1]), 'give');
        const path = P2([at(2.5, .8, 3.6), at(2.5, .8, 0), at(2.5, .3, 0), at(2.5, 1.6, -2.6), at(2.5, 2.3, 1.2)], [6, 1.6, 1, 1.2, 1.3]);
        const nq = this.small ? 4 : 6; for (let k = 0; k < nq; k++) this.agents.push({ look: makeLook(rand), type: 'queue', c, path, u0: k / nq, speed: 1 / 85, seed: rand() * 10, st: { prev: null, ph: rand() * 6, spd: 0 } });
        // a family sitting and talking outside their tent
        if (!this.small) { const tt = c.tents[(c.tents.length / 2) | 0], dx = c.x - tt.x, dz = c.z - tt.z, dl = Math.hypot(dx, dz), cx = tt.x + dx / dl * 2.1, cz = tt.z + dz / dl * 2.1;
          for (let k = 0; k < 3; k++) { const a = k * 2.1 + rand(), x = cx + Math.cos(a) * .75, z = cz + Math.sin(a) * .75; static_(makeLook(rand), x, z, yawOf(cx - x, cz - z), 'sitGround', { sitG: true }); } }
      });
      this.agents.forEach(a => { if (a.type === 'stand' && rand() < .5) a.talk = true; });
      // floating debris (logs, bundles) drifting down the channel
      const lg = new Geo(); lg.cyl(0, -1.1, 0, .16, .16, 2.2, 6, hex('#5A4632'), hex('#7A6248'), 'both'); lg.xform(0, M.Rx(Math.PI / 2));
      this.logMesh = this.r.mesh(lg);
      this.debris = Array.from({ length: 9 }, (_, i) => ({ off: rand() * 190, lane: (i % 2 ? 1 : -1) * (1.28 + rand() * .2), spin: rand() * 6, speed: 1.2 + rand() * .8 }));
      // birds over the valley once the storm passes
      const b = new Geo(); b.box(0, 0, 0, .12, .1, .5, hex('#2A2A2A')); this.birdBody = this.r.mesh(b);
      const wg = new Geo(); wg.withCtr([.5, -1, 0], () => wg.tri([0, 0, .15], [.9, 0, -.05], [0, 0, -.2], hex('#2E2E2E'))); this.birdWing = this.r.mesh(wg);
      // dashed supply routes from camps to villages (final chapter)
      const routes = [], beacon = [];
      this.camps.forEach(c => {
        beacon.push(c.x, c.y + 6, c.z, 0, c.x, c.y + 26, c.z, 1);
        const near = this.houses.map(h => [Math.hypot(h.x - c.x, h.z - c.z), h]).sort((a, b2) => a[0] - b2[0]).slice(0, 6);
        near.forEach(([, h]) => { const st = [c.x, c.y + 1.4, c.z], en = [h.x, h.g + h.h + 1.2, h.z]; for (let q = 0; q < 40; q++) for (const u of [q / 40, (q + 1) / 40]) { const x = lerp(st[0], en[0], u), z = lerp(st[2], en[2], u); routes.push(x, Math.max(height(x, z) + 1.2, lerp(st[1], en[1], u)) + Math.sin(u * Math.PI) * 3, z, u); } });
      });
      this.routes = this.r.lines(routes); this.beacons = this.r.lines(beacon);
    }

    /* ---------------- state per frame ---------------- */
    // boat pose while on mission m at mission-time tau (0..1)
    poseOn(m, tau) {
      const L = m.L;
      if (tau <= 0 || tau >= .9) return { pos: L.pos, yaw: L.yaw };
      if (tau < .32) { const u = easeIO(tau / .32), q = bez(m.out, u), tg = bezT(m.out, u), ty = yawOf(tg[0], tg[1]); return { pos: q, yaw: L.yaw + angDiff(L.yaw, ty) * smooth(u / .22) }; }
      if (tau < .64) return { pos: m.Hb, yaw: m.yawH };
      const u = easeIO((tau - .64) / .26), q = bez(m.back, u), tg = bezT(m.back, u), ty = yawOf(tg[0], tg[1]); return { pos: q, yaw: m.yawH + angDiff(m.yawH, ty) * smooth(u / .22) };
    }
    // continuous rounds: s runs 0..C, mission j is active while j <= s < j+1, then the crew rests at the landing
    loopS(lp, T) { return lp.list.length ? (((T / lp.D + lp.phase) % lp.C) + lp.C) % lp.C : 0; }
    loopTau(m, sv) { const w = (((sv - m.j) % m.C) + m.C) % m.C; return w < 1 ? w : w >= m.C - .35 ? w - m.C : w; }
    loopClock(b) { const hero = this.hero && b.i === this.hero.boat; if (hero) return this.heroLoopStart == null ? null : this.t - this.heroLoopStart; return this.t; }
    boatState(b, p) {
      const L = b.L, lp = this.loops[b.i], parked = { pos: L.pos, yaw: L.yaw, m: null, tau: -1 };
      if (p >= .75) return parked; // every rooftop has been reached; boats are pulled up at the landings
      if (this.hero && b.i === this.hero.boat && this.heroLoopStart == null) {
        const m = this.hero, tau = (p - m.start) / m.dur;
        if (tau <= 0) return parked;
        return { ...this.poseOn(m, tau), m, tau };
      }
      const T = this.loopClock(b); if (T == null || !lp.list.length) return parked;
      const sv = this.loopS(lp, T), j = Math.floor(sv);
      if (j >= lp.list.length) return parked;
      const m = lp.list[j], tau = sv - j; return { ...this.poseOn(m, tau), m, tau };
    }
    // mission time for any group of people (scroll-driven for the hero group, time-driven for the rest)
    groupTau(m, p) {
      if (m.hero) return (p - m.start) / m.dur;
      if (p >= .75) return 50; // settled in camp
      const lp = this.loops[m.boat], T = this.loopClock(this.boats[m.boat]);
      if (T == null) return -.2; // waiting on the roof until this crew starts its rounds
      return this.loopTau(m, this.loopS(lp, T));
    }
    boatMatrix(pos, yaw, level, t, seed, spd) {
      const bob = Math.sin(t * 2.1 + seed) * .05, roll = Math.sin(t * 1.7 + seed * 2) * .035, pitch = -clamp(spd / 6, 0, 1) * .09 + Math.sin(t * 1.9 + seed) * .02;
      return M.chain(M.T(pos[0], level - .3 + bob, pos[1]), M.Ry(yaw), M.Rz(roll), M.Rx(pitch));
    }
    // generic movement bookkeeping: stride-locked gait, facing the direction of travel
    track(st, pos, dt, faceYaw, runHint) {
      if (st.prev) { const d = Math.hypot(pos[0] - st.prev[0], pos[2] - st.prev[2]); const v = dt > 0 ? d / dt : 0; st.spd = lerp(st.spd, v, dt > 0 ? 1 - Math.exp(-dt * 10) : 1); st.ph += d / (runHint || st.spd > 2.2 ? .38 : .23);
        if (d > .002) st.yaw = st.yaw === undefined ? yawOf(pos[0] - st.prev[0], pos[2] - st.prev[2]) : st.yaw + angDiff(st.yaw, yawOf(pos[0] - st.prev[0], pos[2] - st.prev[2])) * clamp(dt * 9); }
      st.prev = pos.slice();
      const moving = st.spd > .12;
      if (!moving && faceYaw !== undefined) st.yaw = st.yaw === undefined ? faceYaw : st.yaw + angDiff(st.yaw, faceYaw) * clamp(dt * 4 + (dt === 0 ? 1 : 0));
      return moving ? (st.spd > 2.2 || runHint ? 'run' : 'walk') : null;
    }
    personAt(m, k, tau, boatM, dt, t) {
      const pp = m.people[k], n = m.people.length, look = pp.look, s = look.scale, hip = .9 * s;
      const hopS = .4 + k * (.2 / n), hopE = hopS + .045, unl = .91 + k * .022, unlE = unl + .03, walkE = unlE + m.walkDur + k * .015;
      const faceBoat = m.yawH + Math.PI, out = (pos, face, mode) => { const g = this.track(pp.st, pos, dt, face); return { M: M.chain(M.T(pos[0], pos[1], pos[2]), M.Ry(pp.st.yaw ?? face)), mode: mode || g || 'idle', shadow: pos[1], look, seed: pp.seed }; };
      const seatBase = () => M.chain(boatM, M.T(pp.seat[0], .48 - hip, pp.seat[1]));
      const onGround = (x, z) => [x, height(x, z), z];
      if (tau < hopS) {
        if (tau < -.27) { // a family member comes out of the rooftop stairwell
          const u = smooth((tau + .35 - k * .015) / .07), pos = [lerp(m.mumty[0], pp.gather[0], u), m.roofY, lerp(m.mumty[2], pp.gather[2], u)];
          if (u <= 0) return null;
          return out(pos, faceBoat);
        }
        let pos, mode = null;
        if (tau < .24) { pos = pp.gather; mode = tau < .2 ? (k % 2 ? 'wave1' : 'wave') : null; }
        else if (tau < .33) pos = [lerp(pp.gather[0], pp.slot[0], smooth((tau - .24) / .09)), m.roofY, lerp(pp.gather[2], pp.slot[2], smooth((tau - .24) / .09))];
        else if (tau < hopS - .03 || k === 0) { pos = pp.slot; mode = tau < .37 ? 'wave1' : null; }
        else { const u = smooth((tau - (hopS - .03)) / .03); pos = [lerp(pp.slot[0], m.edge[0], u), m.roofY, lerp(pp.slot[2], m.edge[2], u)]; }
        return out(pos, faceBoat, mode);
      }
      if (tau < hopE) {
        const u = smooth((tau - hopS) / .045), sb = seatBase(), to = [sb[12], sb[13], sb[14]];
        const pos = [lerp(m.edge[0], to[0], u), lerp(m.edge[1], to[1], u) + Math.sin(u * Math.PI) * .75, lerp(m.edge[2], to[2], u)];
        pp.st.prev = null;
        return { M: M.chain(M.T(pos[0], pos[1], pos[2]), M.Ry(faceBoat + angDiff(faceBoat, m.yawH) * smooth((u - .45) / .5))), mode: u > .82 ? 'sit' : 'hop', look, seed: pp.seed };
      }
      if (tau < unl) { pp.st.prev = null; return { M: seatBase(), mode: 'sit', look, seed: pp.seed }; }
      const sy = height(pp.shore[0], pp.shore[1]);
      if (tau < unlE) {
        const u = smooth((tau - unl) / .03), sb = seatBase(), from = [sb[12], sb[13], sb[14]];
        const pos = [lerp(from[0], pp.shore[0], u), lerp(from[1], sy, u) + Math.sin(u * Math.PI) * .55, lerp(from[2], pp.shore[1], u)];
        pp.st.prev = null; pp.st.yaw = m.L.yaw;
        return { M: M.chain(M.T(pos[0], pos[1], pos[2]), M.Ry(m.L.yaw)), mode: u < .8 ? 'hop' : 'idle', look, seed: pp.seed };
      }
      const w = this.walkPos(m, k, tau);
      if (!w) return null;
      if (w.sit) { const kk = w.sitK ?? 1; pp.st.prev = null; pp.st.yaw = w.face; return { M: M.chain(M.T(w.pos[0], w.pos[1] + (.12 - hip + .03) * kk, w.pos[2]), M.Ry(w.face)), mode: kk > .6 ? w.mode : kk > .05 ? 'receive' : 'standPlate', shadow: kk < .6 ? w.pos[1] : undefined, look, seed: pp.seed }; }
      if (w.mode === 'walkPlate') { const o = out(w.pos, w.face, null); o.mode = o.mode === 'idle' ? 'standPlate' : 'walkPlate'; return o; }
      return out(w.pos, w.face, w.mode === 'walk' ? null : w.mode);
    }
    // where a rescued person is on dry land: up from the landing, through the camp kitchen, onto a mat, later into a tent
    walkPos(m, k, tau) {
      const pp = m.people[k], unlE = .91 + k * .022 + .03, walkE = unlE + m.walkDur + k * .015, recE = walkE + .045, plateE = recE + .07;
      const G = (x, z) => [x, height(x, z), z], toFood = yawOf(pp.food[0] - pp.dest[0], pp.food[1] - pp.dest[1]);
      if (tau >= 50) return { pos: G(pp.mat.x, pp.mat.z), face: pp.mat.yaw, mode: 'eat', sit: true };
      if (tau < walkE) {
        const d = smooth((tau - unlE) / (walkE - unlE)) * pp.wl[2], sg = d < pp.wl[1] ? 0 : 1, a = pp.walk[sg], b2 = pp.walk[sg + 1], uu = (d - pp.wl[sg]) / ((pp.wl[sg + 1] - pp.wl[sg]) || 1);
        return { pos: G(lerp(a[0], b2[0], uu), lerp(a[1], b2[1], uu)), face: toFood, mode: 'walk' };
      }
      if (tau < recE) return { pos: G(pp.dest[0], pp.dest[1]), face: toFood, mode: tau < walkE + .02 ? 'idle' : 'receive' };
      if (tau < plateE) { const u = smooth((tau - recE) / (plateE - recE)); return { pos: G(lerp(pp.dest[0], pp.mat.x, u), lerp(pp.dest[1], pp.mat.z, u)), face: pp.mat.yaw, mode: 'walkPlate' }; }
      const tentS = m.loop ? Math.max(plateE + .35, m.C - .9 + k * .03) : Infinity;
      if (tau < tentS) return { pos: G(pp.mat.x, pp.mat.z), face: pp.mat.yaw, mode: 'eat', sit: true, sitK: Math.min(smooth((tau - plateE) / .03), m.loop ? 1 - smooth((tau - tentS + .03) / .03) : 1) };
      const tentE = tentS + .14; if (tau >= tentE) return null;
      const u = (tau - tentS) / (tentE - tentS), a = u < .8 ? [pp.mat.x, pp.mat.z] : pp.door, b2 = u < .8 ? pp.door : pp.inside, uu = u < .8 ? smooth(u / .8) : (u - .8) / .2;
      return { pos: G(lerp(a[0], b2[0], uu), lerp(a[1], b2[1], uu)), face: 0, mode: 'walk' };
    }

    /* ---------------- drawing helpers ---------------- */
    drawPerson(base, look, mode, ph, t, seed, env, shadowY) {
      const r = this.r, P = this.P, s = look.scale, pose = poseOf(mode, ph, t, seed);
      const B = mul(base, M.S(s)), hip = .9;
      if (pose.sit) { /* seated bases are already placed at the seat */ }
      for (const [x, a] of [[-.09, pose.legL], [.09, pose.legR]]) r.drawLit(P.leg, M.chain(B, M.T(x, hip + pose.bob, 0), M.Rx(a)), look.pants);
      const U = M.chain(B, M.T(0, hip + pose.bob, 0), M.Rx(pose.lean));
      const crew = look.kind === 'crew' || look.kind === 'staff';
      if (crew) r.drawLit(look.kind === 'crew' ? P.vestOrange : P.vestBlue, U); else r.drawLit(look.female && !look.kid ? P.dress : P.torso, U, look.shirt);
      const Hm = M.chain(U, M.T(0, .76, 0), M.Ry(pose.head || 0));
      r.drawLit(P.head, Hm, look.skin);
      const faceClose = Math.hypot(base[12] - env.cam[0], base[13] - env.cam[1], base[14] - env.cam[2]) < 22;
      if (faceClose) { r.drawLit(P.face, Hm, [.11, .08, .07]); if (look.beard) r.drawLit(P.beard, Hm, look.beard); }
      if (look.kind === 'crew') r.drawLit(P.helmet, Hm, look.head); else if (look.kind === 'staff') r.drawLit(P.cap, Hm, look.head); else r.drawLit(look.female ? P.scarf : P.hair, Hm, look.head);
      const close = Math.hypot(base[12] - env.cam[0], base[13] - env.cam[1], base[14] - env.cam[2]) < 34;
      for (const [x, a, z] of [[-.235, pose.armL, pose.armLz], [.235, pose.armR, pose.armRz]]) { const Am = M.chain(U, M.T(x, .5, 0), M.Rz(z), M.Rx(a)); r.drawLit(P.arm, Am, look.shirt); if (close) r.drawLit(P.hand, Am, crew && look.kind === 'crew' ? hex('#2B2F36') : look.skin); }
      if (pose.carry) r.drawLit(P.crateHeld, M.chain(U, M.T(0, .22, .42)), W1);
      if (pose.plate) r.drawLit(P.plate, M.chain(U, pose.plate === 'lap' ? M.T(0, .05, .36) : M.T(0, .26, .44)), W1);
      if (shadowY !== undefined && !pose.sit) this.shadows.push([base[12], shadowY + .03, base[14], .42 * s]);
    }
    visibleFrom(env, x, z, maxD) { const dx = x - env.cam[0], dz = z - env.cam[2], d = Math.hypot(dx, dz); if (d > maxD) return false; return d < 12 || (dx * env.fwd[0] + dz * env.fwd[2]) / d > -.2; }
    pushTrail(o, pos, level, t, spd) {
      const last = o.trail[0];
      if (!last || Math.hypot(last[0] - pos[0], last[1] - pos[1]) > .35) o.trail.unshift([pos[0], pos[1], t, clamp(spd / 3)]);
      while (o.trail.length > 34 || (o.trail.length && t - o.trail[o.trail.length - 1][2] > 4.5)) o.trail.pop();
    }
    drawTrails(env, list, level) {
      const r = this.r, gl = r.gl, v = [];
      for (const o of list) {
        const tr = o.trail; if (tr.length < 2) continue;
        for (let i = 0; i < tr.length - 1; i++) {
          const a = tr[i], b = tr[i + 1], dx = a[0] - b[0], dz = a[1] - b[1], l = Math.hypot(dx, dz) || 1, px = -dz / l, pz = dx / l;
          const ageA = env.t - a[2], ageB = env.t - b[2], wa = .45 + ageA * .9, wb = .45 + ageB * .9, aa = clamp(1 - ageA / 4.5) * a[3] * .55, ab = clamp(1 - ageB / 4.5) * b[3] * .55;
          const row = (q, w, al) => [[q[0] + px * (w + .35), 0], [q[0] + px * w, al], [q[0], al * .22], [q[0] - px * w, al], [q[0] - px * (w + .35), 0]].map(([xx, aa2], j) => [xx, q[1] + [pz * (w + .35), pz * w, 0, -pz * w, -pz * (w + .35)][j], aa2]);
          const RA = row(a, wa, aa), RB = row(b, wb, ab);
          for (let j = 0; j < 4; j++) for (const P2 of [RA[j], RB[j], RB[j + 1], RA[j], RB[j + 1], RA[j + 1]]) v.push(P2[0], level + .04, P2[1], P2[2]);
        }
      }
      if (!v.length) return;
      const p = r.trail; r.endLit(); gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uVP'), false, env.vp); gl.uniform3fv(p.u('uColor'), [.93, .95, .92]); gl.uniform3fv(p.u('uCam'), env.cam); gl.uniform3fv(p.u('uFog'), env.fog); gl.uniform2fv(p.u('uFogR'), env.fogR);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      const off = attribs(gl, p, this.trailBuf, [['aPos', 3], ['aA', 1]]); gl.drawArrays(gl.TRIANGLES, 0, v.length / 4); off(); gl.depthMask(true); gl.disable(gl.BLEND);
    }

    /* ---------------- camera ---------------- */
    shots(env, st) {
      const t = env.t, p = st.p, fb = st.ferry, f = fb.f, sd = [f[2], 0, -f[0]], B = [fb.pos[0], FLOOD_HIGH + .6, fb.pos[1]];
      const up = y => [0, y, 0];
      const br = this.bridge, bridge = [br[0], 5, br[1]], bf = norm([riverX(br[1] - 8) - riverX(br[1] + 8), 0, -16]), bs = [bf[2], 0, -bf[0]];
      // every shot stays high and wide and looks out along the valley, so the horizon stays in frame
      return {
        // opening: the whole flooded valley from high above the upper villages
        aerial: () => [[30 + Math.sin(t * .05) * 4, 40, 64 - p * 60], [-8, 2, -26]],
        // a crane that sweeps in ahead of the boat and looks back up the valley at it
        reveal: () => { const k = smooth((p - .06) / .1); return [add(B, add(scl(f, 30 - k * 4), add(scl(sd, -16 + k * 4), up(28 - k * 6)))), add(B, add(scl(f, -14), up(1)))]; },
        // a wide chase behind and above the boat, looking far down the river
        chase: () => { const k = (p - .165) * 30; return [add(B, add(scl(f, -22), add(scl(sd, -7 + Math.sin(k * .35) * 3), up(15.5)))), add(B, add(scl(f, 15), up(-1)))]; },
        // a 270° orbit around the boat while it passes the first camp and the mosque
        orbit: () => { const th = lerp(.3, 4.71, smooth((p - .27) / .16)), d = add(scl(f, -Math.cos(th)), scl(sd, -Math.sin(th))); return [add(B, add(scl(d, 24), up(18 + Math.sin(th * .5) * 3))), add(B, add(scl(d, -10), up(.5)))]; },
        // tracking alongside, looking across the water to the second camp
        side: () => [add(B, add(scl(sd, 24), add(scl(f, -4 + (p - .45) * 50), up(15)))), add(B, add(scl(sd, -12), add(scl(f, 5), up(1))))],
        // high and ahead: the drone climbs and looks down the valley towards the bridge
        drone: () => { const a = (p - .52) * 6; return [add(B, add(scl(f, -16), add(scl(sd, 9 * Math.cos(a)), up(30 + a * 2)))), add(B, add(scl(f, 8), up(-1)))]; },
        // beyond the broken bridge, watching the boat slip under the standing spans
        bridge: () => { const k = smooth((p - .62) / .14); return [add(bridge, add(scl(bf, 26 - k * 6), add(scl(bs, 14 - k * 4), up(13 - k * 1.5)))), add(lerp3(B, bridge, .45), up(-1))]; },
        // rise up and turn back north over the draining valley
        rise: () => { const k = smooth((p - .74) / .12); return [[riverX(-146) + 10 - k * 6, 24 + k * 22, -150 + k * 8], [lerp(br[0], 0, k), 2, lerp(-100, -55, k)]]; },
        dawn: () => [[46, 46, 18 - (p - .84) * 60], [-6, 6, -78]],
        final: () => [[0, 74, 112], [0, 0, -62]]
      };
    }
    // a camera pose: where it looks (t), and from which bearing (yaw), ground distance (d) and height (h)
    poseFromShot([e, t]) { return { t, yaw: Math.atan2(e[0] - t[0], e[2] - t[2]), d: Math.hypot(e[0] - t[0], e[2] - t[2]), h: e[1] - t[1] }; }
    stopPose(i, st) {
      const l = this.tour[i], w = l.win, v = l.view, lp = clamp((st.p - w.s) / TOUR_W);
      const yaw = (typeof v.yaw === 'function' ? v.yaw(st) : v.yaw) + (lp - .5) * v.swing; // scrolling circles the place
      return { t: l.focus(st), yaw, d: v.dist * (1.08 - .14 * smooth(lp)), h: v.h * (1.05 - .1 * smooth(lp)) };
    }
    camera(env, st) {
      const S = this.shots(env, st), p = st.p, N = this.tour ? this.tour.length : 0;
      // hold each stop for most of its window; the gaps between holds are flights to the next place
      const keys = [[0, 'aerial'], [.08, 'aerial']];
      for (let i = 0; i < N; i++) { const w = this.tour[i].win; keys.push([w.s + TOUR_W * .2, i], [w.e - TOUR_W * .1, i]); }
      keys.push([.775, 'rise'], [.85, 'rise'], [.9, 'dawn'], [.95, 'dawn'], [1, 'final']);
      let k = 0; while (k < keys.length - 2 && p > keys[k + 1][0]) k++;
      const pose = key => typeof key === 'number' ? this.stopPose(key, st) : this.poseFromShot(S[key]());
      const ka = keys[k][1], kb = keys[k + 1][1], A = pose(ka);
      let P = A;
      if (ka !== kb) {
        const B = pose(kb), u = ease((p - keys[k][0]) / (keys[k + 1][0] - keys[k][0]));
        // a crane move: the camera lifts and pulls back mid-flight, sweeping round to the new bearing
        const travel = Math.hypot(B.t[0] - A.t[0], B.t[2] - A.t[2]), bump = Math.sin(u * Math.PI);
        P = { t: lerp3(A.t, B.t, u), yaw: A.yaw + wrapA(B.yaw - A.yaw) * u, d: lerp(A.d, B.d, u) + bump * Math.min(24, travel * .3), h: lerp(A.h, B.h, u) + bump * Math.min(22, travel * .28) };
      }
      const tgt = P.t;
      let eye = [tgt[0] + Math.sin(P.yaw) * P.d, tgt[1] + P.h, tgt[2] + Math.cos(P.yaw) * P.d];
      if (env.asp < 1) eye = add(tgt, scl(sub(eye, tgt), 1.25 + (1 - env.asp) * .5));
      // the camera never drops close to the water or skims the ground: it keeps a wide view of the valley
      let g = Math.max(height(eye[0], eye[2]) + 4, st.level + 9);
      for (const h of this.houses) { // never film from inside a house
        const dx = eye[0] - h.x, dz = eye[2] - h.z; if (dx * dx + dz * dz > 49) continue;
        const c = Math.cos(h.yaw), s2 = Math.sin(h.yaw), lx = c * dx - s2 * dz, lz = s2 * dx + c * dz;
        const k = Math.min(smooth((h.w / 2 + 2 - Math.abs(lx)) / 1.2), smooth((h.d / 2 + 2 - Math.abs(lz)) / 1.2));
        if (k > 0) g = Math.max(g, lerp(g, h.g + h.h + (h.style === 'tin' ? 1.2 : .6) + 1.8, k));
      }
      for (const c of this.camps) for (const tt of c.tents) { const d = Math.hypot(eye[0] - tt.x, eye[2] - tt.z); if (d < 2.6) g = Math.max(g, lerp(g, height(tt.x, tt.z) + 2.8, smooth((2.6 - d) / 1))); }
      if (eye[1] < g) eye[1] = g;
      return [eye, tgt];
    }

    // the story follows the scroll position, eased so a wheel notch glides instead of jumping
    tick(dt, calm) {
      const goal = storyProgress();
      if (this.p == null || calm || dt === 0 || Math.abs(goal - this.p) > .25) this.p = goal;
      else this.p += (goal - this.p) * (1 - Math.exp(-dt * 7));
      if (Math.abs(goal - this.p) < 1e-5) this.p = goal; else this.dirty = true;
      this.target = goal;
    }
    frame(dt, calm) { const t0 = performance.now(); this.draw(dt, calm); const ms = performance.now() - t0; this.perf = this.perf ? this.perf * .9 + ms * .1 : ms; }
    draw(dt, calm) {
      if (!this.ready) { const gl = this.r.gl; gl.clearColor(.04, .09, .12, 1); gl.clear(gl.COLOR_BUFFER_BIT); this.dirty = true; return; }
      // adaptive resolution if the device struggles
      if (dt > .028 || this.perf > 19) this.slow += dt; else this.slow = Math.max(0, this.slow - dt * .5);
      if (this.slow > 2.5 && this.maxDpr > .7 && !/[?&]hq/.test(location.search)) { this.maxDpr = Math.max(.7, this.maxDpr - .3); this.slow = 0; this.resize(); }
      const r = this.r, gl = r.gl, W = this.canvas.width, Hh = this.canvas.height;
      this.tick(dt, calm);
      const p = this.p, t = this.t, level = levelAt(p), drain = drainAt(p);
      // look: monsoon daylight → sun breaking through → full sunshine → warm golden light
      const K = [[0, 0], [.14, 1], [.55, 1], [.7, 2], [.95, 3]];
      let ki = 0; while (ki < K.length - 2 && p > K[ki + 1][0]) ki++; const ku = smooth((p - K[ki][0]) / (K[ki + 1][0] - K[ki][0])), A = LOOKS[K[ki][1]], Bk = LOOKS[K[ki + 1][1]];
      const L = {}; for (const key in A) L[key] = Array.isArray(A[key]) ? mix3(A[key], Bk[key], ku) : lerp(A[key], Bk[key], ku);
      const rain = 1 - smooth(p / .3);
      if (!calm && rain > .85 && t > this.nextFlash) { this.flash = 1; this.nextFlash = t + 5 + Math.random() * 7; }
      this.flash = Math.max(0, this.flash - dt * 3);
      const st = { p, level, drain, ferry: this.ferryAt(p) };
      // rooftop rescue rounds are off: landing boats stay parked (and undrawn); shore teams just chat
      const boatStates = this.boats.map(b => ({ b, s: { pos: b.L.pos, yaw: b.L.yaw, m: null, tau: -1 } }));
      const env0 = { t, p, asp: W / Hh }; let [eye0, target] = this.camera(env0, st);
      if (this.debugCam) { const c = this.debugCam(st); eye0 = c[0]; target = c[1]; }
      // camera glide: eye and target follow their shot with a short, critically damped delay,
      // so changes between shots flow like a camera on a crane instead of cutting
      if (!this.camE || calm || dt === 0 || Math.hypot(eye0[0] - this.camE[0], eye0[1] - this.camE[1], eye0[2] - this.camE[2]) > 90) { this.camE = eye0.slice(); this.camT = target.slice(); }
      else { this.camE = lerp3(this.camE, eye0, 1 - Math.exp(-dt * 9)); this.camT = lerp3(this.camT, target, 1 - Math.exp(-dt * 10)); }
      eye0 = this.camE.slice(); target = this.camT.slice();
      const floor = Math.max(height(eye0[0], eye0[2]) + 3.5, level + 8.5); if (eye0[1] < floor) eye0[1] = floor;
      // mouse parallax eases too, so moving the pointer never jolts the view
      const mk = calm ? 1 : 1 - Math.exp(-dt * 2.5); this.smx = lerp(this.smx || 0, this.mx || 0, mk); this.smy = lerp(this.smy || 0, this.my || 0, mk);
      if (!calm && (Math.abs(this.smx - (this.mx || 0)) > .002 || Math.abs(this.smy - (this.my || 0)) > .002)) this.dirty = true;
      const drift = calm ? [0, 0, 0] : [Math.sin(t * .21) * .75, Math.sin(t * .29) * .3, Math.cos(t * .17) * .75];
      const eye = add(eye0, add(drift, [this.smx * 2.2, -this.smy * 1.2, 0]));
      const asp = W / Hh, fov = asp < 1 ? 1.08 : .82, proj = perspective(fov, asp, .25, 900), vp = mul(proj, lookAt(eye, target));
      const fwd = norm(sub(target, eye)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
      const sun = norm(L.sun);
      const env = {
        vp, t, asp, cam: eye, fwd, fog: L.fog, fogR: [L.fogN, L.fogF], water: level, wind: lerp(.9, .25, smooth(p / .6)),
        light: sun, lightCol: scl(L.lightCol, 1 + this.flash * .7), amb: L.amb, gnd: L.gnd, waterTint: L.waterTint, shore: 1, foam: hex('#D8DCCF'), mist: lerp(.3, .04, smooth(p / .4))
      };
      env.p = p;
      gl.viewport(0, 0, W, Hh); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.clearColor(...L.fog, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      r.drawSky(env, { top: L.skyTop, hor: L.skyHor, fwd, right, up, tan: Math.tan(fov / 2), sun, sunCol: L.sunCol, sunAmt: L.sunAmt, cloud: L.cloud, flash: this.flash * rain, cloudLit: L.cloudLit, cloudDark: L.cloudDark });
      r.setLit(env);
      r.drawLit(this.farTerrain); r.drawLit(this.terrain);
      r.drawLit(this.farTreeMesh); r.drawLit(this.treeMesh); r.drawLit(this.grassMesh);
      r.drawLit(this.houseMesh); r.drawLit(this.landmarks);
      const lampOn = clamp(1 - L.sunAmt * 1.4) * .9 + .1;
      for (const l of this.lamps) r.drawLit(this.lampMesh, M.T(l[0], l[1], l[2]), W1, lampOn * 1.6, hex('#FFD27A'));
      if (this.gauge) r.drawLit(this.gaugeMesh, M.chain(M.T(this.gauge.x, this.gauge.y, this.gauge.z), M.Ry(this.gauge.yaw)), W1);
      for (const f of this.flags) r.drawLit(this.flagMesh, M.chain(M.T(f[0], f[1], f[2]), M.Ry(Math.sin(t * .7) * .5 + 1.2), M.Rz(Math.sin(t * 4.1) * .05)), W1);
      this.shadows = [];
      // ---- rescue boats with crews and passengers
      const trailList = [];
      for (const { b, s } of (SHOW_BOATS ? boatStates : [])) {
        const pos = s.pos, prev = b.prev; const spd = prev && dt > 0 ? Math.hypot(pos[0] - prev[0], pos[1] - prev[1]) / dt : 0; b.spd = lerp(b.spd, spd, dt > 0 ? 1 - Math.exp(-dt * 6) : 1); b.prev = pos.slice();
        this.pushTrail(b, pos, level, t, b.spd); trailList.push(b);
        const beached = height(pos[0], pos[1]) > level - .45, by = beached ? height(pos[0], pos[1]) + .3 : level;
        const bm = this.boatMatrix(pos, s.yaw, by, beached ? 0 : t, b.i * 1.7, b.spd); b.bm = bm;
        const near = this.visibleFrom(env, pos[0], pos[1], 140);
        if (!near) continue;
        r.drawLit(this.boatMesh, bm);
        const blink = (Math.sin(t * 9 + b.i) > .4 ? 1 : .15) * (1 - L.sunAmt * .6);
        r.drawLit(this.beaconMesh, mul(bm, M.T(.55, 2.0, -1.95)), W1, blink * 2, hex('#FF7A1A'));
        if (!this.visibleFrom(env, pos[0], pos[1], 95)) continue;
        // crew: driver at the tiller, a bow hand who helps people aboard, optional third
        const tau = s.tau, boarding = s.m && ((tau > .34 && tau < .66) || (tau > .89 && tau < 1.06)), spotting = s.m && ((tau > .14 && tau <= .34) || (tau > .74 && tau <= .89));
        this.drawPerson(mul(bm, M.T(0, .48 - .9 * b.looks[0].scale, -1.62)), b.looks[0], 'steer', 0, t, b.i, env);
        if (boarding) this.drawPerson(mul(bm, M.T(0, .26, 1.18)), b.looks[1], 'reach', 0, t, b.i + 3, env);
        else if (spotting) this.drawPerson(mul(bm, M.T(0, .48 - .9 * b.looks[1].scale, 1.3)), b.looks[1], 'sitPoint', 0, t, b.i + 3, env);
        else this.drawPerson(mul(bm, M.T(0, .48 - .9 * b.looks[1].scale, 1.3)), b.looks[1], 'sit', 0, t, b.i + 3, env);
        if (b.crew === 3) this.drawPerson(mul(bm, M.T(0, .48 - .9 * b.looks[2].scale, -.98)), b.looks[2], boarding ? 'steer' : 'sit', 0, t, b.i + 5, env);
        b.bm = bm;
      }
      // ---- boats on the channel: a supply boat and two ferries carrying families (time driven)
      const SEATS = [[-.34, .45], [.34, .45], [-.34, -.3], [.34, -.3]];
      const seated = (bm, look, sx, sz, mode, seed) => this.drawPerson(mul(bm, M.T(sx, .48 - .9 * look.scale, sz)), look, mode, 0, t, seed, env);
      this.boatSpots = [];
      for (const sb of this.supply) {
        const q = this.loopAt(t * 2.6 + sb.off * this.loop.len), spd = 2.6; this.pushTrail(sb, q.pos, level, t, spd); trailList.push(sb);
        this.boatSpots.push({ kind: sb.kind, pos: q.pos, n: sb.pass.length });
        if (!this.visibleFrom(env, q.pos[0], q.pos[1], 150)) continue;
        const bm = this.boatMatrix(q.pos, q.yaw, level, t, sb.off * 9, spd);
        r.drawLit(this.boatMesh, bm);
        r.drawLit(this.beaconMesh, mul(bm, M.T(.55, 2.0, -1.95)), W1, (Math.sin(t * 8 + sb.off * 20) > .4 ? 1 : .15) * (1 - L.sunAmt * .6) * 2, hex('#FF7A1A'));
        if (!this.visibleFrom(env, q.pos[0], q.pos[1], 110)) continue;
        this.drawPerson(mul(bm, M.T(0, .48 - .9 * sb.looks[0].scale, -1.62)), sb.looks[0], 'steer', 0, t, 1 + sb.off * 7, env);
        if (sb.kind === 'cargo') { r.drawLit(this.cargoMesh, bm); this.drawPerson(mul(bm, M.T(0, .48 - .9 * sb.looks[1].scale, 1.3)), sb.looks[1], 'sit', 0, t, 2, env); }
        else { seated(bm, sb.looks[1], 0, 1.3, 'sit', 2 + sb.off * 5); sb.pass.forEach((lk, k) => seated(bm, lk, SEATS[k][0], SEATS[k][1], 'sit', 4 + k * 1.3 + sb.off * 3)); }
      }
      // ---- the rescue boat: travels down the river as the page scrolls, a rescued family on board
      {
        const fb = st.ferry, fr = this.ferry, under = p > BOAT_P0 - .01 && p < BOAT_P1 + .005;
        const zNow = fb.pos[1], v = fr.prevZ == null || dt <= 0 ? 0 : Math.abs(zNow - fr.prevZ) / dt; fr.prevZ = zNow;
        fr.spd = lerp(fr.spd, under ? Math.max(2.2, Math.min(9, v)) : 0, dt > 0 ? 1 - Math.exp(-dt * 4) : 1);
        // a wake drawn along the river behind the boat, so it always looks under way while travelling
        fr.trail = [];
        if (under) for (let i = 0; i < 26; i++) { const z = zNow + 1.2 + i * .62; fr.trail.push([riverX(z) + BOAT_LANE, z, t - i * .16, clamp(.55 + fr.spd / 12)]); }
        if (fr.trail.length) trailList.push(fr);
        const bm = this.boatMatrix(fb.pos, fb.yaw, level, t, 4.2, fr.spd); this.ferryM = bm;
        r.drawLit(this.boatMesh, bm);
        r.drawLit(this.beaconMesh, mul(bm, M.T(.55, 2.0, -1.95)), W1, (Math.sin(t * 9) > .4 ? 1 : .15) * (1 - L.sunAmt * .6) * 2, hex('#FF7A1A'));
        this.drawPerson(mul(bm, M.T(0, .48 - .9 * fr.looks[0].scale, -1.62)), fr.looks[0], 'steer', 0, t, 11, env);
        seated(bm, fr.looks[1], 0, 1.3, Math.sin(t * .4) > .55 ? 'sitPoint' : 'sit', 13);
        fr.pass.forEach((lk, k) => seated(bm, lk, SEATS[k][0], SEATS[k][1], 'sit', 15 + k * 1.7));
      }
      // ---- camp life
      for (const a of this.agents) {
        if (a.type === 'static' || a.type === 'landing') {
          if (!this.visibleFrom(env, a.x, a.z, 80)) continue;
          const y = height(a.x, a.z); let mode = a.role || 'idle';
          if (a.type === 'landing') { const bs = boatStates[a.boat] && boatStates[a.boat].s, tau = bs && bs.m ? bs.tau : -1; mode = tau > .86 && tau < 1.02 ? 'reach' : tau > 0 && tau < .1 ? 'wave1' : tau > .72 ? 'point' : (Math.sin(t * .23 + a.seed) > 0 ? 'talk' : 'idle'); }
          if (mode === 'call' && Math.sin(t * .35 + a.seed) < -.3) mode = 'point';
          const base = a.sitG ? M.chain(M.T(a.x, y + .12 - .9 * a.look.scale, a.z), M.Ry(a.yaw0)) : M.chain(M.T(a.x, y, a.z), M.Ry(a.yaw0));
          this.drawPerson(base, a.look, mode, 0, t, a.seed, env, y);
          continue;
        }
        if (a.type === 'queue') {
          const c = a.c; if (!this.visibleFrom(env, c.x, c.z, 80)) continue;
          const P3 = a.path, w = (((t * a.speed + a.u0) % 1) + 1) % 1 * P3.tot; let i = 0; while (i < P3.cw.length - 2 && w > P3.cw[i + 1]) i++;
          const f = (w - P3.cw[i]) / (P3.cw[i + 1] - P3.cw[i]), A2 = P3.pts[i], B2 = P3.pts[i + 1], x = lerp(A2[0], B2[0], f), z = lerp(A2[1], B2[1], f), y = height(x, z);
          const g = this.track(a.st, [x, y, z], dt, yawOf(B2[0] - A2[0], B2[1] - A2[1]));
          this.drawPerson(M.chain(M.T(x, y, z), M.Ry(a.st.yaw ?? 0)), a.look, g || (i === 2 ? 'reach' : 'idle'), a.st.ph, t, a.seed, env, y);
          continue;
        }
        const c = a.c; if (!this.visibleFrom(env, c.x, c.z, 90)) continue;
        let x, z, face = a.yaw0, mode = null;
        if (a.type === 'loop' || a.type === 'run') { const ang = a.a0 + a.dir * t * a.speed / a.rad; x = c.x + Math.sin(ang) * a.rad; z = c.z + Math.cos(ang) * a.rad; }
        else if (a.type === 'carry') { const L2 = Math.hypot(a.hall[0] - a.dest[0], a.hall[1] - a.dest[1]), sP = ((t * a.speed / L2 + a.seed) % 2), u = sP < 1 ? sP : 2 - sP, uu = smooth(clamp((u - .08) / .84)); x = lerp(a.hall[0], a.dest[0], uu); z = lerp(a.hall[1], a.dest[1], uu); mode = sP < 1 ? 'carry' : null; }
        else { x = c.x + Math.sin(a.a0) * a.rad; z = c.z + Math.cos(a.a0) * a.rad; face = yawOf(c.x - x, c.z - z) + Math.sin(t * .3 + a.seed) * .6; }
        const y = height(x, z), g = this.track(a.st, [x, y, z], dt, face, a.type === 'run');
        if (mode === 'carry' && !g) mode = null;
        this.drawPerson(M.chain(M.T(x, y, z), M.Ry(a.st.yaw ?? face)), a.look, mode && g ? 'carry' : (g || (a.talk ? 'talk' : 'idle')), a.st.ph, t, a.seed, env, y);
      }
      // ---- floating debris in the channel
      for (const d of this.debris) {
        const zz = 55 - ((d.off + t * d.speed) % 200), xx = riverX(zz) + d.lane, sc = smooth((55 - zz) / 8) * smooth((zz + 145) / 8);
        if (sc <= .01 || !this.visibleFrom(env, xx, zz, 90)) continue;
        r.drawLit(this.logMesh, M.chain(M.T(xx, level - .05 + Math.sin(t * 1.7 + d.spin) * .04, zz), M.Ry(Math.atan(riverDX(zz)) + Math.sin(t * .4 + d.spin) * .12), M.S(sc)), W1);
      }
      // ---- birds once the sky clears
      const birdA = smooth((p - .66) / .12);
      if (birdA > 0) for (let fl = 0; fl < 3; fl++) for (let i = 0; i < 6; i++) {
        const a = t * .06 + fl * 2.1, cx = Math.sin(fl * 3) * 18, cz = -95 - fl * 30, rr = 22 + fl * 6, bx = cx + Math.cos(a) * rr - Math.abs(i - 2.5) * 1.1 * Math.sin(a), bz = cz + Math.sin(a) * rr + Math.abs(i - 2.5) * 1.1 * Math.cos(a), by = 19 + fl * 3 + (i % 2) * .5;
        const bm = M.chain(M.T(bx, by, bz), M.Ry(-a), M.S(1.1 * birdA)), fp = Math.sin(t * 9 + i + fl) * .7;
        r.drawLit(this.birdBody, bm, W1); r.drawLit(this.birdWing, M.chain(bm, M.Rz(fp)), W1); r.drawLit(this.birdWing, M.chain(bm, M.S(-1, 1, 1), M.Rz(fp)), W1);
      }
      // ---- camp kitchens: fire glow and rising steam
      const puffs = [];
      for (const c of this.camps) {
        if (!c.kitchen || !this.visibleFrom(env, c.food.x, c.food.z, 70)) continue;
        const f = c.kitchen.fire, fl = .7 + .3 * Math.sin(t * 13) * Math.sin(t * 7.3 + 1);
        r.drawLit(this.lampMesh, M.chain(M.T(f[0], f[1], f[2]), M.S(1.4, 1.6, 1.4)), [1, .5, .2], 1.6 * fl, hex('#FF7A1A'));
        c.kitchen.steam.forEach((sp, si) => { for (let i = 0; i < 6; i++) { const u = ((t * .35 + i / 6 + si * .13) % 1 + 1) % 1; puffs.push([sp[0] + Math.sin(t * .7 + i * 2 + si) * .12 * u + u * .25, sp[1] + u * 1.4, sp[2] + Math.cos(t * .5 + i) * .1 * u, .06 + u * .17, (1 - u) * (u * 4 < 1 ? u * 4 : 1) * .2]); } });
      }
      if (puffs.length) {
        r.endLit(); gl.useProgram(r.lit); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.uniform1f(r.lit.u('uShore'), 0);
        for (const [x, y, z, sz, al] of puffs) { gl.uniform1f(r.lit.u('uAlpha'), al); r.drawLit(this.P.puff, M.chain(M.T(x, y, z), M.S(sz)), [.95, .95, .95], .45, [1, 1, 1]); }
        gl.uniform1f(r.lit.u('uAlpha'), 1); gl.uniform1f(r.lit.u('uShore'), 1); gl.depthMask(true); gl.disable(gl.BLEND);
      }
      // ---- soft contact shadows
      if (this.shadows.length) {
        r.endLit(); gl.useProgram(r.lit); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -2);
        gl.uniform1f(r.lit.u('uAlpha'), .28 * (1 - this.flash)); gl.uniform1f(r.lit.u('uShore'), 0);
        for (const [x, y, z, s] of this.shadows) r.drawLit(this.P.shadow, M.chain(M.T(x, y, z), M.S(s, 1, s * .8)), [0, 0, 0]);
        gl.uniform1f(r.lit.u('uAlpha'), 1); gl.uniform1f(r.lit.u('uShore'), 1); gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true); gl.disable(gl.BLEND);
      }
      r.endLit();
      // ---- water, wakes, ripples
      r.drawWater(this.water, env, { level, amp: lerp(.05, .2, rain), off: [0, -110], size: 560, deep: L.waterDeep, shallow: L.waterShallow, skyTop: L.skyTop, skyHor: L.skyHor, alpha: .93, foam: hex('#DDE2D6'), chop: lerp(.8, 1.8, rain), spec: .22 + L.sunAmt * .85 });
      if (trailList.length) this.drawTrails(env, trailList, level);
      for (const h of this.houses) {
        if (level < h.g + .25 || !this.visibleFrom(env, h.x, h.z, 60)) continue;
        for (let k = 0; k < 2; k++) { const ph = ((t * .35 + k * .5 + h.wall * 3) % 1), rad = Math.max(h.w, h.d) * .6 + ph * 2.2; r.drawLines(this.ring, env, { model: M.chain(M.T(h.x, level + .05, h.z), M.S(rad, 1, rad)), color: [.86, .9, .84], alpha: (1 - ph) * .35, normal: true }); }
      }
      r.drawLines(this.wires, env, { color: [.12, .12, .12], alpha: .7, normal: true });
      this.updateLabels(env, dt, calm); this.drawLabelRings(env);
      const fin = smooth((p - .8) / .1);
      if (fin > 0) { r.drawLines(this.routes, env, { color: C.gauge, alpha: .8 * fin, progress: fin, dash: 26 }); r.drawLines(this.beacons, env, { color: C.gauge, alpha: .7 * fin, fade: 1 }); }
      // ---- rain
      if (rain > .01) {
        const p2 = r.rain; gl.useProgram(p2); gl.uniformMatrix4fv(p2.u('uVP'), false, vp); gl.uniform1f(p2.u('uT'), calm ? 0 : t); gl.uniform3fv(p2.u('uCenter'), add(eye, scl(fwd, 14)));
        gl.uniform3fv(p2.u('uBox'), [46, 30, 46]); gl.uniform1f(p2.u('uAlpha'), rain * .32); gl.uniform3fv(p2.u('uColor'), hex('#C3D6DB'));
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.depthMask(false);
        const off = attribs(gl, p2, this.rainBuf.buf, [['aSeed', 3], ['aEnd', 1]]); gl.drawArrays(gl.LINES, 0, this.rainBuf.count); off(); gl.depthMask(true); gl.disable(gl.BLEND);
      }
      this.state = { level, rain, dawn: L.sunAmt, drain, p };
      if (p < .75) { let n = 0; const done = (m, k, tau) => tau >= .91 + k * .022 + .03;
        this.hero.people.forEach((_, k) => { if (done(this.hero, k, (p - this.hero.start) / this.hero.dur)) n++; });
        const upTo = (lp, S) => { const tot = lp.list.reduce((a, m) => a + m.people.length, 0), cyc = Math.floor(S / lp.C), rr = S - cyc * lp.C; let c = cyc * tot; lp.list.forEach(m => m.people.forEach((_, k) => { if (done(m, k, rr - m.j)) c++; })); return c; };
        this.loops.forEach((lp, bi) => { if (!lp.list.length) return; const T = this.loopClock(this.boats[bi]); if (T == null) return; n += upTo(lp, T / lp.D + lp.phase) - upTo(lp, lp.phase); });
        this.rescuedCount = 0; }
    }
  }
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const LOOK = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? hex(v) : v]));
  // sunshine palette: bright monsoon daylight -> sun breaking through -> full sunshine -> warm golden light
  const LOOKS = [
    LOOK({ skyTop: '#5E90B8', skyHor: '#D3E0D9', fog: '#BCCEC6', fogN: 70, fogF: 320, sun: [.42, .72, .35], lightCol: '#F6F2E2', sunCol: '#FFF0C8', sunAmt: .32, amb: '#90AC9F', gnd: '#5F7A4E', cloud: .78, cloudLit: '#F4F6F2', cloudDark: '#8495A0', waterTint: '#5C6A4A', waterDeep: '#5A6A4C', waterShallow: '#808C5C' }),
    LOOK({ skyTop: '#3A8FDB', skyHor: '#D8ECF2', fog: '#C6DED7', fogN: 85, fogF: 380, sun: [.5, .74, .3], lightCol: '#FFF4DA', sunCol: '#FFEAA6', sunAmt: .78, amb: '#97B8A9', gnd: '#62844A', cloud: .48, cloudLit: '#FFFFFF', cloudDark: '#AEBFC8', waterTint: '#566C4C', waterDeep: '#4C6E5E', waterShallow: '#7E9670' }),
    LOOK({ skyTop: '#2C87DD', skyHor: '#DFF1F5', fog: '#CDE5DC', fogN: 100, fogF: 440, sun: [.55, .62, -.35], lightCol: '#FFF6DE', sunCol: '#FFECB0', sunAmt: 1, amb: '#9DBFAB', gnd: '#6A8E4C', cloud: .3, cloudLit: '#FFFFFF', cloudDark: '#B6C7CF', waterTint: '#4F7060', waterDeep: '#3E706C', waterShallow: '#6E9E7C' }),
    LOOK({ skyTop: '#3A89D0', skyHor: '#FFE4AC', fog: '#ECDDB6', fogN: 105, fogF: 470, sun: [.62, .4, -.68], lightCol: '#FFE9BC', sunCol: '#FFD07C', sunAmt: 1, amb: '#9EB29A', gnd: '#70844A', cloud: .26, cloudLit: '#FFF2D6', cloudDark: '#BCAEA8', waterTint: '#4E6C5A', waterDeep: '#3E6C6C', waterShallow: '#6E9278' })
  ];

  /* ======================================================================
     Scene 2: relief logistics diorama (unchanged behaviour)
     ====================================================================== */
  const HOMES = [[4.6, -2.4], [6.2, -2.4], [4.6, 0], [6.2, 0], [4.6, 2.4], [6.2, 2.4]];
  const COLS = [-2.3, 0, 2.3];
  function crateTarget(i, step) {
    const col = i % 3, k = Math.floor(i / 3);
    if (step === 0) { const layer = i >= 9 ? 1 : 0, g = i % 9; return [-5.6 + (g % 3) * .62, .26 + layer * .54, -1.6 + Math.floor(g / 3) * 1.3]; }
    const depot = [-.32 + (k % 2) * .64, .26 + Math.floor(k / 2) * .54, COLS[col]];
    if (step === 1 || k < 4) return depot;
    const h = HOMES[col * 2 + (k - 4)]; return [h[0] - .95, .26, h[1]];
  }
  const reserved = i => Math.floor(i / 3) >= 4;

  class DioramaView extends View {
    constructor(canvas, { auto = false } = {}) {
      super(canvas, { preserve: true, maxDpr: 1.5 });
      this.auto = auto; this.step = 0; this.stepTime = 0; this.yaw = -.62; this.yawGoal = -.62; this.pitch = .6; this.idle = 0; this.drag = null;
      this.labels = [...this.box.querySelectorAll('[data-anchor]')];
      this.crates = Array.from({ length: 18 }, (_, i) => { const p = crateTarget(i, 0); return { from: [p[0], p[1] + 6 + i * .25, p[2]], to: p, pos: p.slice() }; });
      this.moveStart = 0;
      if (this.r) this.build();
      this.bind();
    }
    build() {
      const r = this.r, g = new Geo();
      g.box(0, -.35, 0, 15.4, .7, 8.4, C.slab, hex('#3E7A4C'));
      g.box(-5, .01, 0, 3.2, .04, 6.6, C.pad); g.box(0, .01, 0, 2.6, .04, 7.4, C.pad); g.box(5.4, .01, 0, 3.6, .04, 7.4, C.pad);
      COLS.forEach(z => { g.box(0, .02, z, 1.7, .04, 1.1, C.shelf); for (const x of [-.8, .8]) for (const dz of [-.5, .5]) g.box(x, .8, z + dz, .06, 1.6, .06, C.shelf); g.box(0, 1.62, z, 1.7, .04, 1.1, C.shelf); });
      g.box(-7.15, .55, 0, 1.2, .9, 1.3, C.truck).box(-7.15, .72, .62, .9, .3, .02, hex('#9FC7CC'));
      g.box(-7.15, .25, 1.5, 1.2, .2, 2.2, C.shelf); for (const z of [-.2, 1, 2.2]) for (const x of [-7.75, -6.55]) g.box(x, .18, z, .14, .36, .36, C.tyre);
      this.base = r.mesh(g);
      this.house = r.mesh(new Geo().house(0, 0, 0, 1.1, 1.3, .8, C.wall, C.roof).box(-.56, .3, 0, .02, .42, .3, hex('#3A2A22')));
      this.crate = r.mesh(new Geo().box(0, 0, 0, .5, .5, .5, C.crate, hex('#DCC89C')).box(0, 0, 0, .52, .08, .52, hex('#A88E5E')));
      const Lf = (a, b, lift = 1.1, n = 30, arr = []) => { for (let q = 0; q < n; q++) for (const u of [q / n, (q + 1) / n]) arr.push(lerp(a[0], b[0], u), lerp(a[1], b[1], u) + Math.sin(u * Math.PI) * lift, lerp(a[2], b[2], u), u); return arr; };
      const inbound = []; COLS.forEach((z, i) => Lf([-5, .15, -1.3 + i * 1.3], [-.9, .15, z], 1.2, 30, inbound)); this.inbound = r.lines(inbound);
      const out = []; HOMES.forEach(([x, z], i) => Lf([.9, .15, COLS[Math.floor(i / 2)]], [x - .9, .15, z], 1.3, 30, out)); this.outbound = r.lines(out);
      this.water = r.waterGrid(60);
    }
    bind() {
      const c = this.canvas;
      c.style.touchAction = 'pan-y';
      c.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; this.drag = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); c.classList.add('is-dragging'); });
      c.addEventListener('pointermove', e => { if (!this.drag) return; const dx = e.clientX - this.drag[0], dy = e.clientY - this.drag[1]; this.drag = [e.clientX, e.clientY]; this.yaw += dx * .009; this.yawGoal = this.yaw; this.pitch = clamp(this.pitch + dy * .006, .22, 1.2); this.idle = 0; this.dirty = true; });
      const end = () => { this.drag = null; c.classList.remove('is-dragging'); };
      c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
      this.box.querySelectorAll('[data-rotate]').forEach(b => b.addEventListener('click', () => { this.yawGoal += Number(b.dataset.rotate) * .55; this.yaw = this.yawGoal; this.idle = 0; this.dirty = true; }));
      this.box.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => { this.yaw = this.yawGoal = -.62; this.pitch = .6; this.idle = 0; this.dirty = true; }));
    }
    setStep(s) {
      if (s === this.step) return; this.step = s; this.moveStart = this.t;
      this.crates.forEach((cr, i) => { cr.from = cr.pos.slice(); cr.to = crateTarget(i, s); if (s === 0) cr.from = [cr.to[0], cr.to[1] + 5 + i * .22, cr.to[2]]; });
      this.box.dataset.step = s; this.dirty = true;
      if (still()) this.crates.forEach(cr => { cr.pos = cr.to.slice(); cr.from = cr.to.slice(); });
    }
    frame(dt, calm) {
      const r = this.r, gl = r.gl, W = this.canvas.width, H = this.canvas.height, t = this.t;
      if (this.auto && !calm && t - this.stepTime > 4.6) { this.stepTime = t; this.setStep((this.step + 1) % 3); }
      if (!calm && !this.drag) { this.idle += dt; if (this.idle > 2.5) this.yaw += dt * .06; }
      const R = W / H < 1 ? 22 : 17.5, target = [-.2, .4, 0], eye = [Math.sin(this.yaw) * Math.cos(this.pitch) * R, Math.sin(this.pitch) * R + .4, Math.cos(this.yaw) * Math.cos(this.pitch) * R];
      const vp = mul(perspective(.62, W / H, .5, 120), lookAt(eye, target));
      const bg = hex('#173A2B');
      const env = { vp, t, cam: eye, fog: bg, fogR: [22, 46], water: -9, light: norm([-.45, .9, .55]), lightCol: hex('#FFF0CC'), amb: hex('#5A8468'), gnd: hex('#34543C'), waterTint: bg };
      gl.viewport(0, 0, W, H); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.clearColor(...bg, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      r.setLit(env); r.drawLit(this.base);
      const pulse = .5 + .5 * Math.sin(t * 3);
      const padGlow = [[-5, 3.2, 6.6], [0, 2.6, 7.4], [5.4, 3.6, 7.4]][this.step];
      r.drawLit(this.crate, trs([padGlow[0], .04, 0], 0, [padGlow[1] / .52, .02, padGlow[2] / .52]), [.2, .2, .2], .1 + .06 * pulse, C.gauge);
      HOMES.forEach(([x, z], i) => { const lit = this.step === 2 ? (calm ? 1 : smooth((t - this.moveStart - .9 - i * .08) / .5)) : 0; r.drawLit(this.house, trs([x, 0, z], 0), W1, lit * .45, C.gauge); });
      const since = t - this.moveStart;
      this.crates.forEach((cr, i) => {
        const u = calm ? 1 : ease((since - i * .045) / .95), far = Math.hypot(cr.to[0] - cr.from[0], cr.to[2] - cr.from[2]);
        cr.pos = [lerp(cr.from[0], cr.to[0], u), lerp(cr.from[1], cr.to[1], u) + Math.sin(u * Math.PI) * Math.min(1.8, far * .35), lerp(cr.from[2], cr.to[2], u)];
        const res = reserved(i) && this.step > 0, spin = (1 - u) * (i % 2 ? 1 : -1) * .9;
        r.drawLit(this.crate, trs(cr.pos, spin), res ? [1.25, 1.05, .45] : W1, res ? .18 + .1 * pulse : 0, C.gauge);
      });
      r.endLit();
      r.drawWater(this.water, env, { level: -.62, amp: .07, off: [0, 0], size: 60, deep: hex('#14504F'), shallow: hex('#1F6A62'), sky: hex('#7CC4BA'), alpha: .95, foam: hex('#CFE7E4'), chop: .6 });
      r.drawLines(this.inbound, env, { color: C.indus, alpha: this.step === 0 ? .95 : .18, dash: 9 });
      r.drawLines(this.outbound, env, { color: C.gauge, alpha: this.step === 2 ? .95 : .12, dash: 9, progress: this.step === 2 && !calm ? smooth(since / 1.1) : 1 });
      const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight, anchors = { dock: [-5.3, 1.7, -3.2], depot: [0, 2.3, -3.6], homes: [5.4, 1.7, -3.6] };
      this.labels.forEach(l => { const s = project(vp, anchors[l.dataset.anchor], cw, ch); if (s) l.style.transform = `translate(${s[0].toFixed(1)}px,${s[1].toFixed(1)}px) translate(-50%,-100%)`; l.classList.toggle('is-active', ['dock', 'depot', 'homes'][this.step] === l.dataset.anchor); });
    }
  }

  /* ---------- scroll position through the story (drives the camera, labels, captions and banners) ---------- */
  // hero: 0 → .07 · rescue section: .07 → .74 · rest of the page: .74 → 1
  function storyProgress() {
    const sec = document.querySelector('#rescue'), y = scrollY, max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    if (!sec) return clamp(y / max);
    const a = sec.offsetTop, b = Math.max(a + 1, a + sec.offsetHeight - innerHeight);
    if (y < a) return .07 * clamp(y / Math.max(1, a));
    if (y < b) return .07 + .67 * (y - a) / (b - a);
    return .74 + .26 * clamp((y - b) / Math.max(1, max - b));
  }

  // the scroll position that gives a story position (the inverse of storyProgress)
  function scrollForStory(p) {
    const sec = document.querySelector('#rescue'), max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    if (!sec) return p * max;
    const a = sec.offsetTop, b = Math.max(a + 1, a + sec.offsetHeight - innerHeight);
    if (p < .07) return a * p / .07;
    if (p < .74) return a + (b - a) * (p - .07) / .67;
    return b + (max - b) * (p - .74) / .26;
  }

  /* ---------- boot ---------- */
  const dioramas = [];
  function boot() {
    document.querySelectorAll('.relief-scene canvas').forEach(c => { if (c.dataset.ready) return; c.dataset.ready = '1'; dioramas.push(new DioramaView(c, { auto: !c.closest('.interactive-hero') })); });
    const fc = document.querySelector('#floodScene'); let flood = null;
    if (fc) { flood = new FloodView(fc); addEventListener('scroll', () => { flood.dirty = true; }, { passive: true }); }
    new MutationObserver(() => views.forEach(v => v.dirty = true)).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    window.FloodReliefVisuals = {
      selectStep(i) { dioramas.filter(d => d.canvas.closest('.interactive-hero')).forEach(d => d.setStep(i)); },
      flood: () => flood && flood.state,
      perf: () => flood && flood.perf,
      _scene: () => flood,
      _h: (x, z) => height(x, z),
      storyP: storyProgress,
      // where the background film currently is (captions and banners follow the scroll position instead)
      shownP: () => flood && flood.ready && flood.r && typeof flood.p === 'number' ? flood.p : storyProgress(),
      rescued: () => flood && flood.ready ? [flood.rescuedCount || 0, null] : null,
      // scroll the page to a story position (tests and demos); the valley follows the scroll
      jump: p => { scrollTo({ top: scrollForStory(p), behavior: 'instant' }); if (flood) { flood.p = null; flood.camE = null; flood.dirty = true; } },
      // the eleven tour stops, so the page can time its fact cards and captions with the camera
      tour: () => flood && flood.tour ? flood.tour.map(l => ({ tag: l.tag, ...l.win })) : Array.from({ length: TOUR_N }, (_, i) => tourWin(i)),
      drain: p => drainAt(p ?? storyProgress()),
      debug: () => flood && flood.state && { ...flood.state, missions: flood.missions && flood.missions.length, houses: flood.houses && flood.houses.length, ready: flood.ready, dpr: flood.maxDpr }
    };
    requestAnimationFrame(loop);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

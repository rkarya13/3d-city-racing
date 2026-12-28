import * as THREE from 'three';
import { KEY_DIR, TAU, U, UP, V, clamp, glsl, groundHeight, outlineMat, rng, v3 } from './shared';
import { Tube } from './soft';

const rnd = Math.random;
const spread = (k: number) => V((rnd() - 0.5) * 2 * k, (rnd() - 0.5) * 2 * k, (rnd() - 0.5) * 2 * k);

/** Instanced billboards with per-frame streamed attributes. */
function cards(max: number, attrs: Record<string, number>) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const data: Record<string, Float32Array> = {};
  for (const k in attrs) {
    data[k] = new Float32Array(max * attrs[k]);
    g.setAttribute(k, new THREE.InstancedBufferAttribute(data[k], attrs[k]).setUsage(THREE.DynamicDrawUsage));
  }
  g.instanceCount = 0;
  const flush = (n: number) => {
    g.instanceCount = n;
    for (const k in attrs) {
      const a = g.getAttribute(k) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * attrs[k]);
      a.needsUpdate = true;
    }
  };
  return { g, data, flush };
}

/* ------------------------------------------------------------------ */
/* Cel-shaded puffs: fire, dust, azure flame, soot                      */
/* ------------------------------------------------------------------ */

export const FIRE = 0;
export const DUST = 1;
export const AZURE = 2;
export const SOOT = 3;
/** element flames: 4 venom, 5 violet, 6 lightning, 7 wind, 8 foxfire, 9 spirit water */

interface Puff { p: THREE.Vector3; v: THREE.Vector3; t: number; life: number; a: number; b: number; rot: number; spin: number; seed: number; kind: number; drag: number; lift: number }
export interface PuffOpts { life: number; from: number; to: number; kind: number; drag?: number; lift?: number }

export class Puffs {
  private list: Puff[] = [];
  private c;
  readonly mesh: THREE.Mesh;
  constructor(private max = 620) {
    this.c = cards(max, { aP: 3, aD: 4, aK: 1 });
    this.mesh = new THREE.Mesh(
      this.c.g,
      new THREE.ShaderMaterial({
        alphaToCoverage: true,
        uniforms: { uNoise: U.uNoise },
        vertexShader: /* glsl */ `
          attribute vec3 aP; attribute vec4 aD; attribute float aK;
          varying vec2 vUv; varying vec3 vD; varying float vK; varying vec3 vL;
          void main() {
            vec4 mv = viewMatrix * vec4(aP, 1.);
            float c = cos(aD.z), s = sin(aD.z);
            // puffs shrink away from the lens: standing in fire should not mean seeing only fire
            mv.xy += mat2(c, -s, s, c) * position.xy * aD.y * smoothstep(1., 5.5, -mv.z);
            gl_Position = projectionMatrix * mv;
            vUv = position.xy + .5; vD = vec3(aD.x, aD.w, aD.y); vK = aK;
            vec3 l = mat3(viewMatrix) * ${v3(KEY_DIR)};
            vL = vec3(mat2(c, s, -s, c) * l.xy, l.z);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uNoise;
          varying vec2 vUv; varying vec3 vD; varying float vK; varying vec3 vL;
          void main() {
            vec2 p = vUv * 2. - 1.;
            float r = length(p), life = vD.x, seed = vD.y;
            float n = texture2D(uNoise, vUv * .46 + vec2(seed * 7.3, seed * 3.1 - life * .3)).r;
            float w = texture2D(uNoise, vUv * .34 + vec2(seed * 2.7, seed * 5.9 + life * .1)).b;
            float d = 1. - r * 1.02 + (n - .5) * .75 + (w - .6) * .45;
            float k = d - mix(.16, 1.05, life * life);
            float aa = clamp(k / max(fwidth(d), .001) + .5, 0., 1.);
            if (aa < .04) discard;
            vec3 c;
            if (vK < .5 || (vK > 1.5 && vK < 2.5) || vK > 3.5) {
              float heat = k * 1.5 + (1. - life) * .5;
              bool blue = vK > 1.;
              vec3 a0 = blue ? ${glsl('#1236a0', 1.1)} : ${glsl('#a5161c', 1.1)};
              vec3 a1 = blue ? ${glsl('#1f86e6', 1.4)} : ${glsl('#ff4a18', 1.45)};
              vec3 a2 = blue ? ${glsl('#56d6ff', 1.5)} : ${glsl('#ffa52e', 1.7)};
              vec3 a3 = blue ? ${glsl('#d2f8ff', 1.8)} : ${glsl('#fff0a4', 2.2)};
              if (vK > 3.5 && vK < 4.5) { a0 = ${glsl('#1f4a1c', 1.1)}; a1 = ${glsl('#4fae2a', 1.35)}; a2 = ${glsl('#b4ee3c', 1.55)}; a3 = ${glsl('#f4ffc0', 1.9)}; }
              if (vK > 4.5 && vK < 5.5) { a0 = ${glsl('#3d1257', 1.1)}; a1 = ${glsl('#8f2fb0', 1.35)}; a2 = ${glsl('#ff6ab0', 1.55)}; a3 = ${glsl('#ffe0f0', 1.9)}; }
              if (vK > 5.5 && vK < 6.5) { a0 = ${glsl('#8a4a10', 1.1)}; a1 = ${glsl('#ffb01e', 1.35)}; a2 = ${glsl('#ffe85a', 1.55)}; a3 = ${glsl('#fffde0', 1.9)}; }
              if (vK > 6.5 && vK < 7.5) { a0 = ${glsl('#3f8f86', 1.1)}; a1 = ${glsl('#7fd6bd', 1.35)}; a2 = ${glsl('#c9f7e2', 1.55)}; a3 = ${glsl('#ffffff', 1.9)}; }
              if (vK > 7.5 && vK < 8.5) { a0 = ${glsl('#7a1552', 1.1)}; a1 = ${glsl('#f0338a', 1.35)}; a2 = ${glsl('#ff9cc8', 1.55)}; a3 = ${glsl('#fff0f6', 1.9)}; }
              if (vK > 8.5) { a0 = ${glsl('#14506e', 1.1)}; a1 = ${glsl('#26a3b8', 1.35)}; a2 = ${glsl('#7df0e6', 1.55)}; a3 = ${glsl('#eafffb', 1.9)}; }
              c = mix(a0, a1, step(.22, heat)); c = mix(c, a2, step(.56, heat)); c = mix(c, a3, step(1.02, heat));
            } else {
              vec3 nn = normalize(vec3(p * .9 + (vec2(n, w) - .5) * .9, sqrt(max(.05, 1. - r * r))));
              float l = dot(nn, vL);
              vec3 sh = vK > 2.5 ? ${glsl('#2a1433')} : ${glsl('#7a4f6a')};
              vec3 mi = vK > 2.5 ? ${glsl('#54264a')} : ${glsl('#c48a72')};
              vec3 li = vK > 2.5 ? ${glsl('#e8683a')} : ${glsl('#ffdca4')};
              c = mix(sh, mi, step(-.05, l)); c = mix(c, li, step(.5, l));
            }
            gl_FragColor = vec4(c, aa);
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, o: PuffOpts) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({
      p: p.clone(), v: v.clone(), t: 0, life: o.life * (0.8 + rnd() * 0.4), a: o.from, b: o.to * (0.75 + rnd() * 0.5),
      rot: rnd() * TAU, spin: (rnd() - 0.5) * 3, seed: rnd(), kind: o.kind, drag: o.drag ?? 1.5, lift: o.lift ?? 0,
    });
  }

  burst(p: THREE.Vector3, n: number, speed: number, o: PuffOpts, flat = false) {
    for (let i = 0; i < n; i++) {
      const v = spread(1).normalize().multiplyScalar(speed * (0.35 + rnd() * 0.8));
      if (flat) v.y = Math.abs(v.y) * 0.25;
      this.emit(p.clone().addScaledVector(v, 0.03), v, o);
    }
  }

  step(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const q = this.list[i];
      q.t += dt;
      if (q.t >= q.life) {
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
        continue;
      }
      q.v.multiplyScalar(Math.exp(-q.drag * dt));
      q.v.y += q.lift * dt;
      q.p.addScaledVector(q.v, dt);
      q.rot += q.spin * dt;
      const floor = groundHeight(q.p.x, q.p.z) + 0.15;
      if (q.p.y < floor) {
        q.p.y = floor;
        q.v.y = Math.abs(q.v.y) * 0.12;
      }
    }
  }

  present() {
    const { aP, aD, aK } = this.c.data;
    this.list.forEach((q, i) => {
      const u = q.t / q.life;
      aP.set([q.p.x, q.p.y, q.p.z], i * 3);
      aD.set([u, q.a + (q.b - q.a) * (1 - (1 - u) ** 2.4), q.rot, q.seed], i * 4);
      aK[i] = q.kind;
    });
    this.c.flush(this.list.length);
  }
}

/* ------------------------------------------------------------------ */
/* Sparks and embers                                                    */
/* ------------------------------------------------------------------ */

interface Spark { p: THREE.Vector3; v: THREE.Vector3; t: number; life: number; s: number; kind: number; g: number }

export class Sparks {
  private list: Spark[] = [];
  private c;
  readonly mesh: THREE.Mesh;
  constructor(private max = 560) {
    this.c = cards(max, { aP: 3, aV: 3, aD: 3 });
    this.mesh = new THREE.Mesh(
      this.c.g,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec3 aP, aV, aD; varying vec2 vUv; varying vec2 vD;
          void main() {
            vec3 a = (viewMatrix * vec4(aP, 1.)).xyz, v = mat3(viewMatrix) * aV;
            float l = length(v); vec3 d = v / max(l, 1e-3);
            vec3 s = normalize(cross(d, normalize(-a)) + vec3(1e-4));
            a += d * position.y * (aD.y * 1.6 + l * .05) + s * position.x * aD.y * .62 * (1. - aD.x * .7);
            vUv = position.xy + .5; vD = vec2(aD.x, aD.z);
            gl_Position = projectionMatrix * vec4(a, 1.);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv; varying vec2 vD;
          void main() {
            vec2 q = 1. - abs(vUv - .5) * 2.;
            float k = q.x * q.y;
            vec3 c = vD.y < .5 ? ${glsl('#ff7a22', 3)} : vD.y < 1.5 ? ${glsl('#3cb8ff', 2.4)} : ${glsl('#ffe7a8', 3)};
            gl_FragColor = vec4(mix(c, vec3(2.4), smoothstep(.7, .98, k)), smoothstep(.04, .3, k) * (1. - vD.x * vD.x));
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
  }
  emit(p: THREE.Vector3, v: THREE.Vector3, life: number, s: number, kind: number, g = 9) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ p: p.clone(), v: v.clone(), t: 0, life: life * (0.6 + rnd() * 0.8), s: s * (0.6 + rnd() * 0.8), kind, g });
  }
  burst(p: THREE.Vector3, n: number, speed: number, kind: number, dir?: THREE.Vector3) {
    for (let i = 0; i < n; i++) {
      const v = spread(1).normalize();
      if (dir) v.addScaledVector(dir, 0.9);
      this.emit(p, v.multiplyScalar(speed * (0.3 + rnd() * 1.1)), 0.5, 0.075, kind);
    }
  }
  step(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const q = this.list[i];
      q.t += dt;
      if (q.t >= q.life) {
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
        continue;
      }
      q.v.multiplyScalar(Math.exp(-1.6 * dt));
      q.v.y -= q.g * dt;
      q.p.addScaledVector(q.v, dt);
    }
  }
  present() {
    const { aP, aV, aD } = this.c.data;
    this.list.forEach((q, i) => {
      aP.set([q.p.x, q.p.y, q.p.z], i * 3);
      aV.set([q.v.x, q.v.y, q.v.z], i * 3);
      aD.set([q.t / q.life, q.s, q.kind], i * 3);
    });
    this.c.flush(this.list.length);
  }
}

/* ------------------------------------------------------------------ */
/* Impact shapes: hit stars and shock rings                             */
/* ------------------------------------------------------------------ */

interface Mark { p: THREE.Vector3; n: THREE.Vector3; t: number; life: number; s: number; kind: number; c: THREE.Color; seed: number }

export class Marks {
  private list: Mark[] = [];
  private c;
  readonly mesh: THREE.Mesh;
  constructor(max = 40) {
    this.c = cards(max, { aP: 3, aN: 3, aD: 4, aC: 3 });
    this.mesh = new THREE.Mesh(
      this.c.g,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uNoise: U.uNoise },
        vertexShader: /* glsl */ `
          attribute vec3 aP, aN, aC; attribute vec4 aD; varying vec2 vUv; varying vec4 vD; varying vec3 vC;
          void main() {
            vUv = position.xy * 2.; vD = aD; vC = aC;
            vec4 mv;
            if (dot(aN, aN) < .1) { mv = viewMatrix * vec4(aP, 1.); mv.xy += position.xy * aD.y * 2.; mv.z += .6; }
            else {
              vec3 x = normalize(cross(abs(aN.y) > .9 ? vec3(0., 0., 1.) : vec3(0., 1., 0.), aN)), y = cross(aN, x);
              mv = viewMatrix * vec4(aP + (x * position.x + y * position.y) * aD.y * 2., 1.);
            }
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uNoise; varying vec2 vUv; varying vec4 vD; varying vec3 vC;
          void main() {
            float r = length(vUv), a = atan(vUv.y, vUv.x), t = vD.x;
            if (vD.z < .5) {
              float b = a + vD.w * 6.;
              float s = pow(abs(cos(b * 2.)), 60.) * .98 + pow(abs(cos(b * 3. + .7)), 90.) * .6 + .1;
              float k = s * (1. - t * t) - r;
              if (k < 0.) discard;
              gl_FragColor = vec4(mix(vC * 1.5, vec3(1.9), step(.055, k)), 1.);
            } else {
              float n = texture2D(uNoise, vec2(a / 6.2831 * 3., t * .4 + vD.w)).r;
              float rad = 1. - pow(1. - t, 3.);
              float k = .015 + .15 * (1. - t) * smoothstep(0., .25, rad) * (.35 + n) - abs(r - rad * .84);
              if (k < 0. || r > 1.) discard;
              gl_FragColor = vec4(mix(vC * 1.2, vec3(1.6), step(.09, k)), 1. - t * t);
            }
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  private add(kind: number, p: THREE.Vector3, s: number, color: string, life: number, n = V()) {
    if (this.list.length >= 40) this.list.shift();
    this.list.push({ p: p.clone(), n: n.clone(), t: 0, life, s, kind, c: new THREE.Color(color), seed: rnd() });
  }
  star(p: THREE.Vector3, s: number, color: string, life = 0.16) { this.add(0, p, s, color, life); }
  ring(p: THREE.Vector3, s: number, color: string, life = 0.5, n?: THREE.Vector3) { this.add(1, p, s, color, life, n); }
  step(dt: number) {
    for (const m of this.list) m.t += dt;
    this.list = this.list.filter((m) => m.t < m.life);
  }
  present() {
    const { aP, aN, aD, aC } = this.c.data;
    this.list.forEach((m, i) => {
      aP.set([m.p.x, m.p.y, m.p.z], i * 3);
      aN.set([m.n.x, m.n.y, m.n.z], i * 3);
      aD.set([m.t / m.life, m.s, m.kind, m.seed], i * 4);
      aC.set([m.c.r, m.c.g, m.c.b], i * 3);
    });
    this.c.flush(this.list.length);
  }
}

/* ------------------------------------------------------------------ */
/* Crescent slashes                                                     */
/* ------------------------------------------------------------------ */

const crescentGeo = (() => {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const S = 44;
  for (let i = 0; i <= S; i++) {
    const a = (i / S - 0.5) * 3.7;
    for (let j = 0; j < 2; j++) {
      const r = j ? 1 : 0.56;
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      uv.push(i / S, j);
    }
    if (i < S) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
})();

export interface Crescent { mesh: THREE.Mesh; t: number; life: number; v: THREE.Vector3; flying: boolean; on: boolean; power: number }

export class Crescents {
  readonly group = new THREE.Group();
  readonly pool: Crescent[] = [];
  constructor() {
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(
        crescentGeo,
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide,
          uniforms: { uNoise: U.uNoise, uTime: U.uTime, uT: { value: 0 }, uSeed: { value: i * 0.271 }, uFly: { value: 0 } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
          fragmentShader: /* glsl */ `
            uniform sampler2D uNoise; uniform float uT, uSeed, uFly, uTime; varying vec2 vUv;
            void main() {
              float u = vUv.x, v = vUv.y;
              float sweep = mix(smoothstep(0., .3, uT) * 1.3, 2., uFly);
              if (u > sweep) discard;
              float taper = pow(max(sin(3.14159 * u), 0.), .8);
              float inner = 1. - taper * mix(.97, .8, smoothstep(.25, 1., uT));
              float b = (v - inner) / max(1. - inner, 1e-3);
              if (b < 0.) discard;
              float n = texture2D(uNoise, vec2(u * .9 + uSeed - uTime * .25 * uFly, v * .3 + uSeed * 3.)).r;
              float f = texture2D(uNoise, vec2(u * 2.4 - uT * .7 + uSeed, v * 1.1)).a;
              float erode = smoothstep(.28, 1., uT) * 1.35;
              float k = b * 1.15 + (n - .5) * 1.15 + (f - .5) * .4 - erode + .12;
              if (k < .1) discard;
              vec3 c = mix(${glsl('#1339b4', 1.15)}, ${glsl('#2ea4ff', 1.35)}, step(.34, k));
              c = mix(c, ${glsl('#79e2ff', 1.6)}, step(.74, k));
              // white-hot only along the cutting edge
              c = mix(c, vec3(1.9, 2.2, 2.4), step(.8, b + (f - .5) * .5 - erode * .25));
              gl_FragColor = vec4(c, smoothstep(.1, .14, k));
            }`,
        }),
      );
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.pool.push({ mesh, t: 0, life: 1, v: V(), flying: false, on: false, power: 1 });
    }
  }

  /** `dir` is where the blade's arc bulges; `roll` tilts the cut. */
  spawn(p: THREE.Vector3, dir: THREE.Vector3, roll: number, size: number, life: number, speed = 0, power = 1, pitch = 0, yaw = 0) {
    const c = this.pool.find((q) => !q.on) ?? this.pool.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    c.on = true;
    c.t = 0;
    c.life = life;
    c.flying = speed > 0;
    c.power = power;
    c.v.copy(dir).normalize().multiplyScalar(speed);
    const x = V().crossVectors(UP, dir).normalize();
    const m = new THREE.Matrix4().makeBasis(x, V().crossVectors(dir, x).normalize(), dir.clone().normalize());
    c.mesh.quaternion.setFromRotationMatrix(m).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw)).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), pitch)).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), roll));
    c.mesh.position.copy(p);
    c.mesh.scale.setScalar(size);
    c.mesh.visible = true;
    const u = (c.mesh.material as THREE.ShaderMaterial).uniforms;
    u.uSeed.value = rnd();
    u.uFly.value = c.flying ? 1 : 0;
    return c;
  }
  kill(c: Crescent) {
    c.on = false;
    c.mesh.visible = false;
  }
  step(dt: number) {
    for (const c of this.pool) {
      if (!c.on) continue;
      c.t += dt;
      if (c.t >= c.life) {
        this.kill(c);
        continue;
      }
      c.mesh.position.addScaledVector(c.v, dt);
      if (c.flying) c.mesh.scale.multiplyScalar(1 + dt * 0.9);
      const u = c.t / c.life;
      (c.mesh.material as THREE.ShaderMaterial).uniforms.uT.value = c.flying ? 0.2 + 0.5 * u ** 4 : u;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Blade streak + dash afterimages                                      */
/* ------------------------------------------------------------------ */

export class Streak {
  private n = 20;
  private pos = new Float32Array(this.n * 6);
  private al = new Float32Array(this.n * 2);
  private hist = Array.from({ length: this.n }, () => ({ a: V(), b: V(), k: 0 }));
  readonly mesh: THREE.Mesh;
  constructor() {
    const g = new THREE.BufferGeometry();
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < this.n; i++) {
      uv.push(i / (this.n - 1), 0, i / (this.n - 1), 1);
      if (i < this.n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.al, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: 'attribute float aA; varying float vA; varying vec2 vUv; void main(){ vA = aA; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: /* glsl */ `varying float vA; varying vec2 vUv;
          void main() { float k = vA * (1. - vUv.x) * smoothstep(.0, .9, vUv.y + (1. - vUv.x) * .35);
            if (k < .02) discard;
            gl_FragColor = vec4(mix(${glsl('#2f9dff', 1.4)}, vec3(1.8, 2.5, 2.8), step(.52, k)), smoothstep(.08, .3, k) * .9); }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  push(a: THREE.Vector3, b: THREE.Vector3, k: number) {
    const h = this.hist.pop()!;
    h.a.copy(a);
    h.b.copy(b);
    h.k = k;
    this.hist.unshift(h);
  }
  present() {
    this.mesh.visible = this.hist.some((h) => h.k > 0.01);
    if (!this.mesh.visible) return;
    this.hist.forEach((h, i) => {
      this.pos.set([h.a.x, h.a.y, h.a.z, h.b.x, h.b.y, h.b.z], i * 6);
      this.al[i * 2] = this.al[i * 2 + 1] = h.k;
    });
    this.mesh.geometry.getAttribute('position').needsUpdate = true;
    this.mesh.geometry.getAttribute('aA').needsUpdate = true;
  }
}

export class Ghosts {
  readonly group = new THREE.Group();
  private sets: { g: THREE.Group; m: THREE.ShaderMaterial; t: number }[] = [];
  private i = 0;
  constructor(private parts: THREE.Mesh[]) {
    for (let k = 0; k < 5; k++) {
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { uA: { value: 0 } },
        vertexShader: 'varying vec3 vN, vV; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
        fragmentShader: `varying vec3 vN, vV; uniform float uA; void main(){ float f = 1. - abs(dot(normalize(vN), normalize(vV)));
          gl_FragColor = vec4(mix(${glsl('#1c62e0')}, ${glsl('#8ff0ff', 1.7)}, smoothstep(.35, .7, f)), uA * (.35 + .5 * f)); }`,
      });
      const g = new THREE.Group();
      g.visible = false;
      for (const p of parts) {
        const c = new THREE.Mesh(p.geometry, m);
        c.matrixAutoUpdate = false;
        c.frustumCulled = false;
        g.add(c);
      }
      this.group.add(g);
      this.sets.push({ g, m, t: 1 });
    }
  }
  snap() {
    const s = this.sets[this.i++ % this.sets.length];
    s.t = 0;
    s.g.visible = true;
    s.g.children.forEach((c, j) => c.matrix.copy(this.parts[j].matrixWorld));
  }
  step(dt: number) {
    for (const s of this.sets) {
      if (!s.g.visible) continue;
      s.t += dt / 0.34;
      s.g.visible = s.t < 1;
      s.m.uniforms.uA.value = (1 - s.t) ** 1.5;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Azure Dragon Flash: a spirit wyrm of blue flame                      */
/* ------------------------------------------------------------------ */

export class Wyrm {
  readonly group = new THREE.Group();
  private tube = new Tube(74, 12);
  private head = new THREE.Group();
  private from = V();
  private to = V();
  private t = 9;
  private x = V();
  private y = V();
  hit = false;

  constructor(head: { upper: THREE.BufferGeometry; lower: THREE.BufferGeometry; mane: THREE.BufferGeometry }) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: U.uTime, uNoise: U.uNoise },
      vertexShader: 'varying vec3 vN, vV, vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 p = viewMatrix * w; vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: /* glsl */ `
        varying vec3 vN, vV, vW; uniform float uTime; uniform sampler2D uNoise;
        void main() {
          float f = 1. - abs(dot(normalize(vN), normalize(vV)));
          float s = texture2D(uNoise, vec2(vW.x + vW.z * .8, vW.y * 1.7 - vW.z * .4) * .15 - uTime * vec2(.7, -.35)).r;
          vec3 c = mix(${glsl('#1030a8', 1.2)}, ${glsl('#2f9cff', 1.5)}, step(.42, s + f * .16));
          c = mix(c, ${glsl('#8feaff', 1.9)}, step(.56, s + f * .3));
          c = mix(c, vec3(2.4, 2.7, 2.9), step(.74, s + f * .46));
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    const line = outlineMat({ key: 'wyrm', width: 0.03, color: '#0b1f6e' });
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, mat);
      const l = new THREE.Mesh(g, line);
      m.frustumCulled = l.frustumCulled = false;
      m.add(l);
      to.add(m);
      return m;
    };
    add(this.group, this.tube.geo);
    add(this.head, head.upper);
    add(this.head, head.mane);
    const jaw = add(this.head, head.lower);
    jaw.position.set(0, -0.14, 0.02);
    jaw.rotation.x = 0.55;
    this.group.add(this.head);
    this.group.visible = false;
  }

  get active() { return this.group.visible; }

  launch(from: THREE.Vector3, to: THREE.Vector3) {
    this.from.copy(from);
    this.to.copy(to);
    this.t = 0;
    this.hit = false;
    this.group.visible = true;
    const d = V().subVectors(to, from).normalize();
    this.x.crossVectors(UP, d).normalize();
    this.y.crossVectors(d, this.x);
    this.pose();
  }

  /** Keep homing if the target moves mid-flight. */
  track(p: THREE.Vector3) {
    if (!this.hit) this.to.copy(p);
  }

  private at(s: number, out: THREE.Vector3) {
    const r = 1.75 * Math.sin(Math.PI * clamp(s)) * (1 - s * 0.3);
    const a = s * TAU * 1.45 - 0.8;
    return out.lerpVectors(this.from, this.to, s).addScaledVector(this.x, Math.cos(a) * r).addScaledVector(this.y, Math.sin(a) * r + Math.sin(Math.PI * clamp(s)) * 0.9);
  }

  private pose() {
    const s = clamp(this.t / 0.62) ** 1.25;
    const tail = clamp((this.t - 0.62) / 0.42);
    const n = this.tube.rings;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const k = s - u * 0.62 * (1 - tail);
      this.at(clamp(k), this.tube.C[i]);
      const fade = clamp(k * 14) * (1 - tail);
      this.tube.R[i] = Math.max(0.004, 0.62 * Math.sin(Math.PI * clamp(0.16 + (1 - u) * 0.62)) * (1 - u) ** 0.35 * fade);
      if (k <= 0) this.tube.C[i].addScaledVector(this.y, k * 0.02);
    }
    this.tube.frames();
    this.tube.write();
    const a = this.at(clamp(s), V());
    const f = this.at(clamp(s + 0.02), V()).sub(this.at(clamp(s - 0.02), V())).normalize();
    this.head.visible = s < 1;
    const x = V().crossVectors(UP, f).normalize();
    this.head.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, V().crossVectors(f, x), f));
    this.head.position.copy(a);
    this.head.scale.setScalar(1.05 * clamp(this.t * 8, 0.1, 1));
  }

  step(dt: number) {
    if (!this.group.visible) return;
    this.t += dt;
    if (this.t >= 0.62) this.hit = true;
    if (this.t > 1.04) this.group.visible = false;
    else this.pose();
  }
  tip(out: THREE.Vector3) { return out.copy(this.head.position); }
}

/** Rotating seal under the hero while the technique gathers. */
export class Seal {
  readonly mesh: THREE.Mesh;
  k = 0;
  constructor() {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uK: { value: 0 }, uTime: U.uTime },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform float uK, uTime;
          float ring(float r, float a, float w) { return smoothstep(w, w * .4, abs(r - a)); }
          void main() {
            float r = length(vUv) / max(uK, .01), a = atan(vUv.y, vUv.x);
            if (r > 1.) discard;
            float s = ring(r, .95, .018) + ring(r, .88, .008) + ring(r, .56, .012);
            float b = a + uTime * .9;
            s += step(.72, abs(sin(b * 18.))) * step(.905, r) * step(r, .935);
            float c = a - uTime * .6;
            for (int i = 0; i < 3; i++) {
              float t = float(i) * 2.0944 + c;
              vec2 q = vUv / max(uK, .01) - vec2(cos(t), sin(t)) * .56;
              s += ring(length(q), .3, .01);
            }
            s += (1. - smoothstep(0., .9, r)) * .16;
            gl_FragColor = vec4(${glsl('#5fdcff', 2)}, clamp(s, 0., 1.) * uK);
          }`,
      }),
    );
    this.mesh.renderOrder = 3;
  }
  present(p: THREE.Vector3) {
    this.mesh.visible = this.k > 0.01;
    this.mesh.position.set(p.x, groundHeight(p.x, p.z) + 0.09, p.z);
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uK.value = this.k;
  }
}

/* ------------------------------------------------------------------ */
/* Ambient: drifting maple leaves and fireflies, animated on the GPU    */
/* ------------------------------------------------------------------ */

export function buildAmbient() {
  const r = rng(515);
  const uDrift = { value: 0 };
  const uCentre = { value: V() };
  const leaves = 300;
  const s = new Float32Array(leaves * 4);
  for (let i = 0; i < s.length; i++) s[i] = r();
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -1, 0.1, 0.3, -0.62, 0.12, 0.46, 0.05, 0.18, 0.3, 0.66, 0.1, 0, 0.8, 0, -0.3, 0.66, 0.1, -0.46, 0.05, 0.18, -0.3, -0.62, 0.12], 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7, 0, 7, 8, 0, 8, 1]);
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = leaves;
  const petals = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: U.uTime, uDrift, uCentre },
      vertexShader: /* glsl */ `
        attribute vec4 aS; uniform float uTime, uDrift; uniform vec3 uCentre; varying float vK, vL;
        void main() {
          vec3 box = vec3(38., 13., 38.);
          vec3 p = aS.xyz * box + vec3(1.5, -.55, .62) * uDrift * (.7 + .7 * aS.w);
          p.x += sin(uTime * 1.1 + aS.w * 50.) * .7; p.z += cos(uTime * .9 + aS.x * 50.) * .6;
          p = mod(p - uCentre + box * .5, box) - box * .5 + uCentre;
          p.y += 6.2;
          float a = uTime * (1.4 + aS.x * 2.4) + aS.y * 30., b = uTime * (1. + aS.z * 2.) + aS.w * 20.;
          // leaves right at the lens would fill the frame, so they shrink away
          vec3 q = position * (.07 + .06 * aS.w) * smoothstep(2., 5.5, distance(p, cameraPosition));
          q.yz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.yz;
          q.xz = mat2(cos(b), -sin(b), sin(b), cos(b)) * q.xz;
          vK = aS.w; vL = sin(a) * .5 + .5;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying float vK, vL;
        void main() {
          vec3 c = vK < .55 ? ${glsl('#f0502c')} : vK < .82 ? ${glsl('#ffb23e')} : ${glsl('#ff9fb0')};
          gl_FragColor = vec4(c * mix(.55, 1.35, step(.5, vL)), 1.);
        }`,
    }),
  );
  petals.frustumCulled = false;

  const n = 110;
  const pos = new Float32Array(n * 3);
  const sd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const d = 5 + r() * 17;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    pos.set([x, 0.3 + r() * 3.2, z], i * 3);
    sd[i] = r();
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  fg.setAttribute('aS', new THREE.BufferAttribute(sd, 1));
  const flies = new THREE.Points(
    fg,
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uCentre },
      vertexShader: /* glsl */ `
        attribute float aS; uniform float uTime; uniform vec3 uCentre; varying float vA, vK;
        void main() {
          vec3 p = position + vec3(sin(uTime * .5 + aS * 60.), sin(uTime * .8 + aS * 90.) * .5, cos(uTime * .43 + aS * 70.)) * .9;
          p.xz = mod(p.xz - uCentre.xz + 22., 44.) - 22. + uCentre.xz;
          p.y += uCentre.y;
          vec4 mv = viewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(150. / -mv.z, 3., 26.) * (.6 + aS * .6);
          vA = pow(.5 + .5 * sin(uTime * (1. + aS * 1.4) + aS * 40.), 2.); vK = fract(aS * 7.);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA, vK;
        void main() {
          float d = length(gl_PointCoord - .5) * 2.;
          float k = smoothstep(1., 0., d) * .35 + smoothstep(.34, .2, d) * 1.3;
          gl_FragColor = vec4((vK < .6 ? ${glsl('#ffd46a', 1.9)} : ${glsl('#66f0e0', 1.7)}) * k, vA);
        }`,
    }),
  );
  flies.frustumCulled = false;
  return { petals, flies, uDrift, uCentre };
}

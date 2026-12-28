import * as THREE from 'three';
import { TAU, U, UP, V, clamp, groundHeight } from './shared';

/* ------------------------------------------------------------------ */
/* Verlet ribbon: scarf tails, coat panels, dragon whiskers             */
/* ------------------------------------------------------------------ */

export interface RibbonOpts {
  gravity?: number;
  wind?: number;
  drag?: number;
  flutter?: number;
  /** pull of the first nodes toward the anchor direction, 0..1 */
  stiff?: number;
  /** bending resistance, 0..1: irons out kinks between neighbouring nodes */
  bend?: number;
  /** turn the flat side to the camera (for whiskers) */
  billboard?: boolean;
  ph?: number;
}

export class Ribbon {
  readonly mesh: THREE.Mesh;
  readonly pts: THREE.Vector3[];
  private prev: THREE.Vector3[];
  private side = V(1, 0, 0);
  private seg: number;
  private dt0 = 1 / 60;
  private pos: Float32Array;
  private nor: Float32Array;

  constructor(
    private n: number,
    len: number,
    private width: (t: number) => number,
    mat: THREE.Material,
    private o: RibbonOpts = {},
  ) {
    this.seg = len / (n - 1);
    this.pts = Array.from({ length: n }, () => V());
    this.prev = Array.from({ length: n }, () => V());
    this.pos = new Float32Array(n * 6);
    this.nor = new Float32Array(n * 6);
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      uv.push(0, 1 - i / (n - 1), 1, 1 - i / (n - 1));
      if (i < n - 1) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = !o.billboard;
  }

  reset(anchor: THREE.Vector3, dir: THREE.Vector3) {
    this.pts.forEach((p, i) => p.copy(anchor).addScaledVector(dir, this.seg * i));
    this.prev.forEach((p, i) => p.copy(this.pts[i]));
  }

  step(dt: number, anchor: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3) {
    const { gravity = 6, wind = 1, drag = 2.2, flutter = 1, stiff = 0.25, bend = 0.08, ph = 0 } = this.o;
    const keep = Math.exp(-drag * dt) * clamp(dt / this.dt0, 0.2, 3);
    this.dt0 = dt;
    this.side.copy(side);
    const t = U.uTime.value;
    const gust = U.uWind.value * wind;
    const d2 = dt * dt;
    this.pts[0].copy(anchor);
    for (let i = 1; i < this.n; i++) {
      const p = this.pts[i];
      const q = this.prev[i];
      const vx = (p.x - q.x) * keep;
      const vy = (p.y - q.y) * keep;
      const vz = (p.z - q.z) * keep;
      q.copy(p);
      const f = Math.sin(t * 7.3 - i * 0.85 + ph) * flutter * 5;
      const f2 = Math.cos(t * 5.1 - i * 0.6 + ph * 2) * flutter * 3.4;
      p.x += vx + (gust * 5.4 + side.x * f) * d2;
      p.y += vy + (-gravity + gust * 1.3 + f2) * d2;
      p.z += vz + (gust * 2.4 + side.z * f) * d2;
      const s = stiff * (1 - i / this.n) ** 2;
      if (s > 0) {
        p.x += (anchor.x + dir.x * this.seg * i - p.x) * s;
        p.y += (anchor.y + dir.y * this.seg * i - p.y) * s;
        p.z += (anchor.z + dir.z * this.seg * i - p.z) * s;
      }
      const a = this.pts[i - 1];
      const dx = p.x - a.x;
      const dy = p.y - a.y;
      const dz = p.z - a.z;
      const l = this.seg / Math.max(1e-5, Math.sqrt(dx * dx + dy * dy + dz * dz));
      p.set(a.x + dx * l, a.y + dy * l, a.z + dz * l);
      const floor = groundHeight(p.x, p.z) + 0.03;
      if (p.y < floor) p.y = floor;
    }
    for (let i = 1; i < this.n - 1; i++) {
      const a = this.pts[i - 1];
      const b = this.pts[i + 1];
      const p = this.pts[i];
      p.x += ((a.x + b.x) * 0.5 - p.x) * bend;
      p.y += ((a.y + b.y) * 0.5 - p.y) * bend;
      p.z += ((a.z + b.z) * 0.5 - p.z) * bend;
    }
  }

  write(cam?: THREE.Vector3) {
    const T = V();
    const S = V();
    const N = V();
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[i];
      T.subVectors(this.pts[Math.min(i + 1, this.n - 1)], this.pts[Math.max(i - 1, 0)]).normalize();
      if (this.o.billboard && cam) S.subVectors(cam, p).cross(T).normalize();
      else S.copy(this.side).addScaledVector(T, -this.side.dot(T)).normalize();
      N.crossVectors(T, S).normalize();
      const w = this.width(i / (this.n - 1)) * 0.5;
      const k = i * 6;
      this.pos[k] = p.x - S.x * w;
      this.pos[k + 1] = p.y - S.y * w;
      this.pos[k + 2] = p.z - S.z * w;
      this.pos[k + 3] = p.x + S.x * w;
      this.pos[k + 4] = p.y + S.y * w;
      this.pos[k + 5] = p.z + S.z * w;
      for (let j = 0; j < 2; j++) {
        this.nor[k + j * 3] = N.x;
        this.nor[k + j * 3 + 1] = N.y;
        this.nor[k + j * 3 + 2] = N.z;
      }
    }
    this.mesh.geometry.getAttribute('position').needsUpdate = true;
    this.mesh.geometry.getAttribute('normal').needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/* Tube re-skinned every frame from a list of centres                   */
/* ------------------------------------------------------------------ */

export class Tube {
  readonly geo = new THREE.BufferGeometry();
  readonly C: THREE.Vector3[];
  readonly T: THREE.Vector3[];
  /** up / dorsal side */
  readonly N: THREE.Vector3[];
  readonly B: THREE.Vector3[];
  readonly R: Float32Array;
  private pos: Float32Array;
  private nor: Float32Array;

  constructor(readonly rings: number, private radial: number, private flat = 1) {
    const mk = () => Array.from({ length: rings }, () => V());
    this.C = mk();
    this.T = mk();
    this.N = mk();
    this.B = mk();
    this.R = new Float32Array(rings);
    const w = radial + 1;
    this.pos = new Float32Array(rings * w * 3);
    this.nor = new Float32Array(rings * w * 3);
    const along = new Float32Array(rings * w * 2);
    const idx: number[] = [];
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j <= radial; j++) {
        along.set([i / (rings - 1), j / radial], (i * w + j) * 2);
        if (i < rings - 1 && j < radial) {
          const a = i * w + j;
          // rings run head to tail, so winding is flipped versus sweep()
          idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
        }
      }
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aB', new THREE.BufferAttribute(along, 2));
    this.geo.setIndex(idx);
  }

  /** Tangents point toward the head (ring 0); belly stays down where it can. */
  frames() {
    const side = V();
    const last = V();
    for (let i = 0; i < this.rings; i++) {
      const T = this.T[i];
      T.subVectors(this.C[Math.max(i - 1, 0)], this.C[Math.min(i + 1, this.rings - 1)]).normalize();
      side.crossVectors(UP, T);
      const flat = side.length();
      if (flat > 1e-4) side.divideScalar(flat);
      if (i > 0) {
        last.copy(this.B[i - 1]).addScaledVector(T, -this.B[i - 1].dot(T)).normalize();
        if (side.dot(last) < 0) side.negate();
        side.lerpVectors(last, side, clamp(flat * flat * 0.35)).normalize();
      }
      this.B[i].copy(side);
      this.N[i].crossVectors(T, side).normalize();
    }
  }

  write() {
    const w = this.radial + 1;
    for (let i = 0; i < this.rings; i++) {
      const c = this.C[i];
      const n = this.N[i];
      const b = this.B[i];
      const r = this.R[i];
      for (let j = 0; j <= this.radial; j++) {
        const a = (j / this.radial) * TAU;
        const x = Math.cos(a);
        const y = Math.sin(a);
        const yy = y < 0 ? y * this.flat : y;
        const k = (i * w + j) * 3;
        this.pos[k] = c.x + (b.x * x + n.x * yy) * r;
        this.pos[k + 1] = c.y + (b.y * x + n.y * yy) * r;
        this.pos[k + 2] = c.z + (b.z * x + n.z * yy) * r;
        this.nor[k] = b.x * x + n.x * y;
        this.nor[k + 1] = b.y * x + n.y * y;
        this.nor[k + 2] = b.z * x + n.z * y;
      }
    }
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('normal').needsUpdate = true;
  }
}

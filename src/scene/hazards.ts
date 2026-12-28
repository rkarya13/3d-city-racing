import * as THREE from 'three';
import { TAU, U, V, clamp, groundHeight, smooth, toon } from './shared';

/* ------------------------------------------------------------------ */
/* Things a boss does to the ground: marked circles that erupt, and     */
/* shockwaves that have to be jumped. Everything is announced before    */
/* it hurts.                                                            */
/* ------------------------------------------------------------------ */

export type Style = 'bolt' | 'spike' | 'meteor' | 'geyser' | 'slam';
export interface StrikeOpts { delay: number; r: number; dmg: number; style: Style; color: string }
export interface ShockOpts { max: number; speed: number; dmg: number; color: string }

interface Strike extends StrikeOpts { x: number; z: number; t: number; done: boolean; disc: Disc; pillar: Pillar | null }
interface Shock extends ShockOpts { x: number; z: number; r: number; hit: boolean; disc: Disc }

interface Disc { mesh: THREE.Mesh; on: boolean; u: { uT: { value: number }; uMode: { value: number }; uC: { value: THREE.Color } } }
interface Pillar { mesh: THREE.Mesh; on: boolean; spike: boolean }

export interface HazardEvents {
  /** a marked circle goes off */
  burst(p: THREE.Vector3, s: StrikeOpts): void;
  hurt(dmg: number, from: THREE.Vector3): void;
}

export class Hazards {
  readonly group = new THREE.Group();
  private strikes: Strike[] = [];
  private shocks: Shock[] = [];
  private discs: Disc[] = [];
  private pillars: Pillar[] = [];

  constructor(private ev: HazardEvents) {
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    for (let i = 0; i < 22; i++) {
      const u = { uT: { value: 0 }, uMode: { value: 0 }, uC: { value: new THREE.Color() } };
      const mesh = new THREE.Mesh(
        plane,
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...u, uTime: U.uTime, uNoise: U.uNoise },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
          fragmentShader: /* glsl */ `
            varying vec2 vUv; uniform float uT, uMode, uTime; uniform vec3 uC; uniform sampler2D uNoise;
            void main() {
              float r = length(vUv), a = atan(vUv.y, vUv.x);
              if (r > 1.) discard;
              float n = texture2D(uNoise, vec2(a / 6.2831 * 4., uTime * .5)).r;
              if (uMode < .5) {
                // a warning: a rim, and a disc that fills as time runs out
                float rim = smoothstep(.05, .02, abs(r - .94));
                float fill = step(r, uT) * (.34 + .2 * step(.52, n));
                float edge = smoothstep(.05, .0, abs(r - uT)) * step(uT, .97);
                float k = max(max(rim, fill), edge);
                gl_FragColor = vec4(mix(uC * 1.4, vec3(2.), edge * .7 + rim * .25), k * .9);
              } else {
                // a shockwave: a bright crest with a ragged tail
                float d = 1. - r;
                float k = step(d, .05 + .12 * n);
                if (k < .5) discard;
                gl_FragColor = vec4(mix(uC * 1.5, vec3(2.3), step(d, .045)), (1. - uT * uT) * .95);
              }
            }`,
        }),
      );
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.discs.push({ mesh, on: false, u });
    }
    const beam = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0);
    const cone = new THREE.ConeGeometry(0.55, 1, 7).translate(0, 0.5, 0);
    for (let i = 0; i < 20; i++) {
      const spike = i % 2 === 0;
      const mesh = new THREE.Mesh(
        spike ? cone : beam,
        spike
          ? toon({ key: 'bossSpike', color: '#efe6d2', rim: 0.9 })
          : new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.pillars.push({ mesh, on: false, spike });
    }
  }

  private disc() {
    const d = this.discs.find((q) => !q.on) ?? null;
    if (d) { d.on = true; d.mesh.visible = true; }
    return d;
  }

  strike(x: number, z: number, o: StrikeOpts) {
    const disc = this.disc();
    if (!disc) return;
    disc.mesh.position.set(x, groundHeight(x, z) + 0.14, z);
    disc.mesh.scale.setScalar(o.r);
    disc.u.uMode.value = 0;
    disc.u.uC.value.set(o.color);
    this.strikes.push({ ...o, x, z, t: 0, done: false, disc, pillar: null });
  }

  shock(x: number, z: number, o: ShockOpts) {
    const disc = this.disc();
    if (!disc) return;
    disc.mesh.position.set(x, groundHeight(x, z) + 0.2, z);
    disc.u.uMode.value = 1;
    disc.u.uC.value.set(o.color);
    this.shocks.push({ ...o, x, z, r: 0.6, hit: false, disc });
  }

  /** Is something about to land here? Used by the autopilot. */
  threat(p: THREE.Vector3) {
    for (const s of this.strikes) if (!s.done && s.t > s.delay * 0.35 && Math.hypot(p.x - s.x, p.z - s.z) < s.r + 0.6) return 'strike';
    for (const s of this.shocks) {
      const gap = Math.hypot(p.x - s.x, p.z - s.z) - s.r;
      if (!s.hit && gap > 0 && gap < s.speed * 0.24) return 'shock';
    }
    return null;
  }

  clear() {
    for (const s of this.strikes) this.free(s.disc, s.pillar);
    for (const s of this.shocks) this.free(s.disc, null);
    this.strikes = [];
    this.shocks = [];
  }

  private free(d: Disc, p: Pillar | null) {
    d.on = d.mesh.visible = false;
    if (p) p.on = p.mesh.visible = false;
  }

  step(dt: number, hero: THREE.Vector3) {
    const low = hero.y - groundHeight(hero.x, hero.z);
    this.strikes = this.strikes.filter((s) => {
      s.t += dt;
      s.disc.u.uT.value = clamp(s.t / s.delay);
      if (!s.done && s.t >= s.delay) {
        s.done = true;
        s.disc.mesh.visible = false;
        const p = V(s.x, groundHeight(s.x, s.z), s.z);
        if (Math.hypot(hero.x - s.x, hero.z - s.z) < s.r + 0.15 && low < 2.2) this.ev.hurt(s.dmg, p);
        this.ev.burst(p, s);
        if (s.style !== 'slam') {
          s.pillar = this.pillars.find((q) => !q.on && q.spike === (s.style === 'spike')) ?? null;
          if (s.pillar) {
            s.pillar.on = s.pillar.mesh.visible = true;
            s.pillar.mesh.position.copy(p);
            s.pillar.mesh.rotation.set(0, s.x * 7, 0);
          }
        }
      }
      if (!s.done) return true;
      const u = (s.t - s.delay) / (s.style === 'spike' ? 1 : 0.4);
      const m = s.pillar?.mesh;
      if (m) {
        if (s.style === 'spike') m.scale.set(s.r * 0.6, 2.7 * smooth(0, 0.09, u) * (1 - smooth(0.6, 1, u)) + 0.01, s.r * 0.6);
        else {
          const w = s.r * (s.style === 'bolt' ? 0.15 : 0.36) * (1 - u * 0.8);
          m.scale.set(w, s.style === 'geyser' ? 7 * smooth(0, 0.3, u) : 34, w);
          (m.material as THREE.MeshBasicMaterial).color.set(s.color).multiplyScalar(1.1 * (1 - clamp(u)));
        }
      }
      if (u < 1) return true;
      this.free(s.disc, s.pillar);
      return false;
    });
    this.shocks = this.shocks.filter((s) => {
      s.r += s.speed * dt;
      s.disc.mesh.scale.setScalar(s.r);
      s.disc.u.uT.value = clamp(s.r / s.max);
      const d = Math.hypot(hero.x - s.x, hero.z - s.z);
      if (!s.hit && d < s.r + 0.1 && d > s.r - 0.9 && low < 0.5) {
        s.hit = true;
        this.ev.hurt(s.dmg, V(s.x, hero.y, s.z));
      }
      if (s.r < s.max) return true;
      this.free(s.disc, null);
      return false;
    });
  }
}

export const around = (r: number) => {
  const a = Math.random() * TAU;
  const d = Math.sqrt(Math.random()) * r;
  return [Math.cos(a) * d, Math.sin(a) * d] as const;
};

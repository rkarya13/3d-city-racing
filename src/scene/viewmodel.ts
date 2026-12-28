import * as THREE from 'three';
import { V, damp } from './shared';
import type { ClipName, Hero } from './hero';

const DOWN = V(0, -1, 0);
/** Clips whose third-person pose reads well when mapped straight into camera space. */
const MAPPED = new Set<ClipName>(['slash1', 'slash2', 'slash3', 'rise', 'airslash', 'charge', 'release']);
const REST = { p: V(0.25, -0.245, -0.56), d: V(-0.13, 0.74, -0.64) };
const RUSH = { p: V(0.27, -0.24, -0.48), d: V(-0.72, 0.3, -0.62) };
const HOP = { p: V(0.24, -0.18, -0.54), d: V(-0.2, 0.86, -0.42) };

/** First-person hands: the hero's own sleeves and blade, moved by the same swings. */
export class ViewModel {
  readonly group = new THREE.Group();
  private parts;
  private p = REST.p.clone();
  private d = REST.d.clone();
  private step = 0;
  private lagX = 0;
  private lagY = 0;

  constructor(private hero: Hero) {
    this.parts = hero.spareParts();
    this.group.add(this.parts.right, this.parts.left, this.parts.sword);
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.group.visible = false;
  }

  /** `turnX/turnY` are how far the view turned this frame; the blade trails behind it. */
  update(dt: number, speed: number, turnX: number, turnY: number) {
    const h = this.hero;
    const c = h.cur;
    const { right, left, sword, blade } = this.parts;
    this.lagX = damp(this.lagX, THREE.MathUtils.clamp(turnX * 1.3, -0.09, 0.09), 12, dt);
    this.lagY = damp(this.lagY, THREE.MathUtils.clamp(turnY * 1.3, -0.06, 0.06), 12, dt);
    this.step += dt * (2 + speed * 1.15);

    if (h.swimming) {
      // stroking: each hand traces its own arc through the water in front of the lens; no blade
      const map = (a: { x: number; y: number; z: number }) =>
        V(-a.x * 1.1, -0.36 - 0.4 * a.z, -0.5 - 0.55 * (a.y - 1.4));
      const rr = map(h.armAt(h.swimPh, -1));
      const ll = map(h.armAt(h.swimPh + Math.PI, 1));
      sword.visible = false;
      left.visible = true;
      arm(right, rr, rr.clone().add(V(0.2, -0.2, 0.2)));
      arm(left, ll, ll.clone().add(V(-0.3, -0.16, 0.16)));
      blade.color.setScalar(0.62 + h.power * 0.4);
      return;
    }
    sword.visible = true;

    const mapped = h.clip && MAPPED.has(h.clip);
    const p = V();
    const d = V();
    if (mapped) {
      p.set(-c.gx * 0.85 + 0.04, (c.gy - 1.32) * 0.72, -(c.gz * 0.7 + 0.5));
      d.set(-c.dx, c.dy, -c.dz);
    } else {
      const k = h.clip === 'dash' ? RUSH : h.clip === 'fall' || h.clip === 'land' ? HOP : REST;
      p.copy(k.p);
      d.copy(k.d);
    }
    const e = 1 - Math.exp(-(mapped ? 42 : 13) * dt);
    this.p.lerp(p, e);
    this.d.lerp(d, e);

    const sway = Math.min(1, speed / 6);
    const grip = this.p.clone().add(V(
      Math.sin(this.step) * 0.016 * sway + this.lagX,
      -Math.abs(Math.cos(this.step)) * 0.018 * sway + Math.sin(this.step * 0.55) * 0.004 + this.lagY,
      0,
    ));
    const dir = this.d.clone().normalize();
    sword.position.copy(grip);
    const z = V().crossVectors(V(-1, 0, 0), dir);
    if (z.lengthSq() < 1e-3) z.set(0, 0, -1);
    z.normalize();
    sword.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(dir, z), dir, z));
    arm(right, grip, grip.clone().add(V(0.2, -0.2, 0.2)));
    const low = grip.clone().addScaledVector(dir, -0.13);
    arm(left, low, low.clone().add(V(-0.3, -0.16, 0.16)));
    left.visible = c.two > 0.5 || !mapped;
    blade.color.setScalar(0.62 + h.power * 0.4);
  }
}

/** Point an arm from its elbow toward its hand. */
function arm(o: THREE.Object3D, hand: THREE.Vector3, elbow: THREE.Vector3) {
  const u = V().subVectors(hand, elbow).normalize();
  o.quaternion.setFromUnitVectors(DOWN, u);
  o.position.copy(hand).addScaledVector(u, -0.29);
}

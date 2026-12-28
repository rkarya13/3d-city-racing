import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SUN_DIR, U, glsl } from './shared';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }';

const pass = (frag: string, uniforms: Record<string, { value: unknown }>, add = false) =>
  new FullScreenQuad(
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: `varying vec2 vUv;\n${frag}`,
      uniforms,
      depthTest: false,
      depthWrite: false,
      transparent: add,
      blending: add ? THREE.CustomBlending : THREE.NoBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    }),
  );

const uni = (q: FullScreenQuad) => (q.material as THREE.ShaderMaterial).uniforms;

/** Everything the duel can ask of the lens. */
export interface Lens {
  /** 0..1 darkens the world while glowing effects stay lit */
  dim: number;
  /** 0..1 radial speed lines */
  lines: number;
  /** impact frame: 0 off, 1 dark ink on paper, 2 inverted */
  impact: number;
  /** world-space focus of lines/impact, projected each frame */
  focus: THREE.Vector3;
  /** 0..1 white-out */
  flash: number;
  /** 0..1 hurt tint */
  hurt: number;
  /** 0..1 the lens is under water */
  under: number;
}

export const makeLens = (): Lens => ({ dim: 0, lines: 0, impact: 0, focus: new THREE.Vector3(), flash: 0, hurt: 0, under: 0 });

const LEVELS = 5;

export class Post {
  private rt: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private rayA: THREE.WebGLRenderTarget;
  private rayB: THREE.WebGLRenderTarget;
  private w = 1;
  private h = 1;
  private samples = 4;
  rays = true;
  /** glow strength, set from the graphics menu */
  bloom = 0.5;

  private bright = pass(
    /* glsl */ `
    uniform sampler2D t; uniform vec2 px;
    void main() {
      vec3 c = vec3(0.);
      for (int i = 0; i < 4; i++) {
        vec2 o = vec2(float(i & 1), float(i >> 1)) * 2. - 1.;
        vec3 s = min(texture2D(t, vUv + o * px).rgb, vec3(9.));
        float b = max(s.r, max(s.g, s.b));
        float k = clamp(b - .72, 0., .56); k = k * k / 1.12;
        c += s * max(k, b - 1.) / max(b, 1e-4);
      }
      gl_FragColor = vec4(c * .25, 1.);
    }`,
    { t: { value: null }, px: { value: new THREE.Vector2() } },
  );
  private down = pass(
    /* glsl */ `
    uniform sampler2D t; uniform vec2 px;
    vec3 s(float x, float y) { return texture2D(t, vUv + vec2(x, y) * px).rgb; }
    void main() {
      vec3 c = s(0., 0.) * .125;
      c += (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) * .125;
      c += (s(-2., 0.) + s(2., 0.) + s(0., -2.) + s(0., 2.)) * .0625;
      c += (s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.)) * .03125;
      gl_FragColor = vec4(c, 1.);
    }`,
    { t: { value: null }, px: { value: new THREE.Vector2() } },
  );
  private up = pass(
    /* glsl */ `
    uniform sampler2D t; uniform vec2 px;
    vec3 s(float x, float y) { return texture2D(t, vUv + vec2(x, y) * px).rgb; }
    void main() {
      vec3 c = s(0., 0.) * 4.;
      c += (s(-1., 0.) + s(1., 0.) + s(0., -1.) + s(0., 1.)) * 2.;
      c += s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.);
      gl_FragColor = vec4(c / 16. * .92, 1.);
    }`,
    { t: { value: null }, px: { value: new THREE.Vector2() } },
    true,
  );
  private mask = pass(
    /* glsl */ `
    uniform sampler2D t; uniform vec2 sun; uniform float aspect;
    void main() {
      vec4 s = texture2D(t, vUv);
      float sky = 1. - clamp(s.a, 0., 1.);
      float d = length((vUv - sun) * vec2(aspect, 1.));
      float l = dot(min(s.rgb, vec3(3.)), vec3(.4, .5, .1));
      gl_FragColor = vec4(vec3(sky * smoothstep(.3, 1.3, l) * smoothstep(.95, .1, d)), 1.);
    }`,
    { t: { value: null }, sun: { value: new THREE.Vector2() }, aspect: { value: 1 } },
  );
  private smear = pass(
    /* glsl */ `
    uniform sampler2D t; uniform vec2 sun; uniform float reach;
    void main() {
      vec2 d = (sun - vUv) * reach / 10.;
      vec2 p = vUv; float a = 0., w = 1., q = 0.;
      for (int i = 0; i < 10; i++) { a += texture2D(t, p).r * w; q += w; w *= .93; p += d; }
      gl_FragColor = vec4(vec3(a / q), 1.);
    }`,
    { t: { value: null }, sun: { value: new THREE.Vector2() }, reach: { value: 1 } },
  );
  private final = pass(
    /* glsl */ `
    uniform sampler2D tScene, tBloom, tRays, uNoise;
    uniform float uTime, aspect, bloom, rays, dim, lines, impact, flash, hurt, under;
    uniform vec2 focus;
    float luma(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
    float spokes(vec2 d, float k, float seed) {
      float a = atan(d.y, d.x) / 6.2831853;
      float f = floor(uTime * 15.);
      return texture2D(uNoise, vec2(a * k, seed + f * .137)).a;
    }
    void main() {
      vec2 uv = vUv;
      vec2 d = (uv - focus) * vec2(aspect, 1.);
      float r = length(d);
      vec4 s = texture2D(tScene, uv);
      vec3 c = s.rgb;
      vec3 b = texture2D(tBloom, uv).rgb;
      c += b * bloom;
      c += texture2D(tRays, uv).r * rays * ${glsl('#ff9d4d')};

      // the technique: world falls to indigo, light keeps burning
      float hot = smoothstep(.75, 1.5, max(c.r, max(c.g, c.b)) - .35 * (1. - s.a));
      c = mix(c, mix(c * vec3(.2, .24, .52), c, hot), dim);

      // filmic shoulder only on the highlights, so painted colours stay true
      vec3 over = max(c - .72, 0.);
      c = min(c, .72) + .28 * (1. - exp(-over / .42));
      c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));

      float l = luma(c);
      c = mix(vec3(l), c, 1.1);
      c = mix(c, c * c * (3. - 2. * c), .32);
      c += vec3(.01, .03, .06) * (1. - l) * (1. - l);
      vec2 q = uv - .5;
      c *= mix(vec3(1.), vec3(.6, .72, .88), smoothstep(.28, .95, length(q * vec2(1.05, 1.15)) * 1.35));
      c = mix(c, vec3(.75, .06, .12), hurt * smoothstep(.2, .75, length(q)) * .7);
      c += (texture2D(uNoise, uv * vec2(aspect, 1.) * 3.1 + fract(uTime * 7.) * .37).a - .5) * .022;

      // under water: blue-green wash, brighter toward the surface, and drifting caustics
      if (under > .001) {
        vec2 cu = uv * vec2(aspect, 1.) * vec2(2.2, 1.4);
        float ca = texture2D(uNoise, cu + vec2(uTime * .09, -uTime * .05)).r;
        float ca2 = texture2D(uNoise, cu * 2.1 - vec2(uTime * .06, uTime * .04)).r;
        float web = smoothstep(.55, .78, ca * .6 + ca2 * .6) * (1. - uv.y) * .5;
        c = mix(c, c * vec3(.32, .62, .78) + vec3(.05, .1, .12), under * .82);
        c += ${glsl('#63e0ff')} * web * under * .5;
        c = mix(c, ${glsl('#0f3a52')}, under * smoothstep(.55, .0, uv.y) * .35);
      }

      if (lines > .001) {
        float n = spokes(d, 9., .13) * .6 + spokes(d, 23., .57) * .4;
        float k = smoothstep(.56, .6, n + smoothstep(.2, 1.1, r) * .14) * smoothstep(.2, .62, r);
        c = mix(c, vec3(1., .98, .95), k * lines);
      }
      if (impact > .5) {
        float n = spokes(d, 14., .31);
        float v = luma(c) + (n - .5) * smoothstep(.08, .7, r) * 1.1;
        float ink = smoothstep(.5, .53, v);
        if (impact > 1.5) ink = 1. - ink;
        c = mix(vec3(.07, .02, .1), vec3(1., .965, .9), ink);
      }
      c = mix(c, vec3(1., .985, .95), flash);
      gl_FragColor = vec4(c, 1.);
    }`,
    {
      tScene: { value: null }, tBloom: { value: null }, tRays: { value: null }, uNoise: U.uNoise, uTime: U.uTime,
      aspect: { value: 1 }, bloom: { value: 0.5 }, rays: { value: 0 }, dim: { value: 0 }, lines: { value: 0 },
      impact: { value: 0 }, flash: { value: 0 }, hurt: { value: 0 }, under: { value: 0 }, focus: { value: new THREE.Vector2(0.5, 0.5) },
    },
  );

  constructor(private gl: THREE.WebGLRenderer) {
    this.rt = this.makeMain();
    const small = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    for (let i = 0; i < LEVELS; i++) this.mips.push(small());
    this.rayA = small();
    this.rayB = small();
  }

  private makeMain() {
    return new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, samples: this.samples });
  }

  setSize(w: number, h: number, samples: number) {
    this.w = Math.max(2, Math.floor(w));
    this.h = Math.max(2, Math.floor(h));
    if (samples !== this.samples) {
      this.samples = samples;
      this.rt.dispose();
      this.rt = this.makeMain();
    } else this.rt.setSize(this.w, this.h);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, this.w >> (i + 1)), Math.max(2, this.h >> (i + 1))));
    for (const r of [this.rayA, this.rayB]) r.setSize(Math.max(2, this.w >> 2), Math.max(2, this.h >> 2));
  }

  private blit(q: FullScreenQuad, target: THREE.WebGLRenderTarget | null) {
    this.gl.setRenderTarget(target);
    q.render(this.gl);
  }

  /** Compile every material up front so the first slash does not hitch. */
  warm(scene: THREE.Scene, camera: THREE.Camera) {
    const gl = this.gl;
    gl.setRenderTarget(this.rt);
    let done: Promise<unknown> = Promise.resolve();
    if (gl.extensions.has('KHR_parallel_shader_compile')) done = gl.compileAsync(scene, camera);
    else gl.compile(scene, camera);
    gl.setRenderTarget(null);
    return done;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, lens: Lens) {
    const gl = this.gl;
    gl.setRenderTarget(this.rt);
    gl.clear();
    gl.render(scene, camera);
    const auto = gl.autoClear;
    gl.autoClear = false;
    const src = this.rt.texture;

    const b = uni(this.bright);
    b.t.value = src;
    b.px.value.set(0.75 / this.w, 0.75 / this.h);
    this.blit(this.bright, this.mips[0]);
    for (let i = 1; i < LEVELS; i++) {
      const d = uni(this.down);
      d.t.value = this.mips[i - 1].texture;
      d.px.value.set(1 / this.mips[i - 1].width, 1 / this.mips[i - 1].height);
      this.blit(this.down, this.mips[i]);
    }
    for (let i = LEVELS - 1; i > 0; i--) {
      const u = uni(this.up);
      u.t.value = this.mips[i].texture;
      u.px.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.blit(this.up, this.mips[i - 1]);
    }

    const f = uni(this.final);
    f.bloom.value = this.bloom;
    const p = SUN_DIR.clone().multiplyScalar(500).add(camera.position);
    const facing = camera.getWorldDirection(new THREE.Vector3()).dot(SUN_DIR);
    p.project(camera);
    const vis = this.rays ? THREE.MathUtils.smoothstep(facing, 0.25, 0.75) : 0;
    if (vis > 0) {
      const sun = new THREE.Vector2(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
      const m = uni(this.mask);
      m.t.value = src;
      m.sun.value.copy(sun);
      m.aspect.value = this.w / this.h;
      this.blit(this.mask, this.rayA);
      const s = uni(this.smear);
      s.sun.value.copy(sun);
      s.t.value = this.rayA.texture;
      s.reach.value = 0.85;
      this.blit(this.smear, this.rayB);
      s.t.value = this.rayB.texture;
      s.reach.value = 0.12;
      this.blit(this.smear, this.rayA);
    }
    const fp = lens.focus.clone().project(camera);
    f.tScene.value = src;
    f.tBloom.value = this.mips[0].texture;
    f.tRays.value = this.rayA.texture;
    f.aspect.value = this.w / this.h;
    f.rays.value = vis * 0.34 * (1 - lens.dim * 0.8);
    f.dim.value = lens.dim;
    f.lines.value = lens.lines;
    f.impact.value = lens.impact;
    f.flash.value = lens.flash;
        f.hurt.value = lens.hurt;
    f.under.value = lens.under;
    if (fp.z < 1) f.focus.value.set(fp.x * 0.5 + 0.5, fp.y * 0.5 + 0.5);
    this.blit(this.final, null);
    gl.autoClear = auto;
  }

  dispose() {
    [this.rt, this.rayA, this.rayB, ...this.mips].forEach((t) => t.dispose());
    [this.bright, this.down, this.up, this.mask, this.smear, this.final].forEach((q) => {
      (q.material as THREE.Material).dispose();
      q.dispose();
    });
  }
}

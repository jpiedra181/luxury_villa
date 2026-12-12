import { isMinimal } from '../core/device';
import {
  BackSide, Color, CubeCamera, HalfFloatType, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3,
  WebGLCubeRenderTarget, type Texture, type WebGLRenderer,
} from 'three';

/**
 * Procedural sky, one model for both:
 *  - the visible dome (background): zenith → horizon gradient + soft sun glow; below the horizon it stays close to the
 *    horizon colour so the plot edge melts into the haze (fog colour = horizon);
 *  - the environment (PMREM, reflections + IBL of non-lightmapped props): same hues, 70 % saturated, at the fixed
 *    radiance calibration of the old static gradient (level per hour = scene.environmentIntensity), real ground below.
 * `set()` stores the hour's colours; `flush()` (once per frame) re-renders the 256² cube + PMREM only if they changed.
 */
export interface Sky {
  environment: Texture;
  dome: Mesh;
  set(p: SkyState): void;
  /** `still`: the picture stands still (phones only redraw the reflections then) */
  flush(time: number, still?: boolean): void;
}

export interface SkyState {
  zenith: Color; horizon: Color; sunDir: Vector3; sunColor: Color;
  /** sun glow strength (≈ sun intensity, 0 below the horizon) */
  glow: number;
  /** visible sky level (the picture's exposure is set for the house: the sky is held back, as a graduated filter would) */
  level: number;
  /** 0 day … 1 night (stars) */
  night: number;
  /** visible disc: apparent radius (rad) and strength */
  disc: number; discK: number;
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  #ifdef DOME
  gl_Position.z = gl_Position.w; // on the far plane, behind everything
  #endif
}`;

const FRAG = /* glsl */ `
uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uGnd; uniform vec3 uSunDir; uniform vec3 uSunCol;
uniform float uGlow; uniform float uGndFall; uniform float uLevel; uniform float uNight; uniform float uTime; uniform float uDisc; uniform float uDiscK;
varying vec3 vDir;
#ifdef DOME
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
#ifndef FBM_N
#define FBM_N 5
#endif
float fbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < FBM_N; i ++ ) { s += a * vn( p ); p = mat2( 1.6, 1.2, -1.2, 1.6 ) * p; a *= 0.5; } return s; }
#endif
void main() {
  vec3 d = normalize( vDir );
  float y = d.y;
  vec3 c = y >= 0.0 ? mix( uHor, uZen, pow( y, 0.75 ) ) : mix( uHor, uGnd, clamp( -y * uGndFall, 0.0, 1.0 ) );
  float s = max( dot( d, uSunDir ), 0.0 );
  float above = smoothstep( -0.08, 0.04, y );
  // halo + wide warm band along the horizon around the sun azimuth
  c += uSunCol * uGlow * above * ( 0.9 * pow( s, 24.0 ) + 0.18 * pow( s, 4.0 ) + 0.10 * pow( s, 2.0 ) * pow( 1.0 - abs( y ), 6.0 ) );
  #ifdef DOME
  if ( y > 0.0 ) {
    // high cirrus: stretched noise on a plane overhead, thinner towards the horizon; lit by the sun behind / beside it
    vec2 q = d.xz / ( y + 0.16 );
    vec2 w = vec2( fbm( q * 0.7 + uTime * 0.004 ), fbm( q * 0.7 + 7.3 ) ) - 0.5;
    float n = fbm( vec2( q.x * 0.55 + q.y * 0.2, q.y * 1.5 - q.x * 0.25 ) + w * 1.6 + vec2( uTime * 0.006, 0.0 ) );
    float cl = smoothstep( 0.4, 0.72, n ) * smoothstep( 0.015, 0.22, y ) * 0.9;
    vec3 lit = mix( uHor, vec3( dot( uHor, vec3( 0.3333 ) ) ), 0.45 ) * 1.35 + uSunCol * uGlow * ( 0.10 + 0.9 * pow( s, 6.0 ) );
    c = mix( c, lit, cl * ( 1.0 - 0.82 * uNight ) );
    if ( uNight > 0.01 ) {
      vec3 sd = floor( d * 190.0 ); vec3 f = fract( d * 190.0 ) - 0.5;
      float r = h21( sd.xy + sd.z * 17.0 );
      float st = step( 0.9972, r ) * smoothstep( 0.32, 0.0, length( f ) ) * smoothstep( 0.02, 0.3, y ) * ( 0.5 + 0.5 * sin( uTime * ( 1.0 + 3.0 * r ) + r * 400.0 ) );
      c += vec3( 0.85, 0.92, 1.0 ) * st * 0.55 * uNight * ( 1.0 - cl );
    }
  }
  // the sun itself (the one of the opening screen): limb darkening, a slow surface, strips of bent air near the horizon
  if ( uDiscK > 0.001 && s > 0.9 ) {
    vec3 rt = normalize( cross( uSunDir, vec3( 0.0, 1.0, 0.0 ) ) ), ut = cross( rt, uSunDir );
    vec2 q = vec2( dot( d, rt ), dot( d, ut ) ) / ( sin( uDisc ) );
    float low = exp( - max( y, 0.0 ) / 0.06 );
    q.x += ( vn( vec2( y * 130.0, uTime * 0.9 ) ) - 0.5 ) * 0.075 * low;
    float r = length( q ), e = fwidth( r ) + 0.003;
    float disc = smoothstep( 1.0 + e, 1.0 - e, r );
    c += uSunCol * uDiscK * ( 0.62 * exp( - max( r - 1.0, 0.0 ) * 2.6 ) + 0.16 * exp( - r * 0.62 ) ) * above;
    if ( disc > 0.0 ) {
      float mu = sqrt( max( 0.0, 1.0 - r * r ) );
      vec2 sp = q / ( 0.55 + 0.6 * mu );
      float g = fbm( sp * 5.0 + vec2( uTime * 0.05, - uTime * 0.03 ) + 2.0 * fbm( sp * 2.2 - uTime * 0.04 ) );
      vec3 core = mix( vec3( 2.6, 0.4, 0.01 ), vec3( 9.0, 4.2, 0.8 ), pow( mu, 0.8 ) );
      core *= mix( vec3( 0.8, 0.3, 0.1 ), vec3( 1.0 ), smoothstep( - 0.95, 0.55, q.y ) ) * ( 0.84 + 0.5 * ( g - 0.5 ) );
      c = mix( c, core * ( 0.4 + 1.5 * uDiscK ), disc * min( 1.0, uDiscK * 1.4 ) );
    }
  }
  c *= uLevel;
  #endif
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const uniforms = () => ({
  uZen: { value: new Color() }, uHor: { value: new Color() }, uGnd: { value: new Color() },
  uSunDir: { value: new Vector3(0, 1, 0) }, uSunCol: { value: new Color() }, uGlow: { value: 0 }, uGndFall: { value: 1 }, uLevel: { value: 1 }, uNight: { value: 0 }, uTime: { value: 0 }, uDisc: { value: 0.1 }, uDiscK: { value: 0 },
});

// env calibration (linear radiance at environmentIntensity = 1, see villa.ts `env`): old static gradient levels
const ENV_ZEN_LUM = lum(new Color('#7fa6d9').multiplyScalar(0.55));
const ENV_HOR_LUM = lum(new Color('#e3e9ee').multiplyScalar(0.6));
const ENV_GND = new Color('#6f6a58').multiplyScalar(0.25);
const ENV_GLOW = 0.12;
const DOME_GLOW = 0.35;

function lum(c: Color): number { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
const ENV_SAT = 0.7;
/** hue of `src` (saturation x ENV_SAT) at luminance `l` */
function hueAt(dst: Color, src: Color, l: number): Color {
  const L = Math.max(lum(src), 1e-5);
  dst.copy(src).multiplyScalar(1 / L);
  const k = 1 - ENV_SAT;
  dst.r = k + ENV_SAT * dst.r; dst.g = k + ENV_SAT * dst.g; dst.b = k + ENV_SAT * dst.b;
  return dst.multiplyScalar(l / Math.max(lum(dst), 1e-5));
}

export function createSky(gl: WebGLRenderer, weak = false): Sky {
  const geo = new SphereGeometry(1, 64, 32);
  const domeMat = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: uniforms(), side: BackSide, depthWrite: false, defines: weak ? { DOME: '', FBM_N: isMinimal() ? 2 : 3 } : { DOME: '' },
  });
  const envMat = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: uniforms(), side: BackSide, depthWrite: false });
  envMat.uniforms.uGnd.value.copy(ENV_GND);
  envMat.uniforms.uGndFall.value = 6;
  domeMat.uniforms.uGndFall.value = 1.5;

  const dome = new Mesh(geo, domeMat);
  dome.frustumCulled = false;
  // after the opaque scene, on the far plane: only the pixels where the sky shows are shaded (drawn first, the clouds were computed for the
  // whole screen and then covered)
  dome.renderOrder = 1000;
  dome.onBeforeRender = (_r, _s, cam) => { dome.position.copy(cam.position); dome.updateMatrixWorld(); };

  const envScene = new Scene();
  envScene.add(new Mesh(geo, envMat));
  const cubeRT = new WebGLCubeRenderTarget(weak ? 64 : 256, { type: HalfFloatType });
  const cubeCam = new CubeCamera(0.1, 10, cubeRT);
  const pmrem = new PMREMGenerator(gl);
  let target: WebGLCubeRenderTarget | null = null;
  const render = (): void => {
    cubeCam.update(gl, envScene);
    target = pmrem.fromCubemap(cubeRT.texture, target);
  };
  render();
  const env = target!.texture;

  let dirty = true;
  let lastEnv = -1;
  const g = new Color();
  return {
    environment: env,
    dome,
    set(p) {
      const du = domeMat.uniforms, eu = envMat.uniforms;
      du.uZen.value.copy(p.zenith); du.uHor.value.copy(p.horizon);
      du.uGnd.value.copy(p.horizon).multiplyScalar(0.8);
      du.uSunDir.value.copy(p.sunDir); du.uSunCol.value.copy(p.sunColor); du.uGlow.value = p.glow * DOME_GLOW;
      du.uLevel.value = p.level; du.uNight.value = p.night; du.uDisc.value = p.disc; du.uDiscK.value = p.discK;
      hueAt(eu.uZen.value, p.zenith, ENV_ZEN_LUM);
      hueAt(eu.uHor.value, p.horizon, ENV_HOR_LUM);
      eu.uSunDir.value.copy(p.sunDir);
      eu.uSunCol.value.copy(hueAt(g, p.sunColor, 1)); eu.uGlow.value = p.glow * ENV_GLOW;
      dirty = true;
    },
    flush(time, still = true) {
      domeMat.uniforms.uTime.value = time;
      // the reflections follow the hour in steps (cube + PMREM every frame of a scroll cost more than the whole scene saves)
      if (!dirty || time - lastEnv < (weak ? (still ? 0.4 : 2) : 0.14)) return; // prefiltering is 256 samples per texel: a visible hitch on a phone
      dirty = false;
      lastEnv = time;
      render();
    },
  };
}

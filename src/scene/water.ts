import { json, take } from '../core/net';
import {
  AddEquation, Box3, BufferAttribute, BufferGeometry, Color, CubeTexture, CustomBlending, DataTexture, FramebufferTexture, Frustum, HalfFloatType,
  LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshPhysicalMaterial, OneFactor, PerspectiveCamera, Plane,
  RedFormat, RepeatWrapping, RGBAFormat, ShaderChunk, ShaderMaterial, SrcColorFactor, Vector2, Vector3, Vector4,
  WebGLRenderTarget, ZeroFactor, type Material, type Object3D, type Scene, type WebGLRenderer,
} from 'three';

/**
 * Pool water (replaces the glTF "Pool water" material):
 *  - surface = top faces of the water meshes only (the glTF water is a closed box);
 *  - two passes: ABSORB multiplies what is behind (pool floor) by the transmittance T·(1−F), T = exp(−σ·depth/cosθr)
 *    from a baked depth map (blender/scripts/pool_depth_bake.py); SURFACE adds reflection (BRDF specular, radiance =
 *    planar mirror or sky IBL) + in-scattered light (1−T)·(1−F) + the night pool-light glow;
 *  - waves: tileable slope map generated here, three scrolling scales;
 *  - planar mirror: scene rendered from the mirrored camera at half resolution (oblique clip at the water level),
 *    only when water is on screen, shadows reused, `hide` objects skipped (landscape trees). Off on weak devices;
 *  - probes (weak devices, instead of the mirror): with the sky alone the pool was a milky sheet, because what it really reflects
 *    from most angles is the house, and the house is darker than the sky. A handful of small cube maps taken once from the middle
 *    of the pool, one per hour of PROBE_HOURS, blended by the hour and corrected for parallax against the court's walls. They are
 *    copied from the canvas (the scene as the phone already draws it: no second set of shaders to compile), so they hold
 *    tone-mapped colour; the shader undoes the curve;
 *  - refraction (with the mirror, desktop): right before the absorb pass the frame so far (opaque + earlier
 *    transparents) is copied to a texture; ABSORB then paints that floor, offset by wave slope × depth / view
 *    distance, × T·(1−F) (blend switched from multiply to replace at runtime, no recompile);
 *  - caustics on the "Pool tiles" (underwater) surfaces: the sun term is modulated inside three's directional light
 *    loop, so the house shadow masks them; pattern projected along the refracted sun ray.
 */
export interface Water {
  /** per frame, before the main render */
  update(gl: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, time: number): void;
  /** per hour: direction TO the sun (world), sun strength 0..1 for caustics, lamps ramp 0..1 */
  setLight(sunDir: Vector3, sun: number, lamps: number): void;
  /** light-space hours (time.ts) the probes are taken at; empty with the mirror */
  probeHours: number[];
  /** take the probe of hour `t`: the scene must be lit for it, drawn straight to the canvas, `exposure` = the renderer's. Leaves the canvas dirty */
  capture(gl: WebGLRenderer, scene: Scene, t: number, exposure: number): void;
  /** per hour: which probes to blend */
  setHour(t: number): void;
  /** give up the mirror and the refraction (the scene drawn twice): the water then reflects the sky alone */
  lighten(): void;
  /** …and back */
  restore(): void;
  meshes: Mesh[];
}

interface DepthMeta { dims: [number, number]; min: [number, number]; size: [number, number]; level: number }

/** absorption per metre (red goes first → turquoise over white tiles, blue at the deep end) */
const SIGMA = new Vector3(0.42, 0.075, 0.05);
const SCATTER = new Color(0.035, 0.17, 0.2);           // in-scatter albedo
const GLOW = new Color(0.0, 0.16, 0.6);                // night pool lights (Blender: Area lights 0, 0.26, 1)
const WAVE_AMP = 0.075;
const MIRROR_SCALE = 0.5;
/** m from the pool box: farther (hero, facade through two glazings) the sky IBL is indistinguishable */
const MIRROR_DIST = 16;
const IOR = 1.333;
/** refraction strength (screen offset per unit slope·depth / view distance) */
const REFR_K = 3.0;
/** probes: light-space hours (dawn, noon, late afternoon, sunset, dusk, night), face size, where from, and the box the court is taken
 *  for (kitchen glazing z -2.7, living glazing x 7; open garden on the other sides) */
const PROBE_HOURS = [0, 0.4, 0.62, 0.8, 0.9, 1];
const PROBE_SIZE = 256;
const PROBE_AT = new Vector3(-3, 0, -11.5);
const PROBE_MIN = new Vector3(-60, 0, -70), PROBE_MAX = new Vector3(7, 45, -2.7);

const PARS = /* glsl */ `
uniform sampler2D uWave; uniform float uTime; uniform float uWaveAmp;
uniform sampler2D uDepth; uniform vec4 uDepthRect; uniform float uLevel; uniform vec3 uSigma;
uniform sampler2D uRefr; uniform float uRefrOn; uniform float uRefrAspect;
varying vec3 vWWorld;
varying vec4 vClip;
vec2 waveSlope( vec2 p ) {
	vec2 s = ( texture2D( uWave, p * 0.13 + uTime * vec2( 0.011, 0.006 ) ).xy - 0.5 ) * 1.2
	       + ( texture2D( uWave, p * 0.31 + uTime * vec2( -0.009, 0.015 ) ).xy - 0.5 ) * 0.8
	       + ( texture2D( uWave, p * 0.83 + uTime * vec2( 0.024, -0.017 ) ).xy - 0.5 ) * 0.45;
	return s * uWaveAmp;
}
float waterDepth( vec2 p ) { return texture2D( uDepth, ( p - uDepthRect.xy ) * uDepthRect.zw ).r * 2.55; }
// transmittance along the refracted view ray down to the floor, and Schlick Fresnel (water F0 = 0.02)
void waterOptics( vec3 n, vec3 v, float depth, out vec3 T, out float F ) {
	float cv = clamp( dot( n, v ), 0.0, 1.0 );
	float cr = sqrt( 1.0 - ( 1.0 - cv * cv ) / ${(IOR * IOR).toFixed(4)} );
	T = exp( -uSigma * depth / max( cr, 0.25 ) );
	F = 0.02 + 0.98 * pow( 1.0 - cv, 5.0 );
}
`;

const ABSORB_VERT = /* glsl */ `
varying vec3 vWWorld;
varying vec4 vClip;
void main() {
	vec4 w = modelMatrix * vec4( position, 1.0 );
	vWWorld = w.xyz;
	gl_Position = projectionMatrix * viewMatrix * w;
	vClip = gl_Position;
}`;
const ABSORB_FRAG = /* glsl */ `
${PARS}
void main() {
	vec2 s = waveSlope( vWWorld.xz );
	vec3 n = normalize( vec3( -s.x, 1.0, -s.y ) );
	vec3 v = normalize( cameraPosition - vWWorld );
	vec3 T; float F;
	float depth = waterDepth( vWWorld.xz );
	waterOptics( n, v, depth, T, F );
	if ( uRefrOn > 0.5 ) {
		// the floor seen through the waves: screen offset grows with slope and depth, shrinks with distance
		vec2 uv = vClip.xy / vClip.w * 0.5 + 0.5;
		vec2 off = s * min( depth, 1.8 ) * ${REFR_K.toFixed(2)} / max( vClip.w, 1.0 );
		vec3 floorCol = texture2D( uRefr, clamp( uv + off * vec2( 1.0, uRefrAspect ), 0.001, 0.999 ) ).rgb;
		gl_FragColor = vec4( floorCol * T * ( 1.0 - F ), 1.0 );   // blend: replace
	} else {
		gl_FragColor = vec4( T * ( 1.0 - F ), 1.0 );   // blend: dst * src
	}
}`;

const SURF_VERT = /* glsl */ `
	vWWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`;
const SURF_PARS = PARS + /* glsl */ `
uniform sampler2D uMirror; uniform mat4 uMirrorMatrix; uniform float uMirrorOn; uniform vec3 uGlow;
uniform samplerCube uProbeA; uniform samplerCube uProbeB; uniform vec3 uProbeK; uniform float uProbeOn;
uniform vec3 uProbePos; uniform vec3 uProbeMin; uniform vec3 uProbeMax;
vec2 wSlope;
vec3 wUnder = vec3( 0.0 );
// a probe holds what the canvas showed: AgX at the exposure of its hour. Back to radiance: three's contrast curve inverted by Newton
// (its inset / outset matrices only move the saturation a little: skipped), then out of the log range
vec3 probeRadiance( vec3 v, float gain ) {
	vec3 y = clamp( v, 0.003, 0.985 ), x = sqrt( y );
	for ( int i = 0; i < 5; i ++ ) {
		vec3 x2 = x * x, x4 = x2 * x2;
		vec3 f = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232 - y;
		vec3 d = 93.0 * x4 * x - 200.7 * x4 + 127.84 * x2 * x - 20.604 * x2 + 0.8596 * x + 0.1191;
		x = clamp( x - f / max( d, 0.08 ), 0.0, 1.0 );
	}
	return exp2( x * 16.5 - 12.47393 ) * gain;
}
`;
const SURF_NORMAL = /* glsl */ `
	wSlope = waveSlope( vWWorld.xz );
	normal = normalize( ( viewMatrix * vec4( normalize( vec3( -wSlope.x, 1.0, -wSlope.y ) ), 0.0 ) ).xyz );
`;
const SURF_RADIANCE = /* glsl */ `
	{
		vec3 wRad = iblRadiance;
		if ( uMirrorOn > 0.5 ) {
			vec4 mp = uMirrorMatrix * vec4( vWWorld + vec3( wSlope.x, 0.0, wSlope.y ) * 0.6, 1.0 );
			wRad = texture2DProj( uMirror, mp ).rgb;
		} else if ( uProbeOn > 0.5 ) {
			vec3 wD = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
			wD.y = max( abs( wD.y ), 0.02 );
			vec3 wL = wD;
			if ( all( greaterThan( vWWorld, uProbeMin ) ) && all( lessThan( vWWorld, uProbeMax ) ) ) {
				// where the reflected ray meets the walls of the court, seen from where the probe was taken
				vec3 wT = ( mix( uProbeMin, uProbeMax, step( 0.0, wD ) ) - vWWorld ) / wD;
				wL = vWWorld + wD * min( wT.x, min( wT.y, wT.z ) ) - uProbePos;
			}
			wRad = mix( probeRadiance( textureCube( uProbeA, wL ).rgb, uProbeK.x ), probeRadiance( textureCube( uProbeB, wL ).rgb, uProbeK.y ), uProbeK.z );
		}
		radiance += wRad;
	}
`;
const SURF_OUT = /* glsl */ `
	{
		vec3 T; float F;
		waterOptics( normal, geometryViewDir, waterDepth( vWWorld.xz ), T, F );
		float scatter = ( 1.0 - dot( T, vec3( 0.3333 ) ) ) * ( 1.0 - F );
		// what this layer is added to (see SURF_TONE): the tiled floor through the water, lit like the surface (its diffuse light / the
		// scatter albedo = the irradiance; pale blue tiles)
		wUnder = T * ( 1.0 - F ) * ( vec3( 0.5, 0.62, 0.66 ) * dot( totalDiffuse, vec3( 2.47 ) ) + uGlow * 6.0 );   // + the floor under the pool lights at night
		gl_FragColor = vec4( totalSpecular + ( totalDiffuse + uGlow ) * scatter, 1.0 );   // blend: dst + src
	}
`;

// Straight to the canvas (phones): the layer is ADDED to a picture that is already tone-mapped and encoded, and AgX is close to a log
// curve: tone-mapped on its own, 3 % of sky comes out as a third of white (the "milky" pool of `mid` / `low`). What is added instead
// is what the layer changes in the picture, over an estimate of what lies under it.
const SURF_TONE = /* glsl */ `
	#ifdef TONE_MAPPING
	gl_FragColor.rgb = max( linearToOutputTexel( vec4( toneMapping( wUnder + gl_FragColor.rgb ), 1.0 ) ).rgb - linearToOutputTexel( vec4( toneMapping( wUnder ), 1.0 ) ).rgb, 0.0 );
	#else
	#include <colorspace_fragment>
	#endif
`;

const CAUSTIC_VERT = /* glsl */ `
	vCauWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`;
const CAUSTIC_PARS = /* glsl */ `
uniform float uCauTime; uniform float uCauOn; uniform vec2 uCauShift; uniform float uCauLevel;
varying vec3 vCauWorld;
vec2 cauHash( vec2 p ) { p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ); return fract( sin( p ) * 43758.5453 ); }
// distance to the nearest Voronoi cell border (0 on the border), feature points orbiting in time
float cauEdge( vec2 x, float t ) {
	vec2 n = floor( x ), f = fract( x );
	float d1 = 8.0, d2 = 8.0;
	for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) {
		vec2 g = vec2( float( i ), float( j ) );
		vec2 o = 0.5 + 0.42 * sin( t + 6.2831 * cauHash( n + g ) );
		vec2 r = g + o - f;
		float d = dot( r, r );
		if ( d < d1 ) { d2 = d1; d1 = d; } else if ( d < d2 ) { d2 = d; }
	}
	return sqrt( d2 ) - sqrt( d1 );
}
float causticGain() {
	float below = smoothstep( uCauLevel - 0.03, uCauLevel - 0.15, vCauWorld.y );
	if ( below * uCauOn <= 0.0 ) return 1.0;
	vec2 p = vCauWorld.xz + uCauShift * ( uCauLevel - vCauWorld.y );   // where this point's sunlight entered the water
	// domain warp: Voronoi borders are straight, caustics are curved filaments
	p += 0.32 * vec2( sin( p.y * 1.7 + uCauTime * 0.45 ), sin( p.x * 1.3 - uCauTime * 0.38 ) );
	p += 0.12 * vec2( sin( p.y * 4.1 - uCauTime * 0.7 ), sin( p.x * 3.7 + uCauTime * 0.6 ) );
	float e = min( cauEdge( p * 2.1, uCauTime * 0.8 ), cauEdge( p * 3.0 + 3.7, -uCauTime * 0.6 ) );
	float c = pow( 1.0 - smoothstep( 0.0, 0.2, e ), 2.4 );
	return mix( 1.0, 0.55 + 1.7 * c, below * uCauOn );
}
`;

export async function createWater(root: Object3D, opts: { mirror: boolean; hide: Object3D[] }, base = '/textures/'): Promise<Water | null> {
  const sources: Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof Mesh && /water/i.test((o.material as Material).name)) sources.push(o);
  });
  if (!sources.length) return null;
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();   // water meshes are added under `root`, geometry in root space
  const [meta, buf] = await Promise.all([json<DepthMeta>(base + 'pooldepth.json'), take(base + 'pooldepth.bin')]);
  if (!meta || !buf) return null;
  const data = new Uint8Array(buf);
  if (data.length !== meta.dims[0] * meta.dims[1]) return null; // stale / truncated bake
  const depth = new DataTexture(data, meta.dims[0], meta.dims[1], RedFormat);
  depth.magFilter = depth.minFilter = LinearFilter; depth.unpackAlignment = 1; depth.needsUpdate = true;
  const level = meta.level;

  const shared = {
    uWave: { value: waveTexture(128) }, uTime: { value: 0 }, uWaveAmp: { value: WAVE_AMP },
    uDepth: { value: depth },
    uDepthRect: { value: new Vector4(meta.min[0], meta.min[1], 1 / meta.size[0], 1 / meta.size[1]) },
    uLevel: { value: level }, uSigma: { value: SIGMA },
    uRefr: { value: null as FramebufferTexture | null }, uRefrOn: { value: 0 }, uRefrAspect: { value: 1 },
  };

  // --- planar mirror
  const rt = new WebGLRenderTarget(2, 2, { type: HalfFloatType });
  const mirrorCam = new PerspectiveCamera();
  const mirrorMatrix = new Matrix4();
  const surfUniforms = {
    ...shared, uMirror: { value: rt.texture }, uMirrorMatrix: { value: mirrorMatrix }, uMirrorOn: { value: 0 }, uGlow: { value: new Color() },
    uProbeA: { value: null as CubeTexture | null }, uProbeB: { value: null as CubeTexture | null }, uProbeK: { value: new Vector3(1, 1, 0) }, uProbeOn: { value: 0 },
    uProbePos: { value: PROBE_AT.clone().setY(level + 0.12) }, uProbeMin: { value: PROBE_MIN.clone().setY(level - 0.01) }, uProbeMax: { value: PROBE_MAX },
  };

  const absorb = new ShaderMaterial({
    vertexShader: ABSORB_VERT, fragmentShader: ABSORB_FRAG, uniforms: shared, transparent: true, depthWrite: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: ZeroFactor, blendDst: SrcColorFactor,
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  });
  absorb.name = 'water-absorb';
  const surface = new MeshPhysicalMaterial({
    color: SCATTER, roughness: 0.05, metalness: 0, ior: IOR, transparent: true, depthWrite: false, fog: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  });
  surface.name = 'water-surface';
  const radianceLine = 'radiance += iblRadiance;';
  surface.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, surfUniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + SURF_VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + SURF_PARS)
      .replace('#include <normal_fragment_maps>', SURF_NORMAL)
      .replace('#include <lights_fragment_maps>', ShaderChunk.lights_fragment_maps.replace(radianceLine, SURF_RADIANCE))
      .replace('#include <opaque_fragment>', SURF_OUT)
      .replace('#include <tonemapping_fragment>', SURF_TONE)
      .replace('#include <colorspace_fragment>', '');
  };
  surface.customProgramCacheKey = () => 'villa-water-v3';

  // --- refraction: copy the frame so far right before the first absorb mesh draws (once per frame)
  let refrTex: FramebufferTexture | null = null;
  let refrFrame = -1;
  const refrAllowed = opts.mirror && !new URLSearchParams(location.search).has('norefr'); // debug: ?norefr
  const refract = (gl: WebGLRenderer, wanted: boolean): void => {
    const frame = gl.info.render.frame;
    if (frame === refrFrame) return;
    refrFrame = frame;
    const target = gl.getRenderTarget();
    // only into the composer's half-float buffer (formats must match); otherwise fall back to the multiply blend
    const ok = wanted && refrAllowed && !!target && target.texture.type === HalfFloatType;
    if (ok) {
      if (!refrTex || refrTex.image.width !== target.width || refrTex.image.height !== target.height) {
        refrTex?.dispose();
        refrTex = new FramebufferTexture(target.width, target.height);
        refrTex.type = HalfFloatType;
        refrTex.minFilter = refrTex.magFilter = LinearFilter;
        shared.uRefr.value = refrTex;
      }
      gl.copyFramebufferToTexture(refrTex);
      shared.uRefrAspect.value = target.width / target.height;
    }
    shared.uRefrOn.value = ok ? 1 : 0;
    absorb.blendSrc = ok ? OneFactor : ZeroFactor;
    absorb.blendDst = ok ? ZeroFactor : SrcColorFactor;
  };

  // --- is any water pixel on screen? (the frustum test says yes from the south lawn, with the whole house in front of the
  // pool: 37 mirror calls / 0.8 M tris for nothing). Hardware occlusion query around the absorb draws, read a frame later.
  let query: WebGLQuery | null = null;
  let pending = false, open = false;
  let seen = true;
  let wetFrames = 0;
  const begin = (gl: WebGLRenderer): void => {
    if (open || pending || !gl.getRenderTarget()) return;
    const c = gl.getContext() as WebGL2RenderingContext;
    query ??= c.createQuery();
    if (!query) return;
    c.beginQuery(c.ANY_SAMPLES_PASSED_CONSERVATIVE, query);
    open = true;
  };
  const end = (gl: WebGLRenderer): void => {
    if (!open) return;
    (gl.getContext() as WebGL2RenderingContext).endQuery(WebGL2RenderingContext.ANY_SAMPLES_PASSED_CONSERVATIVE);
    open = false;
    pending = true;
  };
  const poll = (gl: WebGLRenderer): void => {
    if (!pending || !query) return;
    const c = gl.getContext() as WebGL2RenderingContext;
    if (!c.getQueryParameter(query, c.QUERY_RESULT_AVAILABLE)) return;
    pending = false;
    // any pixel turns the mirror on at once; a few dry frames turn it off
    wetFrames = c.getQueryParameter(query, c.QUERY_RESULT) ? 12 : wetFrames - 1;
    seen = wetFrames > 0;
  };

  const meshes: Mesh[] = [];
  const box = new Box3();
  for (const src of sources) {
    const geo = topFaces(src.geometry as BufferGeometry, toRoot.clone().multiply(src.matrixWorld));
    if (!geo) continue;
    src.visible = false;
    const a = new Mesh(geo, absorb); a.renderOrder = 10; a.name = 'water-absorb';
    a.onBeforeRender = (gl) => { refract(gl, seen); begin(gl); };
    a.onAfterRender = (gl) => end(gl);
    const s = new Mesh(geo, surface); s.renderOrder = 11; s.name = 'water-surface';
    for (const m of [a, s]) { m.castShadow = false; m.receiveShadow = true; m.frustumCulled = true; }
    s.receiveShadow = true;
    root.add(a, s);
    meshes.push(a, s);
    geo.computeBoundingBox(); box.union(geo.boundingBox!);
  }
  // geometry is in root space; the visibility test runs against the world-space frustum.
  // (`level` is root-space too: the glTF root carries no transform, so it doubles as the world plane height.)
  box.applyMatrix4(root.matrixWorld);

  // --- caustics on the underwater tiles (materials already cloned by lightmaps.ts are patched in place)
  const cau = { uCauTime: { value: 0 }, uCauOn: { value: 0 }, uCauShift: { value: new Vector2() }, uCauLevel: { value: level } };
  const tiles = new Set<Material>();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) if (/pool tiles/i.test(m.name)) tiles.add(m);
  });
  const dirLine = 'getDirectionalLightInfo( directionalLight, directLight );';
  for (const m of tiles) {
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r);
      Object.assign(sh.uniforms, cau);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCauWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + CAUSTIC_VERT);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + CAUSTIC_PARS)
        .replace('#include <lights_fragment_begin>', 'float wCaustic = causticGain();\n' +
          ShaderChunk.lights_fragment_begin.replace(dirLine, dirLine + '\n\t\tdirectLight.color *= wCaustic;'));
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => key() + '|caustics';
    m.needsUpdate = true;
  }

  // --- per frame
  const frustum = new Frustum(), pv = new Matrix4();
  const plane = new Plane(), clip = new Vector4(), q = new Vector4();
  const camPos = new Vector3(), look = new Vector3(), target = new Vector3(), up = new Vector3();
  const N = new Vector3(0, 1, 0);
  const size = new Vector2();
  const refr = new Vector3();

  // --- probes
  const probes: { t: number; tex: CubeTexture; gain: number }[] = [];
  // the faces as a cube map wants them (three's CubeCamera, WebGL convention): +x -x +y -y +z -z; nothing is reflected from below
  const faces = ([[1, 0, 0, -1], [-1, 0, 0, -1], [0, 1, 0, 0], null, [0, 0, 1, -1], [0, 0, -1, -1]] as const).map((f) => {
    if (!f) return null;
    const c = new PerspectiveCamera(90, 1, 0.1, 500);
    c.up.set(0, f[3], f[3] ? 0 : 1);
    c.lookAt(f[0], f[1], f[2]);
    return c;
  });
  let hour = 0;
  const pickProbes = (): void => {
    if (probes.length < 2) { surfUniforms.uProbeOn.value = 0; return; }
    let i = 0;
    while (i < probes.length - 2 && hour > probes[i + 1].t) i++;
    const a = probes[i], b = probes[i + 1];
    surfUniforms.uProbeA.value = a.tex; surfUniforms.uProbeB.value = b.tex;
    surfUniforms.uProbeK.value.set(a.gain, b.gain, Math.min(1, Math.max(0, (hour - a.t) / (b.t - a.t))));
    surfUniforms.uProbeOn.value = 1;
  };
  const glTex = (gl: WebGLRenderer, t: CubeTexture): { __webglTexture: WebGLTexture | null; __webglInit: boolean } => gl.properties.get(t) as { __webglTexture: WebGLTexture | null; __webglInit: boolean };

  let mirror = opts.mirror;
  return {
    meshes,
    probeHours: opts.mirror ? [] : PROBE_HOURS,
    setHour(t) { hour = t; pickProbes(); },
    capture(gl, scene, t, exposure) {
      const c = gl.getContext() as WebGL2RenderingContext;
      gl.getDrawingBufferSize(size);
      if (Math.min(size.x, size.y) < PROBE_SIZE) return; // a canvas smaller than a face: the sky stays
      const raw = c.createTexture();
      if (!raw) return;
      const hidden = [...meshes, ...opts.hide];
      const vis = hidden.map((o) => o.visible);
      hidden.forEach((o) => (o.visible = false));
      const prevRT = gl.getRenderTarget(), vp = gl.getViewport(new Vector4()), pr = gl.getPixelRatio();
      gl.setRenderTarget(null);
      gl.setViewport(0, 0, PROBE_SIZE / pr, PROBE_SIZE / pr);
      gl.state.bindTexture(c.TEXTURE_CUBE_MAP, raw);
      c.texStorage2D(c.TEXTURE_CUBE_MAP, Math.log2(PROBE_SIZE) + 1, c.RGBA8, PROBE_SIZE, PROBE_SIZE);
      c.texParameteri(c.TEXTURE_CUBE_MAP, c.TEXTURE_MIN_FILTER, c.LINEAR_MIPMAP_LINEAR);
      c.texParameteri(c.TEXTURE_CUBE_MAP, c.TEXTURE_MAG_FILTER, c.LINEAR);
      faces.forEach((cam, i) => {
        if (!cam) return;
        cam.position.copy(surfUniforms.uProbePos.value);
        cam.updateMatrixWorld();
        gl.render(scene, cam);
        gl.state.bindTexture(c.TEXTURE_CUBE_MAP, raw);
        c.copyTexSubImage2D(c.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, 0, 0, 0, 0, PROBE_SIZE, PROBE_SIZE);
      });
      gl.state.bindTexture(c.TEXTURE_CUBE_MAP, raw);
      c.generateMipmap(c.TEXTURE_CUBE_MAP);
      gl.setViewport(vp);
      gl.setRenderTarget(prevRT);
      hidden.forEach((o, i) => (o.visible = vis[i]));
      // three only ever binds it: the texture object stands for the one made here
      const tex = new CubeTexture();
      Object.assign(glTex(gl, tex), { __webglTexture: raw, __webglInit: true });
      const old = probes.findIndex((p) => p.t === t);
      if (old >= 0) { c.deleteTexture(glTex(gl, probes[old].tex).__webglTexture); probes.splice(old, 1); }
      probes.push({ t, tex, gain: 1 / Math.max(exposure, 1e-3) });
      probes.sort((a, b) => a.t - b.t);
      pickProbes();
    },
    lighten() { mirror = false; seen = false; surfUniforms.uMirrorOn.value = 0; },
    restore() { mirror = opts.mirror; wetFrames = 12; },
    setLight(sunDir, sun, lamps) {
      // refracted sun ray (pointing down into the water), caustic pattern shift per metre of depth
      const L = refr.copy(sunDir).normalize();
      const cosI = Math.max(0.05, L.y), eta = 1 / IOR;
      const sin2T = eta * eta * (1 - cosI * cosI);
      const cosT = Math.sqrt(1 - sin2T);
      const d = new Vector3(-L.x * eta, 0, -L.z * eta); d.y = -cosT;   // refract(-L, up, eta) (tangential part scaled)
      cau.uCauShift.value.set(d.x / d.y, d.z / d.y);
      cau.uCauOn.value = sun;
      surfUniforms.uGlow.value.copy(GLOW).multiplyScalar(lamps * 0.5);
    },
    update(gl, scene, camera, time) {
      shared.uTime.value = time;
      cau.uCauTime.value = time;
      if (!mirror || !meshes.length) return;
      pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      camPos.setFromMatrixPosition(camera.matrixWorld);
      poll(gl);
      const inView = frustum.intersectsBox(box);
      if (!inView) wetFrames = 12; // unknown again: start with the mirror on when the water re-enters the view
      const on = inView && camPos.y > level + 0.05 && (seen || wetFrames > 0) && box.distanceToPoint(camPos) < MIRROR_DIST;
      surfUniforms.uMirrorOn.value = on ? 1 : 0;
      if (!on) return;
      gl.getDrawingBufferSize(size);
      const w = Math.max(2, Math.round(size.x * MIRROR_SCALE)), h = Math.max(2, Math.round(size.y * MIRROR_SCALE));
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h);

      // mirrored camera (three.js Reflector math, plane y = level)
      look.set(0, 0, -1).transformDirection(camera.matrixWorld).add(camPos);
      mirrorCam.position.set(camPos.x, 2 * level - camPos.y, camPos.z);
      target.set(look.x, 2 * level - look.y, look.z);
      up.set(0, 1, 0).transformDirection(camera.matrixWorld); up.y = -up.y;
      mirrorCam.up.copy(up);
      mirrorCam.lookAt(target);
      mirrorCam.far = camera.far;
      mirrorCam.updateMatrixWorld();
      mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
      mirrorCam.projectionMatrix.elements[8] *= -1;
      mirrorCam.projectionMatrix.elements[12] *= -1;
      mirrorMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
      // oblique near plane = water plane (nothing below the surface ends up in the reflection)
      plane.setFromNormalAndCoplanarPoint(N, target.set(0, level, 0)).applyMatrix4(mirrorCam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const e = mirrorCam.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - 0.003; e[14] = clip.w;

      const prevRT = gl.getRenderTarget();
      const prevShadow = gl.shadowMap.autoUpdate;
      gl.shadowMap.autoUpdate = false;
      const hidden = [...meshes, ...opts.hide];
      const vis = hidden.map((o) => o.visible);
      hidden.forEach((o) => (o.visible = false));
      gl.setRenderTarget(rt);
      gl.state.buffers.depth.setMask(true);
      if (!gl.autoClear) gl.clear();
      gl.render(scene, mirrorCam);
      gl.setRenderTarget(prevRT);
      hidden.forEach((o, i) => (o.visible = vis[i]));
      gl.shadowMap.autoUpdate = prevShadow;
    },
  };
}

/**
 * Upward-facing triangles at the top of the water mesh, in world space (the glTF water is a closed box).
 * Positions are read denormalized (meshopt quantization: normalized int16 + node scale) and transformed by hand.
 */
function topFaces(geo: BufferGeometry, mw: Matrix4): BufferGeometry | null {
  const p = geo.getAttribute('position');
  const idx = geo.index;
  const count = idx ? idx.count : p.count;
  const vert = (k: number, v: Vector3) => v.fromBufferAttribute(p, idx ? idx.getX(k) : k).applyMatrix4(mw);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), e = new Vector3();
  let top = -Infinity;
  for (let k = 0; k < count; k++) top = Math.max(top, vert(k, a).y);
  const out: number[] = [];
  for (let k = 0; k < count; k += 3) {
    vert(k, a); vert(k + 1, b); vert(k + 2, c);
    n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
    if (Math.abs(n.y) < 0.95 || Math.min(a.y, b.y, c.y) < top - 0.02) continue;
    if (n.y < 0) out.push(a.x, top, a.z, c.x, top, c.z, b.x, top, b.z);   // keep CCW seen from above
    else out.push(a.x, top, a.z, b.x, top, b.z, c.x, top, c.z);
  }
  if (!out.length) return null;
  const r = new BufferGeometry();
  r.setAttribute('position', new BufferAttribute(new Float32Array(out), 3));
  const nrm = new Float32Array(out.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  r.setAttribute('normal', new BufferAttribute(nrm, 3));
  return r;
}

/** Tileable slope map (RG = d/dx, d/dz of a periodic fBm height, 0.5 = flat), generated once. */
function waveTexture(n: number): DataTexture {
  const hgt = new Float32Array(n * n);
  const rnd = (i: number, j: number, s: number): number => {
    const x = Math.sin((((i % s) + s) % s) * 127.1 + (((j % s) + s) % s) * 311.7 + s * 17.3) * 43758.5453;
    return x - Math.floor(x);
  };
  const vnoise = (x: number, y: number, s: number): number => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = rnd(i, j, s), b = rnd(i + 1, j, s), c = rnd(i, j + 1, s), d = rnd(i + 1, j + 1, s);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let h = 0, amp = 1;
    for (const s of [4, 8, 16, 32]) { h += vnoise((x / n) * s, (y / n) * s, s) * amp; amp *= 0.5; }
    hgt[y * n + x] = h;
  }
  const out = new Uint8Array(n * n * 4);
  const H = (x: number, y: number) => hgt[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * 0.5 * n / 16, dz = (H(x, y + 1) - H(x, y - 1)) * 0.5 * n / 16;
    const k = (y * n + x) * 4;
    out[k] = Math.max(0, Math.min(255, Math.round((0.5 + dx * 0.5) * 255)));
    out[k + 1] = Math.max(0, Math.min(255, Math.round((0.5 + dz * 0.5) * 255)));
    out[k + 2] = 128; out[k + 3] = 255;
  }
  const t = new DataTexture(out, n, n, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

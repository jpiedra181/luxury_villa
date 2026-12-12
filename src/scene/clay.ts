import { Mesh, type Material, type MeshStandardMaterial, type Object3D, type Vector3 } from 'three';

/**
 * Signature effect (docs/BRAND.md): the villa starts as a white clay maquette lit only by the bake + sun, and its
 * materials "develop" like a photographic print as the camera descends from the hero.
 *
 * One patch chained onto every standard material (villa, props, foliage, landscape ground and trees). It swaps the
 * material *inputs* — albedo → clay (keeping a little of the original value), high roughness, no metal, no normal
 * map — so lightmaps, sun and shadows stay physically the same: the maquette is lit by the real bake.
 * The reveal is a front growing from the villa outwards (the plot takes 60 % of the sweep, the landscape the
 * rest), grainy at the edge; behind the front the print goes clay → sepia → full colour, with a thin
 * amber line on the front itself.
 * While in clay, a soft "studio" fill (neutral hemisphere, more from above) lifts the maquette above the dim peach
 * dawn; it keeps the baked occlusion (lightmap sky visibility on architecture, the skyvis volume on props, applied
 * after) and fades out with the development.
 * Glass keeps its specular (milky acrylic); the pool water is left untouched (blue acrylic over white tiles).
 * The water surface (custom) and ShaderMaterials (sky, absorption) are skipped.
 */
export interface Clay {
  /** 0 = clay maquette, 1 = materials */
  reveal: { value: number };
  /** leaves nearer than this to the lens dissolve (m): wide while flying in between the trees */
  near: { value: number };
  /** seconds (breeze in the leaves) */
  wind: { value: number };
  /** leaves that have not come out cast no shadow; true when that changed (shadow map) */
  leafShadows(): boolean;
  /** Patch meshes loaded later (deferred interior) with the same uniforms. */
  add(root: Object3D): void;
}

const CLAY = '0.88, 0.88, 0.87'; // near-neutral white plaster (linear): the dawn light warms it, a warmer base read as kraft

/** studio fill radiance (linear, ≈ the units of the sky lightmap radiance: ~0.24 at the hero) and its floor/sky ratio. Two colours,
 *  taken from the dawn it stands in: lilac from the sky behind the camera, peach from the side of the sun (a single cool grey made
 *  the model a grey lump beside an orange sun) */
const FILL = '0.215, 0.18, 0.225';
const FILL_SUN = '0.5, 0.3, 0.17';
const FILL_FLOOR = 0.5;

const VERT_PARS = /* glsl */ `varying vec3 vClayW;`;
/** a sprig opens from its branch once the wood has grown up to it, and folds back into it when the lens comes close */
const OPEN = /* glsl */ `
	{
		#ifdef USE_INSTANCING
		vec3 bw = ( modelMatrix * instanceMatrix * vec4( aBase, 1.0 ) ).xyz;
		#else
		vec3 bw = ( modelMatrix * vec4( aBase, 1.0 ) ).xyz;
		#endif
		float bx, open = smoothstep( uNear * 0.4, uNear, distance( bw, cameraPosition ) );
		clayReveal( bw, bx );
		if ( uReveal < 1.0 ) open *= smoothstep( 0.0, 3.0, clamp( bx * 5.0, 0.0, 1.0 ) * 19.0 - bw.y - 0.5 );
		transformed = mix( aBase, transformed, open );
	}
`;
const VERT = /* glsl */ `
	{
		vec4 cw = vec4( transformed, 1.0 );
		#ifdef USE_BATCHING
		cw = batchingMatrix * cw;
		#endif
		#ifdef USE_INSTANCING
		cw = instanceMatrix * cw;
		#endif
		vClayW = ( modelMatrix * cw ).xyz;
	}
`;

const REVEAL = /* glsl */ `
uniform float uReveal;
uniform float uNear;
uniform vec3 uRevealO;
float clayHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float clayNoise( vec3 x ) {
	vec3 i = floor( x ), f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( clayHash( i ), clayHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( clayHash( i + vec3( 0, 1, 0 ) ), clayHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
	            mix( mix( clayHash( i + vec3( 0, 0, 1 ) ), clayHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( clayHash( i + vec3( 0, 1, 1 ) ), clayHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// x = signed distance behind the front (in compressed units, > 0 = developed side); returns the development 0..1
float clayReveal( vec3 w, out float x ) {
	x = 1.0;
	if ( uReveal >= 1.0 ) return 1.0;
	vec3 d = w - uRevealO;
	// front units: the plot (≤ 60 m) takes 60 % of the sweep, linearly; the landscape the rest, compressed
	float r = length( vec3( d.x, d.y * 1.6, d.z ) );
	float f = r < 60.0 ? r / 100.0 : 0.6 + 0.4 * sqrt( ( r - 60.0 ) / 560.0 );
	// emulsion grain, coarser with distance (fine grain far away read as specks)
	vec3 gp = w / ( 1.0 + r / 25.0 );
	float n = clayNoise( gp * 0.45 ) * 0.65 + clayNoise( gp * 2.3 ) * 0.35;
	x = uReveal * 1.25 - 0.1 - f + ( n - 0.5 ) * 0.06;
	return smoothstep( 0.0, 0.12, x );
}
`;

const FRAG_PARS = /* glsl */ `
varying vec3 vClayW;
${REVEAL}
vec3 clayAlbedo( vec3 albedo, float r ) {
	float lum = dot( albedo, vec3( 0.2126, 0.7152, 0.0722 ) );
	vec3 clay = vec3( ${CLAY} ) * ( 0.88 + 0.12 * smoothstep( 0.0, 0.5, lum ) );
	vec3 sepia = clamp( lum * vec3( 1.25, 1.0, 0.72 ) * 1.1, 0.0, 1.0 );
	return r < 0.5 ? mix( clay, sepia, r * 2.0 ) : mix( sepia, albedo, r * 2.0 - 1.0 );
}
`;

const FRAG_ALBEDO = /* glsl */ `
	float clayX;
	float clayR = clayReveal( vClayW, clayX );
	#if defined( CLAY_LEAF ) && ! defined( CLAY_BASE )
	// leaves brushing the lens dissolve
	float clayNear = distance( vClayW, cameraPosition );
	if ( clayNear < uNear && clayHash( floor( vClayW * 40.0 ) ) > smoothstep( uNear * 0.32, uNear, clayNear ) ) discard;
	#endif
	#ifdef CLAY_PLANT
	// pot plants indoors: the walk brushes past some of them (dithered: the temporal pass makes it a fade)
	if ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) > smoothstep( 0.55, 1.5, distance( vClayW, cameraPosition ) ) ) discard;
	#endif
	#ifdef CLAY_BARK
	// the maquette is the house alone: the trees grow out of the ground as the front passes
	if ( uReveal < 1.0 && vClayW.y > clamp( clayX * 5.0, 0.0, 1.0 ) * 16.0 - 0.5 ) discard;
	// a branch in front of the lens lets it through (dithered: the temporal pass makes it a fade)
	float clayNear = distance( vClayW, cameraPosition );
	if ( clayNear < uNear && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) > smoothstep( uNear * 0.22, uNear * 0.6, clayNear ) ) discard;
	#endif
	diffuseColor.rgb = clayAlbedo( diffuseColor.rgb, clayR );
`;
const FRAG_SURFACE = /* glsl */ `
	#ifndef CLAY_KEEP_SPEC
	roughnessFactor = mix( 0.85, roughnessFactor, clayR );
	metalnessFactor *= clayR;
	#endif
`;
const FRAG_NORMAL = /* glsl */ `
	#ifndef CLAY_KEEP_SPEC
	normal = normalize( mix( nonPerturbedNormal, normal, clayR ) );
	#endif
`;
// studio fill, added to the indirect irradiance before it is resolved (props: skyvis occludes it afterwards)
const FRAG_FILL = /* glsl */ `
	#ifndef CLAY_KEEP_SPEC
	if ( clayR < 1.0 ) {
		vec3 clayN = inverseTransformDirection( normal, viewMatrix );
		vec3 clayTint = vec3( ${FILL} );
		#if NUM_DIR_LIGHTS > 0
		// wrapped round the form: faces turned to the sun's side of the sky take its colour well before the sun itself reaches them
		float claySun = saturate( dot( normal, directionalLights[ 0 ].direction ) * 0.5 + 0.5 );
		clayTint = mix( clayTint, vec3( ${FILL_SUN} ), claySun * claySun );
		#endif
		vec3 clayFill = PI * clayTint * mix( ${FILL_FLOOR.toFixed(2)}, 1.0, clayN.y * 0.5 + 0.5 ) * ( 1.0 - clayR );
		#ifdef USE_LIGHTMAP
		// open walls (half the sky ≈ 0.5) get nearly all of it; corners / under slabs stay dark
		clayFill *= mix( 0.3, 1.0, smoothstep( 0.0, 0.5, dot( lmSky, vec3( 0.2126, 0.7152, 0.0722 ) ) ) );
		#endif
		irradiance += clayFill;
	}
	#endif
`;

// sunlight through the leaves: seen against the sun they glow instead of going black
const FRAG_LEAF = /* glsl */ `
	#if defined( CLAY_LEAF ) && NUM_DIR_LIGHTS > 0
	{
		float lv = saturate( dot( - geometryViewDir, directionalLights[ 0 ].direction ) );
		vec3 through = diffuseColor.rgb * vec3( 1.15, 1.0, 0.5 );
		reflectedLight.directDiffuse += through * directionalLights[ 0 ].color * ( 0.015 + 0.2 * lv * lv * lv ) * clayR;
	}
	#endif
`;

// thin amber line on the front, constant width on screen
const FRAG_EDGE = /* glsl */ `
	if ( uReveal > 0.0 && uReveal < 1.0 ) {
		float clayW = max( fwidth( clayX ), 1e-5 );
		totalEmissiveRadiance += vec3( 1.0, 0.45, 0.12 ) * 0.6 * ( 1.0 - smoothstep( 0.6, 1.6, abs( clayX ) / clayW ) );
	}
`;

/** [hook, code, before?] — code goes after the hook unless `before` */
const HOOKS: [string, string, boolean?][] = [
  ['#include <alphahash_fragment>', FRAG_ALBEDO],
  ['#include <metalnessmap_fragment>', FRAG_SURFACE],
  ['#include <normal_fragment_maps>', FRAG_NORMAL],
  ['#include <emissivemap_fragment>', FRAG_EDGE],
  ['#include <lights_fragment_end>', FRAG_FILL, true],
  ['#include <lights_fragment_end>', FRAG_LEAF],
];

const LEAF = /lea(f|ves)|foliage|bush|ivy/i;
const BARK = /bark/i;
/** the leaves of the potted plants (one material for all of them) */
const PLANT = /^material.014$/i;

export function applyClay(roots: Object3D[], origin: Vector3): Clay {
  const uniforms = { uReveal: { value: 0 }, uRevealO: { value: origin }, uWind: { value: 0 }, uNear: { value: 2.2 } };
  const leaves: Mesh[] = [];
  const done = new Set<MeshStandardMaterial>();
  const add = (root: Object3D): void => {
    const mats = new Set<MeshStandardMaterial>();
    const sprigs = new Set<Material>(); // replanted leaves (scene/foliage.ts)
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      if (o.geometry.getAttribute('aBase')) sprigs.add(o.material as Material);
      if ((LEAF.test((o.material as Material).name ?? '') || BARK.test((o.material as Material).name ?? '')) && o.castShadow) leaves.push(o);
      for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) {
        const s = m as MeshStandardMaterial;
        if (s.isMeshStandardMaterial && s.name !== 'water-surface' && !done.has(s)) mats.add(s);
      }
    });
    for (const m of mats) {
      done.add(m);
      const keepSpec = m.transparent; // glass: only the albedo turns to clay
      const leaf = LEAF.test(m.name), bark = BARK.test(m.name), based = sprigs.has(m), plant = PLANT.test(m.name);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        Object.assign(sh.uniforms, uniforms);
        if (leaf) {
          sh.uniforms.uWind = uniforms.uWind;
          // breeze: every leaf card moves a little on its own, the crown as a whole a little more
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;' + (based ? '\nattribute vec3 aBase;\n' + REVEAL : ''))
            .replace('#include <begin_vertex>', `#include <begin_vertex>${based ? OPEN : ''}
	{
		#ifdef USE_INSTANCING
		vec3 wp = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
		float ws = 1.0 / max( 1e-4, length( instanceMatrix[ 0 ].xyz ) * length( modelMatrix[ 0 ].xyz ) );
		#else
		vec3 wp = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
		float ws = 1.0 / max( 1e-4, length( modelMatrix[ 0 ].xyz ) );
		#endif
		float gust = 0.5 + 0.5 * sin( uWind * 0.45 + wp.x * 0.06 + wp.z * 0.05 );
		vec3 wo = vec3( sin( uWind * 1.1 + wp.x * 0.35 + wp.z * 0.3 ), 0.3 * sin( uWind * 2.1 + wp.x * 1.9 ), cos( uWind * 0.9 + wp.z * 0.4 ) ) * 0.018
			+ vec3( sin( uWind * 3.7 + wp.x * 7.0 + wp.y * 5.0 ), sin( uWind * 4.3 + wp.y * 8.0 + wp.z * 6.0 ), sin( uWind * 3.1 + wp.z * 7.0 ) ) * 0.007;
		transformed += wo * ( 0.4 + gust ) * ws * smoothstep( 0.3, 2.5, wp.y );
	}`);
        }
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS)
          .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT);
        let fs = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS);
        for (const [hook, code, before] of HOOKS) {
          if (!fs.includes(hook)) throw new Error(`clay.ts: ${hook} missing (three.js changed?)`);
          fs = fs.replace(hook, before ? code + '\n' + hook : hook + '\n' + code);
        }
        sh.fragmentShader = (leaf ? '#define CLAY_LEAF\n' : '') + (based ? '#define CLAY_BASE\n' : '') + (bark ? '#define CLAY_BARK\n' : '') + (plant ? '#define CLAY_PLANT\n' : '') + (keepSpec ? '#define CLAY_KEEP_SPEC\n' : '') + fs;
      };
      const key = m.customProgramCacheKey.bind(m);
      m.customProgramCacheKey = () => key() + '|clay10' + (based ? 'o' : '') + (plant ? 'p' : '') + (keepSpec ? 's' : '') + (leaf ? 'l' : '') + (bark ? 'b' : '');
      m.needsUpdate = true;
    }
  };
  roots.forEach(add);
  let grown = true;
  return {
    reveal: uniforms.uReveal, wind: uniforms.uWind, near: uniforms.uNear, add,
    leafShadows() {
      const on = uniforms.uReveal.value > 0.45;
      if (on === grown) return false;
      grown = on;
      for (const l of leaves) l.castShadow = on;
      return true;
    },
  };
}

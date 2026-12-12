import { isWeakDevice } from '../core/device';
import { CustomBlending, DoubleSide, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, type Material, type MeshStandardMaterial } from 'three';

/**
 * Glass / water (alpha-blended): three.js multiplies the whole output, reflections included, by opacity, so glass at
 * opacity 0.15 barely reflects and the pool (0.6) looks dull at sunset. Here the output is premultiplied by hand:
 *   rgb = (diffuse + emissive) · a + specular,   a = mix(opacity, 1, fresnel)
 * i.e. reflections always at full strength (Fresnel is already in the specular BRDF), the body gets opaque at grazing
 * angles, like real glass/water. Blending ONE, ONE_MINUS_SRC_ALPHA.
 */
const CHUNK = /* glsl */ `
	{
		float gNV = saturate( dot( normal, geometryViewDir ) );
		#ifndef GLASS_EDGE
		#define GLASS_EDGE 1.0
		#endif
		float gA = mix( diffuseColor.a, GLASS_EDGE, pow( 1.0 - gNV, 5.0 ) );
		gl_FragColor = vec4( ( totalDiffuse + totalEmissiveRadiance ) * gA + totalSpecular, gA );
		#ifdef GLASS_STRAIGHT
		gl_FragColor.rgb = min( gl_FragColor.rgb / max( gA, 0.02 ), vec3( 8.0 ) );
		#endif
	}
`;

/**
 * Full bottles: solid. A bottle of oil is a lens of liquid: what shows in it is the room behind, upside-down-ish, bent and tinted by how
 * much liquid the ray crosses (Beer's law), dark towards the edges. The room comes from its reflection probe (scene/rooms.ts), so nothing
 * of the picture behind shows through: no ghost objects, no sorting. `low` tier has no probes: the light the liquid scatters stands in.
 */
const BOTTLE_CHUNK = (probes: boolean): string => /* glsl */ `
	{
		vec3 gN = inverseTransformDirection( normal, viewMatrix ), gI = - inverseTransformDirection( geometryViewDir, viewMatrix );
		float gNV = saturate( - dot( gN, gI ) ), gF = 0.04 + 0.96 * pow( 1.0 - gNV, 5.0 );
		vec3 gR = refract( gI, gN, 1.0 / 1.4 );
		vec2 gH = normalize( gN.xz + 1e-5 ), gD = normalize( gR.xz + 1e-5 );
		float gL = saturate( - dot( gH, gD ) );                 // half the chord through a round body
		vec2 gX = gH + 2.0 * gL * gD;                           // normal where the ray leaves
		vec3 gO = refract( gR, - vec3( gX.x, 0.0, gX.y ), 1.4 );
		if ( dot( gO, gO ) < 0.5 ) gO = reflect( gR, - vec3( gX.x, 0.0, gX.y ) );
		vec3 gT = pow( diffuseColor.rgb, vec3( 0.35 + 1.15 * gL ) ) * ( 0.35 + 0.65 * smoothstep( 0.0, 0.55, gNV ) );
		vec3 gS = 2.2 * totalDiffuse;
		${probes ? `vec4 gP = roomRadiance( vRpPos, normalize( gO ), 0.1 );
		if ( gP.a > 0.0 ) gS = gP.rgb;` : ''}
		gl_FragColor = vec4( ( gS * gT + 0.35 * totalDiffuse ) * ( 1.0 - gF ) + totalSpecular, 1.0 );
	}
`;
/** Drinking glasses, empty necks: clear in the middle, the wall shows at its edges (where one looks through a lot of glass) and in its reflections. */
const CLEAR_CHUNK = (probes: boolean): string => /* glsl */ `
	{
		vec3 gN = inverseTransformDirection( normal, viewMatrix ), gI = - inverseTransformDirection( geometryViewDir, viewMatrix );
		float gNV = abs( dot( gN, gI ) );
		if ( dot( gN, gI ) > 0.0 ) gN = - gN;
		float gA = mix( 0.05, 0.82, pow( 1.0 - gNV, 2.4 ) );
		vec3 gS = 0.5 * totalDiffuse;
		${probes ? `vec4 gP = roomRadiance( vRpPos, normalize( refract( gI, gN, 1.0 / 1.5 ) + 0.6 * gN * ( 1.0 - gNV ) ), 0.08 );
		if ( gP.a > 0.0 ) gS = gP.rgb * mix( 0.9, 0.55, gA );` : ''}
		gl_FragColor = vec4( gS * gA + totalSpecular, gA );
		#ifdef GLASS_STRAIGHT
		gl_FragColor.rgb = min( gl_FragColor.rgb / max( gA, 0.02 ), vec3( 8.0 ) );
		#endif
	}
`;
export const TINTED = /^(oil|beer|wine) glass/i;
const CLEAR = /^bottle glass/i;
/** light left after a few cm of it (linear) */
const LIQUID: Record<string, [number, number, number]> = { oil: [0.86, 0.62, 0.1], beer: [0.09, 0.3, 0.07], wine: [0.11, 0.14, 0.045] };

export function fresnelGlass(m: Material): void {
  const s = m as MeshStandardMaterial;
  if (!s.transparent || (s.userData as { fresnelGlass?: boolean }).fresnelGlass) return;
  s.userData.fresnelGlass = true;
  const tinted = TINTED.exec(m.name), clear = CLEAR.test(m.name), probes = !isWeakDevice();
  if (tinted) {
    s.transparent = false; s.opacity = 1; s.depthWrite = true; s.roughness = 0.04; s.metalness = 0;
    s.color.setRGB(...LIQUID[tinted[1].toLowerCase()]);
  } else {
    s.blending = CustomBlending;
    // phones tone-map in the material (core/post.ts): the curve must see the colour, not the colour × alpha → straight alpha there
    s.blendSrc = probes ? OneFactor : SrcAlphaFactor; s.blendDst = OneMinusSrcAlphaFactor;
    s.blendSrcAlpha = OneFactor; s.blendDstAlpha = OneMinusSrcAlphaFactor;
    s.premultipliedAlpha = false;
    if (clear) { s.side = DoubleSide; s.forceSinglePass = true; s.depthWrite = false; }
  }
  const prev = s.onBeforeCompile;
  s.onBeforeCompile = (sh, r) => {
    prev.call(s, sh, r);
    if (!sh.fragmentShader.includes('#include <opaque_fragment>')) return;
    // railings seen edge-on, one behind another (the stair): at grazing angles they would go opaque white
    const straight = probes ? '' : '#define GLASS_STRAIGHT\n';
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', tinted ? BOTTLE_CHUNK(probes) : clear ? straight + CLEAR_CHUNK(probes) : (/frosted/i.test(m.name) ? '#define GLASS_EDGE 0.2\n' : '') + straight + CHUNK);
  };
  const key = s.customProgramCacheKey.bind(s);
  s.customProgramCacheKey = () => key() + (tinted ? '|bottle' : clear ? '|cglass' : /frosted/i.test(m.name) ? '|frost' : '|fglass');
  s.needsUpdate = true;
}

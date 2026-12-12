import { Mesh, type Material, type MeshStandardMaterial, type Object3D } from 'three';

/**
 * Micro-relief for what the camera passes within arm's reach of (fabrics, timber, plaster, leather, stone): the textures are 1K
 * / 384 px, enough at 4 m and blurred at 1 m. A procedural height, in world space, bends the normal and breaks the roughness only
 * within a couple of metres (fades out before it could alias). No download.
 */
type Kind = 'weave' | 'grain' | 'grit' | 'hide';
const KINDS: [RegExp, Kind][] = [
  [/fabric|cover|rug|carpet|linen|blanket|pillow|\bart\b|painting|canvas/i, 'weave'], // paintings: 1 m away their picture is a blur; the canvas is not
  [/wood|oak|timber|parquet/i, 'grain'],
  [/leather|material\.013|couch/i, 'hide'],
  [/plaster|concrete|drywall|clay|stone|tiles|marble/i, 'grit'],
];
/** metres: full strength → gone */
const NEAR = 0.9, FAR = 3.4;

const PARS = /* glsl */ `
varying vec3 vDtW;
float dtH( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float dtN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( dtH( i ), dtH( i + vec2( 1, 0 ) ), f.x ), mix( dtH( i + vec2( 0, 1 ) ), dtH( i + vec2( 1, 1 ) ), f.x ), f.y ); }
`;
// height(p) with p = metres on the dominant plane
const HEIGHT: Record<Kind, string> = {
  weave: `float dtHeight( vec2 p ) { vec2 q = p * 420.0; float a = sin( q.x ) * ( 0.5 + 0.5 * sin( q.y * 0.5 ) ), b = sin( q.y ) * ( 0.5 + 0.5 * cos( q.x * 0.5 ) ); return 0.5 * max( a, b ) + 0.35 * dtN( p * 90.0 ); }`,
  grain: `float dtHeight( vec2 p ) { return dtN( vec2( p.x * 620.0, p.y * 26.0 ) ) * 0.6 + dtN( vec2( p.x * 210.0, p.y * 9.0 ) ) * 0.6; }`,
  grit: `float dtHeight( vec2 p ) { return dtN( p * 260.0 ) * 0.6 + dtN( p * 85.0 ) * 0.8; }`,
  hide: `float dtHeight( vec2 p ) { vec2 q = p * 150.0; float n = dtN( q + dtN( q * 0.6 ) * 1.5 ); return abs( n - 0.5 ) * 1.6 + 0.2 * dtN( q * 3.0 ); }`,
};
const AMP: Record<Kind, number> = { weave: 0.0011, grain: 0.0005, grit: 0.0007, hide: 0.0008 };
const ROUGH: Record<Kind, number> = { weave: 0.1, grain: 0.16, grit: 0.1, hide: 0.18 };

export function addDetail(root: Object3D): void {
  const done = new Set<Material>();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as MeshStandardMaterial[]) {
      if (done.has(m) || !m.isMeshStandardMaterial || m.transparent || /grass|leaves|bark/i.test(m.name)) continue;
      const kind = KINDS.find(([re]) => re.test(m.name))?.[1];
      if (!kind) continue;
      done.add(m);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDtW;')
          .replace('#include <project_vertex>', `#include <project_vertex>
	{ vec4 dw = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
	dw = instanceMatrix * dw;
	#endif
	vDtW = ( modelMatrix * dw ).xyz; }`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS + HEIGHT[kind])
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
	{
		float dtK = 1.0 - smoothstep( ${NEAR.toFixed(1)}, ${FAR.toFixed(1)}, distance( vDtW, cameraPosition ) );
		if ( dtK > 0.0 ) {
			vec3 gn = abs( inverseTransformDirection( nonPerturbedNormal, viewMatrix ) );
			vec2 p = gn.y > gn.x && gn.y > gn.z ? vDtW.xz : gn.x > gn.z ? vDtW.zy : vDtW.xy;
			float h = dtHeight( p );
			// screen-space gradient of the height (Mikkelsen): no tangents needed
			vec3 sx = dFdx( - vViewPosition ), sy = dFdy( - vViewPosition );
			float hx = dFdx( h ) * ${AMP[kind]}, hy = dFdy( h ) * ${AMP[kind]};
			vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
			float det = dot( sx, r1 );
			vec3 g = sign( det ) * ( hx * r1 + hy * r2 );
			normal = normalize( mix( normal, normalize( abs( det ) * normal - g ), dtK ) );
			roughnessFactor = clamp( roughnessFactor + ( h - 0.5 ) * ${ROUGH[kind]} * dtK, 0.04, 1.0 );
		}
	}`);
      };
      const key = m.customProgramCacheKey.bind(m);
      m.customProgramCacheKey = () => key() + '|dt-' + kind;
      m.needsUpdate = true;
    }
  });
}

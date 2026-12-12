import { Uniform } from 'three';
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';

/**
 * AgX tone mapping (three.js' curve, same result as ToneMappingEffect AGX at power = saturation = 1) with an optional
 * "look" applied where AgX expects it, on the log-encoded contrast curve: v^power, then saturation. Used indoors at
 * night: plain AgX is ~20 % less contrasted / saturated than the Filmic High Contrast view the interiors were lit in
 * (measured on the same linear frames, A2 2026-11-23: rmse 0.054 → 0.03 with power 1.3, saturation 1.3).
 */
const FRAG = /* glsl */ `
uniform float uExposure; uniform float uPower; uniform float uSat;
vec3 agxCurve( vec3 x ) {
	vec3 x2 = x * x, x4 = x2 * x2;
	return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
	const mat3 S2R = mat3( 0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956 );
	const mat3 R2S = mat3( 1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187 );
	const mat3 IN = mat3( 0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591,
		0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859 );
	const mat3 OUT = mat3( 1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323,
		1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405 );
	vec3 c = IN * ( S2R * ( inputColor.rgb * uExposure ) );
	c = clamp( ( log2( max( c, 1e-10 ) ) + 12.47393 ) / 16.499999, 0.0, 1.0 );
	c = pow( max( agxCurve( c ), 0.0 ), vec3( uPower ) );
	c = mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, uSat );
	c = R2S * pow( max( OUT * c, 0.0 ), vec3( 2.2 ) );
	outputColor = vec4( clamp( c, 0.0, 1.0 ), inputColor.a );
}`;

export class AgxLookEffect extends Effect {
  constructor() {
    super('AgxLookEffect', FRAG, {
      blendFunction: BlendFunction.SRC, attributes: EffectAttribute.NONE,
      uniforms: new Map([['uExposure', new Uniform(1)], ['uPower', new Uniform(1)], ['uSat', new Uniform(1)]]),
    });
  }
  set exposure(v: number) { this.uniforms.get('uExposure')!.value = v; }
  /** 0 = plain AgX … 1 = full night-interior look. */
  setLook(k: number, power: number, sat: number): void {
    this.uniforms.get('uPower')!.value = 1 + (power - 1) * k;
    this.uniforms.get('uSat')!.value = 1 + (sat - 1) * k;
  }
}

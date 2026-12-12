import { HalfFloatType, NoToneMapping, AgXToneMapping, type Scene, type PerspectiveCamera } from 'three';
import {
  EffectComposer, EffectPass, RenderPass, SMAAEffect, BloomEffect, VignetteEffect, NoiseEffect,
  BlendFunction,
} from 'postprocessing';
import type { Renderer } from './renderer';
import { AgxLookEffect } from './agxLook';
import { TaaPass } from './taa';
import { isWeakDevice } from './device';
import { view } from './viewport';

export interface Post {
  enabled: boolean;
  setEnabled(v: boolean): void;
  /** the GPU cannot keep up even at the lowest resolution: drop what costs most and shows least */
  lighten(): void;
  /** …and back */
  restore(): void;
  /** 0 outdoors … 1 indoors: the contact shadows widen in the rooms */
  indoors(k: number): void;
  render(dt: number): void;
  resize(w: number, h: number): void;
  bloom: BloomEffect;
  tone: AgxLookEffect;
  vignette: VignetteEffect;
}

/** Film chain on `high` (contact shadows, temporal antialiasing, bloom, grain); on `low`, hardware antialiasing and one full-screen pass. */
export async function createPost(r: Renderer, scene: Scene, camera: PerspectiveCamera): Promise<Post> {
  const gl = r.gl;
  const weak = isWeakDevice();
  if (weak) return direct(r, scene, camera);
  const composer = new EffectComposer(gl, { frameBufferType: HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));

  // contact shadows: what the bakes cannot know (props on floors, leaves, grass, open doors). Short radius, half resolution; the
  // temporal pass cleans its noise
  let ao: { enabled: boolean } | null = null;
  interface AoCfg { aoRadius: number; distanceFalloff: number; intensity: number }
  let aoCfg = null as AoCfg | null;
  const aoIn = new URLSearchParams(location.search).get('aoin') !== '0'; // debug: ?aoin=0 = the outdoor contact shadows indoors too
  if (!weak && !new URLSearchParams(location.search).has('noao')) {
    const { N8AOPostPass } = await import('n8ao');
    const ao1 = new N8AOPostPass(scene, camera, view.w, view.h);
    Object.assign(ao1.configuration, { aoRadius: 0.55, distanceFalloff: 0.6, intensity: 1.7, halfRes: true, depthAwareUpsampling: true, gammaCorrection: false, aoSamples: 10, denoiseSamples: 4, denoiseRadius: 8, accumulate: false });
    composer.addPass(ao1);
    ao = ao1 as unknown as { enabled: boolean };
    aoCfg = ao1.configuration as unknown as AoCfg;
  }
  const taa = weak || new URLSearchParams(location.search).has('notaa') ? null : new TaaPass(camera); // debug: ?notaa = SMAA only
  if (taa) composer.addPass(taa);
  const bloom = new BloomEffect({ intensity: 0.35, luminanceThreshold: 0.9, luminanceSmoothing: 0.2, mipmapBlur: true, levels: weak ? 5 : 7 });
  const tone = new AgxLookEffect();
  const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.45 });
  const noise = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT });
  noise.blendMode.opacity.value = 0.035; // just enough to hide banding in the sky

  composer.addPass(new EffectPass(camera, bloom, tone, vignette, noise));
  if (!taa) composer.addPass(new EffectPass(camera, new SMAAEffect()));

  const post: Post = {
    enabled: true,
    bloom,
    tone,
    vignette,
    setEnabled(v) {
      post.enabled = v;
      gl.toneMapping = v ? NoToneMapping : AgXToneMapping;
    },
    resize: (w, h) => composer.setSize(w, h, false),
    lighten() { if (ao) ao.enabled = false; },
    restore() { if (ao) ao.enabled = true; },
    indoors(k) {
      // rooms and corridors are lit by a bake with an even fill: corners, door frames and the foot of the furniture need a wider, deeper
      // occlusion than the garden to read as volume (outdoors the same radius would smear a halo round every tree trunk)
      if (!aoCfg || !aoIn) return;
      // (no wider: a wall half a metre from the lens then shows the sampling as blotches)
      aoCfg.aoRadius = 0.55 + 0.4 * k; aoCfg.distanceFalloff = 0.6 + 0.3 * k; aoCfg.intensity = 1.7 + 0.8 * k;
    },
    render(dt) {
      tone.exposure = gl.toneMappingExposure;
      if (taa && post.enabled) { taa.exposure = gl.toneMappingExposure; taa.jitter(); }
      if (post.enabled) composer.render(dt);
      else gl.render(scene, camera);
    },
  };
  r.onResize(post.resize);
  post.setEnabled(true);
  r.setRenderFn(post.render);
  return post;
}

/** Phones (Mali-G71 measured at 22 fps behind the film chain, at 60 % resolution): the scene straight to the canvas, AgX in the materials and the
 *  context's 4× antialiasing. The effects exist (app.ts grades them every frame) but draw nothing. */
function direct(r: Renderer, scene: Scene, camera: PerspectiveCamera): Post {
  const gl = r.gl;
  gl.toneMapping = AgXToneMapping;
  const post: Post = {
    enabled: false,
    bloom: new BloomEffect(),
    tone: new AgxLookEffect(),
    vignette: new VignetteEffect(),
    setEnabled() {},
    resize() {},
    lighten() {},
    restore() {},
    indoors() {},
    render() { gl.render(scene, camera); },
  };
  r.setRenderFn(post.render);
  return post;
}

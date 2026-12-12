/** The stage's own context, created with the page (a throw-away probe cost as much again): it answers what the device can do and is then
 *  handed to three.js (renderer.ts). `?nogl` forces the fallback. */
let stage: WebGL2RenderingContext | null | undefined;
export function stageContext(): WebGL2RenderingContext | null {
  if (stage !== undefined) return stage;
  try {
    const cv = document.getElementById('gl') as HTMLCanvasElement | null;
    // what three.js asks for. Antialiasing is fixed with the context, before the GPU is measured (core/device.ts): touch screens get the
    // hardware one, which `mid` / `low` draw with; on `high` the film chain has its own and this one goes unused
    stage = cv?.getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias: matchMedia('(pointer: coarse)').matches || /^(mid|low)$/.test(new URLSearchParams(location.search).get('tier') ?? ''), premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false }) ?? null;
  } catch { stage = null; }
  return stage;
}
export const hasWebGL2 = (): boolean => !new URLSearchParams(location.search).has('nogl') && !!stageContext();
export function gpuName(): string {
  const gl = stageContext();
  if (!gl) return '';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

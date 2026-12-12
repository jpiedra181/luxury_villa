import { type PerspectiveCamera, Vector3 } from 'three';
import type { CamKey } from '../content/camera';
import { portraitFov } from '../content/heroView';
import { film } from './path';

/** Plays the film (path.ts) at a film time, with a small pointer parallax on top. */
export class CameraRail {
  private pos = new Vector3();
  private dir = new Vector3();
  private tgt = new Vector3();
  private right = new Vector3();
  private up = new Vector3();
  private pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  private parallax: boolean;
  private tau = 0;
  /** Debug: fixed camera that bypasses the film (see debug.ts `?cam=`). */
  override: Pick<CamKey, 'pos' | 'target' | 'fov'> | null = null;

  constructor(private camera: PerspectiveCamera) {
    this.parallax = !matchMedia('(prefers-reduced-motion: reduce)').matches && matchMedia('(pointer: fine)').matches;
    if (this.parallax) {
      addEventListener('pointermove', (e) => {
        this.pointer.x = (e.clientX / innerWidth) * 2 - 1;
        this.pointer.y = (e.clientY / innerHeight) * 2 - 1;
      });
    }
    this.update(0);
  }

  /** `tau` = film time (s); `dt` eases the parallax (frame-rate independent) */
  update(tau: number, dt = 0): void {
    this.tau = tau;
    const c = this.camera;
    const st = film.at(tau, c.aspect < 1.2, this.pos, this.dir);
    let fov = st.fov;
    if (this.override) {
      this.pos.set(...this.override.pos);
      this.dir.set(...this.override.target).sub(this.pos).normalize();
      fov = this.override.fov;
    }
    c.position.copy(this.pos);
    if (this.parallax) {
      const k = 1 - Math.exp(-dt / 0.35);
      this.pointer.sx += (this.pointer.x - this.pointer.sx) * k;
      this.pointer.sy += (this.pointer.y - this.pointer.sy) * k;
      const par = this.override ? 0 : st.par;
      // along the view's own right / up axes; the aim point 8 m ahead stays put (an orbit, not a slide)
      this.tgt.copy(this.pos).addScaledVector(this.dir, 8);
      this.right.set(-this.dir.z, 0, this.dir.x).normalize();
      this.up.crossVectors(this.right, this.dir);
      c.position.addScaledVector(this.right, this.pointer.sx * 0.35 * par).addScaledVector(this.up, -this.pointer.sy * 0.18 * par);
      c.lookAt(this.tgt);
    } else c.lookAt(this.tgt.copy(this.pos).add(this.dir));
    fov = portraitFov(fov, c.aspect);
    if (Math.abs(c.fov - fov) > 1e-3) {
      c.fov = fov;
      c.updateProjectionMatrix();
    }
  }

  /** every frame: keeps the parallax easing alive */
  tick(dt: number): void {
    this.update(this.tau, dt);
  }
}

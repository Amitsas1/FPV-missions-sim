/**
 * The two front props as the FPV camera sees them: discs nearly edge-on,
 * coming into the picture from the left and right edges as thin blurred
 * streaks (a real FPV camera's wide lens catches them; the game's
 * rectilinear one would not, so they are drawn here, in 2D, over the 3D view).
 *
 * They sit on the line where the props' plane crosses the picture, which
 * moves with camera uptilt and field of view. A spinning prop is a soft
 * streak that gets denser with motor speed and shimmers like the camera's
 * shutter catching the blades; a stopped one is a thin blade.
 */
export class PropView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private phase = [0, 0];
  private hidden = false;

  /** Blade colour as r, g, b. Left and right props, like the mixed set in many builds. */
  colors: [string, string] = ['238, 238, 242', '246, 186, 214'];

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'props-view';
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
  }

  /**
   * @param motor motor speeds 0..1 (0 front-right, 3 front-left)
   * @param spinning armed (motors turning)
   * @param uptilt camera uptilt, degrees
   * @param hFov horizontal field of view, degrees
   */
  draw(visible: boolean, motor: readonly number[], spinning: boolean, uptilt: number, hFov: number, dt: number): void {
    if (!visible) {
      if (!this.hidden) {
        this.canvas.hidden = true;
        this.hidden = true;
      }
      return;
    }
    if (this.hidden) {
      this.canvas.hidden = false;
      this.hidden = false;
    }
    const c = this.canvas;
    const w = c.clientWidth;
    const h = c.clientHeight;
    // half resolution is plenty for something this blurry
    const cw = Math.max(1, Math.round(w / 2));
    const ch = Math.max(1, Math.round(h / 2));
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    const g = this.ctx;
    g.clearRect(0, 0, cw, ch);

    // where the props' plane (level with the lens) meets the picture: tan(uptilt) below centre
    const tanH = Math.tan((hFov * Math.PI) / 360);
    const tanV = (tanH * ch) / cw;
    const y = ch / 2 + (Math.tan((uptilt * Math.PI) / 180) / tanV) * (ch / 2);
    // a wider lens shows less of each prop
    const reach = cw * 0.16 * (110 / hFov);

    for (let side = 0; side < 2; side++) {
      const m = Math.max(0, motor[side === 0 ? 3 : 0]);
      const x = side === 0 ? 0 : cw;
      const dir = side === 0 ? 1 : -1;
      const rgb = this.colors[side];
      if (spinning && m > 0.02) {
        // aliasing between blade passes and the camera's frames: a slow, uneven shimmer
        this.phase[side] = (this.phase[side] + dt * (7 + m * 23) * (side === 0 ? 1 : 1.13)) % (Math.PI * 2);
        const shimmer = 0.78 + 0.22 * Math.sin(this.phase[side]) * Math.sin(this.phase[side] * 2.7 + 1);
        const a = Math.min(0.9, 0.55 + m * 0.45) * shimmer;
        streak(g, x - dir * reach * 0.2, y, reach * 1.2, ch * 0.022, rgb, a);
        // the near (outer) half is closer to the lens: thicker and softer
        streak(g, x - dir * reach * 0.35, y + ch * 0.004, reach * 0.8, ch * 0.04, rgb, a * 0.45);
      } else {
        // stopped: a blade lying across the edge of the picture
        g.save();
        g.fillStyle = `rgba(${rgb}, 0.95)`;
        g.beginPath();
        g.ellipse(x, y, reach * 0.75, ch * 0.007, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }
  }
}

/** A soft horizontal ellipse: a radial gradient squashed flat. */
function streak(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rgb: string, alpha: number): void {
  g.save();
  g.translate(x, y);
  g.scale(1, ry / rx);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  grad.addColorStop(0, `rgba(${rgb}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.55, `rgba(${rgb}, ${(alpha * 0.8).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, rx, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

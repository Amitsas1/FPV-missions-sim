/**
 * The best-lap ghost: the quad's position and attitude recorded 50 times a
 * second (not every physics step: a minute at 500 Hz would be too big to
 * keep in the browser), played back smoothly between samples.
 *
 * Saved compactly: 16-bit numbers, positions as centimetre steps from the
 * sample before, attitude scaled to ±32767, as base64 text.
 */
export const GHOST_HZ = 50;
/** Values per sample: x, y, z, then the quaternion x, y, z, w. */
const N = 7;
/** Longest lap kept, seconds (the ghost stops there). */
export const GHOST_MAX = 300;

export interface Pose {
  p: { x: number; y: number; z: number };
  q: { x: number; y: number; z: number; w: number };
}

export class GhostRecorder {
  private data: number[] = [];
  /** Lap time of the next sample to take. */
  private nextT = 0;

  /** Start a new lap's recording. */
  restart(): void {
    this.data = [];
    this.nextT = 0;
  }

  /** Call every physics step with the time since the lap started; keeps one pose every 1/50 s. */
  add(t: number, pose: Pose): void {
    if (t + 1e-9 < this.nextT || this.nextT > GHOST_MAX) return;
    const { p, q } = pose;
    this.data.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w);
    this.nextT += 1 / GHOST_HZ;
  }

  /** The lap so far as a ghost. */
  ghost(): Ghost {
    return new Ghost(Float32Array.from(this.data));
  }
}

export class Ghost {
  constructor(readonly samples: Float32Array) {}

  /** Seconds of flying recorded. */
  get duration(): number {
    return Math.max(0, this.samples.length / N - 1) / GHOST_HZ;
  }

  /** Where the ghost is `t` seconds into its lap (held at the ends). */
  at(t: number, out: Pose): void {
    const s = this.samples;
    const count = s.length / N;
    if (count === 0) return;
    const f = Math.min(Math.max(t * GHOST_HZ, 0), count - 1);
    const i = Math.min(Math.floor(f), count - 2);
    const k = count === 1 ? 0 : f - Math.max(i, 0);
    const a = Math.max(i, 0) * N;
    const b = count === 1 ? a : a + N;
    const lerp = (j: number): number => s[a + j] + (s[b + j] - s[a + j]) * k;
    out.p.x = lerp(0);
    out.p.y = lerp(1);
    out.p.z = lerp(2);
    // the shorter way round between the two attitudes, then normalised
    const dot = s[a + 3] * s[b + 3] + s[a + 4] * s[b + 4] + s[a + 5] * s[b + 5] + s[a + 6] * s[b + 6];
    const sign = dot < 0 ? -1 : 1;
    const q = [3, 4, 5, 6].map((j) => s[a + j] + (sign * s[b + j] - s[a + j]) * k);
    const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    out.q.x = q[0] / len;
    out.q.y = q[1] / len;
    out.q.z = q[2] / len;
    out.q.w = q[3] / len;
  }

  /** As compact text for saving. */
  encode(): string {
    const s = this.samples;
    const count = s.length / N;
    // the first position as three 32-bit centimetre values, then 16-bit steps
    const head = new Int32Array(3);
    const body = new Int16Array(count * N);
    let px = 0;
    let py = 0;
    let pz = 0;
    for (let i = 0; i < count; i++) {
      const o = i * N;
      const cx = Math.round(s[o] * 100);
      const cy = Math.round(s[o + 1] * 100);
      const cz = Math.round(s[o + 2] * 100);
      if (i === 0) {
        head.set([cx, cy, cz]);
      } else {
        body[o] = clamp16(cx - px);
        body[o + 1] = clamp16(cy - py);
        body[o + 2] = clamp16(cz - pz);
      }
      // keep the rebuilt position, so rounding never adds up
      px = i === 0 ? cx : px + body[o];
      py = i === 0 ? cy : py + body[o + 1];
      pz = i === 0 ? cz : pz + body[o + 2];
      for (let j = 3; j < N; j++) body[o + j] = clamp16(Math.round(s[o + j] * 32767));
    }
    const bytes = new Uint8Array(12 + body.byteLength);
    bytes.set(new Uint8Array(head.buffer), 0);
    bytes.set(new Uint8Array(body.buffer), 12);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  /** From text made by encode(); null if it isn't one. */
  static decode(text: string): Ghost | null {
    try {
      const bin = atob(text);
      if (bin.length < 12 || (bin.length - 12) % (N * 2) !== 0) return null;
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const head = new Int32Array(bytes.buffer.slice(0, 12));
      const body = new Int16Array(bytes.buffer.slice(12));
      const count = body.length / N;
      const out = new Float32Array(count * N);
      let [px, py, pz] = head;
      for (let i = 0; i < count; i++) {
        const o = i * N;
        if (i > 0) {
          px += body[o];
          py += body[o + 1];
          pz += body[o + 2];
        }
        out[o] = px / 100;
        out[o + 1] = py / 100;
        out[o + 2] = pz / 100;
        for (let j = 3; j < N; j++) out[o + j] = body[o + j] / 32767;
      }
      return new Ghost(out);
    } catch {
      return null;
    }
  }
}

function clamp16(v: number): number {
  return Math.max(-32768, Math.min(32767, v));
}

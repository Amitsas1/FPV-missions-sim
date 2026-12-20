/**
 * Game sounds, made in code with Web Audio (no sound files). Browsers only
 * let a page make sound after a tap, click or key press, so the first one
 * of those turns sound on.
 */
export class Sounds {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  enabled = true;

  constructor() {
    const unlock = (): void => this.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { capture: true, passive: true });
  }

  /** Start (or resume) audio; call from a click or key press. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        // half a second of white noise, reused by every pop
        const n = Math.floor(this.ctx.sampleRate * 0.5);
        this.noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  /**
   * A balloon popping: a sharp crack of noise and a short low thump.
   * `size` 1 for a big balloon, smaller for small ones (a higher, shorter pop).
   */
  pop(size = 1, volume = 1): void {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || !this.noise || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.9 * volume;
    out.connect(ctx.destination);

    // the crack: noise through a band-pass, gone in about 0.1 s
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1800 / Math.sqrt(size);
    band.Q.value = 0.7;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 * Math.sqrt(size));
    src.connect(band).connect(env).connect(out);
    src.start(t, Math.random() * 0.3);
    src.stop(t + 0.2);

    // the thump: a quick falling tone
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180 / Math.sqrt(size), t);
    osc.frequency.exponentialRampToValueAtTime(60, t + 0.08);
    const env2 = ctx.createGain();
    env2.gain.setValueAtTime(0.0001, t);
    env2.gain.exponentialRampToValueAtTime(0.6, t + 0.003);
    env2.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(env2).connect(out);
    osc.start(t);
    osc.stop(t + 0.12);
    // tidy up when done
    osc.onended = () => out.disconnect();
  }

  /** Ring tag: a quick rising two-note chirp when you score, a falling buzz when you're scored on. */
  tag(good: boolean): void {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = good ? 'triangle' : 'sawtooth';
    const notes = good ? [660, 990] : [300, 200];
    osc.frequency.setValueAtTime(notes[0], t);
    osc.frequency.setValueAtTime(notes[1], t + 0.08);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(good ? 0.25 : 0.15, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(env).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.22);
    osc.onended = () => env.disconnect();
  }
}

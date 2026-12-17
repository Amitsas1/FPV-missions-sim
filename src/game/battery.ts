/**
 * A 6S LiPo flight pack, as the flight controller's voltage and current
 * sensors see it.
 *
 * Current comes from how fast the motors spin (which follows the pilot's
 * throttle and sticks through the flight controller): a prop's power grows
 * with about the cube of its speed, so hover takes ~12 A and a full-throttle
 * punch ~120 A. Spinning a motor up costs a burst of extra current on top.
 *
 * Voltage is the pack's resting voltage for its charge left, minus the sag:
 * an instant drop over the internal resistance (I × R) plus a slower one
 * (polarisation) that builds over a second or two of hard flying and
 * recovers the same way after you let off. The resistance grows as the
 * pack empties, so a tired pack sags harder.
 *
 * The motors' top speed follows the voltage, so their thrust follows its
 * square (powerScale): a sagging or tired pack has less punch and needs more
 * throttle to hover. When the pack is empty, or collapses under load below
 * the cutoff, the power goes (`dead`) and the quad falls out of the sky.
 */
export interface BatteryConfig {
  /** Cells in series (6S). */
  cells: number;
  /** Capacity, mAh. */
  capacity: number;
  /** Total current of all four motors at full speed, amps. */
  maxCurrent: number;
  /** Current ∝ motor speed ^ this (prop power ~ speed³, a bit less in practice). */
  currentExponent: number;
  /** Extra amps per (motor speed per second) while a motor spins up. */
  spinUpCurrent: number;
  /** Flight controller, VTX and camera, amps. */
  baseCurrent: number;
  /** Instant internal resistance of the whole pack (cells + wires + connector), ohms. */
  resistance: number;
  /** Slow (polarisation) resistance, ohms, and its time constant, seconds. */
  slowResistance: number;
  slowTau: number;
  /** Warning thresholds, volts per cell (under load). */
  lowCell: number;
  criticalCell: number;
  /** Cell voltage under load at which the motors give their full rated thrust (more is capped). */
  fullPowerCell: number;
  /** Under this cell voltage under load for `cutoffTime` seconds the pack collapses and the power goes. */
  cutoffCell: number;
  cutoffTime: number;
}

export const DEFAULT_BATTERY: BatteryConfig = {
  cells: 6,
  capacity: 1300,
  maxCurrent: 120,
  currentExponent: 2.4,
  spinUpCurrent: 0.5,
  baseCurrent: 0.6,
  resistance: 0.024,
  slowResistance: 0.008,
  slowTau: 1.5,
  lowCell: 3.5,
  criticalCell: 3.3,
  fullPowerCell: 3.8,
  cutoffCell: 2.8,
  cutoffTime: 0.3,
};

/** LiPo resting voltage per cell by charge left (0 empty … 1 full). */
const OCV: readonly [number, number][] = [
  [0, 3.27],
  [0.05, 3.5],
  [0.1, 3.6],
  [0.2, 3.7],
  [0.3, 3.75],
  [0.4, 3.79],
  [0.5, 3.83],
  [0.6, 3.87],
  [0.7, 3.92],
  [0.8, 3.98],
  [0.9, 4.07],
  [1, 4.2],
];

export function restingCellVoltage(charge: number): number {
  const c = Math.min(1, Math.max(0, charge));
  for (let i = 1; i < OCV.length; i++) {
    const [c1, v1] = OCV[i];
    if (c <= c1) {
      const [c0, v0] = OCV[i - 1];
      return v0 + ((c - c0) / (c1 - c0)) * (v1 - v0);
    }
  }
  return OCV[OCV.length - 1][1];
}

export class Battery {
  /** Pack voltage under load, volts. */
  voltage = 0;
  /** Current drawn, amps (smoothed like a real current sensor). */
  current = 0;
  /** Charge used, mAh. */
  used = 0;
  /** Seconds since the pack was plugged in, and seconds armed on it (the OSD's ON and FLY timers). */
  onTime = 0;
  flyTime = 0;
  /**
   * Battery management (the setting): on, the pack runs down and warns like
   * Betaflight; off, it never empties and never warns (amps, sag and mAh still show).
   */
  drain = true;
  /** The pack is flat or collapsed: no more power until a fresh one goes in. */
  dead = false;

  /** mAh actually taken out of the pack (stays 0 while drain is off). */
  private spent = 0;
  private slowSag = 0;
  private underCutoff = 0;
  private readonly lastMotor = [0, 0, 0, 0];

  constructor(readonly cfg: BatteryConfig = DEFAULT_BATTERY) {
    this.plugIn();
  }

  /** A fresh, fully charged pack. */
  plugIn(): void {
    this.used = 0;
    this.spent = 0;
    this.dead = false;
    this.underCutoff = 0;
    this.current = 0;
    this.slowSag = 0;
    this.onTime = 0;
    this.flyTime = 0;
    this.lastMotor.fill(0);
    this.voltage = this.restingVoltage;
  }

  /** Charge left, 0..1. */
  get charge(): number {
    return Math.max(0, 1 - this.spent / this.cfg.capacity);
  }

  get restingVoltage(): number {
    return restingCellVoltage(this.charge) * this.cfg.cells;
  }

  /** Average voltage per cell under load (what the OSD shows). */
  get cellVoltage(): number {
    return this.voltage / this.cfg.cells;
  }

  /**
   * Share of the rated thrust the motors can make now (1 = full), from the
   * voltage under load: thrust ~ RPM² ~ voltage². 1 with battery management off,
   * 0 once the pack is dead.
   */
  get powerScale(): number {
    if (!this.drain) return 1;
    if (this.dead) return 0;
    const k = Math.min(1, Math.max(0, this.cellVoltage / this.cfg.fullPowerCell));
    return k * k;
  }

  /** Pack resistance now: about 1.6× higher when nearly empty. */
  private resistanceScale(): number {
    const e = 1 - this.charge;
    return 1 + 0.6 * e * e * e;
  }

  /** Amps the motors draw at these speeds (0..1), given last step's speeds. */
  motorCurrent(motor: readonly number[], dt: number): number {
    const c = this.cfg;
    let amps = 0;
    // a weaker pack spins the props slower for the same command, and draws less
    const rpm = Math.sqrt(this.powerScale);
    for (let i = 0; i < 4; i++) {
      const m = Math.max(0, motor[i]) * rpm;
      amps += (c.maxCurrent / 4) * Math.pow(m, c.currentExponent);
      const spinUp = (m - this.lastMotor[i]) / dt;
      if (spinUp > 0) amps += c.spinUpCurrent * spinUp * m;
      this.lastMotor[i] = m;
    }
    return amps;
  }

  /**
   * @param motor current motor speeds (0..1), from the flight model
   * @param armed motors only draw while armed
   */
  step(dt: number, motor: readonly number[], armed: boolean): void {
    const c = this.cfg;
    const motorAmps = armed && !this.dead ? this.motorCurrent(motor, dt) : (this.lastMotor.fill(0), 0);
    const amps = c.baseCurrent + motorAmps;
    // the current sensor reading settles in ~30 ms
    this.current += (amps - this.current) * (1 - Math.exp(-dt / 0.03));
    this.used += (amps * dt) / 3.6;
    if (this.drain) this.spent += (amps * dt) / 3.6;

    const r = this.resistanceScale();
    // polarisation: settles towards I × R_slow, slowly
    this.slowSag += (amps * c.slowResistance * r - this.slowSag) * (1 - Math.exp(-dt / c.slowTau));
    const target = this.restingVoltage - amps * c.resistance * r - this.slowSag;
    // the ADC is filtered too, so the reading follows over a few tens of ms
    this.voltage += (target - this.voltage) * (1 - Math.exp(-dt / 0.05));

    this.onTime += dt;
    if (armed) this.flyTime += dt;

    if (this.drain && !this.dead) {
      this.underCutoff = this.cellVoltage < this.cfg.cutoffCell ? this.underCutoff + dt : 0;
      if (this.spent >= this.cfg.capacity || this.underCutoff > this.cfg.cutoffTime) this.dead = true;
    }
  }

  /** 'ok', or which warning the OSD should flash. */
  get warning(): 'ok' | 'low' | 'critical' {
    if (!this.drain) return 'ok';
    if (this.dead) return 'critical';
    const v = this.cellVoltage;
    if (v < this.cfg.criticalCell) return 'critical';
    if (v < this.cfg.lowCell) return 'low';
    return 'ok';
  }
}

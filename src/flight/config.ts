import type { Vec3 } from './math';

/**
 * EVERY number that changes how the quad feels lives in this file.
 * Units are SI (kilograms, metres, seconds, newtons) unless the name says
 * otherwise. Change a value, reload, fly.
 */

/** One axis of Betaflight "Actual" rates, in degrees per second. */
export interface RateCurve {
  /** Rotation speed per unit of stick right around centre (sensitivity). */
  center: number;
  /** Rotation speed at full stick. */
  max: number;
  /** 0 = linear, 1 = very soft centre with all the speed near the end. */
  expo: number;
}

export interface Rates {
  roll: RateCurve;
  pitch: RateCurve;
  yaw: RateCurve;
}

export interface QuadConfig {
  /** All-up weight including battery. A 6S 5-inch freestyle quad is ~0.65 kg. */
  mass: number;
  /** Motor distance from centre along x and along z (X frame, 225 mm wheelbase ≈ 0.08). */
  armLength: number;
  /** Moment of inertia about body x (pitch), y (yaw), z (roll), kg·m². */
  inertia: Vec3;
  /** Thrust-to-weight ratio at full throttle. 5-inch freestyle: 6–10. */
  thrustToWeight: number;
  /** Time constant for motors speeding up / slowing down, seconds. */
  motorTauUp: number;
  motorTauDown: number;
  /** Motor command when armed with zero throttle (keeps props spinning). */
  motorIdle: number;
  /** Yaw torque produced per newton of thrust (prop drag), metres. */
  yawTorquePerThrust: number;
  /** Quadratic air drag in the body frame, N per (m/s)². y is the flat top/bottom. */
  drag: Vec3;
  /** Rotational air damping, 1/s. */
  angularDrag: number;
  /** Collision sphere radius, metres. */
  radius: number;
}

export interface ControllerConfig {
  /** Rate loop proportional gain per body axis (x pitch, y yaw, z roll), 1/s. */
  rateP: Vec3;
  /**
   * Rate loop damping (D) per axis, no unit. Brakes the rotation as it
   * speeds up, so it arrives at the target rate without overshooting.
   */
  rateD: Vec3;
  /** Rate loop integral gain per axis, 1/s². */
  rateI: Vec3;
  /** Limit on the integral's contribution, rad/s². */
  rateILimit: number;
  /**
   * "I-term relax": the integral only builds up while the rate error is
   * smaller than this (rad/s), so fast stick moves don't overshoot.
   */
  rateIRelax: number;
  /** Angle mode: how hard it pulls back to the target tilt, 1/s. */
  angleGain: number;
}

/**
 * How strongly the quad answers the sticks. Swappable at any time:
 * a radio pilot wants Betaflight's rates, a keyboard or gamepad needs softer ones.
 */
export interface FlightProfile {
  rates: Rates;
  /** Angle mode: tilt at full stick, degrees. */
  angleMaxTilt: number;
  /** Angle mode: fastest self-levelling rotation, degrees/s. */
  angleMaxRate: number;
}

export interface FlightConfig {
  quad: QuadConfig;
  controller: ControllerConfig;
  /** The profile a new drone starts with (see RATE_PRESETS). */
  profile: FlightProfile;
  /** Physics steps per second. */
  physicsHz: number;
  /** Hitting something faster than this (m/s, straight into it) is a crash, per toughness. */
  crashSpeeds: Record<Toughness, number>;
  /** Share of the speed into a surface that bounces back (walls and ceilings, floors). */
  bounce: { wall: number; floor: number };
  /** Seconds lying upside down on the floor (armed) before it counts as a crash. */
  turtleTime: number;
  /**
   * Flying through a tree's leaves and branches:
   *  - drag: how hard they slow the quad (per second, at the canopy's middle)
   *  - shake: how hard they knock it about (rad/s², at the middle, at speed)
   *  - crashFactor: entering the leaves faster than this × the crash speed is a crash
   */
  leaves: { drag: number; shake: number; crashFactor: number };
  gravity: number;
}

/** How easily the quad crashes: Easy never does, Normal ~17 km/h, Hard ~13 km/h (straight into a wall). */
export type Toughness = 'easy' | 'normal' | 'hard';

export type RatePresetName = 'soft' | 'radio';

export const RATE_PRESETS: Record<RatePresetName, FlightProfile> = {
  /** Keyboard, gamepad and touch: a key or a short thumbstick is easy to push all the way. */
  soft: {
    rates: {
      roll: { center: 50, max: 300, expo: 0.4 },
      pitch: { center: 50, max: 300, expo: 0.4 },
      yaw: { center: 50, max: 180, expo: 0.3 },
    },
    angleMaxTilt: 30,
    angleMaxRate: 300,
  },
  /** Betaflight 4.x default Actual rates, for a real radio. */
  radio: {
    rates: {
      roll: { center: 70, max: 670, expo: 0.54 },
      pitch: { center: 70, max: 670, expo: 0.54 },
      yaw: { center: 70, max: 670, expo: 0.54 },
    },
    angleMaxTilt: 55,
    angleMaxRate: 450,
  },
};

export const DEFAULT_CONFIG: FlightConfig = {
  quad: {
    mass: 0.65,
    armLength: 0.08,
    inertia: { x: 0.0028, y: 0.0045, z: 0.0026 },
    thrustToWeight: 7,
    motorTauUp: 0.02,
    motorTauDown: 0.035,
    motorIdle: 0.05,
    yawTorquePerThrust: 0.016,
    drag: { x: 0.03, y: 0.045, z: 0.025 },
    angularDrag: 0.6,
    radius: 0.11,
  },
  controller: {
    rateP: { x: 30, y: 20, z: 30 },
    rateD: { x: 0.4, y: 0.2, z: 0.4 },
    rateI: { x: 100, y: 60, z: 100 },
    rateILimit: 60,
    rateIRelax: 1.5,
    angleGain: 8,
  },
  profile: RATE_PRESETS.radio,
  physicsHz: 500,
  crashSpeeds: { easy: Infinity, normal: 4.8, hard: 3.5 },
  bounce: { wall: 0.3, floor: 0.15 },
  turtleTime: 1.5,
  leaves: { drag: 7, shake: 160, crashFactor: 2 },
  gravity: 9.81,
};

/** A deep copy, so a game can tweak its own config without touching the defaults. */
export function cloneConfig(cfg: FlightConfig = DEFAULT_CONFIG): FlightConfig {
  return structuredClone(cfg);
}

/** Maximum thrust of one motor, newtons. */
export function maxMotorThrust(q: QuadConfig, gravity: number): number {
  return (q.mass * gravity * q.thrustToWeight) / 4;
}

/** The throttle stick position (0..1) that holds a level hover. */
export function hoverThrottle(cfg: FlightConfig): number {
  const command = Math.sqrt(1 / cfg.quad.thrustToWeight);
  const idle = cfg.quad.motorIdle;
  return (command - idle) / (1 - idle);
}

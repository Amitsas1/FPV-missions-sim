import type { FlightConfig } from '../flight/config';
import { FlightController, type FlightMode, type Sticks } from '../flight/controller';
import { type Vec3, copyQuat, copyVec, quat, quatFromYaw, rotateVec, vec3 } from '../flight/math';
import { type QuadState, createQuadState, stepQuad } from '../flight/quad';
import type { CollisionWorld, Contact } from '../world/collision';

export type ArmBlock = 'none' | 'throttle' | 'switch';

/**
 * One drone in the game: flight model + flight controller + arming + crashes.
 * The player and (later) every bot use this same class.
 */
export class Drone {
  readonly state: QuadState = createQuadState();
  /** State before the last physics step, for smooth drawing between steps. */
  readonly prevP = vec3();
  readonly prevQ = quat();
  readonly controller: FlightController;

  armed = false;
  crashed = false;
  /** Why the last arm request was refused (shown on the OSD). */
  armBlock: ArmBlock = 'none';
  /** Seconds since the drone was last armed (flight timer). */
  flightTime = 0;

  private lastArmSwitch = false;
  private needsSwitchCycle = false;
  private readonly contacts: Contact[] = [];
  private readonly up = vec3();

  constructor(private readonly cfg: FlightConfig) {
    this.controller = new FlightController(cfg);
  }

  get mode(): FlightMode {
    return this.controller.mode;
  }
  set mode(m: FlightMode) {
    this.controller.mode = m;
  }

  /** Put the drone back on the ground at `pos`, facing `yaw` (0 = -z), disarmed. */
  reset(pos: Vec3, yaw: number): void {
    const s = this.state;
    copyVec(s.p, pos);
    s.p.y = Math.max(s.p.y, this.cfg.quad.radius);
    s.v.x = s.v.y = s.v.z = 0;
    s.w.x = s.w.y = s.w.z = 0;
    quatFromYaw(s.q, yaw);
    s.motor[0] = s.motor[1] = s.motor[2] = s.motor[3] = 0;
    copyVec(this.prevP, s.p);
    copyQuat(this.prevQ, s.q);
    this.armed = false;
    this.crashed = false;
    this.armBlock = 'none';
    this.flightTime = 0;
    // a radio's arm switch may still be on after a reset: make the pilot flip it
    this.needsSwitchCycle = this.lastArmSwitch;
    this.controller.reset();
  }

  /** Arm switch handling, like Betaflight: arm only with throttle low. */
  private updateArming(armSwitch: boolean, throttle: number): void {
    if (!armSwitch) {
      this.armed = false;
      this.needsSwitchCycle = false;
      this.armBlock = 'none';
    } else if (!this.armed && !this.crashed) {
      if (this.needsSwitchCycle) this.armBlock = 'switch';
      else if (throttle > 0.05) this.armBlock = 'throttle';
      else {
        this.armed = true;
        this.armBlock = 'none';
        this.flightTime = 0;
      }
    }
    this.lastArmSwitch = armSwitch;
  }

  step(dt: number, sticks: Sticks, armSwitch: boolean, world: CollisionWorld): void {
    const s = this.state;
    copyVec(this.prevP, s.p);
    copyQuat(this.prevQ, s.q);

    this.updateArming(armSwitch, sticks.throttle);
    const cmd = this.controller.update(s, sticks, this.armed, dt);
    stepQuad(s, cmd, this.cfg.quad, this.cfg.gravity, dt);
    if (this.armed) this.flightTime += dt;

    this.collide(dt, world);
  }

  private collide(dt: number, world: CollisionWorld): void {
    const s = this.state;
    const n = world.sphereContacts(s.p, this.cfg.quad.radius, this.contacts);
    if (n === 0) return;
    rotateVec(this.up, s.q, { x: 0, y: 1, z: 0 });
    for (let i = 0; i < n; i++) {
      const c = this.contacts[i];
      const into = s.v.x * c.nx + s.v.y * c.ny + s.v.z * c.nz; // < 0 means moving into it
      const isFloor = c.ny > 0.7;
      if (!this.crashed && (-into > this.cfg.crashSpeed || (isFloor && this.up.y < 0.2 && this.armed))) {
        this.crash();
      }
      // push out and remove the velocity going into the surface
      s.p.x += c.nx * c.depth;
      s.p.y += c.ny * c.depth;
      s.p.z += c.nz * c.depth;
      if (into < 0) {
        s.v.x -= c.nx * into;
        s.v.y -= c.ny * into;
        s.v.z -= c.nz * into;
      }
      // friction along the surface: only on the floor, or while pushing into a wall
      // (otherwise a crashed quad would stick to walls instead of dropping)
      if (!isFloor && into >= 0) continue;
      const grip = this.crashed || (isFloor && !this.armed) ? 10 : 2;
      const f = Math.exp(-grip * dt);
      const vn = s.v.x * c.nx + s.v.y * c.ny + s.v.z * c.nz;
      s.v.x = (s.v.x - c.nx * vn) * f + c.nx * vn;
      s.v.y = (s.v.y - c.ny * vn) * f + c.ny * vn;
      s.v.z = (s.v.z - c.nz * vn) * f + c.nz * vn;
      if (isFloor && !this.armed) {
        const k = Math.exp(-12 * dt);
        s.w.x *= k;
        s.w.y *= k;
        s.w.z *= k;
      }
    }
  }

  crash(): void {
    this.crashed = true;
    this.armed = false;
    this.needsSwitchCycle = true;
    this.controller.reset();
  }
}

import type { RateCurve } from './config';
import { clamp } from './math';

/**
 * Betaflight "Actual" rates: stick position (-1..1) → rotation speed (deg/s).
 * Near centre the speed grows at `center` deg/s per unit of stick; at full
 * stick it reaches `max`; `expo` bends the curve so the middle is softer.
 */
export function actualRate(stick: number, curve: RateCurve): number {
  const x = Math.abs(clamp(stick, -1, 1));
  const sign = stick < 0 ? -1 : 1;
  const expoShape = x * x * x * curve.expo + x * (1 - curve.expo);
  return sign * (curve.center * x + Math.max(0, curve.max - curve.center) * expoShape);
}

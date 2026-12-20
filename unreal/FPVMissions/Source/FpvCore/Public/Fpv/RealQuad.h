#pragma once

#include <cstdint>

#include "Fpv/Config.h"
#include "Fpv/FpvApi.h"
#include "Fpv/Math.h"
#include "Fpv/Quad.h"

/**
 * The game's flight model: a real 6S 5-inch freestyle quad, built from its parts
 * instead of from tuning numbers, so it reacts the way a real one does.
 *
 *  - Motors: a brushless motor + ESC as a DC motor (back-EMF, winding resistance,
 *    rotor inertia). The ESC's duty cycle sets the voltage, the pack's voltage under
 *    load sets the ceiling, and the props' torque loads it. Spool-up, spool-down,
 *    battery sag and the current drawn all come out of that.
 *    Calibrated on a bench test of a 2207 1950 KV motor with a 5.1 x 4.3 x 3 prop
 *    on 6S: 1,359 g, 36.1 A, 31,268 rpm at 23.1 V
 *    (https://www.firstquadcopter.com/reviews/skystars-koko-2207-1950kv-review/).
 *  - Props: thrust and torque coefficients from the same test. A prop moving along
 *    its axis makes less thrust the faster it climbs (zero at advance ratio J0) and
 *    more in a descent; air across the disc gives rotor drag, linear in speed
 *    (Faessler, Franchi, Scaramuzza 2018, https://arxiv.org/abs/1712.02402).
 *    Each rotor sees the air at its own hub, so a rolling quad is damped by its
 *    props the way a real one is.
 *  - Prop wash: sinking into its own downwash (the vortex ring state, at descent
 *    speeds around the hover induced velocity, with little forward speed) loses
 *    thrust and buffets each rotor; that is the shake after a dive or a flip.
 *  - Ground effect (Cheeseman-Bennett), air density, quadratic body drag.
 *  - Yaw comes from the motors' torque reaction, so it kicks when the motors spin
 *    up or down; the rotors' angular momentum adds gyroscopic coupling.
 */
namespace fpv
{
struct RealQuadState
{
	/** Rotor speeds, rad/s. */
	double omega[4] = { 0, 0, 0, 0 };
	/** Current through each motor, A (negative while braking). */
	double motorCurrent[4] = { 0, 0, 0, 0 };
	/** Thrust of each rotor, N (after inflow, prop wash and ground effect). */
	double thrust[4] = { 0, 0, 0, 0 };
	/** Current drawn from the pack by the four ESCs, A. */
	double batteryCurrent = 0;
	/** How deep the quad sits in its own wash, 0..1 (for sound and camera shake). */
	double washLevel = 0;
	/** Per-rotor buffeting, as a share of thrust. */
	double wash[4] = { 0, 0, 0, 0 };
	uint32_t seed = 0x2545f491u;

	void reset();
};

/**
 * Advance the quad by dt with these ESC duty cycles (0..1) on a pack giving `volts`.
 * groundHeight: how high the rotors are above the ground below, m (a big number if none).
 * Also writes s.motor[i] as rotor speed / 550 rev/s (for drawing the props).
 */
FPVCORE_API void stepRealQuad(QuadState& s, RealQuadState& r, const double duty[4], double volts, const QuadConfig& quad, const RealQuadConfig& cfg, double gravity, double groundHeight, double dt);

/** Steady rotor speed (rad/s) at this duty and voltage, prop in still air. */
FPVCORE_API double steadyRotorSpeed(const RealQuadConfig& cfg, double duty, double volts);

/** Static thrust (N) of one rotor at this speed (rad/s). */
FPVCORE_API double staticThrust(const RealQuadConfig& cfg, double omega);

/** Rev/s at which s.motor[i] reads 1. */
constexpr double DrawnMaxRevs = 550;
} // namespace fpv

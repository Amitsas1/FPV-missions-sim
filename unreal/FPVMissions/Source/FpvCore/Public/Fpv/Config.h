#pragma once

#include "Fpv/FpvApi.h"
#include "Fpv/Math.h"

/**
 * EVERY number that changes how the quad feels: a port of src/flight/config.ts
 * (the web game stays the source of truth; change both together).
 * Units are SI (kilograms, metres, seconds, newtons).
 */
namespace fpv
{
/** One axis of Betaflight "Actual" rates, in degrees per second. */
struct RateCurve
{
	double center = 0;
	double max = 0;
	double expo = 0;
};

struct Rates
{
	RateCurve roll, pitch, yaw;
};

struct QuadConfig
{
	double mass = 0.65;
	double armLength = 0.08;
	/** Moment of inertia about body x (pitch), y (yaw), z (roll), kg·m². */
	Vec3 inertia{ 0.0028, 0.0045, 0.0026 };
	double thrustToWeight = 7;
	double motorTauUp = 0.02;
	double motorTauDown = 0.035;
	double motorIdle = 0.05;
	double yawTorquePerThrust = 0.016;
	/** Quadratic air drag in the body frame, N per (m/s)². */
	Vec3 drag{ 0.03, 0.045, 0.025 };
	double angularDrag = 0.6;
	double radius = 0.11;
};

struct ControllerConfig
{
	Vec3 rateP{ 30, 20, 30 };
	Vec3 rateD{ 0.4, 0.2, 0.4 };
	Vec3 rateI{ 100, 60, 100 };
	double rateILimit = 60;
	double rateIRelax = 1.5;
	double angleGain = 8;
};

struct FlightProfile
{
	Rates rates;
	/** Angle mode: tilt at full stick, degrees. */
	double angleMaxTilt = 55;
	/** Angle mode: fastest self-levelling rotation, degrees/s. */
	double angleMaxRate = 450;
};

/** How easily the quad crashes: Easy never does, Normal ~17 km/h, Hard ~13 km/h. */
enum class Toughness
{
	Easy,
	Normal,
	Hard
};

/** "Never crashes" (the web game uses Infinity; a huge number behaves the same and survives fast-math). */
constexpr double Never = 1e30;

struct FlightConfig
{
	QuadConfig quad;
	ControllerConfig controller;
	FlightProfile profile;
	double physicsHz = 500;
	/** Hitting something faster than this (m/s, straight into it) is a crash: easy, normal, hard. */
	double crashSpeeds[3] = { Never, 4.8, 3.5 };
	double bounceWall = 0.3;
	double bounceFloor = 0.15;
	double turtleTime = 1.5;
	double leavesDrag = 7;
	double leavesShake = 160;
	double leavesCrashFactor = 2;
	double gravity = 9.81;

	double crashSpeed(Toughness t) const { return crashSpeeds[static_cast<int>(t)]; }
};

/** Keyboard, gamepad and touch: a key or a short thumbstick is easy to push all the way. */
FPVCORE_API FlightProfile softRates();
/** Betaflight 4.x default Actual rates, for a real radio. */
FPVCORE_API FlightProfile radioRates();
/** The defaults (radio rates), as DEFAULT_CONFIG in config.ts. */
FPVCORE_API FlightConfig defaultConfig();

/** Maximum thrust of one motor, newtons. */
inline double maxMotorThrust(const QuadConfig& q, double gravity) { return (q.mass * gravity * q.thrustToWeight) / 4; }

/** The throttle stick position (0..1) that holds a level hover. */
inline double hoverThrottle(const FlightConfig& cfg)
{
	const double command = std::sqrt(1 / cfg.quad.thrustToWeight);
	const double idle = cfg.quad.motorIdle;
	return (command - idle) / (1 - idle);
}

/**
 * Betaflight "Actual" rates: stick position (-1..1) → rotation speed (deg/s).
 * Port of src/flight/rates.ts.
 */
inline double actualRate(double stick, const RateCurve& curve)
{
	const double x = std::abs(clamp(stick, -1, 1));
	const double sign = stick < 0 ? -1 : 1;
	const double expoShape = x * x * x * curve.expo + x * (1 - curve.expo);
	const double span = curve.max - curve.center > 0 ? curve.max - curve.center : 0;
	return sign * (curve.center * x + span * expoShape);
}
} // namespace fpv

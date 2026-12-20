#pragma once

#include "Fpv/FpvApi.h"
#include "Fpv/Math.h"

/**
 * EVERY number that changes how the quad feels. Units are SI (kilograms, metres, seconds, newtons).
 *
 * Two flight models:
 *  - WebGame: a port of src/flight/config.ts and quad.ts, kept so the port can be
 *    checked against the web game's golden traces.
 *  - Real (the game's): the motors, props and air of a real 6S 5-inch freestyle quad,
 *    flown by a Betaflight-style flight controller with Betaflight's default tune.
 *    See RealQuad.h for where the numbers come from.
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

/** Motor + ESC as one lumped model (see RealQuad.h). */
struct MotorConfig
{
	/** rpm per volt, as measured under load. */
	double kv = 1845;
	/** Ohms: winding, ESC and wiring lumped together (fits the bench test). */
	double resistance = 0.17;
	double noLoadCurrent = 1.5;
	/** Bell, magnets and prop, kg·m². */
	double rotorInertia = 5.5e-6;
	/** Lowest duty while armed: Betaflight's dshot_idle_value 550 = 5.5 %. */
	double idleDuty = 0.055;
};

/** A 5.1 x 4.3 inch tri-blade prop. */
struct PropConfig
{
	double diameter = 0.1295;
	/** Static thrust T = ct·rho·n²·D⁴ (n in rev/s). */
	double ct = 0.1425;
	/** Shaft torque Q = cq·rho·n²·D⁵. */
	double cq = 0.0148;
	/** Advance ratio J = V/(n·D) at which a climbing prop stops making thrust. */
	double zeroThrustAdvance = 0.68;
	/** In-plane rotor drag (blade flapping): N per (m/s of edgewise air) per (rev/s). */
	double rotorDrag = 4e-4;
};

struct AirframeConfig
{
	/** Drag coefficient times area per body axis (x side, y top, z front), m². */
	Vec3 dragArea{ 0.010, 0.016, 0.0075 };
	/** Buffeting when the quad sinks into its own prop wash (vortex ring), 0 = off, 1 = real. */
	double propWash = 1;
	/** More thrust close to the ground. */
	bool groundEffect = true;
};

/** The real quad's power train and air (FlightModel::Real). */
struct RealQuadConfig
{
	MotorConfig motor;
	PropConfig prop;
	AirframeConfig airframe;
	/** kg/m³: 1.225 at sea level, ~1.1 at 1,000 m (Mount Lebanon villages sit at 800-1,500 m). */
	double airDensity = 1.225;
	/** Motor, prop and flight-controller steps per physics step (500 Hz x 4 = a 2 kHz PID loop). */
	int substeps = 4;
};

/** One axis of a Betaflight PID profile, in Betaflight's own units (what you type in the configurator). */
struct PidAxis
{
	double p, i, d, f;
};

/** Betaflight 4.x's PID controller settings; the defaults are Betaflight's defaults for a 5-inch quad. */
struct BetaflightConfig
{
	PidAxis roll{ 45, 80, 40, 120 };
	PidAxis pitch{ 47, 84, 46, 125 };
	PidAxis yaw{ 45, 80, 0, 120 };
	double gyroLowpassHz = 250;
	double dtermLowpassHz = 100;
	double itermLimit = 400;
	double pidSumLimit = 500;
	double pidSumLimitYaw = 400;
	/** I-term relax (roll and pitch): stops I winding up during fast stick moves. */
	double itermRelaxCutoffHz = 15;
	double itermRelaxThreshold = 40;
	/** Throttle PID attenuation (D only, as Betaflight 4.4): 65 % less D at full throttle, from 35 % throttle. */
	double tpaRate = 0.65;
	double tpaBreakpoint = 0.35;
	/** Smooths the stick's rate of change before it feeds forward. */
	double feedforwardSmoothHz = 30;
};

enum class FlightModel
{
	WebGame,
	Real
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
	FlightModel model = FlightModel::WebGame;
	QuadConfig quad;
	RealQuadConfig real;
	BetaflightConfig betaflight;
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
/** The web game's flight model and defaults (radio rates), as DEFAULT_CONFIG in config.ts. */
FPVCORE_API FlightConfig defaultConfig();
/** The game's flight model: a real 6S 5-inch freestyle quad (650 g with its battery) on Betaflight defaults. */
FPVCORE_API FlightConfig realConfig();
/** Real model: the throttle stick (0..1) that holds a level hover on a pack at cellVolts a cell. */
FPVCORE_API double realHoverThrottle(const FlightConfig& cfg, double cellVolts = 3.85, double cells = 6);

/** Maximum thrust of one motor, newtons. */
inline double maxMotorThrust(const QuadConfig& q, double gravity) { return (q.mass * gravity * q.thrustToWeight) / 4; }

/** The throttle stick position (0..1) that holds a level hover. */
inline double hoverThrottle(const FlightConfig& cfg)
{
	if (cfg.model == FlightModel::Real) return realHoverThrottle(cfg);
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

#pragma once

#include "Fpv/Config.h"
#include "Fpv/FpvApi.h"
#include "Fpv/Math.h"
#include "Fpv/Quad.h"

/** The flight controller, like Betaflight: port of src/flight/controller.ts. */
namespace fpv
{
enum class FlightMode
{
	Acro,
	Angle
};

/**
 * What the pilot's sticks say, after calibration: throttle 0..1, the rest -1..1.
 * roll +1 = roll right · pitch +1 = stick forward = nose down · yaw +1 = yaw right.
 */
struct Sticks
{
	double throttle = 0;
	double roll = 0;
	double pitch = 0;
	double yaw = 0;
};

class FPVCORE_API FlightController
{
public:
	explicit FlightController(const FlightConfig& cfg);

	FlightMode mode = FlightMode::Acro;
	bool airMode = true;
	/** Rates and Angle-mode limits in use; swap freely (keyboard vs radio). */
	FlightProfile profile;
	/** Rotation speed the controller is aiming for, body frame, rad/s. */
	Vec3 targetRate;

	void reset();
	/** Motor commands 0..1 for this physics step. Disarmed → all zero. */
	const double* update(const QuadState& s, const Sticks& sticks, bool armed, double dt);

private:
	const FlightConfig& cfg;
	Vec3 integral;
	Vec3 lastRate;
	bool hasLastRate = false;
	double command[4] = { 0, 0, 0, 0 };
};

/** Split thrust between motors (rotation wins over climb, like Betaflight's mixer). Writes commands 0..1. */
FPVCORE_API void mixToCommands(double perMotorThrust, double tx, double ty, double tz, double arm, double yawK, double tMax, double tIdle, bool airMode, double out[4]);

/** Angle mode: stick → target tilt (keeping the heading) → body rotation speed towards it (x and z of the result). */
FPVCORE_API Vec3 angleModeRates(const Quat& q, const Sticks& sticks, double maxTilt, double gain, double maxRate);
} // namespace fpv

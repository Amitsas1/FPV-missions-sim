#include "Fpv/Controller.h"

namespace fpv
{
FlightController::FlightController(const FlightConfig& inCfg)
	: profile(inCfg.profile), cfg(inCfg)
{
}

void FlightController::reset()
{
	integral = Vec3{};
	hasLastRate = false;
	targetRate = Vec3{};
}

const double* FlightController::update(const QuadState& s, const Sticks& sticks, bool armed, double dt)
{
	double* cmd = command;
	if (!armed)
	{
		reset();
		cmd[0] = cmd[1] = cmd[2] = cmd[3] = 0;
		return cmd;
	}
	const ControllerConfig& c = cfg.controller;
	const FlightProfile& p = profile;
	const Rates& r = p.rates;

	// --- 1. what rotation speed do we want? ---
	const double yawRate = actualRate(sticks.yaw, r.yaw) * Deg;
	if (mode == FlightMode::Acro)
	{
		targetRate.x = -actualRate(sticks.pitch, r.pitch) * Deg;
		targetRate.z = -actualRate(sticks.roll, r.roll) * Deg;
	}
	else
	{
		const Vec3 a = angleModeRates(s.q, sticks, p.angleMaxTilt * Deg, c.angleGain, p.angleMaxRate * Deg);
		targetRate.x = a.x;
		targetRate.z = a.z;
	}
	targetRate.y = -yawRate;

	// --- 2. rate loop: angular acceleration needed to reach that speed ---
	const Vec3& w = s.w;
	const Vec3& I = cfg.quad.inertia;
	const double ex = targetRate.x - w.x;
	const double ey = targetRate.y - w.y;
	const double ez = targetRate.z - w.z;
	const double lim = c.rateILimit;
	auto relax = [&c](double e) { const double v = 1 - std::abs(e) / c.rateIRelax; return v > 0 ? v : 0.0; };
	integral.x = clamp(integral.x + c.rateI.x * ex * relax(ex) * dt, -lim, lim);
	integral.y = clamp(integral.y + c.rateI.y * ey * relax(ey) * dt, -lim, lim);
	integral.z = clamp(integral.z + c.rateI.z * ez * relax(ez) * dt, -lim, lim);
	// D on measurement: how fast the rotation speed itself is changing
	double dx = 0, dy = 0, dz = 0;
	if (hasLastRate)
	{
		dx = (w.x - lastRate.x) / dt;
		dy = (w.y - lastRate.y) / dt;
		dz = (w.z - lastRate.z) / dt;
	}
	lastRate = w;
	hasLastRate = true;
	const double ax = c.rateP.x * ex - c.rateD.x * dx + integral.x;
	const double ay = c.rateP.y * ey - c.rateD.y * dy + integral.y;
	const double az = c.rateP.z * ez - c.rateD.z * dz + integral.z;

	// torque = I·α + w × (I·w)  (cancels the gyroscopic coupling during flips)
	const double Lx = I.x * w.x;
	const double Ly = I.y * w.y;
	const double Lz = I.z * w.z;
	const double tx = I.x * ax + (w.y * Lz - w.z * Ly);
	const double ty = I.y * ay + (w.z * Lx - w.x * Lz);
	const double tz = I.z * az + (w.x * Ly - w.y * Lx);

	// --- 3. mixer ---
	const QuadConfig& q = cfg.quad;
	const double tMax = maxMotorThrust(q, cfg.gravity);
	const double idle = q.motorIdle;
	const double base = idle + (1 - idle) * clamp(sticks.throttle, 0, 1);
	mixToCommands(base * base * tMax, tx, ty, tz, q.armLength, q.yawTorquePerThrust, tMax, idle * idle * tMax, airMode, cmd);
	return cmd;
}

void mixToCommands(double perMotorThrust, double tx, double ty, double tz, double arm, double yawK, double tMax, double tIdle, bool airMode, double out[4])
{
	double t[4];
	double lo = 1e300;
	double hi = -1e300;
	for (int i = 0; i < 4; i++)
	{
		const double d = (tx * MotorPitch[i]) / (4 * arm) + (tz * MotorRoll[i]) / (4 * arm) + (ty * MotorYaw[i]) / (4 * yawK);
		t[i] = d;
		if (d < lo) lo = d;
		if (d > hi) hi = d;
	}
	const double window = tMax - tIdle;
	if (hi - lo > window)
	{
		const double scale = window / (hi - lo);
		for (int i = 0; i < 4; i++) t[i] *= scale;
		lo *= scale;
		hi *= scale;
	}
	double shift = perMotorThrust;
	if (shift + hi > tMax) shift = tMax - hi;
	if (airMode && shift + lo < tIdle) shift = tIdle - lo;
	for (int i = 0; i < 4; i++)
	{
		const double thrust = clamp(t[i] + shift, tIdle, tMax);
		out[i] = std::sqrt(thrust / tMax);
	}
}

Vec3 angleModeRates(const Quat& q, const Sticks& sticks, double maxTilt, double gain, double maxRate)
{
	// current heading: where the nose points, flattened. Pointing straight up or down, use the top instead.
	const Vec3 fwd = rotateVec(q, Vec3{ 0, 0, -1 });
	double hx = fwd.x;
	double hz = fwd.z;
	if (hx * hx + hz * hz < 0.09)
	{
		const Vec3 up = rotateVec(q, Vec3{ 0, 1, 0 });
		const double sgn = fwd.y < 0 ? 1 : -1;
		hx = up.x * sgn;
		hz = up.z * sgn;
	}
	const Quat heading = quatFromYaw(std::atan2(-hx, -hz));

	// desired attitude = heading, then pitch (nose down for stick forward), then roll
	Quat desired = multiplyQuat(heading, quatFromAxisAngle(1, 0, 0, -clamp(sticks.pitch, -1, 1) * maxTilt));
	desired = multiplyQuat(desired, quatFromAxisAngle(0, 0, 1, -clamp(sticks.roll, -1, 1) * maxTilt));

	// error as a body-frame rotation vector
	const Vec3 rv = rotationVector(multiplyQuat(conjugateQuat(q), desired));
	return Vec3{ clamp(rv.x * gain, -maxRate, maxRate), 0, clamp(rv.z * gain, -maxRate, maxRate) };
}
} // namespace fpv

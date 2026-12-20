#include "Fpv/Controller.h"

#include <algorithm>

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
	bfStarted = false;
	dtermFiltered = Vec3{};
	setpointDelta = Vec3{};
	pidSum = Vec3{};
}

void FlightController::updateSetpoint(const QuadState& s, const Sticks& sticks)
{
	const ControllerConfig& c = cfg.controller;
	const FlightProfile& p = profile;
	const Rates& r = p.rates;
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
}

namespace
{
// Betaflight's scaling from configurator numbers to the PID loop (src/main/flight/pid.h)
constexpr double PTermScale = 0.032029;
constexpr double ITermScale = 0.244381;
constexpr double DTermScale = 0.000529;
constexpr double FeedforwardScale = 0.013754;

double lowpassGain(double hz, double dt) { return dt / (dt + 1 / (2 * Pi * hz)); }
} // namespace

const double* FlightController::updateBetaflight(const QuadState& s, const Sticks& sticks, bool armed, double dt)
{
	double* out = command;
	if (!armed)
	{
		reset();
		out[0] = out[1] = out[2] = out[3] = 0;
		return out;
	}
	const BetaflightConfig& bf = cfg.betaflight;
	updateSetpoint(s, sticks);

	// everything in Betaflight's units: deg/s
	const Vec3 sp{ targetRate.x / Deg, targetRate.y / Deg, targetRate.z / Deg };
	const Vec3 raw{ s.w.x / Deg, s.w.y / Deg, s.w.z / Deg };
	if (!bfStarted)
	{
		gyroFiltered = raw;
		lastGyro = raw;
		setpointLowpass = sp;
		lastSetpoint = sp;
		bfStarted = true;
	}
	const double kg = lowpassGain(bf.gyroLowpassHz, dt);
	const double kd = lowpassGain(bf.dtermLowpassHz, dt);
	const double kr = lowpassGain(bf.itermRelaxCutoffHz, dt);
	const double kf = lowpassGain(bf.feedforwardSmoothHz, dt);
	const double throttle = clamp(sticks.throttle, 0, 1);
	const double tpa = throttle > bf.tpaBreakpoint ? 1 - bf.tpaRate * (throttle - bf.tpaBreakpoint) / (1 - bf.tpaBreakpoint) : 1;

	double sum[3];
	const PidAxis* gains[3] = { &bf.pitch, &bf.yaw, &bf.roll };
	double* gf[3] = { &gyroFiltered.x, &gyroFiltered.y, &gyroFiltered.z };
	double* lg[3] = { &lastGyro.x, &lastGyro.y, &lastGyro.z };
	double* df[3] = { &dtermFiltered.x, &dtermFiltered.y, &dtermFiltered.z };
	double* it[3] = { &integral.x, &integral.y, &integral.z };
	double* sl[3] = { &setpointLowpass.x, &setpointLowpass.y, &setpointLowpass.z };
	double* ls[3] = { &lastSetpoint.x, &lastSetpoint.y, &lastSetpoint.z };
	double* sd[3] = { &setpointDelta.x, &setpointDelta.y, &setpointDelta.z };
	const double spA[3] = { sp.x, sp.y, sp.z };
	const double rawA[3] = { raw.x, raw.y, raw.z };
	for (int a = 0; a < 3; a++)
	{
		const PidAxis& g = *gains[a];
		*gf[a] += (rawA[a] - *gf[a]) * kg;
		const double err = spA[a] - *gf[a];

		// I with relax on roll and pitch: while the stick moves fast, hold I still
		*sl[a] += (spA[a] - *sl[a]) * kr;
		const bool relaxAxis = a != 1;
		const double relax = relaxAxis ? std::max(0.0, 1 - std::abs(spA[a] - *sl[a]) / bf.itermRelaxThreshold) : 1;
		*it[a] = clamp(*it[a] + g.i * ITermScale * err * relax * dt, -bf.itermLimit, bf.itermLimit);

		// D on the gyro (not the error), low-passed, cut at high throttle
		const double dGyro = (*gf[a] - *lg[a]) / dt;
		*lg[a] = *gf[a];
		*df[a] += (dGyro - *df[a]) * kd;
		const double dTerm = -g.d * DTermScale * *df[a] * tpa;

		// feedforward: how fast the stick is asking the rate to change
		*sd[a] += ((spA[a] - *ls[a]) / dt - *sd[a]) * kf;
		*ls[a] = spA[a];
		const double ffTerm = g.f / 100 * FeedforwardScale * *sd[a];

		const double limit = a == 1 ? bf.pidSumLimitYaw : bf.pidSumLimit;
		sum[a] = clamp(g.p * PTermScale * err + *it[a] + dTerm + ffTerm, -limit, limit);
	}
	pidSum = Vec3{ sum[0], sum[1], sum[2] };

	// mixer (quad X): each axis pushes its motors up and the opposite ones down
	double mix[4];
	double lo = 1e300, hi = -1e300;
	for (int i = 0; i < 4; i++)
	{
		mix[i] = (MotorPitch[i] * sum[0] + MotorYaw[i] * sum[1] + MotorRoll[i] * sum[2]) / 1000;
		lo = std::min(lo, mix[i]);
		hi = std::max(hi, mix[i]);
	}
	// more correction than the motors have room for: scale it down, keep the proportions
	const double range = hi - lo;
	if (range > 1)
	{
		for (int i = 0; i < 4; i++) mix[i] /= range;
		lo /= range;
		hi /= range;
	}
	// air mode: move the throttle so every correction fits, even at zero throttle
	double thr = throttle;
	if (airMode) thr = clamp(thr, -lo, 1 - hi);
	const double idle = cfg.real.motor.idleDuty;
	for (int i = 0; i < 4; i++) out[i] = idle + (1 - idle) * clamp(mix[i] + thr, 0, 1);
	return out;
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

	// --- 1. what rotation speed do we want? ---
	updateSetpoint(s, sticks);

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

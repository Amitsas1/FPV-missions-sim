#include "Fpv/Quad.h"

namespace fpv
{
void stepQuad(QuadState& s, const double command[4], const QuadConfig& cfg, double gravity, double dt, double thrustScale)
{
	// --- motors: first-order lag towards the command ---
	for (int i = 0; i < 4; i++)
	{
		const double target = command[i];
		const double tau = target > s.motor[i] ? cfg.motorTauUp : cfg.motorTauDown;
		s.motor[i] += (target - s.motor[i]) * (1 - std::exp(-dt / tau));
	}
	const double tMax = maxMotorThrust(cfg, gravity);
	double t[4];
	for (int i = 0; i < 4; i++) t[i] = tMax * s.motor[i] * s.motor[i];
	if (thrustScale != 1)
		for (int i = 0; i < 4; i++) t[i] *= thrustScale;
	const double total = t[0] + t[1] + t[2] + t[3];

	// --- torques from differential thrust (body frame) ---
	const double d = cfg.armLength;
	const double k = cfg.yawTorquePerThrust;
	double tx = 0, ty = 0, tz = 0;
	for (int i = 0; i < 4; i++)
	{
		tx += d * MotorPitch[i] * t[i];
		ty += k * MotorYaw[i] * t[i];
		tz += d * MotorRoll[i] * t[i];
	}

	// --- rotation: I dw/dt = τ − w × (I w), plus air damping ---
	const Vec3& I = cfg.inertia;
	Vec3& w = s.w;
	const double Lx = I.x * w.x;
	const double Ly = I.y * w.y;
	const double Lz = I.z * w.z;
	const double gx = w.y * Lz - w.z * Ly;
	const double gy = w.z * Lx - w.x * Lz;
	const double gz = w.x * Ly - w.y * Lx;
	w.x += ((tx - gx) / I.x - cfg.angularDrag * w.x) * dt;
	w.y += ((ty - gy) / I.y - cfg.angularDrag * w.y) * dt;
	w.z += ((tz - gz) / I.z - cfg.angularDrag * w.z) * dt;
	integrateBodyRate(s.q, w, dt);

	// --- forces: thrust along body up, quadratic drag per body axis, gravity ---
	const Vec3 vb = inverseRotateVec(s.q, s.v);
	const double speed = std::sqrt(vb.x * vb.x + vb.y * vb.y + vb.z * vb.z);
	Vec3 f{ -cfg.drag.x * speed * vb.x, total - cfg.drag.y * speed * vb.y, -cfg.drag.z * speed * vb.z };
	f = rotateVec(s.q, f);
	f.y -= cfg.mass * gravity;

	// semi-implicit Euler: velocity first, then position with the new velocity
	const double inv = dt / cfg.mass;
	s.v.x += f.x * inv;
	s.v.y += f.y * inv;
	s.v.z += f.z * inv;
	s.p.x += s.v.x * dt;
	s.p.y += s.v.y * dt;
	s.p.z += s.v.z * dt;
}
} // namespace fpv

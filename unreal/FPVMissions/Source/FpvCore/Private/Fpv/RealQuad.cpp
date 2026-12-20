#include "Fpv/RealQuad.h"

#include <algorithm>
#include <cmath>

namespace fpv
{
namespace
{
/** Where each rotor sits, body frame (m): x right, z back. Order as Quad.h: FR, RR, RL, FL. */
Vec3 rotorPos(int i, double d)
{
	const double x = MotorRoll[i] * d; // right motors have MotorRoll +1
	const double z = -MotorPitch[i] * d; // front motors (MotorPitch +1) are at -z
	return Vec3{ x, 0, z };
}

double uniform(uint32_t& seed)
{
	// xorshift32: fast, deterministic, good enough for buffeting
	seed ^= seed << 13;
	seed ^= seed >> 17;
	seed ^= seed << 5;
	return (seed >> 8) * (1.0 / 16777216.0);
}

double gaussian(uint32_t& seed)
{
	const double u1 = std::max(uniform(seed), 1e-12);
	const double u2 = uniform(seed);
	return std::sqrt(-2 * std::log(u1)) * std::cos(2 * Pi * u2);
}

double kvRad(const MotorConfig& m) { return m.kv * 2 * Pi / 60; }
} // namespace

void RealQuadState::reset()
{
	for (int i = 0; i < 4; i++)
	{
		omega[i] = 0;
		motorCurrent[i] = 0;
		thrust[i] = 0;
		wash[i] = 0;
	}
	batteryCurrent = 0;
	washLevel = 0;
}

double staticThrust(const RealQuadConfig& cfg, double omega)
{
	const double n = omega / (2 * Pi);
	const double D = cfg.prop.diameter;
	return cfg.prop.ct * cfg.airDensity * n * n * D * D * D * D;
}

double steadyRotorSpeed(const RealQuadConfig& cfg, double duty, double volts)
{
	// Kt·(V − w/Kv)/R − Kt·I0 = cq·rho·D⁵·(w/2π)²  →  a·w² + b·w − c = 0
	const MotorConfig& m = cfg.motor;
	const double kt = 1 / kvRad(m);
	const double D = cfg.prop.diameter;
	const double a = cfg.prop.cq * cfg.airDensity * std::pow(D, 5) / (4 * Pi * Pi);
	const double b = kt * kt / m.resistance;
	const double c = kt * (duty * volts / m.resistance - m.noLoadCurrent);
	if (c <= 0) return 0;
	return (-b + std::sqrt(b * b + 4 * a * c)) / (2 * a);
}

void stepRealQuad(QuadState& s, RealQuadState& r, const double duty[4], double volts, const QuadConfig& quad, const RealQuadConfig& cfg, double gravity, double groundHeight, double dt)
{
	const MotorConfig& m = cfg.motor;
	const PropConfig& prop = cfg.prop;
	const double rho = cfg.airDensity;
	const double D = prop.diameter;
	const double R = D / 2;
	const double disc = Pi * R * R;
	const double kt = 1 / kvRad(m);
	const double d = quad.armLength;

	const Vec3 vb = inverseRotateVec(s.q, s.v);
	const Vec3& w = s.w;
	const Vec3 up = rotateVec(s.q, Vec3{ 0, 1, 0 });

	// ground effect: the ground below holds up the downwash (only while the props face it)
	double ground = 1;
	if (cfg.airframe.groundEffect && up.y > 0 && groundHeight < 4 * R * 4)
	{
		const double z = std::max(groundHeight, R / 2);
		const double k = R / (4 * z);
		ground = 1 + (1 / (1 - k * k) - 1) * up.y * up.y;
	}

	Vec3 force{};
	Vec3 torque{};
	double h = 0; // rotors' angular momentum along body y
	double amps = 0;
	double washSum = 0;
	for (int i = 0; i < 4; i++)
	{
		const Vec3 at = rotorPos(i, d);
		// the air at this hub: the quad's own motion plus its rotation
		const Vec3 local{ vb.x + (w.y * at.z), vb.y + (w.z * at.x - w.x * at.z), vb.z + (-w.y * at.x) };
		const double climb = local.y; // along the thrust axis, + = climbing into the air above
		const double edge = std::sqrt(local.x * local.x + local.z * local.z);

		double omega = r.omega[i];
		const double n = omega / (2 * Pi);
		const double J = n > 1 ? climb / (n * D) : 0;
		const double tFactor = clamp(1 - J / prop.zeroThrustAdvance, 0, 1.3);
		const double qFactor = clamp(1 - 0.5 * J / prop.zeroThrustAdvance, 0.3, 1.2);
		const double t0 = staticThrust(cfg, omega);

		// prop wash: sinking at about the induced velocity, without the forward speed to leave the wash behind
		double ws = 0;
		if (cfg.airframe.propWash > 0 && t0 > 0.05)
		{
			const double vh = std::sqrt(t0 / (2 * rho * disc));
			const double x = -climb / vh;
			if (x > 0.15)
			{
				const double depth = std::exp(-((x - 1) / 0.5) * ((x - 1) / 0.5));
				const double blown = std::exp(-(edge / (0.8 * vh)) * (edge / (0.8 * vh)));
				ws = cfg.airframe.propWash * depth * blown;
			}
		}
		// buffeting: a random share of thrust that wanders at ~12 Hz (Ornstein-Uhlenbeck)
		const double tau = 1 / (2 * Pi * 12);
		const double sigma = 0.35 * ws;
		r.wash[i] += -r.wash[i] * dt / tau + sigma * std::sqrt(2 * dt / tau) * gaussian(r.seed);
		if (ws <= 0) r.wash[i] *= std::exp(-dt / tau);
		washSum += ws;

		const double thrust = std::max(0.0, t0 * tFactor * (1 - 0.25 * ws) * (1 + r.wash[i]) * ground);
		const double drag = prop.cq * rho * n * n * D * D * D * D * D * qFactor;

		// motor: the ESC's duty sets the voltage; current from what the back-EMF leaves over the resistance
		const double v = clamp(duty[i], 0, 1) * std::max(0.0, volts);
		double current = (v - omega * kt) / m.resistance;
		current = std::max(current, -40.0); // active braking, within what an ESC will take
		const double motorTorque = omega > 0 || current > 0 ? kt * (current - m.noLoadCurrent * (omega > 0 ? 1 : 0)) : 0;
		omega = std::max(0.0, omega + (motorTorque - drag) / m.rotorInertia * dt);
		r.omega[i] = omega;
		r.motorCurrent[i] = current;
		r.thrust[i] = thrust;
		amps += clamp(duty[i], 0, 1) * current;
		s.motor[i] = std::min(1.0, omega / (2 * Pi * DrawnMaxRevs));

		// forces at the hub: thrust along body up, rotor drag against the edgewise air
		const double rd = prop.rotorDrag * n;
		const Vec3 f{ -rd * local.x, thrust, -rd * local.z };
		force.x += f.x;
		force.y += f.y;
		force.z += f.z;
		const Vec3 tq = crossVec(at, f);
		torque.x += tq.x;
		torque.y += tq.y;
		torque.z += tq.z;
		// the motor turns its rotor one way and the frame the other (MotorYaw +1 rotors turn clockwise from above)
		torque.y += MotorYaw[i] * motorTorque;
		h += -MotorYaw[i] * m.rotorInertia * omega;
	}
	r.batteryCurrent = amps;
	r.washLevel = washSum / 4;

	// body drag, quadratic, per body axis
	const double speed = lengthVec(vb);
	const Vec3& cda = cfg.airframe.dragArea;
	force.x -= 0.5 * rho * cda.x * speed * vb.x;
	force.y -= 0.5 * rho * cda.y * speed * vb.y;
	force.z -= 0.5 * rho * cda.z * speed * vb.z;

	// rotation: I dw/dt = τ − w × (I w) − w × H_rotors
	const Vec3& I = quad.inertia;
	const Vec3 L{ I.x * w.x, I.y * w.y + h, I.z * w.z };
	const Vec3 gyro = crossVec(w, L);
	s.w.x += (torque.x - gyro.x) / I.x * dt;
	s.w.y += (torque.y - gyro.y) / I.y * dt;
	s.w.z += (torque.z - gyro.z) / I.z * dt;
	integrateBodyRate(s.q, s.w, dt);

	// translation, semi-implicit Euler like the web model
	Vec3 f = rotateVec(s.q, force);
	f.y -= quad.mass * gravity;
	const double inv = dt / quad.mass;
	s.v.x += f.x * inv;
	s.v.y += f.y * inv;
	s.v.z += f.z * inv;
	s.p.x += s.v.x * dt;
	s.p.y += s.v.y * dt;
	s.p.z += s.v.z * dt;
}

double realHoverThrottle(const FlightConfig& cfg, double cellVolts, double cells)
{
	// the duty whose steady rotor speed lifts the quad, then Betaflight's throttle → duty mapping backwards
	const RealQuadConfig& rc = cfg.real;
	const double perRotor = cfg.quad.mass * cfg.gravity / 4;
	const double volts = cellVolts * cells;
	double lo = 0, hi = 1;
	for (int i = 0; i < 60; i++)
	{
		const double mid = (lo + hi) / 2;
		(staticThrust(rc, steadyRotorSpeed(rc, mid, volts)) < perRotor ? lo : hi) = mid;
	}
	const double idle = rc.motor.idleDuty;
	return clamp((hi - idle) / (1 - idle), 0, 1);
}
} // namespace fpv

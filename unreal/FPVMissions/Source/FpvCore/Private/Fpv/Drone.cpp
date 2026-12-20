#include "Fpv/Drone.h"

#include <algorithm>
#include <cmath>

namespace fpv
{
Drone::Drone(const FlightConfig& inCfg) : controller(inCfg), cfg(inCfg) {}

void Drone::reset(const Vec3& pos, double yaw)
{
	QuadState& s = state;
	s.p = pos;
	s.p.y = std::max(s.p.y, cfg.quad.radius);
	s.v = Vec3{};
	s.w = Vec3{};
	s.q = quatFromYaw(yaw);
	s.motor[0] = s.motor[1] = s.motor[2] = s.motor[3] = 0;
	real.reset();
	groundHeight = 1e9;
	groundTimer = 0;
	prevP = s.p;
	prevQ = s.q;
	armed = false;
	crashed = false;
	upsideDown = false;
	powerLost = false;
	wantsContinue = false;
	armBlock = ArmBlock::None;
	flightTime = 0;
	turtle = 0;
	inLeaves = false;
	trail.clear();
	trailTimer = 0;
	// a radio's arm switch may still be on after a reset: make the pilot flip it
	needsSwitchCycle = lastArmSwitch;
	controller.reset();
}

void Drone::continueHere(const World& world, const Vec3& start, double startYaw)
{
	// after the battery died you'd put in a fresh one before flying on
	if (battery.dead) battery.plugIn();
	const double limit = down() ? downTime - 0.5 : 1e300;
	const SafePoint* pick = nullptr;
	for (int i = static_cast<int>(trail.size()) - 1; i >= 0 && !pick; i--)
		if (trail[i].t <= limit) pick = &trail[i];
	if (!pick && !trail.empty()) pick = &trail[0];
	if (!pick)
	{
		reset(start, startYaw);
		return;
	}
	const SafePoint chosen = *pick;
	const Vec3 at{ chosen.x, world.floorBelow(Vec3{ chosen.x, chosen.y, chosen.z }, cfg.quad.radius), chosen.z };
	reset(at, chosen.yaw);
	// crash again straight away and you come back here
	trail.push_back(SafePoint{ at.x, at.y, at.z, chosen.yaw, time });
}

void Drone::updateTrail(double dt, const World& world)
{
	if (!armed || down()) return;
	trailTimer += dt;
	if (trailTimer < 0.25) return;
	trailTimer = 0;
	const QuadState& s = state;
	if (world.sphereContacts(s.p, 0.6, contacts) > 0 || world.foliageAt(s.p) > 0) return;
	double yaw;
	if (std::hypot(s.v.x, s.v.z) > 1)
	{
		yaw = std::atan2(-s.v.x, -s.v.z);
	}
	else
	{
		const Vec3 fwd = rotateVec(s.q, Vec3{ 0, 0, -1 });
		yaw = std::atan2(-fwd.x, -fwd.z);
	}
	trail.push_back(SafePoint{ s.p.x, s.p.y, s.p.z, yaw, time });
	if (trail.size() > 8) trail.erase(trail.begin());
}

void Drone::updateArming(bool armSwitch, double throttle)
{
	if (!armSwitch)
	{
		// switching off after a crash means "put me back and let me fly on"
		if (down() && lastArmSwitch) wantsContinue = true;
		armed = false;
		needsSwitchCycle = false;
		armBlock = ArmBlock::None;
	}
	else if (!armed && !down())
	{
		if (battery.dead)
			armBlock = ArmBlock::Battery;
		else if (needsSwitchCycle)
			armBlock = ArmBlock::Switch;
		else if (throttle > 0.05)
			armBlock = ArmBlock::Throttle;
		else
		{
			armed = true;
			armBlock = ArmBlock::None;
			flightTime = 0;
		}
	}
	lastArmSwitch = armSwitch;
}

void Drone::step(double dt, const Sticks& sticks, bool armSwitch, const World& world)
{
	QuadState& s = state;
	prevP = s.p;
	prevQ = s.q;
	lastV = s.v;

	updateArming(armSwitch, sticks.throttle);
	if (cfg.model == FlightModel::Real)
	{
		stepReal(dt, sticks, world);
	}
	else
	{
		const double* cmd = controller.update(s, sticks, armed, dt);
		stepQuad(s, cmd, cfg.quad, cfg.gravity, dt, battery.powerScale());
	}
	if (armed) flightTime += dt;
	time += dt;

	collide(dt, world);
	brush(dt, world);
	updateTrail(dt, world);
	if (cfg.model == FlightModel::Real)
		battery.stepAmps(dt, real.batteryCurrent, armed);
	else
		battery.step(dt, s.motor, armed);
	if (battery.dead && armed) losePower();
	updateGForce(dt);
}

void Drone::stepReal(double dt, const Sticks& sticks, const World& world)
{
	QuadState& s = state;
	// how high the rotors are: a floor query every 20 ms is plenty for ground effect
	groundTimer -= dt;
	if (groundTimer <= 0)
	{
		groundTimer = 0.02;
		// floorBelow gives where the centre would rest; the rotors sit ~3 cm over the ground then
		groundHeight = armed ? s.p.y - world.floorBelow(s.p, cfg.quad.radius) + 0.03 : 1e9;
	}
	const int n = std::max(1, cfg.real.substeps);
	const double h = dt / n;
	double amps = 0;
	for (int k = 0; k < n; k++)
	{
		const double* duty = controller.updateBetaflight(s, sticks, armed, h);
		stepRealQuad(s, real, duty, battery.loadVoltage, cfg.quad, cfg.real, cfg.gravity, groundHeight, h);
		amps += real.batteryCurrent / n;
	}
	real.batteryCurrent = amps;
}

void Drone::updateGForce(double dt)
{
	const QuadState& s = state;
	const double g = cfg.gravity;
	const double ax = (s.v.x - lastV.x) / dt;
	const double ay = (s.v.y - lastV.y) / dt + g;
	const double az = (s.v.z - lastV.z) / dt;
	const double now = std::sqrt(ax * ax + ay * ay + az * az) / g;
	gForce += (now - gForce) * (1 - std::exp(-dt / 0.05));
}

void Drone::brush(double dt, const World& world)
{
	QuadState& s = state;
	const double d = world.foliageAt(s.p);
	if (d <= 0)
	{
		inLeaves = false;
		return;
	}
	const double speed = std::sqrt(s.v.x * s.v.x + s.v.y * s.v.y + s.v.z * s.v.z);
	if (!inLeaves && !down() && speed > cfg.crashSpeed(toughness) * cfg.leavesCrashFactor) crash();
	inLeaves = true;
	const double k = std::exp(-cfg.leavesDrag * d * dt);
	s.v.x *= k;
	s.v.y *= k;
	s.v.z *= k;
	const double kick = cfg.leavesShake * d * std::min(1.0, speed / 4) * dt;
	s.w.x += (shake() - 0.5) * 2 * kick;
	s.w.y += (shake() - 0.5) * 2 * kick;
	s.w.z += (shake() - 0.5) * 2 * kick;
}

double Drone::shake()
{
	// mulberry32, as the web game (Math.imul is a 32-bit multiply)
	shakeSeed += 0x6d2b79f5u;
	uint32_t t = shakeSeed;
	t = (t ^ (t >> 15)) * (t | 1u);
	t ^= t + (t ^ (t >> 7)) * (t | 61u);
	return static_cast<double>(t ^ (t >> 14)) / 4294967296.0;
}

void Drone::collide(double dt, const World& world)
{
	QuadState& s = state;
	const int n = world.sphereContacts(s.p, cfg.quad.radius, contacts);
	if (n == 0)
	{
		turtle = 0;
		return;
	}
	const Vec3 up = rotateVec(s.q, Vec3{ 0, 1, 0 });
	const double crashSpeed = cfg.crashSpeed(toughness);
	bool onBack = false;
	for (int i = 0; i < n; i++)
	{
		const Contact c = contacts[i];
		const double into = s.v.x * c.nx + s.v.y * c.ny + s.v.z * c.nz; // < 0 means moving into it
		const bool isFloor = c.ny > 0.7;
		// only the speed straight into the surface counts; with a dead battery the first hit ends the flight
		if (!crashed && (-into > crashSpeed || powerLost)) crash();
		if (isFloor && up.y < 0) onBack = true;
		// push out, and bounce off a real hit (resting contact just stops)
		s.p.x += c.nx * c.depth;
		s.p.y += c.ny * c.depth;
		s.p.z += c.nz * c.depth;
		if (into < 0)
		{
			const double e = -into > 1 ? (isFloor ? cfg.bounceFloor : cfg.bounceWall) : 0;
			s.v.x -= c.nx * into * (1 + e);
			s.v.y -= c.ny * into * (1 + e);
			s.v.z -= c.nz * into * (1 + e);
		}
		// friction along the surface: only on the floor, or while pushing into a wall
		if (!isFloor && into >= 0) continue;
		const double grip = crashed || (isFloor && !armed) ? 10 : 2;
		const double f = std::exp(-grip * dt);
		const double vn = s.v.x * c.nx + s.v.y * c.ny + s.v.z * c.nz;
		s.v.x = (s.v.x - c.nx * vn) * f + c.nx * vn;
		s.v.y = (s.v.y - c.ny * vn) * f + c.ny * vn;
		s.v.z = (s.v.z - c.nz * vn) * f + c.nz * vn;
		if (isFloor && !armed)
		{
			const double k = std::exp(-12 * dt);
			s.w.x *= k;
			s.w.y *= k;
			s.w.z *= k;
		}
	}

	// lying on its back with the motors armed: after a moment that is the end of the flight
	turtle = onBack && armed ? turtle + dt : 0;
	if (turtle > cfg.turtleTime)
	{
		turtle = 0;
		if (toughness == Toughness::Easy)
		{
			upsideDown = true;
			downTime = time;
			armed = false;
			needsSwitchCycle = true;
			controller.reset();
		}
		else
		{
			crash();
		}
	}
}

void Drone::losePower()
{
	powerLost = true;
	armed = false;
	needsSwitchCycle = true;
	controller.reset();
	double* m = state.motor;
	m[0] = m[1] = m[2] = m[3] = 0;
}

void Drone::crash()
{
	downTime = time;
	crashed = true;
	armed = false;
	needsSwitchCycle = true;
	controller.reset();
}
} // namespace fpv

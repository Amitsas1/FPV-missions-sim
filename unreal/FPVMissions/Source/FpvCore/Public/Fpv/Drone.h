#pragma once

#include <cstdint>
#include <vector>

#include "Fpv/Battery.h"
#include "Fpv/Collision.h"
#include "Fpv/Config.h"
#include "Fpv/Controller.h"
#include "Fpv/FpvApi.h"
#include "Fpv/Quad.h"
#include "Fpv/RealQuad.h"

/**
 * One drone: flight model + flight controller + arming + crashes + battery.
 * Port of src/game/drone.ts. The player and (later) every bot use it.
 */
namespace fpv
{
enum class ArmBlock
{
	None,
	Throttle,
	Switch,
	Battery
};

class FPVCORE_API Drone
{
public:
	explicit Drone(const FlightConfig& inCfg);

	QuadState state;
	/** State before the last physics step, for smooth drawing between steps. */
	Vec3 prevP;
	Quat prevQ;
	FlightController controller;
	Battery battery;
	/** Real model only: rotor speeds, currents, thrusts, prop wash. */
	RealQuadState real;

	bool armed = false;
	bool crashed = false;
	ArmBlock armBlock = ArmBlock::None;
	double flightTime = 0;
	Toughness toughness = Toughness::Normal;
	/** Easy only: lay upside down too long and disarmed (needs a continue). */
	bool upsideDown = false;
	/** Set when the pilot disarms after a crash: put the quad back where it crashed. */
	bool wantsContinue = false;
	/** The battery died in the air: motors off, and it crashes on whatever it hits first. */
	bool powerLost = false;
	/** What the accelerometer feels, in g (1 sitting still), smoothed. */
	double gForce = 1;

	/** Crashed, or (Easy) disarmed upside down. */
	bool down() const { return crashed || upsideDown; }
	FlightMode mode() const { return controller.mode; }
	void setMode(FlightMode m) { controller.mode = m; }

	/** Put the drone back on the ground at pos, facing yaw (0 = -z), disarmed. */
	void reset(const Vec3& pos, double yaw);
	/** Back on the floor just before where it crashed, upright and disarmed. */
	void continueHere(const World& world, const Vec3& start, double startYaw);
	void step(double dt, const Sticks& sticks, bool armSwitch, const World& world);
	void crash();

private:
	struct SafePoint
	{
		double x, y, z, yaw, t;
	};

	void updateTrail(double dt, const World& world);
	void updateArming(bool armSwitch, double throttle);
	void updateGForce(double dt);
	void brush(double dt, const World& world);
	double shake();
	void collide(double dt, const World& world);
	void losePower();
	void stepReal(double dt, const Sticks& sticks, const World& world);

	const FlightConfig& cfg;
	std::vector<SafePoint> trail;
	double trailTimer = 0;
	double time = 0;
	double downTime = -1e300;
	double turtle = 0;
	bool inLeaves = false;
	uint32_t shakeSeed = 0x9e3779b9u;
	bool lastArmSwitch = false;
	bool needsSwitchCycle = false;
	std::vector<Contact> contacts;
	Vec3 lastV;
	/** Real model: height of the rotors over the ground, refreshed every 20 ms. */
	double groundHeight = 1e9;
	double groundTimer = 0;
};
} // namespace fpv

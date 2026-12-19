// Tests for the C++ simulation core: a few of the web game's own unit tests
// (src/**/*.test.ts) mirrored, then every golden trace replayed and compared.
#include <cmath>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "Fpv/Battery.h"
#include "Fpv/Collision.h"
#include "Fpv/Config.h"
#include "Fpv/Controller.h"
#include "Fpv/Drone.h"
#include "Fpv/FixedStep.h"
#include "Fpv/Quad.h"
#include "Fpv/TraceReplay.h"

using namespace fpv;

static int failures = 0;
static int checks = 0;

#define CHECK(cond, what)                                                             \
	do                                                                                \
	{                                                                                 \
		checks++;                                                                     \
		if (!(cond))                                                                  \
		{                                                                             \
			failures++;                                                               \
			std::printf("  FAIL %s  (%s:%d: %s)\n", what, __FILE__, __LINE__, #cond); \
		}                                                                             \
	} while (0)

// ---------- flight model (src/flight/flight.test.ts) ----------

struct Flown
{
	QuadState s;
};

static QuadState fly(const FlightConfig& cfg, Sticks sticks, double seconds, FlightMode mode, double startRoll = 0)
{
	QuadState s;
	s.p.y = 50;
	const double hover = std::sqrt(1 / cfg.quad.thrustToWeight);
	for (double& m : s.motor) m = hover;
	if (startRoll != 0) s.q = quatFromAxisAngle(0, 0, 1, startRoll);
	FlightController fc(cfg);
	fc.mode = mode;
	const double dt = 1 / cfg.physicsHz;
	const int steps = static_cast<int>(std::lround(seconds * cfg.physicsHz));
	for (int i = 0; i < steps; i++) stepQuad(s, fc.update(s, sticks, true, dt), cfg.quad, cfg.gravity, dt);
	return s;
}

static double tiltDeg(const QuadState& s)
{
	const Vec3 up = rotateVec(s.q, Vec3{ 0, 1, 0 });
	return std::acos(std::min(1.0, up.y)) / Deg;
}

static void flightTests()
{
	std::printf("flight model\n");
	const FlightConfig cfg = defaultConfig();
	const RateCurve curve{ 70, 670, 0.54 };
	CHECK(actualRate(0, curve) == 0, "rates: zero at centre");
	CHECK(std::abs(actualRate(1, curve) - 670) < 1e-6 && std::abs(actualRate(-1, curve) + 670) < 1e-6, "rates: max at full stick");
	CHECK(std::abs(actualRate(0.001, curve) / 0.001 - (70 + 600 * 0.46)) < 0.5, "rates: centre sensitivity");

	{
		QuadState s;
		s.p.y = 100;
		const double off[4] = { 0, 0, 0, 0 };
		for (int i = 0; i < 100; i++) stepQuad(s, off, cfg.quad, cfg.gravity, 0.002);
		CHECK(std::abs(s.v.y + cfg.gravity * 0.2) < 0.05, "falls at 1 g with motors off");
	}
	{
		const double h = hoverThrottle(cfg);
		const QuadState s = fly(cfg, Sticks{ h, 0, 0, 0 }, 5, FlightMode::Angle);
		CHECK(std::abs(s.v.y) < 0.05 && std::abs(s.p.y - 50) < 0.3, "hovers at the calculated hover throttle");
	}
	{
		const QuadState s = fly(cfg, Sticks{ 1, 0, 0, 0 }, 0.3, FlightMode::Angle);
		const double expected = (cfg.quad.thrustToWeight - 1) * cfg.gravity;
		const double avg = s.v.y / 0.3;
		CHECK(avg > expected * 0.75 && avg < expected * 1.01, "punches out at about (T/W - 1) g");
	}
	{
		const QuadState s = fly(cfg, Sticks{ hoverThrottle(cfg), 1, 0, 0 }, 0.6, FlightMode::Acro);
		const double rollRate = -s.w.z / Deg;
		CHECK(rollRate > 670 * 0.97 && rollRate < 670 * 1.03, "full roll stick settles at the max roll rate");
	}
	{
		const QuadState s = fly(cfg, Sticks{ 0, 1, 0, 0 }, 0.4, FlightMode::Acro);
		CHECK(-s.w.z / Deg > 670 * 0.9, "full control at zero throttle with air mode");
	}
	{
		const QuadState s = fly(cfg, Sticks{ hoverThrottle(cfg), 0, 0, 0 }, 2, FlightMode::Angle, 40 * Deg);
		CHECK(tiltDeg(s) < 2, "angle mode levels itself from a 40 degree tilt");
	}
	{
		const QuadState s = fly(cfg, Sticks{ hoverThrottle(cfg), 0, 0, 0 }, 2, FlightMode::Angle, 179 * Deg);
		CHECK(tiltDeg(s) < 5, "angle mode recovers from upside down");
	}
	{
		// same flight at 30 fps and 144 fps
		auto run = [&](double fps) {
			FixedStep fs(cfg.physicsHz);
			QuadState s;
			s.p.y = 50;
			FlightController fc(cfg);
			for (int f = 0; f < static_cast<int>(2 * fps); f++)
				fs.advance(1 / fps, [&](double dt) { stepQuad(s, fc.update(s, Sticks{ 0.6, 0.3, 0.2, 0 }, true, dt), cfg.quad, cfg.gravity, dt); });
			return s.p;
		};
		const Vec3 a = run(30), b = run(144);
		CHECK(std::abs(a.x - b.x) < 1e-3 && std::abs(a.y - b.y) < 1e-3 && std::abs(a.z - b.z) < 1e-3, "same flight at 30 and 144 fps");
	}
}

// ---------- battery (src/game/battery.test.ts) ----------

static void runBattery(Battery& b, double m, double seconds, bool armed = true)
{
	const double motor[4] = { m, m, m, m };
	const double dt = 1.0 / 500;
	for (int i = 0; i < static_cast<int>(seconds / dt); i++) b.step(dt, motor, armed);
}

static void batteryTests()
{
	std::printf("battery\n");
	const double hover = std::sqrt(1 / defaultConfig().quad.thrustToWeight);
	{
		Battery b;
		CHECK(std::abs(b.cellVoltage() - 4.2) < 1e-9, "starts full at 4.2 V a cell");
	}
	{
		Battery b;
		runBattery(b, hover, 1);
		CHECK(b.current > 9 && b.current < 16, "about 10-15 A in a hover");
		runBattery(b, 1, 0.5);
		CHECK(b.current > 100, "over 100 A at full throttle");
	}
	{
		Battery b;
		runBattery(b, hover, 1);
		const double hoverV = b.cellVoltage();
		runBattery(b, 1, 1.5);
		const double punchV = b.cellVoltage();
		CHECK(hoverV - punchV > 0.4 && punchV > 3.3, "sags under a punch");
		runBattery(b, hover, 4);
		CHECK(b.cellVoltage() > punchV + 0.35, "recovers after a punch");
	}
	{
		Battery b;
		b.spent = 1299.9;
		runBattery(b, hover, 0.1);
		CHECK(b.dead, "dies when the pack is flat");
		b.plugIn();
		CHECK(!b.dead && b.charge() == 1, "a fresh pack brings it back");
	}
}

// ---------- collision and crashes (src/world/collision.test.ts) ----------

static Drone armedAt(const FlightConfig& cfg, const CollisionWorld& world, Vec3 at, Toughness t)
{
	Drone d(cfg);
	d.toughness = t;
	d.reset(Vec3{ 0, 0, 0 }, 0);
	d.step(0.002, Sticks{}, true, world);
	d.state.p = at;
	return d;
}

static void collisionTests()
{
	std::printf("collision and crashes\n");
	const FlightConfig cfg = defaultConfig();
	const CollisionWorld world({ box(5, 0, -5, 6, 10, 5) });
	auto run = [&](Drone& d, double seconds) {
		const double h = hoverThrottle(cfg);
		for (int i = 0; i < static_cast<int>(seconds * 500); i++) d.step(0.002, Sticks{ h, 0, 0, 0 }, true, world);
	};
	{
		std::vector<Contact> out;
		CHECK(world.sphereContacts(Vec3{ 0, 3, 0 }, 0.11, out) == 0, "misses when apart");
		CHECK(world.sphereContacts(Vec3{ 4.95, 3, 0 }, 0.11, out) == 1 && out[0].nx == -1, "touches a face with the face normal");
		CHECK(world.sphereContacts(Vec3{ 0, 0.05, 0 }, 0.11, out) == 1 && out[0].ny == 1, "finds the ground");
	}
	{
		Drone d(cfg);
		d.reset(Vec3{ 0, 0, 0 }, 0);
		d.step(0.002, Sticks{ 0.5, 0, 0, 0 }, true, world);
		CHECK(!d.armed && d.armBlock == ArmBlock::Throttle, "refuses to arm with throttle up");
		d.step(0.002, Sticks{}, false, world);
		d.step(0.002, Sticks{}, true, world);
		CHECK(d.armed, "arms with throttle down");
	}
	struct Case
	{
		double speed;
		Toughness t;
		bool crashes;
	};
	for (const Case c : { Case{ 4, Toughness::Normal, false }, Case{ 5.5, Toughness::Normal, true }, Case{ 5, Toughness::Hard, true }, Case{ 3, Toughness::Hard, false } })
	{
		Drone d = armedAt(cfg, world, Vec3{ 4.8, 3, 0 }, c.t);
		d.state.v.x = c.speed;
		run(d, 0.2);
		CHECK(d.crashed == c.crashes && d.state.p.x < 5, "crash speed by toughness");
	}
	{
		Drone d = armedAt(cfg, world, Vec3{ 4.5, 3, 0 }, Toughness::Easy);
		d.state.v.x = 20;
		run(d, 0.1);
		CHECK(!d.crashed && d.armed && d.state.v.x < -3, "Easy never crashes: a 20 m/s hit bounces back");
	}
	{
		Drone d = armedAt(cfg, world, Vec3{ 4.85, 3, -4 }, Toughness::Normal);
		d.state.v.x = 2;
		d.state.v.z = 10;
		run(d, 0.3);
		CHECK(!d.crashed && d.state.v.x < 0, "a fast scrape along a wall is not a crash");
	}
	{
		// turned boxes: a 45 degree wall
		AABB b = box(-1, 0, -5, 1, 10, 5);
		b.turned = true;
		b.turn = makeTurn(10, 0, 3.14159265358979 / 4);
		Contact c;
		CHECK(sphereVsBox(Vec3{ 10 - 1.05 * std::cos(3.14159265358979 / 4), 3, 1.05 * std::sin(3.14159265358979 / 4) }, 0.11, b, c), "touches a turned box");
	}
}

// ---------- golden traces ----------

struct Limits
{
	double pos, vel, quat, rate, motor, volts;
};

static void traceTests(const std::string& dir)
{
	std::printf("golden traces from the web game (%s)\n", dir.c_str());
	// Same maths in the same order: differences come only from the C library's
	// exp/sin/cos/atan2/pow, so they stay tiny. A crash or a flip can amplify
	// them a little, never into a different flight.
	const Limits lim{ 1e-4, 1e-4, 1e-6, 1e-3, 1e-5, 1e-5 };
	int found = 0;
	std::vector<std::filesystem::path> files;
	for (const auto& e : std::filesystem::directory_iterator(dir))
		if (e.path().extension() == ".trace") files.push_back(e.path());
	std::sort(files.begin(), files.end());
	for (const auto& path : files)
	{
		found++;
		std::ifstream f(path, std::ios::binary);
		std::stringstream ss;
		ss << f.rdbuf();
		const TraceResult r = replayTrace(ss.str());
		std::printf("  %-22s rows %3d  pos %.1e m  vel %.1e  quat %.1e  rate %.1e  motor %.1e  volts %.1e  flags %d\n", r.name.c_str(), r.rows, r.maxPos, r.maxVel, r.maxQuat, r.maxRate, r.maxMotor, r.maxVolts, r.flagMismatches);
		const std::string what = "trace " + path.filename().string();
		CHECK(r.parsed, (what + " parses: " + r.error).c_str());
		CHECK(r.flagMismatches == 0, (what + ": armed/crashed/battery events match").c_str());
		CHECK(r.maxPos < lim.pos && r.maxVel < lim.vel && r.maxQuat < lim.quat && r.maxRate < lim.rate && r.maxMotor < lim.motor && r.maxVolts < lim.volts, (what + ": same flight").c_str());
	}
	CHECK(found >= 7, "all golden traces found");
}

int main(int argc, char** argv)
{
	flightTests();
	batteryTests();
	collisionTests();
	traceTests(argc > 1 ? argv[1] : "traces");
	std::printf("%d checks, %d failed\n", checks, failures);
	return failures == 0 ? 0 : 1;
}

// Tests for the C++ simulation core: a few of the web game's own unit tests
// (src/**/*.test.ts) mirrored, every golden trace replayed and compared, and the
// game's real flight model held to what a real 6S 5-inch quad does.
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
#include "Fpv/RealQuad.h"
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


// ---------- the real flight model: numbers a real 6S 5-inch quad shows ----------

namespace
{
/** A real-model drone high over an empty world. */
struct RealSim
{
	FlightConfig cfg;
	CollisionWorld world;
	Drone d;
	explicit RealSim(FlightConfig c, double floorY = -1000) : cfg(c), world({}, floorY), d(cfg)
	{
		d.reset(Vec3{ 0, floorY < -100 ? 100.0 : floorY + 0.11, 0 }, 0);
		d.battery.drain = false;
	}
	void run(Sticks st, double seconds, bool arm = true)
	{
		const int n = static_cast<int>(std::lround(seconds * 500));
		for (int i = 0; i < n; i++) d.step(1.0 / 500, st, arm, world);
	}
	double rpm(int i = 0) const { return d.real.omega[i] * 60 / (2 * Pi); }
};
} // namespace

static void realTests()
{
	std::printf("real flight model\n");
	const FlightConfig cfg = realConfig();
	{
		// the bench test the motor and prop are fitted to: 1,359 g at 31,268 rpm on 23.1 V
		const double w = steadyRotorSpeed(cfg.real, 1, 23.1);
		const double grams = staticThrust(cfg.real, w) / 9.81 * 1000;
		CHECK(std::abs(grams - 1359) < 1359 * 0.03 && std::abs(w * 60 / (2 * Pi) - 31268) < 31268 * 0.03, "full throttle matches the bench test (1,359 g, 31,268 rpm)");
		const double h = realHoverThrottle(cfg);
		CHECK(h > 0.18 && h < 0.32, "hovers at 18-32 % throttle, like a 6S 5-inch freestyle quad");
	}
	{
		RealSim s(cfg);
		s.run(Sticks{}, 0.2);
		s.run(Sticks{ realHoverThrottle(cfg, s.d.battery.cellVoltage()), 0, 0, 0 }, 3);
		CHECK(std::abs(s.d.state.v.y) < 1.5, "holds nearly still at the hover throttle");
		CHECK(s.d.battery.current > 4 && s.d.battery.current < 12, "draws 4-12 A in a hover");
		CHECK(s.rpm() > 8000 && s.rpm() < 14000, "hovers at 8,000-14,000 rpm");
	}
	{
		RealSim s(cfg);
		s.run(Sticks{}, 0.2);
		s.run(Sticks{ 0.25, 0, 0, 0 }, 1);
		double peakAmps = 0, lowCell = 9;
		for (int i = 0; i < 50; i++)
		{
			s.run(Sticks{ 1, 0, 0, 0 }, 0.02);
			peakAmps = std::max(peakAmps, s.d.battery.current);
			lowCell = std::min(lowCell, s.d.battery.cellVoltage());
		}
		CHECK(s.d.state.v.y > 22 && s.d.state.v.y < 38, "a punch-out reaches 80-140 km/h straight up in a second");
		CHECK(peakAmps > 90 && peakAmps < 180, "a punch-out draws 90-180 A");
		CHECK(lowCell > 3.4 && lowCell < 3.95, "a fresh pack sags to 3.4-3.95 V a cell in a punch-out");
	}
	{
		// spool-up from idle and spool-down with active braking
		RealSim s(cfg);
		s.run(Sticks{}, 0.3);
		const double w0 = s.d.real.omega[0];
		std::vector<double> w;
		for (int i = 0; i < 300; i++)
		{
			s.d.step(1.0 / 500, Sticks{ 1, 0, 0, 0 }, true, s.world);
			w.push_back(s.d.real.omega[0]);
		}
		int t50 = -1, t90 = -1;
		for (int i = 0; i < 300; i++)
		{
			const double f = (w[i] - w0) / (w.back() - w0);
			if (t50 < 0 && f > 0.5) t50 = (i + 1) * 2;
			if (t90 < 0 && f > 0.9) t90 = (i + 1) * 2;
		}
		CHECK(t50 >= 10 && t50 <= 50 && t90 >= 40 && t90 <= 150, "motors spool up from idle like a 2207 (half in 10-50 ms, 90 % in 40-150 ms)");
		const double top = s.d.real.omega[0];
		int down = -1;
		for (int i = 0; i < 100 && down < 0; i++)
		{
			s.d.step(1.0 / 500, Sticks{}, true, s.world);
			if (s.d.real.omega[0] < top / 2) down = (i + 1) * 2;
		}
		CHECK(down > 5 && down < 60, "and brake to half speed in 5-60 ms");
	}
	{
		// full throttle at a steep fixed tilt: the top speed of a 6S freestyle quad
		RealSim s(cfg);
		s.d.setMode(FlightMode::Acro);
		s.run(Sticks{}, 0.1);
		s.d.state.q = quatFromAxisAngle(1, 0, 0, -75 * Deg);
		for (int i = 0; i < 4000; i++)
		{
			const Vec3 fwd = rotateVec(s.d.state.q, Vec3{ 0, 0, -1 });
			const double pitch = std::asin(clamp(fwd.y, -1, 1)) / Deg;
			s.d.step(1.0 / 500, Sticks{ 1, 0, clamp((75 + pitch) * 0.02, -1, 1), 0 }, true, s.world);
		}
		const double kmh = -s.d.state.v.z * 3.6;
		CHECK(kmh > 110 && kmh < 170, "tops out at 110-170 km/h");
	}
	{
		// Betaflight's default PIDs fly it: a full roll stick is followed quickly, without ringing
		RealSim s(cfg);
		s.d.setMode(FlightMode::Acro);
		const double h = realHoverThrottle(cfg);
		s.run(Sticks{}, 0.1);
		s.run(Sticks{ h, 0, 0, 0 }, 0.5);
		double peak = 0;
		int t90 = -1;
		for (int i = 0; i < 300; i++)
		{
			s.d.step(1.0 / 500, Sticks{ h, 1, 0, 0 }, true, s.world);
			const double r = -s.d.state.w.z / Deg;
			peak = std::max(peak, r);
			if (t90 < 0 && r > 0.9 * 670) t90 = (i + 1) * 2;
		}
		const double end = -s.d.state.w.z / Deg;
		CHECK(t90 > 15 && t90 < 90, "reaches 90 % of a full roll rate in 15-90 ms on Betaflight defaults");
		CHECK(peak < 670 * 1.1 && std::abs(end - 670) < 670 * 0.03, "and holds it without overshooting by more than 10 %");
	}
	{
		RealSim s(cfg);
		s.d.setMode(FlightMode::Acro);
		s.run(Sticks{}, 0.1);
		s.run(Sticks{ 0, 1, 0, 0 }, 0.6);
		CHECK(-s.d.state.w.z / Deg > 600, "air mode: full roll rate at zero throttle");
	}
	{
		RealSim s(cfg);
		s.d.setMode(FlightMode::Angle);
		s.run(Sticks{}, 0.1);
		s.d.state.q = quatFromAxisAngle(0, 0, 1, 40 * Deg);
		s.run(Sticks{ realHoverThrottle(cfg), 0, 0, 0 }, 2);
		CHECK(tiltDeg(s.d.state) < 3, "angle mode levels itself from 40 degrees");
		s.d.state.q = quatFromAxisAngle(0, 0, 1, 179 * Deg);
		s.run(Sticks{ realHoverThrottle(cfg), 0, 0, 0 }, 2);
		CHECK(tiltDeg(s.d.state) < 5, "angle mode recovers from upside down");
	}
	{
		// prop wash: sinking into its own downwash shakes it; with forward speed it flies out of it
		auto shake = [&cfg](double sink, double forward) {
			RealSim s(cfg);
			s.d.setMode(FlightMode::Angle);
			s.run(Sticks{}, 0.1);
			const double h = realHoverThrottle(cfg, 4.15);
			s.run(Sticks{ h, 0, 0, 0 }, 1);
			s.d.state.v.y = -sink;
			s.d.state.v.z = -forward;
			double sum = 0;
			int n = 0;
			for (int i = 0; i < 500; i++)
			{
				s.d.step(1.0 / 500, Sticks{ clamp(h + 0.05 * (-sink - s.d.state.v.y), 0, 1), 0, 0, 0 }, true, s.world);
				if (i < 100) continue;
				sum += s.d.state.w.x * s.d.state.w.x + s.d.state.w.z * s.d.state.w.z;
				n++;
			}
			return std::sqrt(sum / n) / Deg;
		};
		const double still = shake(0, 0);
		const double washed = shake(6, 0);
		const double through = shake(6, 18);
		CHECK(still < 0.5, "no prop wash in a steady hover");
		CHECK(washed > 10, "prop wash shakes it when sinking into its own air");
		CHECK(through < washed / 3, "flying forward leaves the prop wash behind");
	}
	{
		// ground effect: a little more lift just over the ground
		RealSim low(cfg, 0);
		low.run(Sticks{}, 0.1);
		const double h = realHoverThrottle(cfg, low.d.battery.cellVoltage());
		low.run(Sticks{ h, 0, 0, 0 }, 0.4);
		RealSim high(cfg);
		high.run(Sticks{}, 0.1);
		high.run(Sticks{ h, 0, 0, 0 }, 0.4);
		CHECK(low.d.state.v.y > high.d.state.v.y + 0.05, "ground effect lifts it near the ground");
	}
	{
		// same flight whatever the frame rate
		auto flyAt = [&cfg](double fps) {
			RealSim s(cfg);
			s.run(Sticks{}, 0.1);
			FixedStep fixed(500);
			for (int frame = 0; frame < static_cast<int>(std::lround(1.5 * fps)); frame++)
				fixed.advance(1 / fps, [&](double dt) { s.d.step(dt, Sticks{ 0.5, 0.3, 0.2, 0.1 }, true, s.world); });
			return s.d.state.p;
		};
		const Vec3 a = flyAt(30), b = flyAt(144);
		CHECK(lengthVec(Vec3{ a.x - b.x, a.y - b.y, a.z - b.z }) < 0.05, "same real flight at 30 and 144 fps");
	}
}

int main(int argc, char** argv)
{
	flightTests();
	realTests();
	batteryTests();
	collisionTests();
	traceTests(argc > 1 ? argv[1] : "traces");
	std::printf("%d checks, %d failed\n", checks, failures);
	return failures == 0 ? 0 : 1;
}

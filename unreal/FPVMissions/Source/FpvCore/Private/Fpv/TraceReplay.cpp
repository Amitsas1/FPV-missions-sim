#include "Fpv/TraceReplay.h"

#include <algorithm>
#include <cmath>
#include <sstream>
#include <vector>

#include "Fpv/Collision.h"
#include "Fpv/Config.h"
#include "Fpv/Drone.h"

namespace fpv
{
namespace
{
struct Row
{
	int k = 0;
	Sticks sticks;
	bool arm = false;
	double s[21] = {};
	int flags[4] = {};
};
} // namespace

TraceResult replayTrace(const std::string& text)
{
	TraceResult res;
	FlightConfig cfg = defaultConfig();
	FlightMode mode = FlightMode::Acro;
	Toughness toughness = Toughness::Normal;
	bool drain = true;
	double spent = 0;
	Vec3 start;
	double startYaw = 0;
	std::vector<AABB> boxes;
	std::vector<SoftZone> soft;
	int every = 0;
	std::vector<Row> rows;

	std::istringstream in(text);
	std::string line;
	while (std::getline(in, line))
	{
		std::istringstream ls(line);
		std::string key;
		ls >> key;
		if (key == "scenario") ls >> res.name;
		else if (key == "mode")
		{
			std::string m;
			ls >> m;
			mode = m == "angle" ? FlightMode::Angle : FlightMode::Acro;
		}
		else if (key == "rates")
		{
			std::string r;
			ls >> r;
			cfg.profile = r == "soft" ? softRates() : radioRates();
		}
		else if (key == "toughness")
		{
			std::string t;
			ls >> t;
			toughness = t == "easy" ? Toughness::Easy : t == "hard" ? Toughness::Hard : Toughness::Normal;
		}
		else if (key == "drain") { int d = 1; ls >> d; drain = d != 0; }
		else if (key == "spent") ls >> spent;
		else if (key == "start") ls >> start.x >> start.y >> start.z >> startYaw;
		else if (key == "box")
		{
			double v[9];
			int n = 0;
			while (n < 9 && ls >> v[n]) n++;
			AABB b = box(v[0], v[1], v[2], v[3], v[4], v[5]);
			if (n == 9)
			{
				b.turned = true;
				b.turn = makeTurn(v[6], v[7], v[8]);
			}
			boxes.push_back(b);
		}
		else if (key == "soft")
		{
			double v[8];
			int n = 0;
			while (n < 8 && ls >> v[n]) n++;
			SoftZone z;
			z.x = v[0];
			z.y = v[1];
			z.z = v[2];
			z.rx = v[3];
			z.ry = v[4];
			if (n == 8)
			{
				z.hasTo = true;
				z.to = Vec3{ v[5], v[6], v[7] };
			}
			soft.push_back(z);
		}
		else if (key == "every") ls >> every;
		else if (key == "row")
		{
			Row r;
			int arm = 0;
			std::string bar;
			ls >> r.k >> r.sticks.throttle >> r.sticks.roll >> r.sticks.pitch >> r.sticks.yaw >> arm >> bar;
			r.arm = arm != 0;
			for (double& v : r.s) ls >> v;
			for (int& f : r.flags) ls >> f;
			if (!ls)
			{
				res.error = "bad row: " + line.substr(0, 60);
				return res;
			}
			rows.push_back(r);
		}
	}
	if (every <= 0 || rows.empty())
	{
		res.error = "no rows";
		return res;
	}
	res.parsed = true;
	res.rows = static_cast<int>(rows.size());

	CollisionWorld world(boxes);
	if (!soft.empty()) world.foliage = std::make_unique<Foliage>(soft);
	Drone drone(cfg);
	drone.setMode(mode);
	drone.toughness = toughness;
	drone.battery.drain = drain;
	drone.reset(start, startYaw);
	if (spent > 0)
	{
		drone.battery.spent = spent;
		drone.battery.voltage = drone.battery.restingVoltage();
	}

	const double dt = 1 / cfg.physicsHz;
	for (size_t i = 0; i < rows.size(); i++)
	{
		const Row& r = rows[i];
		const QuadState& s = drone.state;
		const Battery& b = drone.battery;
		const double mine[21] = { s.p.x, s.p.y, s.p.z, s.v.x, s.v.y, s.v.z, s.q.x, s.q.y, s.q.z, s.q.w, s.w.x, s.w.y, s.w.z, s.motor[0], s.motor[1], s.motor[2], s.motor[3], b.voltage, b.current, b.used, drone.gForce };
		auto diff = [&](int from, int to) {
			double m = 0;
			for (int j = from; j < to; j++) m = std::max(m, std::abs(mine[j] - r.s[j]));
			return m;
		};
		res.maxPos = std::max(res.maxPos, diff(0, 3));
		res.maxVel = std::max(res.maxVel, diff(3, 6));
		res.maxQuat = std::max(res.maxQuat, diff(6, 10));
		res.maxRate = std::max(res.maxRate, diff(10, 13));
		res.maxMotor = std::max(res.maxMotor, diff(13, 17));
		res.maxVolts = std::max(res.maxVolts, diff(17, 18));
		const int flags[4] = { drone.armed ? 1 : 0, drone.crashed ? 1 : 0, drone.powerLost ? 1 : 0, drone.upsideDown ? 1 : 0 };
		bool same = true;
		for (int j = 0; j < 4; j++) same = same && flags[j] == r.flags[j];
		if (!same)
		{
			res.flagMismatches++;
			if (res.firstFlagMismatch < 0) res.firstFlagMismatch = r.k;
		}
		if (i + 1 == rows.size()) break;
		for (int j = 0; j < every; j++)
		{
			drone.step(dt, r.sticks, r.arm, world);
			// as the game loop does: disarming after a crash continues from just before it
			if (drone.wantsContinue) drone.continueHere(world, start, startYaw);
		}
	}
	return res;
}
} // namespace fpv

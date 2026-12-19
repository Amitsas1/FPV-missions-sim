#include "Fpv/Collision.h"

#include <algorithm>
#include <cmath>

namespace fpv
{
namespace
{
int64_t cellKey(int64_t x, int64_t z) { return (x << 32) ^ (z & 0xffffffffLL); }

struct Bounds2
{
	double x0, z0, x1, z1;
};

Bounds2 worldBounds(const AABB& b)
{
	if (!b.turned) return { b.min.x, b.min.z, b.max.x, b.max.z };
	Bounds2 o{ 1e300, 1e300, -1e300, -1e300 };
	for (double lx : { b.min.x, b.max.x })
	{
		for (double lz : { b.min.z, b.max.z })
		{
			const double wx = b.turn.x + lx * b.turn.cos + lz * b.turn.sin;
			const double wz = b.turn.z - lx * b.turn.sin + lz * b.turn.cos;
			o.x0 = std::min(o.x0, wx);
			o.z0 = std::min(o.z0, wz);
			o.x1 = std::max(o.x1, wx);
			o.z1 = std::max(o.z1, wz);
		}
	}
	return o;
}

bool sphereVsAlignedBox(const Vec3& p, double r, const AABB& b, Contact& out)
{
	const double cx = p.x < b.min.x ? b.min.x : p.x > b.max.x ? b.max.x : p.x;
	const double cy = p.y < b.min.y ? b.min.y : p.y > b.max.y ? b.max.y : p.y;
	const double cz = p.z < b.min.z ? b.min.z : p.z > b.max.z ? b.max.z : p.z;
	const double dx = p.x - cx;
	const double dy = p.y - cy;
	const double dz = p.z - cz;
	const double d2 = dx * dx + dy * dy + dz * dz;
	if (d2 >= r * r) return false;
	if (d2 > 1e-12)
	{
		const double d = std::sqrt(d2);
		out.nx = dx / d;
		out.ny = dy / d;
		out.nz = dz / d;
		out.depth = r - d;
		return true;
	}
	// centre inside the box: push out through the nearest face (first one wins a tie)
	const double faces[6][4] = {
		{ p.x - b.min.x, -1, 0, 0 },
		{ b.max.x - p.x, 1, 0, 0 },
		{ p.y - b.min.y, 0, -1, 0 },
		{ b.max.y - p.y, 0, 1, 0 },
		{ p.z - b.min.z, 0, 0, -1 },
		{ b.max.z - p.z, 0, 0, 1 },
	};
	int best = 0;
	for (int i = 1; i < 6; i++)
		if (faces[i][0] < faces[best][0]) best = i;
	out.nx = faces[best][1];
	out.ny = faces[best][2];
	out.nz = faces[best][3];
	out.depth = faces[best][0] + r;
	return true;
}
} // namespace

AABB box(double x0, double y0, double z0, double x1, double y1, double z1)
{
	AABB b;
	b.min = { std::min(x0, x1), std::min(y0, y1), std::min(z0, z1) };
	b.max = { std::max(x0, x1), std::max(y0, y1), std::max(z0, z1) };
	return b;
}

bool sphereVsBox(const Vec3& p, double r, const AABB& b, Contact& out)
{
	if (!b.turned) return sphereVsAlignedBox(p, r, b, out);
	// a turned box: test in its own frame, then turn the answer back
	const Turn& t = b.turn;
	const double dx = p.x - t.x;
	const double dz = p.z - t.z;
	const Vec3 local{ dx * t.cos - dz * t.sin, p.y, dx * t.sin + dz * t.cos };
	if (!sphereVsAlignedBox(local, r, b, out)) return false;
	const double nx = out.nx * t.cos + out.nz * t.sin;
	const double nz = -out.nx * t.sin + out.nz * t.cos;
	out.nx = nx;
	out.nz = nz;
	return true;
}

CollisionWorld::CollisionWorld(std::vector<AABB> inBoxes, double inGroundY, double inCellSize, const Ground* inGround)
	: groundY(inGroundY), ground(inGround), boxList(std::move(inBoxes)), cellSize(inCellSize)
{
	for (int i = 0; i < static_cast<int>(boxList.size()); i++)
	{
		const Bounds2 wb = worldBounds(boxList[i]);
		const int64_t x0 = static_cast<int64_t>(std::floor(wb.x0 / cellSize));
		const int64_t x1 = static_cast<int64_t>(std::floor(wb.x1 / cellSize));
		const int64_t z0 = static_cast<int64_t>(std::floor(wb.z0 / cellSize));
		const int64_t z1 = static_cast<int64_t>(std::floor(wb.z1 / cellSize));
		for (int64_t x = x0; x <= x1; x++)
			for (int64_t z = z0; z <= z1; z++) cells[cellKey(x, z)].push_back(i);
	}
}

double CollisionWorld::floorBelow(const Vec3& p, double r) const
{
	std::vector<Contact> out;
	const double step = 0.05;
	const double gY = groundAt(p.x, p.z);
	Vec3 q{ p.x, std::max(p.y, gY + r), p.z };
	for (; q.y > gY + r - step; q.y -= step)
	{
		const int n = sphereContacts(q, r, out);
		double lift = -1;
		for (int i = 0; i < n; i++)
			if (out[i].ny > 0.7) lift = std::max(lift, out[i].depth);
		if (lift >= 0) return q.y + lift;
	}
	return gY + r;
}

int CollisionWorld::sphereContacts(const Vec3& p, double r, std::vector<Contact>& out) const
{
	int n = 0;
	auto take = [&out, &n]() -> Contact& {
		if (static_cast<int>(out.size()) <= n) out.resize(n + 1);
		return out[n];
	};
	if (ground)
	{
		if (ground->contact(p, r, take()) > 0) n++;
	}
	else if (p.y - r < groundY)
	{
		Contact& c = take();
		c.nx = 0;
		c.ny = 1;
		c.nz = 0;
		c.depth = groundY - (p.y - r);
		n++;
	}
	const double s = cellSize;
	const int64_t x0 = static_cast<int64_t>(std::floor((p.x - r) / s));
	const int64_t x1 = static_cast<int64_t>(std::floor((p.x + r) / s));
	const int64_t z0 = static_cast<int64_t>(std::floor((p.z - r) / s));
	const int64_t z1 = static_cast<int64_t>(std::floor((p.z + r) / s));
	const bool dedupe = !(x0 == x1 && z0 == z1);
	std::vector<int> seen;
	for (int64_t x = x0; x <= x1; x++)
	{
		for (int64_t z = z0; z <= z1; z++)
		{
			const auto it = cells.find(cellKey(x, z));
			if (it == cells.end()) continue;
			for (int bi : it->second)
			{
				if (dedupe)
				{
					if (std::find(seen.begin(), seen.end(), bi) != seen.end()) continue;
					seen.push_back(bi);
				}
				if (sphereVsBox(p, r, boxList[bi], take())) n++;
			}
		}
	}
	return n;
}

Foliage::Foliage(std::vector<SoftZone> inZones, double inCellSize) : zones(std::move(inZones)), cellSize(inCellSize)
{
	for (int i = 0; i < static_cast<int>(zones.size()); i++)
	{
		const SoftZone& z = zones[i];
		const double tx = z.hasTo ? z.to.x : z.x;
		const double tz = z.hasTo ? z.to.z : z.z;
		const double x0 = std::min(z.x, tx) - z.rx;
		const double x1 = std::max(z.x, tx) + z.rx;
		const double z0 = std::min(z.z, tz) - z.rx;
		const double z1 = std::max(z.z, tz) + z.rx;
		for (int64_t x = static_cast<int64_t>(std::floor(x0 / cellSize)); x <= static_cast<int64_t>(std::floor(x1 / cellSize)); x++)
			for (int64_t k = static_cast<int64_t>(std::floor(z0 / cellSize)); k <= static_cast<int64_t>(std::floor(z1 / cellSize)); k++)
				cells[cellKey(x, k)].push_back(i);
	}
}

double Foliage::density(const Vec3& p) const
{
	const auto it = cells.find(cellKey(static_cast<int64_t>(std::floor(p.x / cellSize)), static_cast<int64_t>(std::floor(p.z / cellSize))));
	if (it == cells.end()) return 0;
	double best = 0;
	for (int zi : it->second)
	{
		const SoftZone& z = zones[zi];
		double q;
		if (z.hasTo)
		{
			// distance to the segment, as a fraction of the radius
			const double ax = z.to.x - z.x;
			const double ay = z.to.y - z.y;
			const double az = z.to.z - z.z;
			const double len2 = ax * ax + ay * ay + az * az;
			const double t = len2 > 0 ? std::min(1.0, std::max(0.0, ((p.x - z.x) * ax + (p.y - z.y) * ay + (p.z - z.z) * az) / len2)) : 0;
			const double dx = p.x - (z.x + ax * t);
			const double dy = p.y - (z.y + ay * t);
			const double dz = p.z - (z.z + az * t);
			q = (dx * dx + dy * dy + dz * dz) / (z.rx * z.rx);
		}
		else
		{
			const double dx = (p.x - z.x) / z.rx;
			const double dy = (p.y - z.y) / z.ry;
			const double dz = (p.z - z.z) / z.rx;
			q = dx * dx + dy * dy + dz * dz;
		}
		if (q < 1) best = std::max(best, 1 - q);
	}
	return best;
}
} // namespace fpv

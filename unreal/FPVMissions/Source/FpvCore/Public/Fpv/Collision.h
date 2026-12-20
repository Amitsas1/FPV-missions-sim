#pragma once

#include <cstdint>
#include <memory>
#include <unordered_map>
#include <vector>

#include "Fpv/FpvApi.h"
#include "Fpv/Math.h"

/**
 * Everything solid, and the soft places (leaves, wires): port of
 * src/world/collision.ts. Same box order and same grid, so contacts come
 * out in the same order as in the web game.
 */
namespace fpv
{
/** Where a turned box's own frame sits: origin at (x, z), turned by yaw (positive turns left). */
struct Turn
{
	double x = 0, z = 0, cos = 1, sin = 0;
};

inline Turn makeTurn(double x, double z, double yaw) { return Turn{ x, z, std::cos(yaw), std::sin(yaw) }; }

/** A box: min/max in its own frame; without a turn that is the world. */
struct AABB
{
	Vec3 min;
	Vec3 max;
	bool turned = false;
	Turn turn;
};

FPVCORE_API AABB box(double x0, double y0, double z0, double x1, double y1, double z1);

/** A touch between the drone's sphere and the world. n points away from the surface. */
struct Contact
{
	double nx = 0, ny = 0, nz = 0;
	/** How far the sphere is inside the surface, metres. */
	double depth = 0;
};

/** The ground under everything: the terrain (flat ground needs none). */
class FPVCORE_API Ground
{
public:
	virtual ~Ground() = default;
	/** Writes at most one contact for a sphere at p; returns how many. */
	virtual int contact(const Vec3& p, double r, Contact& out) const = 0;
	/** Height of the ground at (x, z). */
	virtual double surface(double x, double z) const = 0;
};

/** Sphere against one box. Returns false if they do not touch. */
FPVCORE_API bool sphereVsBox(const Vec3& p, double r, const AABB& b, Contact& out);

/**
 * A soft place: an upright ellipsoid (a tree's canopy), or, with hasTo, a
 * rope-like tube of radius rx from (x, y, z) to `to` (a wire, a washing line).
 */
struct SoftZone
{
	double x = 0, y = 0, z = 0;
	double rx = 0, ry = 0;
	bool hasTo = false;
	Vec3 to;
};

class FPVCORE_API Foliage
{
public:
	explicit Foliage(std::vector<SoftZone> inZones, double inCellSize = 16);
	/** 0 outside every zone, rising to 1 at a canopy's middle (or a tube's centre line). */
	double density(const Vec3& p) const;

private:
	std::vector<SoftZone> zones;
	double cellSize;
	std::unordered_map<int64_t, std::vector<int>> cells;
};

/**
 * Everything the drone can touch. The game's own scenes implement it on top of
 * their engine's collision (in Unreal: FFpvSceneWorld); CollisionWorld below is
 * the web game's version (boxes, terrain, soft zones), used by the tests.
 */
class FPVCORE_API World
{
public:
	virtual ~World() = default;
	/** Drop a sphere straight down from p until it rests on something facing up; returns its centre's height there. */
	virtual double floorBelow(const Vec3& p, double r) const = 0;
	/** How deep p is in leaves or wires: 0 outside, up to 1. */
	virtual double foliageAt(const Vec3& p) const = 0;
	/** All surfaces a sphere at p touches: fills out from the start, returns how many. */
	virtual int sphereContacts(const Vec3& p, double r, std::vector<Contact>& out) const = 0;
};

class FPVCORE_API CollisionWorld : public World
{
public:
	/** Boxes, a flat ground at groundY (used when there is no terrain), grid cell size, and the terrain if any. */
	explicit CollisionWorld(std::vector<AABB> inBoxes, double inGroundY = 0, double inCellSize = 8, const Ground* inGround = nullptr);

	const std::vector<AABB>& boxes() const { return boxList; }
	double groundY;
	const Ground* ground;
	/** Trees' leaves, wires and washing (none in a level without them). */
	std::unique_ptr<Foliage> foliage;

	double floorBelow(const Vec3& p, double r) const override;
	double foliageAt(const Vec3& p) const override { return foliage ? foliage->density(p) : 0; }
	double groundAt(double x, double z) const { return ground ? ground->surface(x, z) : groundY; }
	int sphereContacts(const Vec3& p, double r, std::vector<Contact>& out) const override;

private:
	std::vector<AABB> boxList;
	double cellSize;
	std::unordered_map<int64_t, std::vector<int>> cells;
};
} // namespace fpv

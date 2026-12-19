#pragma once

#include <cmath>

/**
 * Tiny vector and quaternion helpers for the flight model: a line-by-line
 * port of src/flight/math.ts. Axes follow the web game (Three.js):
 * +x right, +y up, -z forward. Unreal's axes only appear in the game
 * module (FpvUnits.h).
 */
namespace fpv
{
struct Vec3
{
	double x = 0, y = 0, z = 0;
};

struct Quat
{
	double x = 0, y = 0, z = 0, w = 1;
};

constexpr double Pi = 3.14159265358979323846;
constexpr double Deg = Pi / 180.0;

inline double clamp(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }

inline double lengthVec(const Vec3& a) { return std::sqrt(a.x * a.x + a.y * a.y + a.z * a.z); }

inline double dotVec(const Vec3& a, const Vec3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

/** a × b */
inline Vec3 crossVec(const Vec3& a, const Vec3& b)
{
	return { a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x };
}

/** q · v · q⁻¹ : turns a body-frame vector into a world-frame one. */
inline Vec3 rotateVec(const Quat& q, const Vec3& v)
{
	// t = 2 (q.xyz × v);  v' = v + w t + q.xyz × t
	const double tx = 2 * (q.y * v.z - q.z * v.y);
	const double ty = 2 * (q.z * v.x - q.x * v.z);
	const double tz = 2 * (q.x * v.y - q.y * v.x);
	return {
		v.x + q.w * tx + (q.y * tz - q.z * ty),
		v.y + q.w * ty + (q.z * tx - q.x * tz),
		v.z + q.w * tz + (q.x * ty - q.y * tx),
	};
}

/** q⁻¹ · v · q : turns a world-frame vector into a body-frame one. */
inline Vec3 inverseRotateVec(const Quat& q, const Vec3& v)
{
	return rotateVec(Quat{ -q.x, -q.y, -q.z, q.w }, v);
}

/** a · b (apply b first, then a). */
inline Quat multiplyQuat(const Quat& a, const Quat& b)
{
	return {
		a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
		a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
		a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
		a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
	};
}

inline void normalizeQuat(Quat& q)
{
	double l = std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
	if (l == 0) l = 1;
	q.x /= l;
	q.y /= l;
	q.z /= l;
	q.w /= l;
}

inline Quat conjugateQuat(const Quat& q) { return { -q.x, -q.y, -q.z, q.w }; }

inline Quat quatFromAxisAngle(double ax, double ay, double az, double angle)
{
	const double h = angle / 2;
	const double s = std::sin(h);
	return { ax * s, ay * s, az * s, std::cos(h) };
}

/** Rotate q by a body-frame angular velocity w (rad/s) for dt seconds: q ← q · exp(w dt / 2). */
inline void integrateBodyRate(Quat& q, const Vec3& w, double dt)
{
	const double rate = std::sqrt(w.x * w.x + w.y * w.y + w.z * w.z);
	if (rate < 1e-12) return;
	const Quat step = quatFromAxisAngle(w.x / rate, w.y / rate, w.z / rate, rate * dt);
	q = multiplyQuat(q, step);
	normalizeQuat(q);
}

/** The rotation vector (axis × angle, radians) of q, the short way round. */
inline Vec3 rotationVector(const Quat& q)
{
	double x = q.x, y = q.y, z = q.z, w = q.w;
	if (w < 0)
	{
		x = -x;
		y = -y;
		z = -z;
		w = -w;
	}
	const double s = std::sqrt(x * x + y * y + z * z);
	if (s < 1e-9) return { 2 * x, 2 * y, 2 * z };
	const double angle = 2 * std::atan2(s, w);
	return { (x / s) * angle, (y / s) * angle, (z / s) * angle };
}

/** Heading-only rotation about world up; yaw 0 faces -z. */
inline Quat quatFromYaw(double yaw) { return quatFromAxisAngle(0, 1, 0, yaw); }
} // namespace fpv

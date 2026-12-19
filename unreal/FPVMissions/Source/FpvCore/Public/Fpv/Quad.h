#pragma once

#include "Fpv/Config.h"
#include "Fpv/FpvApi.h"
#include "Fpv/Math.h"

/**
 * The quad as a rigid body: port of src/flight/quad.ts.
 *
 * Body frame (same as the camera): +x right, +y up (thrust), -z forward.
 * Motors in an X: 0 front-right, 1 rear-right, 2 rear-left, 3 front-left.
 *  - positive w.x = nose UP
 *  - positive w.y = nose LEFT (counter-clockwise seen from above)
 *  - positive w.z = roll LEFT (left side down)
 */
namespace fpv
{
struct QuadState
{
	Vec3 p; // position, world, m
	Vec3 v; // velocity, world, m/s
	Quat q; // orientation, body → world
	Vec3 w; // angular velocity, body frame, rad/s
	double motor[4] = { 0, 0, 0, 0 }; // motor speeds 0..1 (thrust grows with the square)
};

constexpr double MotorPitch[4] = { 1, -1, -1, 1 }; // front motors lift → nose up
constexpr double MotorRoll[4] = { 1, 1, -1, -1 }; // right motors lift → roll left
constexpr double MotorYaw[4] = { 1, -1, 1, -1 }; // prop drag reaction torque

/**
 * Advance the body by dt seconds with the given motor commands (0..1).
 * thrustScale: share of the rated thrust the motors can make (a sagging battery gives less).
 */
FPVCORE_API void stepQuad(QuadState& s, const double command[4], const QuadConfig& cfg, double gravity, double dt, double thrustScale = 1);
} // namespace fpv

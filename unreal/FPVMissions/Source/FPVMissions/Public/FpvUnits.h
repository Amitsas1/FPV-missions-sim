#pragma once

#include "CoreMinimal.h"
#include "Fpv/Math.h"

/**
 * The one place that converts between the simulation's frame and Unreal's.
 *
 *   simulation (web game): metres, +x east, +y up, -z north (forward), right-handed
 *   Unreal:                centimetres, +X forward (north), +Y right (east), +Z up, left-handed
 *
 * Unreal = Origin + (-z, x, y) * 100. The mirror between the two is the
 * handedness flip; directions and rotations go through the same mapping.
 */
namespace FpvUnits
{
inline FVector Dir(const fpv::Vec3& v) { return FVector(-v.z, v.x, v.y); }

inline fpv::Vec3 SimDir(const FVector& v) { return fpv::Vec3{ v.Y, v.Z, -v.X }; }

inline FVector Pos(const fpv::Vec3& p, const FVector& Origin) { return Origin + Dir(p) * 100.0; }

inline fpv::Vec3 SimPos(const FVector& p, const FVector& Origin) { return SimDir((p - Origin) / 100.0); }

/** A simulation orientation (body → world) as an Unreal rotation: body forward (-z) → X, right (+x) → Y, up (+y) → Z. */
inline FQuat Rot(const fpv::Quat& q)
{
	const FVector X = Dir(fpv::rotateVec(q, fpv::Vec3{ 0, 0, -1 }));
	const FVector Y = Dir(fpv::rotateVec(q, fpv::Vec3{ 1, 0, 0 }));
	const FVector Z = Dir(fpv::rotateVec(q, fpv::Vec3{ 0, 1, 0 }));
	FQuat Out(FMatrix(X, Y, Z, FVector::ZeroVector));
	Out.Normalize();
	return Out;
}

/** Unreal yaw (degrees, positive turns right) → simulation heading (radians, positive turns left, 0 faces -z). */
inline double SimYaw(double UnrealYawDegrees) { return -FMath::DegreesToRadians(UnrealYawDegrees); }
} // namespace FpvUnits

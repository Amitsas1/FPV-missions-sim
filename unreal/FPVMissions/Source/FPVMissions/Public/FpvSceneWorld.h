#pragma once

#include "CoreMinimal.h"
#include "Engine/EngineTypes.h"
#include "Engine/OverlapResult.h"
#include "Fpv/Collision.h"

class UWorld;

/** The collision channel the drone collides on ("Drone" in Config/DefaultEngine.ini). Leaves and grass ignore it. */
constexpr ECollisionChannel ECC_FpvDrone = ECC_GameTraceChannel1;

/**
 * What the drone touches, taken straight from the Unreal level's own collision:
 * houses, rocks, walls, the landscape, anything that blocks the "Drone" channel.
 * So the drone hits exactly what is drawn, however the level was built (by hand,
 * by PCG, from Fab assets).
 *
 * Each physics step does one sphere overlap query and asks each touched body
 * for the way out (its minimum translation), which is the contact the flight
 * core's crash and bounce logic wants. Soft places (leaves, wires) stay soft
 * zones (fpv::Foliage), filled by whoever builds the level.
 */
class FPVMISSIONS_API FFpvSceneWorld : public fpv::World
{
public:
	/** Origin: where the simulation's (0, 0, 0) is in the level. */
	FFpvSceneWorld(UWorld* InWorld, const FVector& InOrigin);

	double floorBelow(const fpv::Vec3& p, double r) const override;
	double foliageAt(const fpv::Vec3& p) const override;
	int sphereContacts(const fpv::Vec3& p, double r, std::vector<fpv::Contact>& out) const override;

	/** Leaves, wires, washing lines, in simulation coordinates. */
	TUniquePtr<fpv::Foliage> Foliage;
	/** Never collide with these (the drone's own actor). */
	TArray<AActor*> Ignore;
	/** Overlap queries made so far (for the performance log). */
	mutable int64 Queries = 0;

private:
	TWeakObjectPtr<UWorld> World;
	FVector Origin;
	mutable TArray<FOverlapResult> Overlaps;
};

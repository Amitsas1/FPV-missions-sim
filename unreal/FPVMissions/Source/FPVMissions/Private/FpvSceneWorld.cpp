#include "FpvSceneWorld.h"

#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/PrimitiveComponent.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "PhysicsEngine/BodyInstance.h"
#include "FpvUnits.h"

FFpvSceneWorld::FFpvSceneWorld(UWorld* InWorld, const FVector& InOrigin) : World(InWorld), Origin(InOrigin) {}

double FFpvSceneWorld::foliageAt(const fpv::Vec3& p) const
{
	return Foliage ? Foliage->density(p) : 0;
}

int FFpvSceneWorld::sphereContacts(const fpv::Vec3& p, double r, std::vector<fpv::Contact>& out) const
{
	UWorld* W = World.Get();
	if (!W) return 0;
	const FVector Centre = FpvUnits::Pos(p, Origin);
	const FCollisionShape Sphere = FCollisionShape::MakeSphere(float(r * 100));
	FCollisionQueryParams Params(SCENE_QUERY_STAT(FpvDroneContacts), false);
	Params.AddIgnoredActors(Ignore);
	Overlaps.Reset();
	Queries++;
	W->OverlapMultiByChannel(Overlaps, Centre, FQuat::Identity, ECC_FpvDrone, Sphere, Params);

	int n = 0;
	for (const FOverlapResult& O : Overlaps)
	{
		const UPrimitiveComponent* C = O.GetComponent();
		if (!C) continue;
		// instanced meshes (PCG, foliage tools) have one body per instance
		const FBodyInstance* Body = C->GetBodyInstance(NAME_None, true, O.GetItemIndex());
		if (!Body) continue;
		FMTDResult Mtd;
		if (!Body->OverlapTest(Centre, FQuat::Identity, Sphere, &Mtd)) continue;
		if (Mtd.Distance <= UE_KINDA_SMALL_NUMBER || Mtd.Direction.IsNearlyZero()) continue;
		if (static_cast<int>(out.size()) <= n) out.resize(n + 1);
		fpv::Contact& Out = out[n++];
		const fpv::Vec3 Normal = FpvUnits::SimDir(Mtd.Direction.GetSafeNormal());
		Out.nx = Normal.x;
		Out.ny = Normal.y;
		Out.nz = Normal.z;
		Out.depth = Mtd.Distance / 100.0;
	}
	return n;
}

double FFpvSceneWorld::floorBelow(const fpv::Vec3& p, double r) const
{
	UWorld* W = World.Get();
	if (!W) return p.y;
	// sweep the sphere straight down to the first thing under it
	const FVector Start = FpvUnits::Pos(p, Origin);
	const FVector End = Start - FVector(0, 0, 200000);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(FpvDroneFloor), false);
	Params.AddIgnoredActors(Ignore);
	FHitResult Hit;
	const FCollisionShape Sphere = FCollisionShape::MakeSphere(float(r * 100));
	if (!W->SweepSingleByChannel(Hit, Start, End, FQuat::Identity, ECC_FpvDrone, Sphere, Params)) return p.y;
	double Y = FpvUnits::SimPos(Hit.Location, Origin).y;
	if (Hit.ImpactNormal.Z > 0.7 && !Hit.bStartPenetrating) return Y;
	// landed on a slope, an edge or started inside something: step down until something facing up holds it (like CollisionWorld)
	std::vector<fpv::Contact> Contacts;
	fpv::Vec3 Q{ p.x, Hit.bStartPenetrating ? p.y : Y, p.z };
	for (int i = 0; i < 400; i++, Q.y -= 0.05)
	{
		const int N = sphereContacts(Q, r, Contacts);
		double Lift = -1;
		for (int k = 0; k < N; k++)
			if (Contacts[k].ny > 0.7) Lift = FMath::Max(Lift, Contacts[k].depth);
		if (Lift >= 0) return Q.y + Lift;
	}
	return Y;
}

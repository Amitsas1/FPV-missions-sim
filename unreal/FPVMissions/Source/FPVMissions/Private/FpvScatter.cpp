#include "FpvScatter.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"
#include "UObject/ConstructorHelpers.h"
#include "FpvUnits.h"

AFpvScatter::AFpvScatter()
{
	PrimaryActorTick.bCanEverTick = false;
	Copies = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("Copies"));
	RootComponent = Copies;
	Copies->SetMobility(EComponentMobility::Static);
	Trunks = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("Trunks"));
	Trunks->SetupAttachment(Copies);
	Trunks->SetMobility(EComponentMobility::Static);
	// trunks are only collision: the tree's own mesh draws them
	Trunks->SetVisibility(false);
	Trunks->SetHiddenInGame(true);
	Trunks->SetCastShadow(false);
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	if (Cylinder.Succeeded()) Trunks->SetStaticMesh(Cylinder.Object);
}

void AFpvScatter::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Build();
}

void AFpvScatter::Build()
{
	Copies->ClearInstances();
	Trunks->ClearInstances();
	Copies->SetStaticMesh(Mesh);
	Copies->SetCollisionProfileName(bSolid ? UCollisionProfile::BlockAll_ProfileName : UCollisionProfile::NoCollision_ProfileName);
	Copies->SetCastShadow(bCastShadow);
	Copies->SetCullDistances(0, int32(CullDistance));
	if (!Mesh) return;
	Copies->AddInstances(Instances, false, false);

	const bool bTrunks = Trunk.X > 0 && Trunk.Y > 0;
	Trunks->SetCollisionProfileName(bTrunks ? UCollisionProfile::BlockAll_ProfileName : UCollisionProfile::NoCollision_ProfileName);
	if (!bTrunks) return;
	// the engine's cylinder: 100 cm across, 100 cm tall, centred on its origin
	TArray<FTransform> Posts;
	Posts.Reserve(Instances.Num());
	for (const FTransform& T : Instances)
	{
		const double S = T.GetScale3D().Z;
		const double H = Trunk.Y * S;
		const double D = 2 * Trunk.X * T.GetScale3D().X;
		Posts.Emplace(FQuat::Identity, T.GetLocation() + FVector(0, 0, H / 2), FVector(D / 100, D / 100, H / 100));
	}
	Trunks->AddInstances(Posts, false, false);
}

void AFpvScatter::AddSoftZones(std::vector<fpv::SoftZone>& Out, const FVector& Origin) const
{
	if (!Mesh || CanopyShape.IsNearlyZero()) return;
	const FBox B = Mesh->GetBoundingBox();
	const FVector Ext = B.GetExtent();
	const FTransform& Base = GetActorTransform();
	for (const FTransform& Local : Instances)
	{
		const FTransform T = Local * Base;
		const FVector S = T.GetScale3D();
		const FVector Centre = T.TransformPosition(FVector(B.GetCenter().X, B.GetCenter().Y, B.Min.Z + (B.Max.Z - B.Min.Z) * CanopyShape.X));
		const fpv::Vec3 P = FpvUnits::SimPos(Centre, Origin);
		fpv::SoftZone Z;
		Z.x = P.x;
		Z.y = P.y;
		Z.z = P.z;
		Z.rx = FMath::Max(Ext.X * S.X, Ext.Y * S.Y) * CanopyShape.Y / 100.0;
		Z.ry = Ext.Z * S.Z * CanopyShape.Z / 100.0;
		Out.push_back(Z);
	}
}

AFpvSoftLines::AFpvSoftLines()
{
	PrimaryActorTick.bCanEverTick = false;
	Lines = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Lines"));
	RootComponent = Lines;
	Lines->SetMobility(EComponentMobility::Static);
	Lines->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
}

void AFpvSoftLines::SetMesh(UStaticMesh* InMesh)
{
	Lines->SetStaticMesh(InMesh);
}

void AFpvSoftLines::AddSoftZones(std::vector<fpv::SoftZone>& Out, const FVector& Origin) const
{
	const int32 N = FMath::Min(Starts.Num(), Ends.Num());
	for (int32 i = 0; i < N; i++)
	{
		const fpv::Vec3 A = FpvUnits::SimPos(Starts[i], Origin);
		const fpv::Vec3 B = FpvUnits::SimPos(Ends[i], Origin);
		fpv::SoftZone Z;
		Z.x = A.x;
		Z.y = A.y;
		Z.z = A.z;
		Z.rx = Radius / 100.0;
		Z.ry = Radius / 100.0;
		Z.hasTo = true;
		Z.to = B;
		Out.push_back(Z);
	}
}

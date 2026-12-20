#pragma once

#include <vector>

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "Fpv/Collision.h"
#include "FpvScatter.generated.h"

class UInstancedStaticMeshComponent;
class UStaticMesh;
class UStaticMeshComponent;

/**
 * Many copies of one mesh (terrace walls, olive trees, rocks), drawn as instances.
 * The village builder (unreal/art/village/level.py) fills it and calls Build().
 *
 * Solid copies collide with the drone through their mesh's collision. Trees are not
 * solid: their trunks are hidden cylinders that are, and their leaves are soft zones
 * the drone flies into (fpv::Foliage), one upright ellipsoid per copy.
 */
UCLASS()
class FPVMISSIONS_API AFpvScatter : public AActor
{
	GENERATED_BODY()

public:
	AFpvScatter();

	/** What is copied. */
	UPROPERTY(EditAnywhere, Category = "Scatter")
	TObjectPtr<UStaticMesh> Mesh;

	/** One transform per copy, in the actor's space (cm). */
	UPROPERTY(EditAnywhere, Category = "Scatter")
	TArray<FTransform> Instances;

	/** The drone hits the copies' own collision (walls, rocks); off for leaves and grass. */
	UPROPERTY(EditAnywhere, Category = "Scatter")
	bool bSolid = true;

	/** Leaves the drone flies into softly, per copy, as fractions of the mesh's bounds:
	 *  X = centre height (0 bottom, 1 top), Y = horizontal radius / half width, Z = vertical radius / half height. Zero: none. */
	UPROPERTY(EditAnywhere, Category = "Scatter")
	FVector CanopyShape = FVector::ZeroVector;

	/** A trunk the drone hits, at scale 1: X = radius, Y = height (cm). Zero: none. */
	UPROPERTY(EditAnywhere, Category = "Scatter")
	FVector2D Trunk = FVector2D::ZeroVector;

	/** Copies further than this from the camera are not drawn (cm, 0 = always drawn). */
	UPROPERTY(EditAnywhere, Category = "Scatter")
	float CullDistance = 0;

	UPROPERTY(EditAnywhere, Category = "Scatter")
	bool bCastShadow = true;

	/** (Re)creates the instances from the properties above. */
	UFUNCTION(BlueprintCallable, Category = "Scatter")
	void Build();

	/** The leaves of every copy, in simulation coordinates around Origin. */
	void AddSoftZones(std::vector<fpv::SoftZone>& Out, const FVector& Origin) const;

	virtual void OnConstruction(const FTransform& Transform) override;

private:
	UPROPERTY(VisibleAnywhere)
	TObjectPtr<UInstancedStaticMeshComponent> Copies;

	UPROPERTY(VisibleAnywhere)
	TObjectPtr<UInstancedStaticMeshComponent> Trunks;
};

/**
 * Wires and washing lines: a mesh drawn in place, and the lines the drone can tangle in
 * (soft zones: thin tubes from each start to its end, world cm).
 */
UCLASS()
class FPVMISSIONS_API AFpvSoftLines : public AActor
{
	GENERATED_BODY()

public:
	AFpvSoftLines();

	UPROPERTY(EditAnywhere, Category = "Lines")
	TArray<FVector> Starts;

	UPROPERTY(EditAnywhere, Category = "Lines")
	TArray<FVector> Ends;

	/** How far from a line the drone feels it (cm). */
	UPROPERTY(EditAnywhere, Category = "Lines")
	float Radius = 12;

	/** The lines' mesh, built in place (no collision: they are soft). */
	UFUNCTION(BlueprintCallable, Category = "Lines")
	void SetMesh(UStaticMesh* InMesh);

	void AddSoftZones(std::vector<fpv::SoftZone>& Out, const FVector& Origin) const;

private:
	UPROPERTY(VisibleAnywhere)
	TObjectPtr<UStaticMeshComponent> Lines;
};

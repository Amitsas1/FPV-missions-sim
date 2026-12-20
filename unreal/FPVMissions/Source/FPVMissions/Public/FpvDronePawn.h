#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "Fpv/Collision.h"
#include "Fpv/Config.h"
#include "Fpv/Drone.h"
#include "Fpv/FixedStep.h"
#include "FpvInput.h"
#include "FpvSceneWorld.h"
#include "FpvDronePawn.generated.h"

class UCameraComponent;
class UStaticMeshComponent;
class UStaticMesh;
class USceneComponent;

/**
 * The player's quad. Runs the FpvCore simulation (the web game's flight
 * model, ported) at 500 Hz whatever the frame rate, draws the quad between
 * the last two physics states, and moves the FPV or chase camera.
 *
 * Unreal's physics does not move the drone (the flight core does), but what it
 * hits is the level's own collision, through FFpvSceneWorld. For now the level
 * is a flat floor and a small test course.
 */
UCLASS()
class FPVMISSIONS_API AFpvDronePawn : public APawn
{
	GENERATED_BODY()

public:
	AFpvDronePawn();

	virtual void Tick(float DeltaSeconds) override;
	virtual void PossessedBy(AController* NewController) override;

	const fpv::Drone* GetDrone() const { return Drone.Get(); }
	const FFpvInput& GetInput() const { return Input; }
	bool IsChaseView() const { return bChase; }
	bool IsHelpVisible() const { return bShowHelp; }
	/** Physics steps taken last frame. */
	int32 GetLastSteps() const { return Physics ? Physics->lastSteps : 0; }

	/** FPV camera tilt above the quad's top plane, degrees. */
	UPROPERTY(EditAnywhere, Category = "FPV")
	float Uptilt = 25.f;

	/** Horizontal field of view, degrees (what FPV pilots quote). */
	UPROPERTY(EditAnywhere, Category = "FPV")
	float HorizontalFov = 110.f;

	/** Chase view: distance behind and height above the quad (cm), and field of view. */
	UPROPERTY(EditAnywhere, Category = "FPV")
	float ChaseDistance = 110.f;
	UPROPERTY(EditAnywhere, Category = "FPV")
	float ChaseHeight = 32.f;
	UPROPERTY(EditAnywhere, Category = "FPV")
	float ChaseFov = 80.f;

protected:
	virtual void BeginPlay() override;

private:
	void BuildTestCourse();
	void Respawn();
	void ContinueHere();
	void UpdateCamera(const FVector& DrawPos, const FQuat& DrawRot, float Dt);
	void UpdateDemo(float Dt);
	/** Compare the scene's contacts with the plain-box version of the course; logs the result. */
	bool CheckSceneCollision();
	/** -FpvCollide: the drone against the village's houses, church and terrace walls (contacts, then flights into them). */
	void RunVillageCollisionTest();
	void UpdateRotors(float Dt);

	UPROPERTY(VisibleAnywhere)
	TObjectPtr<USceneComponent> Body;

	UPROPERTY(VisibleAnywhere)
	TObjectPtr<UCameraComponent> Camera;

	/** The frame, stack, camera, battery and motor stators: everything that does not spin. */
	UPROPERTY(VisibleAnywhere)
	TObjectPtr<UStaticMeshComponent> BodyMesh;

	/** Motor bell, prop and nut, one per motor, turned by the motor's speed. */
	UPROPERTY()
	TArray<TObjectPtr<UStaticMeshComponent>> Rotors;

	/** The blur disc shown over a prop spinning too fast to see. */
	UPROPERTY()
	TArray<TObjectPtr<UStaticMeshComponent>> Discs;

	double RotorAngle[4] = { 0, 0, 0, 0 };

	// the simulation (Config must outlive Drone: the drone keeps a reference to it)
	fpv::FlightConfig Config;
	TUniquePtr<fpv::Drone> Drone;
	/** What the drone collides with: the level's own collision. */
	TUniquePtr<FFpvSceneWorld> Scene;
	/** The test course as plain boxes, only to cross-check the scene collision (-FpvDemo). */
	TUniquePtr<fpv::CollisionWorld> CourseBoxes;
	TUniquePtr<fpv::FixedStep> Physics;
	FFpvInput Input;

	/** Where the simulation's origin is in the Unreal world (the start spot, on the floor). */
	FVector Origin = FVector::ZeroVector;
	double SpawnYaw = 0;

	bool bChase = false;
	bool bShowHelp = false;
	/** The controller is on the radio's (Betaflight) rates, not the soft ones. */
	bool bRadioRates = false;
	/** The chase camera's heading, smoothed (flat, unit length). */
	FVector ChaseFwd = FVector::ForwardVector;
	bool bChaseReady = false;

	// -FpvDemo: a scripted flight that saves screenshots and quits
	bool bDemo = false;
	bool bCollideTest = false;
	float CollideWarm = 0;
	float DemoWarm = 0;
	int32 DemoSmoothFrames = 0;
	float DemoTime = -1;
	int32 DemoShots = 0;
	float CrashTime = -1;
};

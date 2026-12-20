#include "FpvDronePawn.h"

#include "Camera/CameraComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/CommandLine.h"
#include "Misc/Paths.h"
#include "UObject/ConstructorHelpers.h"
#include "UnrealClient.h"
#include "FPVMissions.h"
#include "FpvUnits.h"

namespace
{
const FLinearColor Carbon = FLinearColor::FromSRGBColor(FColor(0x1b, 0x1e, 0x23));
const FLinearColor MotorGrey = FLinearColor::FromSRGBColor(FColor(0x8a, 0x8f, 0x98));
const FLinearColor Accent = FLinearColor::FromSRGBColor(FColor(0xff, 0x9e, 0x2c));
const FLinearColor PropTint = FLinearColor::FromSRGBColor(FColor(0xff, 0xc8, 0x8a));

/** A solid box of the test course, in the course's own frame (metres, forward is -z). */
struct FCourseBox
{
	double X0, Y0, Z0, X1, Y1, Z1;
	FLinearColor Colour;
};

/** Milestone 2's test course: a gate, pillars, a wall, a platform to land on and a low bar. */
TArray<FCourseBox> CourseBoxes()
{
	const FLinearColor Orange = FLinearColor::FromSRGBColor(FColor(0xff, 0x8a, 0x1f));
	const FLinearColor Blue = FLinearColor::FromSRGBColor(FColor(0x3a, 0x7b, 0xd5));
	const FLinearColor Concrete = FLinearColor::FromSRGBColor(FColor(0xb9, 0xb4, 0xaa));
	const FLinearColor Green = FLinearColor::FromSRGBColor(FColor(0x4c, 0xa8, 0x5a));
	return {
		// a gate 15 m ahead: two posts and a crossbar, 3 m wide, 2.5 m high
		{ -1.8, 0, -15.2, -1.5, 2.8, -14.8, Orange },
		{ 1.5, 0, -15.2, 1.8, 2.8, -14.8, Orange },
		{ -1.8, 2.5, -15.2, 1.8, 2.8, -14.8, Orange },
		// pillars to slalom
		{ -0.5, 0, -26, 0.5, 8, -25, Blue },
		{ 3.5, 0, -33, 4.5, 8, -32, Blue },
		{ -4.5, 0, -40, -3.5, 8, -39, Blue },
		// a wall to crash into or fly over
		{ -12, 0, -55, 12, 5, -54, Concrete },
		// a platform to land on
		{ 6, 0, -12, 9, 1.2, -9, Green },
		// a low bar to dive under
		{ -9, 1.2, -24, -5, 1.5, -23.6, Orange },
		{ -9, 0, -24, -8.7, 1.2, -23.6, Orange },
		{ -5.3, 0, -24, -5, 1.2, -23.6, Orange },
	};
}
} // namespace

AFpvDronePawn::AFpvDronePawn()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;

	Body = CreateDefaultSubobject<USceneComponent>(TEXT("Body"));
	RootComponent = Body;

	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(Body);
	// moved by hand every frame (FPV or chase), not by the parent
	Camera->SetUsingAbsoluteLocation(true);
	Camera->SetUsingAbsoluteRotation(true);
	Camera->bConstrainAspectRatio = false;
	Camera->SetFieldOfView(HorizontalFov);
	// a real FPV camera has no motion blur
	Camera->PostProcessSettings.bOverride_MotionBlurAmount = true;
	Camera->PostProcessSettings.MotionBlurAmount = 0.f;

	BuildBody();
}

UStaticMeshComponent* AFpvDronePawn::AddPart(UStaticMesh* Mesh, const FVector& LocCm, const FRotator& Rot, const FVector& SizeM, const FLinearColor& Colour)
{
	const FName Name(*FString::Printf(TEXT("Part%d"), Parts.Num()));
	UStaticMeshComponent* Part = CreateDefaultSubobject<UStaticMeshComponent>(Name);
	Part->SetupAttachment(Body);
	Part->SetStaticMesh(Mesh);
	Part->SetRelativeLocation(LocCm);
	Part->SetRelativeRotation(Rot);
	// the basic shapes are 1 m across, so the scale is the size in metres
	Part->SetRelativeScale3D(SizeM);
	Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Part->SetGenerateOverlapEvents(false);
	Part->SetCastShadow(true);
	Parts.Add(Part);
	PartColours.Add(Colour);
	return Part;
}

void AFpvDronePawn::BuildBody()
{
	// the web game's low-poly 5-inch quad (src/render/droneMesh.ts), in Unreal's body axes (X forward, Y right, Z up)
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	if (!Cube.Succeeded() || !Cylinder.Succeeded()) return;
	AddPart(Cube.Object, FVector(0, 0, 2), FRotator::ZeroRotator, FVector(0.13, 0.06, 0.035), Carbon); // body
	AddPart(Cube.Object, FVector(7, 0, 3), FRotator::ZeroRotator, FVector(0.02, 0.025, 0.025), Accent); // camera
	AddPart(Cube.Object, FVector::ZeroVector, FRotator(0, 45, 0), FVector(0.23, 0.016, 0.006), Carbon); // arms
	AddPart(Cube.Object, FVector::ZeroVector, FRotator(0, -45, 0), FVector(0.23, 0.016, 0.006), Carbon);
	const FVector2D Motors[4] = { { 8, 8 }, { -8, 8 }, { -8, -8 }, { 8, -8 } }; // front-right, rear-right, rear-left, front-left
	for (const FVector2D& M : Motors)
	{
		AddPart(Cylinder.Object, FVector(M.X, M.Y, 1.2), FRotator::ZeroRotator, FVector(0.028, 0.028, 0.02), MotorGrey);
		AddPart(Cylinder.Object, FVector(M.X, M.Y, 2.6), FRotator::ZeroRotator, FVector(0.126, 0.126, 0.003), PropTint);
	}
}

void AFpvDronePawn::BeginPlay()
{
	Super::BeginPlay();

	// colours: the engine's basic shape material, tinted per part
	if (UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial")))
	{
		for (int32 i = 0; i < Parts.Num() && i < PartColours.Num(); i++)
		{
			UMaterialInstanceDynamic* Mat = UMaterialInstanceDynamic::Create(Base, this);
			Mat->SetVectorParameterValue(TEXT("Color"), PartColours[i]);
			Parts[i]->SetMaterial(0, Mat);
		}
	}

	// the simulation's origin: the start spot, dropped onto whatever floor the level has
	const FVector Start = GetActorLocation();
	FHitResult Hit;
	FCollisionQueryParams Params(TEXT("FpvFloor"), false, this);
	const bool bFloor = GetWorld()->LineTraceSingleByChannel(Hit, Start + FVector(0, 0, 200), Start - FVector(0, 0, 100000), ECC_Visibility, Params);
	Origin = FVector(Start.X, Start.Y, bFloor ? Hit.ImpactPoint.Z : Start.Z);
	SpawnYaw = FpvUnits::SimYaw(GetActorRotation().Yaw);

	Config = fpv::defaultConfig();
	// keyboard and gamepad fly on the soft rates (a radio gets Betaflight's, later)
	Config.profile = fpv::softRates();
	Drone = MakeUnique<fpv::Drone>(Config);
	Drone->setMode(fpv::FlightMode::Angle);
	Drone->toughness = fpv::Toughness::Normal;
	Physics = MakeUnique<fpv::FixedStep>(Config.physicsHz);
	BuildTestCourse();
	Respawn();

	bDemo = FParse::Param(FCommandLine::Get(), TEXT("FpvDemo"));
	Input.bScripted = bDemo;
	UE_LOG(LogFpv, Display, TEXT("Drone ready: origin %s, floor %s, heading %.1f deg%s"), *Origin.ToString(), bFloor ? TEXT("found") : TEXT("not found"), GetActorRotation().Yaw, bDemo ? TEXT(", demo flight") : TEXT(""));
}

void AFpvDronePawn::BuildTestCourse()
{
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	std::vector<fpv::AABB> Boxes;
	// the course is laid out ahead of the start spot, whichever way it faces
	const fpv::Turn T = fpv::makeTurn(0, 0, SpawnYaw);
	for (const FCourseBox& C : CourseBoxes())
	{
		fpv::AABB B = fpv::box(C.X0, C.Y0, C.Z0, C.X1, C.Y1, C.Z1);
		B.turned = true;
		B.turn = T;
		Boxes.push_back(B);
		if (!Cube) continue;
		// draw it: centre turned into the world, size in Unreal's axes (X along -z, Y along x, Z along y)
		const double Lx = (C.X0 + C.X1) / 2;
		const double Lz = (C.Z0 + C.Z1) / 2;
		const fpv::Vec3 Centre{ T.x + Lx * T.cos + Lz * T.sin, (C.Y0 + C.Y1) / 2, T.z - Lx * T.sin + Lz * T.cos };
		FActorSpawnParameters Spawn;
		Spawn.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
		AStaticMeshActor* A = GetWorld()->SpawnActor<AStaticMeshActor>(FpvUnits::Pos(Centre, Origin), FRotator(0, -FMath::RadiansToDegrees(SpawnYaw), 0), Spawn);
		if (!A) continue;
		A->SetMobility(EComponentMobility::Movable);
		UStaticMeshComponent* M = A->GetStaticMeshComponent();
		M->SetStaticMesh(Cube);
		M->SetWorldScale3D(FVector(C.Z1 - C.Z0, C.X1 - C.X0, C.Y1 - C.Y0));
		M->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		if (Base)
		{
			UMaterialInstanceDynamic* Mat = UMaterialInstanceDynamic::Create(Base, A);
			Mat->SetVectorParameterValue(TEXT("Color"), C.Colour);
			M->SetMaterial(0, Mat);
		}
	}
	// the floor is flat at the origin's height: y = 0 in the simulation
	World = MakeUnique<fpv::CollisionWorld>(std::move(Boxes), 0.0);
}

void AFpvDronePawn::PossessedBy(AController* NewController)
{
	Super::PossessedBy(NewController);
	// read the controller's input for this frame before flying on it
	if (NewController) AddTickPrerequisiteActor(NewController);
}

void AFpvDronePawn::Respawn()
{
	Drone->reset(fpv::Vec3{ 0, 0, 0 }, SpawnYaw);
	Drone->battery.plugIn(); // back to the start: a fresh pack
	Physics->reset();
	bChaseReady = false;
}

void AFpvDronePawn::ContinueHere()
{
	Input.ResetSticks();
	Drone->continueHere(*World, fpv::Vec3{ 0, 0, 0 }, SpawnYaw);
	Physics->reset();
	bChaseReady = false;
}

void AFpvDronePawn::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (!Drone) return;
	const float Dt = FMath::Min(DeltaSeconds, 0.1f);

	if (bDemo) UpdateDemo(Dt);
	const FFpvSticks& Sticks = Input.Update(Cast<APlayerController>(GetController()), Dt);
	for (const EFpvAction A : Input.TakeActions())
	{
		switch (A)
		{
		case EFpvAction::Continue: ContinueHere(); break;
		case EFpvAction::Reset:
			Input.ResetSticks();
			Respawn();
			break;
		case EFpvAction::Mode: Drone->setMode(Drone->mode() == fpv::FlightMode::Acro ? fpv::FlightMode::Angle : fpv::FlightMode::Acro); break;
		case EFpvAction::Camera:
			bChase = !bChase;
			bChaseReady = false;
			break;
		case EFpvAction::Help: bShowHelp = !bShowHelp; break;
		}
	}

	double Alpha = Physics->advance(Dt, [this, &Sticks](double Step) { Drone->step(Step, Sticks.Sticks, Sticks.bArm, *World); });
	// disarming after a crash also continues from the crash spot
	if (Drone->wantsContinue)
	{
		ContinueHere();
		Alpha = 1;
	}

	// draw between the last two physics states, so motion is smooth at any frame rate
	const fpv::QuadState& S = Drone->state;
	const fpv::Vec3 P{ Drone->prevP.x + (S.p.x - Drone->prevP.x) * Alpha, Drone->prevP.y + (S.p.y - Drone->prevP.y) * Alpha, Drone->prevP.z + (S.p.z - Drone->prevP.z) * Alpha };
	const FVector DrawPos = FpvUnits::Pos(P, Origin);
	const FQuat DrawRot = FQuat::Slerp(FpvUnits::Rot(Drone->prevQ), FpvUnits::Rot(S.q), Alpha);
	SetActorLocationAndRotation(DrawPos, DrawRot);
	for (UStaticMeshComponent* Part : Parts) Part->SetVisibility(bChase);
	UpdateCamera(DrawPos, DrawRot, Dt);
}

void AFpvDronePawn::UpdateCamera(const FVector& DrawPos, const FQuat& DrawRot, float Dt)
{
	Camera->SetFieldOfView(HorizontalFov);
	if (!bChase)
	{
		// bolted to the quad, tilted up; the lens sits a little in front of and above the centre
		Camera->SetWorldLocationAndRotation(DrawPos + DrawRot.RotateVector(FVector(7, 0, 3)), DrawRot * FRotator(Uptilt, 0, 0).Quaternion());
		return;
	}
	// chase: behind the quad's heading (flattened), a bit above, smoothed
	FVector Fwd = DrawRot.GetForwardVector();
	Fwd.Z = 0;
	if (Fwd.SizeSquared() < 0.01) Fwd = FVector::ForwardVector;
	Fwd.Normalize();
	const FVector Target = DrawPos - Fwd * 320 + FVector(0, 0, 110);
	if (!bChaseReady)
	{
		ChasePos = Target;
		bChaseReady = true;
	}
	ChasePos = FMath::Lerp(ChasePos, Target, 1 - FMath::Exp(-Dt * 5));
	ChasePos.Z = FMath::Max(ChasePos.Z, Origin.Z + 30);
	const FVector Look = DrawPos + FVector(0, 0, 25) - ChasePos;
	Camera->SetWorldLocationAndRotation(ChasePos, FRotationMatrix::MakeFromX(Look).ToQuat());
}

void AFpvDronePawn::UpdateDemo(float Dt)
{
	// wait for the shaders and the frame rate to settle before flying
	if (DemoTime < 0)
	{
		DemoWarm += Dt;
		DemoSmoothFrames = Dt < 1.f / 40 ? DemoSmoothFrames + 1 : 0;
		if ((DemoWarm > 5 && DemoSmoothFrames > 60) || DemoWarm > 90)
		{
			DemoTime = 0;
			UE_LOG(LogFpv, Display, TEXT("Demo flight starts after %.1f s"), DemoWarm);
		}
		return;
	}
	DemoTime += Dt;
	// arm, then a simple height hold at 1.8 m and a gentle push forward: through the gate 15 m ahead
	FFpvSticks& S = Input.Script;
	const fpv::QuadState& St = Drone->state;
	S.bArm = DemoTime > 0.2f;
	S.Sticks = fpv::Sticks{};
	if (DemoTime > 0.4f) S.Sticks.throttle = FMath::Clamp(0.36 + 0.1 * (1.7 - St.p.y) - 0.08 * St.v.y, 0.15, 0.7);
	if (DemoTime > 1.2f) S.Sticks.pitch = 0.4;

	auto Shot = [this](const TCHAR* Name) {
		const FString File = FPaths::ConvertRelativePathToFull(FPaths::ScreenShotDir() / Name);
		FScreenshotRequest::RequestScreenshot(File, true, false);
		const fpv::QuadState& Now = Drone->state;
		UE_LOG(LogFpv, Display, TEXT("Screenshot %s: height %.2f m, %.1f m ahead, speed %.1f m/s, armed %d, crashed %d, %.2f V/cell, %d steps last frame"), Name, Now.p.y, -Now.p.z, fpv::lengthVec(Now.v), int32(Drone->armed), int32(Drone->crashed), Drone->battery.cellVoltage(), int32(Physics->lastSteps));
		DemoShots++;
	};
	if (DemoShots == 0 && DemoTime > 4.0f) Shot(TEXT("FpvShot_fpv.png"));
	if (DemoShots == 1 && DemoTime > 4.2f) bChase = true;
	if (DemoShots == 1 && DemoTime > 5.4f) Shot(TEXT("FpvShot_chase.png"));
	if (DemoShots == 2 && DemoTime > 7.0f)
	{
		DemoShots++;
		FPlatformMisc::RequestExit(false, TEXT("FpvDemo"));
	}
}

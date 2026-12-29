#include "FpvDronePawn.h"

#include "Camera/CameraComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/CollisionProfile.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/CommandLine.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"
#if WITH_EDITOR
#include "StaticMeshCompiler.h"
#endif
#include "FPVMissions.h"
#include "FpvScatter.h"
#include "FpvUnits.h"

namespace
{
// The quad's model (unreal/art/drone/build_drone.py, imported by `fpv.ps1 art`), in Unreal body axes, cm.
// Motors in the flight core's order: front-right, rear-right, rear-left, front-left.
const FVector RotorPos[4] = { { 8, 8, -1.3 }, { -8, 8, -1.3 }, { -8, -8, -1.3 }, { 8, -8, -1.3 } };
/** Clockwise seen from above (positive Unreal yaw). Matches the yaw torque signs in the flight core. */
const bool RotorClockwise[4] = { true, false, true, false };
/** Front of the camera lens. */
const FVector LensPos(6.1, 0, 0.7);
/** Rotor speed that the flight core's motor value 1 stands for, revolutions per second (fpv::DrawnMaxRevs, 33,000 rpm). */
constexpr double MaxRevs = fpv::DrawnMaxRevs;
/** Above this a prop reads as a blur, not as blades. */
constexpr double BlurRevs = 8;

/** Run from the editor (also -game), meshes build in the background: their collision is only right once they are done. */
void FinishMeshes(TArray<UStaticMesh*> Meshes)
{
#if WITH_EDITOR
	Meshes.RemoveAll([](const UStaticMesh* M) { return M == nullptr; });
	if (Meshes.Num() > 0) FStaticMeshCompilingManager::Get().FinishCompilation(Meshes);
#endif
}

/** A solid box of the test course, in the course's own frame (metres, forward is -z). */
struct FCourseBox
{
	double X0, Y0, Z0, X1, Y1, Z1;
	FLinearColor Colour;
};

/** Milestone 2's test course: a gate, pillars, a wall, a platform to land on and a low bar. */
TArray<FCourseBox> CourseLayout()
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

	BodyMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("BodyMesh"));
	BodyMesh->SetupAttachment(Body);
	BodyMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	for (int32 i = 0; i < 4; i++)
	{
		UStaticMeshComponent* Rotor = CreateDefaultSubobject<UStaticMeshComponent>(*FString::Printf(TEXT("Rotor%d"), i));
		Rotor->SetupAttachment(Body);
		Rotor->SetRelativeLocation(RotorPos[i]);
		Rotor->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Rotors.Add(Rotor);
		UStaticMeshComponent* Disc = CreateDefaultSubobject<UStaticMeshComponent>(*FString::Printf(TEXT("PropDisc%d"), i));
		Disc->SetupAttachment(Rotor);
		Disc->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Disc->SetCastShadow(false);
		Disc->SetVisibility(false);
		Discs.Add(Disc);
	}
}

void AFpvDronePawn::BeginPlay()
{
	Super::BeginPlay();

	// the quad's model: generated art, so a fresh checkout may not have it yet
	UStaticMesh* BodySM = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Art/Drone/Body/SM_DroneBody.SM_DroneBody"));
	UStaticMesh* RotorCW = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Art/Drone/RotorCW/SM_RotorCW.SM_RotorCW"));
	UStaticMesh* RotorCCW = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Art/Drone/RotorCCW/SM_RotorCCW.SM_RotorCCW"));
	UStaticMesh* DiscSM = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Art/Drone/PropDisc/SM_PropDisc.SM_PropDisc"));
	if (!BodySM || !RotorCW || !RotorCCW || !DiscSM)
		UE_LOG(LogFpv, Warning, TEXT("The drone's model is missing: run  unreal\\fpv.ps1 art  to build and import it"));
	FinishMeshes({ BodySM, RotorCW, RotorCCW, DiscSM });
	BodyMesh->SetStaticMesh(BodySM);
	for (int32 i = 0; i < 4; i++)
	{
		Rotors[i]->SetStaticMesh(RotorClockwise[i] ? RotorCW : RotorCCW);
		Discs[i]->SetStaticMesh(DiscSM);
	}

	// the simulation's origin: the start spot, dropped onto whatever floor the level has
	const FVector Start = GetActorLocation();
	FHitResult Hit;
	FCollisionQueryParams Params(TEXT("FpvFloor"), false, this);
	const bool bFloor = GetWorld()->LineTraceSingleByChannel(Hit, Start + FVector(0, 0, 200), Start - FVector(0, 0, 100000), ECC_Visibility, Params);
	Origin = FVector(Start.X, Start.Y, bFloor ? Hit.ImpactPoint.Z : Start.Z);
	SpawnYaw = FpvUnits::SimYaw(GetActorRotation().Yaw);

	// the real-quad model: motors, props, rotor drag, prop wash and ground effect, flown by a Betaflight-style loop
	Config = fpv::realConfig();
	// keyboard and gamepad fly on the soft rates (a radio gets Betaflight's, later)
	Config.profile = fpv::softRates();
	Drone = MakeUnique<fpv::Drone>(Config);
	Drone->setMode(fpv::FlightMode::Acro);  // acro with air mode, as real FPV pilots fly; M switches to Angle
	Drone->toughness = fpv::Toughness::Normal;
	Physics = MakeUnique<fpv::FixedStep>(Config.physicsHz);
	BuildTestCourse();
	Respawn();

	bDemo = FParse::Param(FCommandLine::Get(), TEXT("FpvDemo"));
	bCollideTest = FParse::Param(FCommandLine::Get(), TEXT("FpvCollide"));
	Input.bScripted = bDemo;
	UE_LOG(LogFpv, Display, TEXT("Drone ready: origin %s, floor %s, heading %.1f deg%s"), *Origin.ToString(), bFloor ? TEXT("found") : TEXT("not found"), GetActorRotation().Yaw, bDemo ? TEXT(", demo flight") : TEXT(""));
}

void AFpvDronePawn::BuildTestCourse()
{
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	FinishMeshes({ Cube });
	std::vector<fpv::AABB> Boxes;
	// the course is laid out ahead of the start spot, whichever way it faces; only on the plain test map (the village has its own world)
	const fpv::Turn T = fpv::makeTurn(0, 0, SpawnYaw);
	const bool bTestMap = GetWorld()->GetMapName().Contains(TEXT("Template"));
	for (const FCourseBox& C : bTestMap ? CourseLayout() : TArray<FCourseBox>())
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
		// the drone hits it through the level's collision (the cube's own box)
		M->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
		if (Base)
		{
			UMaterialInstanceDynamic* Mat = UMaterialInstanceDynamic::Create(Base, A);
			Mat->SetVectorParameterValue(TEXT("Color"), C.Colour);
			M->SetMaterial(0, Mat);
		}
	}
	// the same course as plain boxes over a flat floor at y = 0, to cross-check the scene collision
	CourseBoxes = MakeUnique<fpv::CollisionWorld>(std::move(Boxes), 0.0);
	Scene = MakeUnique<FFpvSceneWorld>(GetWorld(), Origin);
	Scene->Ignore.Add(this);

	// leaves and wires: soft zones from the village's trees and power lines
	std::vector<fpv::SoftZone> Zones;
	for (TActorIterator<AFpvScatter> It(GetWorld()); It; ++It) It->AddSoftZones(Zones, Origin);
	for (TActorIterator<AFpvSoftLines> It(GetWorld()); It; ++It) It->AddSoftZones(Zones, Origin);
	if (!Zones.empty())
	{
		UE_LOG(LogFpv, Display, TEXT("Soft zones: %d (leaves and wires)"), int32(Zones.size()));
		Scene->Foliage = MakeUnique<fpv::Foliage>(std::move(Zones));
	}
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
	Drone->continueHere(*Scene, fpv::Vec3{ 0, 0, 0 }, SpawnYaw);
	Physics->reset();
	bChaseReady = false;
}

void AFpvDronePawn::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (!Drone) return;
	const float Dt = FMath::Min(DeltaSeconds, 0.1f);

	if (bDemo) UpdateDemo(Dt);
	if (bCollideTest)
	{
		// let the level's collision finish loading first
		CollideWarm += Dt;
		if (CollideWarm > 12)
		{
			bCollideTest = false;
			RunVillageCollisionTest();
			FPlatformMisc::RequestExit(false, TEXT("FpvCollide"));
			return;
		}
	}
	const FFpvSticks& Sticks = Input.Update(Cast<APlayerController>(GetController()), Dt);
	// a real radio flies on Betaflight's rates; keyboard and gamepad on the soft ones
	if (Input.IsRadio() != bRadioRates)
	{
		bRadioRates = Input.IsRadio();
		Drone->controller.profile = bRadioRates ? fpv::radioRates() : fpv::softRates();
	}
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

	double Alpha = Physics->advance(Dt, [this, &Sticks](double Step) { Drone->step(Step, Sticks.Sticks, Sticks.bArm, *Scene); });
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
	UpdateRotors(Dt);
	UpdateCamera(DrawPos, DrawRot, Dt);
}

void AFpvDronePawn::UpdateRotors(float Dt)
{
	// the FPV camera sits inside the quad: only the chase view shows it
	BodyMesh->SetVisibility(bChase);
	for (int32 i = 0; i < 4; i++)
	{
		const double Revs = Drone->state.motor[i] * MaxRevs;
		const bool bBlur = Revs > BlurRevs;
		// a spinning prop is drawn as a blur disc over blades turning at a readable speed
		const double Step = FMath::Min(Revs * 360.0 * Dt, bBlur ? 41.0 : 360.0);
		RotorAngle[i] = FMath::Fmod(RotorAngle[i] + (RotorClockwise[i] ? Step : -Step) + 360.0, 360.0);
		Rotors[i]->SetRelativeRotation(FRotator(0, RotorAngle[i], 0));
		Rotors[i]->SetVisibility(bChase);
		Discs[i]->SetVisibility(bChase && bBlur);
	}
}

void AFpvDronePawn::UpdateCamera(const FVector& DrawPos, const FQuat& DrawRot, float Dt)
{
	if (!bChase)
	{
		// bolted to the quad at the lens, tilted up
		Camera->SetFieldOfView(HorizontalFov);
		Camera->SetWorldLocationAndRotation(DrawPos + DrawRot.RotateVector(LensPos), DrawRot * FRotator(Uptilt, 0, 0).Quaternion());
		bChaseReady = false;
		return;
	}
	Camera->SetFieldOfView(ChaseFov);
	// chase: a fixed distance behind the quad along its heading; only the heading is smoothed,
	// so the quad stays the same size on screen however fast it flies
	FVector Fwd = DrawRot.GetForwardVector();
	Fwd.Z = 0;
	if (Fwd.SizeSquared() < 0.01) Fwd = bChaseReady ? ChaseFwd : FVector::ForwardVector;
	Fwd.Normalize();
	if (!bChaseReady)
	{
		ChaseFwd = Fwd;
		bChaseReady = true;
	}
	ChaseFwd = (ChaseFwd + (Fwd - ChaseFwd) * (1 - FMath::Exp(-Dt * 4))).GetSafeNormal2D(UE_SMALL_NUMBER, FVector::ForwardVector);
	FVector Pos = DrawPos - ChaseFwd * ChaseDistance + FVector(0, 0, ChaseHeight);
	Pos.Z = FMath::Max(Pos.Z, Origin.Z + 15);
	const FVector Look = DrawPos + FVector(0, 0, 4) - Pos;
	Camera->SetWorldLocationAndRotation(Pos, FRotationMatrix::MakeFromX(Look).ToQuat());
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
			CheckSceneCollision();
		}
		return;
	}
	DemoTime += Dt;
	auto Shot = [this](const TCHAR* Name) {
		const FString File = FPaths::ConvertRelativePathToFull(FPaths::ScreenShotDir() / Name);
		FScreenshotRequest::RequestScreenshot(File, true, false);
		const fpv::QuadState& Now = Drone->state;
		UE_LOG(LogFpv, Display, TEXT("Screenshot %s: height %.2f m, %.1f m ahead, speed %.1f m/s, armed %d, crashed %d, %.2f V/cell, %d steps last frame"), Name, Now.p.y, -Now.p.z, fpv::lengthVec(Now.v), int32(Drone->armed), int32(Drone->crashed), Drone->battery.cellVoltage(), int32(Physics->lastSteps));
		DemoShots++;
	};

	// first, on the ground: the controls card, then the quad from behind
	FFpvSticks& S = Input.Script;
	S.bArm = false;
	S.Sticks = fpv::Sticks{};
	if (DemoTime < 1.6f)
	{
		bChase = true;
		bShowHelp = DemoTime < 0.6f;
		if (DemoShots == 0 && DemoTime > 0.4f) Shot(TEXT("FpvShot_controls.png"));
		if (DemoShots == 1 && DemoTime > 1.2f) Shot(TEXT("FpvShot_ground.png"));
		return;
	}
	if (DemoShots == 2) bChase = false, DemoShots++;

	// then arm, a simple height hold at 1.8 m and a gentle push forward: through the gate 15 m ahead
	const float T = DemoTime - 1.6f;
	const fpv::QuadState& St = Drone->state;
	S.bArm = T > 0.2f;
	if (T > 0.4f) S.Sticks.throttle = FMath::Clamp(fpv::hoverThrottle(Config) + 0.1 * (1.7 - St.p.y) - 0.08 * St.v.y, 0.15, 0.7);
	if (T > 1.2f) S.Sticks.pitch = 0.5;

	if (DemoShots == 3 && T > 4.0f) Shot(TEXT("FpvShot_fpv.png"));
	if (DemoShots == 4 && T > 4.2f) bChase = true;
	if (DemoShots == 4 && T > 5.4f) Shot(TEXT("FpvShot_chase.png"));
	// then on into the first pillar: a crash against the level's collision
	if (Drone->crashed && CrashTime < 0)
	{
		CrashTime = T;
		UE_LOG(LogFpv, Display, TEXT("Crashed at %.2f s, %.1f m ahead, %.2f m right"), T, -St.p.z, St.p.x);
	}
	if (DemoShots == 5 && CrashTime >= 0 && T > CrashTime + 0.8f) Shot(TEXT("FpvShot_crash.png"));
	if (DemoShots == 5 && CrashTime < 0 && T > 10.0f)
	{
		UE_LOG(LogFpv, Warning, TEXT("Demo: no crash by 10 s"));
		DemoShots++;
	}
	if (DemoShots == 6 && T > FMath::Max(CrashTime, 0.f) + 1.5f)
	{
		DemoShots++;
		UE_LOG(LogFpv, Display, TEXT("Scene collision: %lld overlap queries in the flight"), Scene->Queries);
		FPlatformMisc::RequestExit(false, TEXT("FpvDemo"));
	}
}

bool AFpvDronePawn::CheckSceneCollision()
{
	// points all around every box, within a drone's radius of its faces, edges and corners
	const double R = Config.quad.radius;
	FRandomStream Rand(1234);
	auto Between = [&Rand](double Lo, double Hi) { return Lo + (Hi - Lo) * double(Rand.GetFraction()); };
	int32 Points = 0, Contacts = 0, CountMismatches = 0;
	double MaxDepth = 0, MaxAngle = 0;
	std::vector<fpv::Contact> A, B;
	for (const fpv::AABB& Box : CourseBoxes->boxes())
	{
		for (int32 i = 0; i < 300; i++)
		{
			const double Lx = Between(Box.min.x - R, Box.max.x + R);
			const double Ly = Between(FMath::Max(Box.min.y - R, R + 0.01), Box.max.y + R);
			const double Lz = Between(Box.min.z - R, Box.max.z + R);
			const fpv::Turn& T = Box.turn;
			const fpv::Vec3 P{ T.x + Lx * T.cos + Lz * T.sin, Ly, T.z - Lx * T.sin + Lz * T.cos };
			// leave out centres inside a box: both push out, but either way may be "right"
			bool bInside = false;
			for (const fpv::AABB& Other : CourseBoxes->boxes())
			{
				const fpv::Turn& U = Other.turn;
				const double dx = P.x - U.x, dz = P.z - U.z;
				const double ox = dx * U.cos - dz * U.sin, oz = dx * U.sin + dz * U.cos;
				if (ox > Other.min.x && ox < Other.max.x && P.y > Other.min.y && P.y < Other.max.y && oz > Other.min.z && oz < Other.max.z) bInside = true;
			}
			if (bInside) continue;
			Points++;
			const int Na = CourseBoxes->sphereContacts(P, R, A);
			const int Nb = Scene->sphereContacts(P, R, B);
			if (Na != Nb)
			{
				// a graze of a few tenths of a millimetre can be in one and not the other
				double Deepest = 0;
				for (int k = 0; k < Na; k++) Deepest = FMath::Max(Deepest, A[k].depth);
				for (int k = 0; k < Nb; k++) Deepest = FMath::Max(Deepest, B[k].depth);
				if (Deepest > 0.002 || FMath::Abs(Na - Nb) > 1)
				{
					if (CountMismatches < 5) UE_LOG(LogFpv, Warning, TEXT("Collision check: %d box contacts, %d scene contacts at (%.2f, %.2f, %.2f)"), Na, Nb, P.x, P.y, P.z);
					CountMismatches++;
				}
				continue;
			}
			for (int k = 0; k < Na; k++)
			{
				// the scene contact pointing the same way
				int Best = -1;
				double BestDot = -2;
				for (int m = 0; m < Nb; m++)
				{
					const double Dot = A[k].nx * B[m].nx + A[k].ny * B[m].ny + A[k].nz * B[m].nz;
					if (Dot > BestDot) BestDot = Dot, Best = m;
				}
				Contacts++;
				MaxDepth = FMath::Max(MaxDepth, FMath::Abs(A[k].depth - B[Best].depth));
				MaxAngle = FMath::Max(MaxAngle, FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(BestDot, -1.0, 1.0))));
			}
		}
	}
	const bool bOk = CountMismatches == 0 && MaxDepth < 0.005 && MaxAngle < 2;
	UE_LOG(LogFpv, Display, TEXT("Collision check %s: %d points, %d contacts, depth differs by up to %.2f mm, direction by up to %.2f deg, %d count mismatches"),
		bOk ? TEXT("PASSED") : TEXT("FAILED"), Points, Contacts, MaxDepth * 1000, MaxAngle, CountMismatches);
	return bOk;
}

void AFpvDronePawn::RunVillageCollisionTest()
{
	struct FTarget
	{
		const UPrimitiveComponent* Comp;
		int32 Item;
		FBox Box;
		FString Kind;
	};
	TArray<FTarget> Targets;
	int32 Houses = 0;
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
		TInlineComponentArray<UStaticMeshComponent*> Comps(*It);
		for (UStaticMeshComponent* C : Comps)
		{
			const UStaticMesh* Mesh = C->GetStaticMesh();
			if (!Mesh) continue;
			const FString N = Mesh->GetName();
			if (const UInstancedStaticMeshComponent* I = Cast<UInstancedStaticMeshComponent>(C))
			{
				if (!N.Contains(TEXT("Wall"))) continue;
				const int32 Count = I->GetInstanceCount();
				for (int32 k = 0; k < Count; k += FMath::Max(1, Count / 30))
				{
					FTransform Xf;
					I->GetInstanceTransform(k, Xf, true);
					Targets.Add({ C, k, Mesh->GetBoundingBox().TransformBy(Xf), TEXT("wall") });
				}
			}
			else if (N.StartsWith(TEXT("SM_House")))
			{
				const bool bChurch = N.Contains(TEXT("church"));
				if (bChurch || (Houses++ % 5) == 0) Targets.Add({ C, INDEX_NONE, C->Bounds.GetBox(), bChurch ? TEXT("church") : TEXT("house") });
			}
		}
	}

	const double R = Config.quad.radius;
	const double Dt = 1.0 / Config.physicsHz;
	const FVector Dirs[4] = { FVector(1, 0, 0), FVector(-1, 0, 0), FVector(0, 1, 0), FVector(0, -1, 0) };
	std::vector<fpv::Contact> Contacts;
	TMap<FString, FIntVector4> Tally; // per kind: faces, contact ok, crashes, passed through
	TMap<FString, int32> Gaps, Crowded; // per kind: drawn but not solid; faces with something else in front
	int32 Shown = 0;
	for (const FTarget& T : Targets)
	{
		const FVector Size = T.Box.GetSize();
		const FVector Centre(T.Box.GetCenter().X, T.Box.GetCenter().Y, T.Box.Min.Z + (T.Kind == TEXT("wall") ? 0.55 * Size.Z : FMath::Min(300.0, 0.5 * Size.Z)));
		FIntVector4& K = Tally.FindOrAdd(T.Kind);
		for (const FVector& D : Dirs)
		{
			// find this object's face from outside
			const double Reach = FMath::Abs(D.X) * Size.X + FMath::Abs(D.Y) * Size.Y;
			// the face as drawn (complex) and as the drone touches it (simple collision)
			const FVector Start = Centre - D * (Reach + 600);
			FHitResult Seen, Hit;
			const bool bSeen = GetWorld()->LineTraceSingleByChannel(Seen, Start, Centre, ECC_FpvDrone, FCollisionQueryParams(SCENE_QUERY_STAT(FpvCollideTest), true, this))
				&& Seen.GetComponent() == T.Comp && (T.Item == INDEX_NONE || Seen.Item == T.Item);
			const bool bSolid = GetWorld()->LineTraceSingleByChannel(Hit, Start, Centre, ECC_FpvDrone, FCollisionQueryParams(SCENE_QUERY_STAT(FpvCollideTest), false, this));
			// 0. nothing drawn may stand more than a drone's radius in front of what it collides with
			if (bSeen && (!bSolid || Hit.Distance > Seen.Distance + R * 100))
			{
				Gaps.FindOrAdd(T.Kind)++;
				if (Shown++ < 12) UE_LOG(LogFpv, Warning, TEXT("Collide: %s #%d drawn at %s but solid only %s"), *T.Kind, T.Item, *Seen.ImpactPoint.ToString(),
					bSolid ? *FString::Printf(TEXT("%.0f cm further"), Hit.Distance - Seen.Distance) : TEXT("nowhere on that line"));
			}
			if (!bSolid || Hit.GetComponent() != T.Comp || (T.Item != INDEX_NONE && Hit.Item != T.Item) || FMath::Abs(Hit.ImpactNormal.Z) > 0.5) continue;
			// the face's own outward direction (houses and walls stand at any angle)
			const FVector Out = FVector(Hit.ImpactNormal.X, Hit.ImpactNormal.Y, 0).GetSafeNormal();
			const FVector In = Hit.ImpactPoint + Out * (R * 100 - 5);
			const FVector Off = Hit.ImpactPoint + Out * (R * 100 + 30);
			// a face with the ground or something else in the drone's way in front of it says nothing on its own
			if (GetWorld()->SweepTestByChannel(Hit.ImpactPoint + Out * 300, Off, FQuat::Identity, ECC_FpvDrone, FCollisionShape::MakeSphere(R * 100 + 5), FCollisionQueryParams(SCENE_QUERY_STAT(FpvCollideTest), false, this)))
			{
				Crowded.FindOrAdd(T.Kind)++;
				continue;
			}
			// the drone coasts there disarmed and drops on the way (about 30 cm at 12 m/s over the 3 m): the face
			// must go on below the aim by that and the drone's size, and a little above, or it flies under a thin
			// edge (a balcony slab, a window head) into what stands behind, which says nothing about this face
			bool bFull = true;
			for (const double Dz : { -45.0, -25.0, R * 100 + 5 })
			{
				FHitResult Edge;
				const FVector From = Hit.ImpactPoint + Out * 300 + FVector(0, 0, Dz);
				bFull &= GetWorld()->LineTraceSingleByChannel(Edge, From, From - Out * 330, ECC_FpvDrone, FCollisionQueryParams(SCENE_QUERY_STAT(FpvCollideTest), false, this))
					&& Edge.GetComponent() == T.Comp && FMath::Abs(Edge.Distance - 300) < 25 && FVector::DotProduct(Edge.ImpactNormal, Hit.ImpactNormal) > 0.9;
			}
			if (!bFull)
			{
				Crowded.FindOrAdd(T.Kind)++;
				continue;
			}
			K.X++;
			// 1. the drone's sphere 5 cm into the face touches it, pushed straight back out; 30 cm off it, nothing
			const int NIn = Scene->sphereContacts(FpvUnits::SimPos(In, Origin), R, Contacts);
			bool bPush = false;
			for (int k = 0; k < NIn; k++)
			{
				const FVector Nrm = FpvUnits::Dir(fpv::Vec3{ Contacts[k].nx, Contacts[k].ny, Contacts[k].nz });
				if (FVector::DotProduct(Nrm, Out) > 0.7 && Contacts[k].depth > 0.02 && Contacts[k].depth < 0.09) bPush = true;
			}
			const int NOff = Scene->sphereContacts(FpvUnits::SimPos(Off, Origin), R, Contacts);
			const bool bContactOk = bPush && NOff == 0;
			if (bContactOk) K.Y++;
			// 2. flown straight at it (disarmed, coasting), at a fast cruise and at racing speed
			bool bAllCrash = true, bAnyThrough = false;
			FString Note;
			for (const double Speed : { 12.0, 25.0 })
			{
				// 3 m out: close enough that it does not sink to the ground on the way (it coasts, disarmed)
				// (reset keeps it at or above the start's height: most of the village lies below, so set it after)
				const fpv::Vec3 From = FpvUnits::SimPos(Hit.ImpactPoint + Out * 300, Origin);
				Drone->reset(From, SpawnYaw);
				Drone->state.p = From;
				Drone->prevP = From;
				const fpv::Vec3 V = FpvUnits::SimDir(-Out * Speed);
				Drone->state.v = V;
				const fpv::Sticks Zero;
				bool bThrough = false;
				for (int32 Step = 0; Step < int32(1.5 / Dt) && !Drone->crashed; Step++)
				{
					Drone->step(Dt, Zero, false, *Scene);
					// behind the face by more than the drone's size: it went through
					if (FVector::DotProduct(FpvUnits::Pos(Drone->state.p, Origin) - Hit.ImpactPoint, Out) < -(R * 100 + 5)) bThrough = true;
				}
				bAllCrash &= Drone->crashed;
				bAnyThrough |= bThrough;
				if (!Drone->crashed || bThrough) Note += FString::Printf(TEXT(" [%.0f m/s: %s%s]"), Speed, Drone->crashed ? TEXT("crashed") : TEXT("no crash"), bThrough ? TEXT(", through") : TEXT(""));
			}
			if (bAllCrash && !bAnyThrough) K.Z++;
			if (bAnyThrough) K.W++;
			if ((!bContactOk || !bAllCrash || bAnyThrough) && Shown++ < 12)
			{
				// what the sphere 5 cm in overlaps, and where the drone ended
				FString Touch;
				TArray<FOverlapResult> Over;
				GetWorld()->OverlapMultiByChannel(Over, In, FQuat::Identity, ECC_FpvDrone, FCollisionShape::MakeSphere(R * 100), FCollisionQueryParams(SCENE_QUERY_STAT(FpvCollideTest), false, this));
				for (const FOverlapResult& O : Over) Touch += FString::Printf(TEXT(" %s#%d"), O.GetComponent() ? *O.GetComponent()->GetOwner()->GetName() : TEXT("?"), O.ItemIndex);
				Scene->sphereContacts(FpvUnits::SimPos(In, Origin), R, Contacts);
				for (int k = 0; k < NIn; k++) Touch += FString::Printf(TEXT(" n=%s d=%.3f"), *FpvUnits::Dir(fpv::Vec3{ Contacts[k].nx, Contacts[k].ny, Contacts[k].nz }).ToString(), Contacts[k].depth);
				UE_LOG(LogFpv, Warning, TEXT("Collide: %s #%d at %s, facing %s, box %s: contact %s (%d in, %d off)%s; touches%s; ended %.0f cm along the face normal"), *T.Kind, T.Item, *Hit.ImpactPoint.ToString(), *Out.ToString(),
					*T.Box.GetSize().ToString(), bContactOk ? TEXT("ok") : TEXT("WRONG"), NIn, NOff, *Note, *Touch,
					FVector::DotProduct(FpvUnits::Pos(Drone->state.p, Origin) - Hit.ImpactPoint, Out));
			}
		}
	}
	bool bOk = true;
	for (const auto& E : Tally)
	{
		const FIntVector4& K = E.Value;
		const int32 G = Gaps.FindRef(E.Key);
		bOk &= K.X > 0 && K.Y == K.X && K.Z == K.X && K.W == 0 && G == 0;
		UE_LOG(LogFpv, Display, TEXT("Collide %s: %d faces, contact right on %d, crashed into %d (12 and 25 m/s), went through %d; drawn but not solid %d; %d more faces left out (ground or another thing in front, or an edge too thin to fly into)"),
			*E.Key, K.X, K.Y, K.Z, K.W, G, Crowded.FindRef(E.Key));
	}
	UE_LOG(LogFpv, Display, TEXT("Village collision test %s (%d objects)"), bOk ? TEXT("PASSED") : TEXT("FAILED"), Targets.Num());
}

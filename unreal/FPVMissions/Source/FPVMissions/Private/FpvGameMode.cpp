#include "FpvGameMode.h"

#include "Algo/Sort.h"
#include "Camera/CameraActor.h"
#include "EngineUtils.h"
#include "GameFramework/HUD.h"
#include "GameFramework/PlayerController.h"
#include "Misc/CommandLine.h"
#include "Misc/Paths.h"
#include "TimerManager.h"
#include "UnrealClient.h"
#include "FPVMissions.h"
#include "FpvDronePawn.h"
#include "FpvHud.h"

AFpvGameMode::AFpvGameMode()
{
	DefaultPawnClass = AFpvDronePawn::StaticClass();
	HUDClass = AFpvHud::StaticClass();
}

void AFpvGameMode::BeginPlay()
{
	Super::BeginPlay();
	UE_LOG(LogFpv, Display, TEXT("FPV Missions game mode running"));
	if (FParse::Param(FCommandLine::Get(), TEXT("FpvShot")))
	{
		// give the sky, Lumen and the shaders a few seconds to settle first
		GetWorldTimerManager().SetTimer(ShotTimer, this, &AFpvGameMode::TakeShot, 8.f, false);
	}
	if (FParse::Param(FCommandLine::Get(), TEXT("FpvTour")))
	{
		for (TActorIterator<ACameraActor> It(GetWorld()); It; ++It)
			if (It->Tags.Num() >= 2 && It->Tags[0] == TEXT("FpvTour")) TourStops.Add(*It);
		Algo::Sort(TourStops, [](const TObjectPtr<ACameraActor>& A, const TObjectPtr<ACameraActor>& B) { return A->Tags[1].LexicalLess(B->Tags[1]); });
		UE_LOG(LogFpv, Display, TEXT("Tour: %d viewpoints"), TourStops.Num());
		TourIndex = -1;
		// the first stop waits longer: shaders compile and the landscape streams in
		GetWorldTimerManager().SetTimer(ShotTimer, this, &AFpvGameMode::NextTourStop, 6.f, false);
	}
}

void AFpvGameMode::NextTourStop()
{
	APlayerController* PC = GetWorld()->GetFirstPlayerController();
	TourIndex++;
	if (!PC || !TourStops.IsValidIndex(TourIndex))
	{
		Quit();
		return;
	}
	if (PC->GetHUD()) PC->GetHUD()->bShowHUD = false;
	PC->SetViewTarget(TourStops[TourIndex]);
	GetWorldTimerManager().SetTimer(ShotTimer, this, &AFpvGameMode::TakeTourShot, TourIndex == 0 ? 20.f : 7.f, false);
}

void AFpvGameMode::TakeTourShot()
{
	if (!TourStops.IsValidIndex(TourIndex)) return;
	const FString Name = FString::Printf(TEXT("FpvTour_%s.png"), *TourStops[TourIndex]->Tags[1].ToString());
	const FString File = FPaths::ConvertRelativePathToFull(FPaths::ScreenShotDir() / Name);
	UE_LOG(LogFpv, Display, TEXT("Tour: saving %s"), *File);
	FScreenshotRequest::RequestScreenshot(File, false, false);
	GetWorldTimerManager().SetTimer(ShotTimer, this, &AFpvGameMode::NextTourStop, 1.5f, false);
}

void AFpvGameMode::TakeShot()
{
	const FString File = FPaths::ConvertRelativePathToFull(FPaths::ScreenShotDir() / TEXT("FpvShot.png"));
	UE_LOG(LogFpv, Display, TEXT("Saving screenshot to %s"), *File);
	FScreenshotRequest::RequestScreenshot(File, true, false);
	GetWorldTimerManager().SetTimer(ShotTimer, this, &AFpvGameMode::Quit, 3.f, false);
}

void AFpvGameMode::Quit()
{
	FPlatformMisc::RequestExit(false, TEXT("FpvShot"));
}

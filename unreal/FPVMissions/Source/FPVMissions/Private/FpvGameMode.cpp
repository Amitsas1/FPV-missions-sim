#include "FpvGameMode.h"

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

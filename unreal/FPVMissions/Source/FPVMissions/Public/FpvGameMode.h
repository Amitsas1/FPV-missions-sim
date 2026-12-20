#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "FpvGameMode.generated.h"

/**
 * The game mode: the player flies an AFpvDronePawn with the AFpvHud OSD.
 * With -FpvShot on the command line it saves a screenshot to
 * Saved/Screenshots/FpvShot.png after 8 s and quits (a plain "does it run" check);
 * -FpvDemo flies a scripted test flight instead (see AFpvDronePawn).
 * -FpvTour looks through each camera tagged "FpvTour" (the village builder places them),
 * in order of their second tag, saves Saved/Screenshots/FpvTour_<name>.png from each and quits.
 */
UCLASS()
class FPVMISSIONS_API AFpvGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AFpvGameMode();

protected:
	virtual void BeginPlay() override;

private:
	void TakeShot();
	void Quit();
	void NextTourStop();
	void TakeTourShot();

	FTimerHandle ShotTimer;
	UPROPERTY()
	TArray<TObjectPtr<class ACameraActor>> TourStops;
	int32 TourIndex = -1;
};

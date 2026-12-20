#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "FpvGameMode.generated.h"

/**
 * The game mode: the player flies an AFpvDronePawn with the AFpvHud OSD.
 * With -FpvShot on the command line it saves a screenshot to
 * Saved/Screenshots/FpvShot.png after 8 s and quits (a plain "does it run" check);
 * -FpvDemo flies a scripted test flight instead (see AFpvDronePawn).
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

	FTimerHandle ShotTimer;
};

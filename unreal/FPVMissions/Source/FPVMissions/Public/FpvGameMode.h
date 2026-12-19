#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "FpvGameMode.generated.h"

/**
 * The game mode. For now (milestone 1) it only proves the project's own code runs:
 * it shows a line on screen, and with -FpvShot on the command line it saves a
 * screenshot to Saved/Screenshots/FpvShot.png and quits.
 */
UCLASS()
class FPVMISSIONS_API AFpvGameMode : public AGameModeBase
{
	GENERATED_BODY()

protected:
	virtual void BeginPlay() override;

private:
	void TakeShot();
	void Quit();

	FTimerHandle ShotTimer;
};

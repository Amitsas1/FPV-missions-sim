#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "FpvHud.generated.h"

class AFpvDronePawn;
class UFont;

/**
 * The on-screen display, laid out like a Betaflight OSD (port of src/ui/osd.ts):
 *
 *   top left     flight mode, altitude, g-force, speed
 *   top centre   craft name
 *   top right    battery: cell voltage, current, mAh used, charge bar
 *   centre       crosshair, side bars and the artificial horizon
 *   bottom left  FLY and ON timers
 *
 * plus the status line (disarmed, crashed …), battery warnings and the help box.
 */
UCLASS()
class FPVMISSIONS_API AFpvHud : public AHUD
{
	GENERATED_BODY()

public:
	AFpvHud();
	virtual void DrawHUD() override;

private:
	/** Draw text; Align 0 left, 0.5 centred, 1 right of X. Size in pixels at 1080p. */
	void Text(const FString& S, float X, float Y, float Size, const FLinearColor& Colour, float Align = 0, bool bOutline = true);
	/** A line in OSD style: white with a thin black edge. Coordinates already in pixels. */
	void OsdLine(FVector2D A, FVector2D B, float Width, const FLinearColor& Colour = FLinearColor::White);
	void DrawCentre(const AFpvDronePawn& Pawn);
	void DrawHelp(const AFpvDronePawn& Pawn);

	UPROPERTY()
	TObjectPtr<UFont> Font;

	/** Pixels per 1080p pixel this frame. */
	float Px = 1;
};

#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "Fonts/SlateFontInfo.h"
#include "FpvHud.generated.h"

class AFpvDronePawn;
class FFpvRadio;

/** A key and what it does, drawn as a key cap and a label. */
struct FFpvKeyHint
{
	FString Key;
	FString Label;
};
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
 * plus Betaflight-style warnings in the middle. Outside the goggles' picture, the
 * game's own hints (key caps: what to press now) and the controls card (H).
 */
UCLASS()
class FPVMISSIONS_API AFpvHud : public AHUD
{
	GENERATED_BODY()

public:
	AFpvHud();
	virtual void DrawHUD() override;

private:
	/** OSD text (monospaced, outlined); Align 0 left, 0.5 centred, 1 right of X. Size in pixels at 1080p. Returns the width drawn. */
	float Text(const FString& S, float X, float Y, float Size, const FLinearColor& Colour, float Align = 0, bool bOutline = true);
	float DrawString(const FString& S, float X, float Y, const FSlateFontInfo& Info, const FLinearColor& Colour, float Align = 0);
	/** bUi: the game's own sans-serif; otherwise the goggles' monospaced OSD font. */
	FSlateFontInfo FontInfo(bool bUi, float Size, bool bBold, bool bOutline) const;
	FVector2D Measure(const FString& S, const FSlateFontInfo& Info) const;
	/** A filled box with a 1-pixel border. */
	void Frame(float X, float Y, float W, float H, const FLinearColor& Fill, const FLinearColor& Border);
	/** A key drawn as a key cap; returns its width. */
	float KeyCap(const FString& Key, float X, float Y, float Size);
	/** Key caps with labels, in a row centred on CentreX. */
	void HintRow(const TArray<FFpvKeyHint>& Items, float CentreX, float Y, float Size);
	float HintRowWidth(const TArray<FFpvKeyHint>& Items, float Size) const;
	/** A line in OSD style: white with a thin black edge. Coordinates already in pixels. */
	void OsdLine(FVector2D A, FVector2D B, float Width, const FLinearColor& Colour = FLinearColor::White);
	void DrawCentre(const AFpvDronePawn& Pawn);
	void DrawHelp(const AFpvDronePawn& Pawn);
	/** The radio setup: what to do now, and every channel live. */
	void DrawRadioSetup(const FFpvRadio& Radio);

	UPROPERTY()
	TObjectPtr<UFont> Font;

	UPROPERTY()
	TObjectPtr<UFont> UiFont;

	/** Pixels per 1080p pixel this frame. */
	float Px = 1;
};

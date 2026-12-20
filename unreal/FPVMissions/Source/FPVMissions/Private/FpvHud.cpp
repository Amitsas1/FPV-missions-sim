#include "FpvHud.h"

#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Fonts/FontMeasure.h"
#include "Fonts/SlateFontInfo.h"
#include "Framework/Application/SlateApplication.h"
#include "Fpv/Drone.h"
#include "FpvDronePawn.h"
#include "Rendering/SlateRenderer.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
const TCHAR* CraftName = TEXT("FPV MISSIONS");
/** Artificial horizon: units (of the 320 x 260 centre box) per degree of pitch. */
constexpr double PitchScale = 2.4;
constexpr double HorizonLimit = 105;
/** Seconds the "H Controls" reminder stays up after the start. */
constexpr double ControlsReminder = 12;

const FLinearColor White = FLinearColor::White;
const FLinearColor Edge(0, 0, 0, 0.85f);
const FLinearColor Panel(0.012f, 0.016f, 0.02f, 0.86f);
const FLinearColor PanelLine(1, 1, 1, 0.14f);
const FLinearColor Muted(0.72f, 0.76f, 0.8f, 1);
const FLinearColor Accent = FLinearColor::FromSRGBColor(FColor(0xff, 0x9e, 0x2c));

/** mm:ss, like the OSD timers. */
FString Clock(double T)
{
	const int32 S = FMath::FloorToInt32(T);
	return FString::Printf(TEXT("%02d:%02d"), S / 60, S % 60);
}
} // namespace

AFpvHud::AFpvHud()
{
	static ConstructorHelpers::FObjectFinder<UFont> Mono(TEXT("/Engine/EngineFonts/DroidSansMono.DroidSansMono"));
	if (Mono.Succeeded()) Font = Mono.Object;
	static ConstructorHelpers::FObjectFinder<UFont> Roboto(TEXT("/Engine/EngineFonts/Roboto.Roboto"));
	if (Roboto.Succeeded()) UiFont = Roboto.Object;
}

FVector2D AFpvHud::Measure(const FString& S, const FSlateFontInfo& Info) const
{
	if (!FSlateApplication::IsInitialized()) return FVector2D(S.Len() * Info.Size * 0.8, Info.Size * 1.33);
	return FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(S, Info);
}

FSlateFontInfo AFpvHud::FontInfo(bool bUi, float Size, bool bBold, bool bOutline) const
{
	UFont* F = bUi ? UiFont.Get() : Font.Get();
	if (!F && GEngine) F = GEngine->GetMediumFont();
	// Slate sizes are points at 96 dpi: 1 pt = 4/3 px
	FSlateFontInfo Info(F, FMath::Max(1, FMath::RoundToInt32(Size * Px * 0.75f)), bBold ? FName(TEXT("Bold")) : NAME_None);
	if (bOutline)
	{
		Info.OutlineSettings.OutlineSize = FMath::Max(1, FMath::RoundToInt32(1.5f * Px));
		Info.OutlineSettings.OutlineColor = Edge;
	}
	return Info;
}

float AFpvHud::Text(const FString& S, float X, float Y, float Size, const FLinearColor& Colour, float Align, bool bOutline)
{
	return DrawString(S, X, Y, FontInfo(false, Size, false, bOutline), Colour, Align);
}

float AFpvHud::DrawString(const FString& S, float X, float Y, const FSlateFontInfo& Info, const FLinearColor& Colour, float Align)
{
	if (S.IsEmpty() || !Info.FontObject) return 0;
	const float Width = Measure(S, Info).X;
	FCanvasTextItem Item(FVector2D(X - Width * Align, Y), FText::FromString(S), Info, Colour);
	Canvas->DrawItem(Item);
	return Width;
}

void AFpvHud::Frame(float X, float Y, float W, float H, const FLinearColor& Fill, const FLinearColor& Border)
{
	DrawRect(Fill, X, Y, W, H);
	const float T = FMath::Max(1.f, Px);
	DrawRect(Border, X, Y, W, T);
	DrawRect(Border, X, Y + H - T, W, T);
	DrawRect(Border, X, Y, T, H);
	DrawRect(Border, X + W - T, Y, T, H);
}

float AFpvHud::KeyCap(const FString& Key, float X, float Y, float Size)
{
	const FSlateFontInfo Info = FontInfo(true, Size, true, false);
	const FVector2D Sz = Measure(Key, Info);
	const float Pad = 8 * Px;
	const float W = FMath::Max(Sz.X + Pad * 2, Sz.Y + Pad);
	const float H = Sz.Y + Pad * 0.5f;
	Frame(X, Y, W, H, FLinearColor(1, 1, 1, 0.1f), FLinearColor(1, 1, 1, 0.55f));
	DrawString(Key, X + W / 2, Y + Pad * 0.25f, Info, FLinearColor(1, 1, 1, 0.95f), 0.5f);
	return W;
}

float AFpvHud::HintRowWidth(const TArray<FFpvKeyHint>& Items, float Size) const
{
	const FSlateFontInfo KeyInfo = FontInfo(true, Size, true, false);
	const FSlateFontInfo LabelInfo = FontInfo(true, Size, false, false);
	float W = 0;
	for (const FFpvKeyHint& It : Items)
	{
		const FVector2D K = Measure(It.Key, KeyInfo);
		W += FMath::Max(K.X + 16 * Px, K.Y + 8 * Px) + 10 * Px + Measure(It.Label, LabelInfo).X + 34 * Px;
	}
	return W - 34 * Px;
}

void AFpvHud::HintRow(const TArray<FFpvKeyHint>& Items, float CentreX, float Y, float Size)
{
	const FSlateFontInfo LabelInfo = FontInfo(true, Size, false, true);
	float X = CentreX - HintRowWidth(Items, Size) / 2;
	for (const FFpvKeyHint& It : Items)
	{
		X += KeyCap(It.Key, X, Y, Size) + 10 * Px;
		X += DrawString(It.Label, X, Y + 2 * Px, LabelInfo, FLinearColor(1, 1, 1, 0.92f)) + 34 * Px;
	}
}

void AFpvHud::OsdLine(FVector2D A, FVector2D B, float Width, const FLinearColor& Colour)
{
	const FVector2D D = (B - A).GetSafeNormal() * Px;
	FCanvasLineItem Under(A - D, B + D);
	Under.SetColor(Edge);
	Under.LineThickness = (Width + 2) * Px;
	Canvas->DrawItem(Under);
	FCanvasLineItem Over(A, B);
	Over.SetColor(Colour);
	Over.LineThickness = Width * Px;
	Canvas->DrawItem(Over);
}

void AFpvHud::DrawHUD()
{
	Super::DrawHUD();
	const AFpvDronePawn* Pawn = Cast<AFpvDronePawn>(GetOwningPawn());
	if (!Canvas || !Pawn || !Pawn->GetDrone()) return;
	const fpv::Drone& D = *Pawn->GetDrone();
	const fpv::QuadState& S = D.state;
	const fpv::Battery& B = D.battery;

	const float W = Canvas->ClipX;
	const float H = Canvas->ClipY;
	Px = H / 1080.f;
	const double Now = GetWorld()->GetRealTimeSeconds();
	const bool bBlinkOn = FMath::Fmod(Now, 0.8) < 0.4;
	const fpv::BatteryWarning Warning = B.warning();

	// ---- the goggles' OSD, as a Betaflight flight controller draws it
	if (Pawn->IsChaseView())
	{
		// no goggles in the chase view: just the essentials, small, in a corner
		Text(FString::Printf(TEXT("%.2fV  %dKM/H  %.1fM"), B.cellVoltage(), FMath::RoundToInt32(fpv::lengthVec(S.v) * 3.6), S.p.y), 40 * Px, H - 64 * Px, 22, White);
	}
	else
	{
		const float EdgeX = 40 * Px;
		const float Top = 22 * Px;
		const float Big = 36;
		const float Small = 26;
		const float Line = 36 * Px;
		const TCHAR* Mode = D.mode() == fpv::FlightMode::Angle ? TEXT("ANGL") : D.controller.airMode ? TEXT("AIR") : TEXT("ACRO");
		Text(Mode, EdgeX, Top, Big, White);
		Text(FString::Printf(TEXT("ALT %.1fM"), S.p.y), EdgeX, Top + Line * 1.4f, Small, White);
		Text(FString::Printf(TEXT("%.1fG"), D.gForce), EdgeX, Top + Line * 2.4f, Small, White);
		Text(FString::Printf(TEXT("%dKM/H"), FMath::RoundToInt32(fpv::lengthVec(S.v) * 3.6)), EdgeX, Top + Line * 3.4f, Small, White);
		Text(CraftName, W / 2, Top, 30, FLinearColor(1, 1, 1, 0.85f), 0.5f);

		const bool bLow = Warning != fpv::BatteryWarning::Ok;
		if (!bLow || bBlinkOn) Text(FString::Printf(TEXT("%.2fV"), B.cellVoltage()), W - EdgeX, Top, Big, White, 1);
		Text(FString::Printf(TEXT("%.1fA"), B.current), W - EdgeX, Top + Line * 1.4f, Small, White, 1);
		Text(FString::Printf(TEXT("%dMAH"), FMath::RoundToInt32(B.used)), W - EdgeX, Top + Line * 2.4f, Small, White, 1);
		{
			// the battery symbol: outline, terminal, fill by charge
			const float BX = W - EdgeX - 150 * Px;
			const float BY = Top + 10 * Px;
			const float BW = 14 * Px;
			const float BH = 28 * Px;
			DrawRect(Edge, BX - 3 * Px, BY - 3 * Px, BW + 6 * Px, BH + 6 * Px);
			DrawRect(FLinearColor(0, 0, 0, 0.5f), BX, BY, BW, BH);
			DrawRect(White, BX + 4 * Px, BY - 7 * Px, BW - 8 * Px, 4 * Px);
			const float Fill = BH * FMath::Clamp(float(B.charge()), 0.f, 1.f);
			DrawRect(White, BX + 2 * Px, BY + BH - Fill, BW - 4 * Px, FMath::Max(0.f, Fill - 2 * Px));
			DrawLine(BX, BY, BX + BW, BY, White, 2 * Px);
			DrawLine(BX + BW, BY, BX + BW, BY + BH, White, 2 * Px);
			DrawLine(BX + BW, BY + BH, BX, BY + BH, White, 2 * Px);
			DrawLine(BX, BY + BH, BX, BY, White, 2 * Px);
		}

		const float Bottom = H - 70 * Px;
		Text(TEXT("FLY"), EdgeX, Bottom + 4 * Px, 16, White);
		Text(Clock(B.flyTime), EdgeX + 40 * Px, Bottom - 8 * Px, Big, White);
		Text(TEXT("ON"), EdgeX + 190 * Px, Bottom + 4 * Px, 16, White);
		Text(Clock(B.onTime), EdgeX + 222 * Px, Bottom - 8 * Px, Big, White);

		DrawCentre(*Pawn);

		// Betaflight-style warnings in the middle (the goggles say what, the game hint below says what to press)
		FString Osd;
		bool bBlink = false;
		if (D.crashed) Osd = D.powerLost ? TEXT("BATTERY DEAD") : TEXT("CRASH");
		else if (D.powerLost) Osd = TEXT("BATTERY DEAD"), bBlink = true;
		else if (D.upsideDown) Osd = TEXT("UPSIDE DOWN");
		else if (!D.armed)
		{
			switch (D.armBlock)
			{
			case fpv::ArmBlock::Throttle: Osd = TEXT("THROTTLE"), bBlink = true; break;
			case fpv::ArmBlock::Switch: Osd = TEXT("ARM SWITCH"), bBlink = true; break;
			case fpv::ArmBlock::Battery: Osd = TEXT("BATTERY DEAD"); break;
			default: Osd = TEXT("DISARMED"); break;
			}
		}
		else if (!B.dead && Warning == fpv::BatteryWarning::Critical) Osd = TEXT("LAND NOW"), bBlink = true;
		else if (!B.dead && Warning == fpv::BatteryWarning::Low) Osd = TEXT("LOW BATTERY"), bBlink = true;
		if (!Osd.IsEmpty() && (!bBlink || bBlinkOn)) Text(Osd, W / 2, H * 0.62f, 34, White, 0.5f);
	}

	// ---- the game's own hints, outside the goggles' picture
	const bool bPad = Pawn->GetInput().IsGamepad();
	TArray<FFpvKeyHint> Hint;
	if (D.crashed || D.upsideDown || (!D.armed && D.armBlock == fpv::ArmBlock::Battery))
	{
		Hint.Add({ bPad ? TEXT("B") : TEXT("R"), TEXT("Continue from here") });
		Hint.Add({ bPad ? TEXT("Hold B") : TEXT("Shift + R"), TEXT("Back to the start") });
	}
	else if (!D.armed && D.armBlock == fpv::ArmBlock::Throttle)
		Hint.Add({ bPad ? TEXT("Left stick") : TEXT("S"), TEXT("Throttle down to arm") });
	else if (!D.armed && D.armBlock == fpv::ArmBlock::Switch)
		Hint.Add({ bPad ? TEXT("A") : TEXT("Enter"), TEXT("Disarm, then arm again") });
	else if (!D.armed)
		Hint.Add({ bPad ? TEXT("A") : TEXT("Enter"), TEXT("Arm") });
	if (Hint.Num() > 0) HintRow(Hint, W / 2, H - 120 * Px, 20);

	if (Pawn->IsHelpVisible()) DrawHelp(*Pawn);
	else if (Now < ControlsReminder)
	{
		const TArray<FFpvKeyHint> Reminder = { { TEXT("H"), TEXT("Controls") } };
		HintRow(Reminder, W - 40 * Px - HintRowWidth(Reminder, 18) / 2, H - 64 * Px, 18);
	}
}

void AFpvHud::DrawCentre(const AFpvDronePawn& Pawn)
{
	// the web OSD's 320 x 260 centre box, 52% of the screen height across
	const FVector2D Mid(Canvas->ClipX / 2, Canvas->ClipY / 2);
	const double U = Canvas->ClipY * 0.52 / 320; // screen pixels per box unit
	auto At = [&](double X, double Y) { return Mid + FVector2D(X, Y) * U; };

	// side bars: tick ladders either side, with an arrow pointing in
	for (const int32 Dir : { 1, -1 })
	{
		const double X = -140 * Dir;
		for (int32 Y = -112; Y <= 112; Y += 28)
		{
			if (Y != 0) OsdLine(At(X - 7, Y), At(X + 7, Y), 2);
			if (Y < 112) DrawRect(White, At(X, Y + 14).X - 1.5f * Px, At(X, Y + 14).Y - 1.5f * Px, 3 * Px, 3 * Px);
		}
		OsdLine(At(X - 7, 0), At(X + 7, 0), 2);
		const double Ax = X + Dir * 14;
		OsdLine(At(Ax, -9), At(Ax + Dir * 9, 0), 2);
		OsdLine(At(Ax + Dir * 9, 0), At(Ax, 9), 2);
	}

	// artificial horizon from the quad's attitude (not the camera's uptilt), like the flight controller draws it
	const fpv::Quat& Q = Pawn.GetDrone()->state.q;
	const double NoseY = -2 * (Q.y * Q.z - Q.w * Q.x);
	const double RightY = 2 * (Q.x * Q.y + Q.w * Q.z);
	const double UpY = 1 - 2 * (Q.x * Q.x + Q.z * Q.z);
	const double Pitch = FMath::RadiansToDegrees(FMath::Asin(FMath::Clamp(NoseY, -1.0, 1.0))); // + nose up
	const double Roll = FMath::RadiansToDegrees(FMath::Atan2(-RightY, UpY)); // + right side down
	const double Off = FMath::Clamp(Pitch * PitchScale, -HorizonLimit, HorizonLimit);
	// SVG: rotate(-roll) translate(0, off), y down
	const double A = FMath::DegreesToRadians(-Roll);
	const double C = FMath::Cos(A);
	const double Sn = FMath::Sin(A);
	auto Horizon = [&](double X, double Y) {
		Y += Off;
		return At(X * C - Y * Sn, X * Sn + Y * C);
	};
	for (int32 i = 0; i < 9; i++) OsdLine(Horizon(-84 + i * 21, 0), Horizon(-76 + i * 21, 0), 2.6f);

	// crosshair
	const int32 Segments = 16;
	for (int32 i = 0; i < Segments; i++)
	{
		const double A0 = 2 * UE_DOUBLE_PI * i / Segments;
		const double A1 = 2 * UE_DOUBLE_PI * (i + 1) / Segments;
		OsdLine(At(6 * FMath::Cos(A0), 6 * FMath::Sin(A0)), At(6 * FMath::Cos(A1), 6 * FMath::Sin(A1)), 1.8f);
	}
	OsdLine(At(-18, 0), At(-10, 0), 2);
	OsdLine(At(10, 0), At(18, 0), 2);
	OsdLine(At(0, -14), At(0, -9), 2);
}

void AFpvHud::DrawHelp(const AFpvDronePawn& Pawn)
{
	// a centred card: keyboard on the left, controller on the right
	const float W = Canvas->ClipX;
	const float H = Canvas->ClipY;
	const float CardW = 1000 * Px;
	const float CardH = 590 * Px;
	const float X = (W - CardW) / 2;
	const float Y = (H - CardH) / 2;
	DrawRect(FLinearColor(0, 0, 0, 0.35f), 0, 0, W, H);
	Frame(X, Y, CardW, CardH, Panel, PanelLine);
	DrawRect(Accent, X, Y, CardW, 3 * Px);
	DrawString(TEXT("CONTROLS"), X + 40 * Px, Y + 30 * Px, FontInfo(true, 30, true, false), White);
	const bool bPad = Pawn.GetInput().IsGamepad();
	DrawString(bPad ? TEXT("Flying with the controller") : TEXT("Flying with the keyboard"), X + CardW - 40 * Px, Y + 40 * Px, FontInfo(true, 18, false, false), Muted, 1);

	using FRow = FFpvKeyHint;
	const TArray<FRow> Keys = {
		{ TEXT("W / S"), TEXT("Throttle up / down") },
		{ TEXT("A / D"), TEXT("Yaw left / right") },
		{ TEXT("Arrows"), TEXT("Pitch and roll") },
		{ TEXT("Enter"), TEXT("Arm / disarm") },
		{ TEXT("R"), TEXT("Continue after a crash") },
		{ TEXT("Shift + R"), TEXT("Back to the start") },
		{ TEXT("M"), TEXT("Angle / Acro mode") },
		{ TEXT("C"), TEXT("FPV / chase camera") },
	};
	const TArray<FRow> Pad = {
		{ TEXT("Left stick"), TEXT("Throttle and yaw") },
		{ TEXT("Right stick"), TEXT("Pitch and roll") },
		{ TEXT("A"), TEXT("Arm / disarm") },
		{ TEXT("B"), TEXT("Continue after a crash") },
		{ TEXT("Hold B"), TEXT("Back to the start") },
		{ TEXT("X"), TEXT("Angle / Acro mode") },
		{ TEXT("Y"), TEXT("FPV / chase camera") },
	};
	auto Column = [&](const TCHAR* Title, const TArray<FRow>& Rows, float CX) {
		DrawString(Title, CX, Y + 96 * Px, FontInfo(true, 16, true, false), Accent);
		const FSlateFontInfo Label = FontInfo(true, 19, false, false);
		for (int32 i = 0; i < Rows.Num(); i++)
		{
			const float RowY = Y + 132 * Px + i * 44 * Px;
			KeyCap(Rows[i].Key, CX, RowY, 17);
			DrawString(Rows[i].Label, CX + 160 * Px, RowY + 3 * Px, Label, FLinearColor(0.92f, 0.94f, 0.96f, 1));
		}
	};
	Column(TEXT("KEYBOARD"), Keys, X + 40 * Px);
	Column(TEXT("CONTROLLER"), Pad, X + CardW / 2 + 20 * Px);
	DrawRect(PanelLine, X + CardW / 2, Y + 96 * Px, Px, 380 * Px);
	DrawRect(PanelLine, X + 40 * Px, Y + CardH - 72 * Px, CardW - 80 * Px, Px);
	const TArray<FRow> Close = { { TEXT("H"), TEXT("Close") } };
	HintRow(Close, X + CardW / 2, Y + CardH - 52 * Px, 16);
}

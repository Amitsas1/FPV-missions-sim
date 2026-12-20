#include "FpvHud.h"

#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Fonts/SlateFontInfo.h"
#include "Fpv/Drone.h"
#include "FpvDronePawn.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
const TCHAR* CraftName = TEXT("FPV MISSIONS");
/** Artificial horizon: units (of the 320 x 260 centre box) per degree of pitch. */
constexpr double PitchScale = 2.4;
constexpr double HorizonLimit = 105;

const FLinearColor White = FLinearColor::White;
const FLinearColor Warn = FLinearColor::FromSRGBColor(FColor(0xff, 0xcc, 0x4d));
const FLinearColor Bad = FLinearColor::FromSRGBColor(FColor(0xff, 0x5a, 0x64));
const FLinearColor Cyan = FLinearColor::FromSRGBColor(FColor(0x3f, 0xd8, 0xe8));
const FLinearColor Edge(0, 0, 0, 0.85f);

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
}

void AFpvHud::Text(const FString& S, float X, float Y, float Size, const FLinearColor& Colour, float Align, bool bOutline)
{
	UFont* F = Font ? Font.Get() : (GEngine ? GEngine->GetMediumFont() : nullptr);
	if (!F || S.IsEmpty()) return;
	// Slate sizes are points at 96 dpi: 1 pt = 4/3 px
	FSlateFontInfo Info(F, FMath::Max(1, FMath::RoundToInt32(Size * Px * 0.75f)));
	if (bOutline)
	{
		Info.OutlineSettings.OutlineSize = FMath::Max(1, FMath::RoundToInt32(1.5f * Px));
		Info.OutlineSettings.OutlineColor = Edge;
	}
	// a monospaced font: every character is 0.6 em wide
	const float Width = S.Len() * Size * Px * 0.6f;
	FCanvasTextItem Item(FVector2D(X - Width * Align, Y), FText::FromString(S), Info, Colour);
	Canvas->DrawItem(Item);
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
	const float EdgeX = 40 * Px;
	const float Top = 22 * Px;
	const float Big = 36;
	const float Small = 26;
	const float Line = 36 * Px;
	const bool bBlinkOn = FMath::Fmod(GetWorld()->GetRealTimeSeconds(), 0.8) < 0.4;
	const fpv::BatteryWarning Warning = B.warning();

	// top left: mode, altitude, g, speed (Betaflight: AIR in acro with air mode, ACRO without, ANGL in angle)
	const TCHAR* Mode = D.mode() == fpv::FlightMode::Angle ? TEXT("ANGL") : D.controller.airMode ? TEXT("AIR") : TEXT("ACRO");
	Text(Mode, EdgeX, Top, Big, White);
	Text(FString::Printf(TEXT("ALT %.1fM"), S.p.y), EdgeX, Top + Line * 1.4f, Small, White);
	Text(FString::Printf(TEXT("%.1fG"), D.gForce), EdgeX, Top + Line * 2.4f, Small, White);
	Text(FString::Printf(TEXT("%dKM/H"), FMath::RoundToInt32(fpv::lengthVec(S.v) * 3.6)), EdgeX, Top + Line * 3.4f, Small, White);

	// top centre: craft name
	Text(CraftName, W / 2, Top, 30, FLinearColor(1, 1, 1, 0.85f), 0.5f);

	// top right: battery
	const FLinearColor BattColour = Warning == fpv::BatteryWarning::Ok ? White : Bad;
	if (Warning == fpv::BatteryWarning::Ok || bBlinkOn)
		Text(FString::Printf(TEXT("%.2fV"), B.cellVoltage()), W - EdgeX, Top, Big, BattColour, 1);
	Text(FString::Printf(TEXT("%.1fA"), B.current), W - EdgeX, Top + Line * 1.4f, Small, White, 1);
	Text(FString::Printf(TEXT("%dMAH"), FMath::RoundToInt32(B.used)), W - EdgeX, Top + Line * 2.4f, Small, White, 1);
	{
		// the little battery: outline, terminal, fill by charge
		const float BX = W - EdgeX - 150 * Px;
		const float BY = Top + 10 * Px;
		const float BW = 14 * Px;
		const float BH = 28 * Px;
		DrawRect(Edge, BX - 3 * Px, BY - 3 * Px, BW + 6 * Px, BH + 6 * Px);
		DrawRect(FLinearColor(0, 0, 0, 0.5f), BX, BY, BW, BH);
		DrawRect(White, BX + 4 * Px, BY - 7 * Px, BW - 8 * Px, 4 * Px);
		const float Fill = BH * FMath::Clamp(float(B.charge()), 0.f, 1.f);
		DrawRect(BattColour, BX + 2 * Px, BY + BH - Fill, BW - 4 * Px, Fill - 2 * Px);
		// outline on top of the fill
		const FVector2D C0(BX, BY), C1(BX + BW, BY), C2(BX + BW, BY + BH), C3(BX, BY + BH);
		DrawLine(C0.X, C0.Y, C1.X, C1.Y, White, 2 * Px);
		DrawLine(C1.X, C1.Y, C2.X, C2.Y, White, 2 * Px);
		DrawLine(C2.X, C2.Y, C3.X, C3.Y, White, 2 * Px);
		DrawLine(C3.X, C3.Y, C0.X, C0.Y, White, 2 * Px);
	}

	// bottom left: timers
	const float Bottom = H - 70 * Px;
	Text(TEXT("FLY"), EdgeX, Bottom + 4 * Px, 16, White);
	Text(Clock(B.flyTime), EdgeX + 40 * Px, Bottom - 8 * Px, Big, White);
	Text(TEXT("ON"), EdgeX + 190 * Px, Bottom + 4 * Px, 16, White);
	Text(Clock(B.onTime), EdgeX + 222 * Px, Bottom - 8 * Px, Big, White);

	DrawCentre(*Pawn);

	// status line, like the web game's
	const bool bPad = Pawn->GetInput().IsGamepad();
	const FString ArmHint = bPad ? TEXT("A to arm") : TEXT("Enter to arm");
	const FString CrashHint = bPad ? TEXT("B continue \u00B7 hold B: start") : TEXT("R continue \u00B7 Shift+R start");
	FString Status;
	FLinearColor StatusColour = White;
	if (D.crashed)
	{
		Status = FString::Printf(TEXT("%s \u00B7 %s"), D.powerLost ? TEXT("BATTERY DEAD") : TEXT("CRASHED"), *CrashHint);
		StatusColour = Bad;
	}
	else if (D.powerLost)
	{
		Status = TEXT("BATTERY DEAD");
		StatusColour = Bad;
	}
	else if (D.upsideDown)
	{
		Status = TEXT("UPSIDE DOWN \u00B7 ") + CrashHint;
		StatusColour = Warn;
	}
	else if (!D.armed)
	{
		switch (D.armBlock)
		{
		case fpv::ArmBlock::Throttle:
			Status = TEXT("THROTTLE DOWN TO ARM");
			StatusColour = Warn;
			break;
		case fpv::ArmBlock::Battery:
			Status = TEXT("BATTERY DEAD \u00B7 ") + CrashHint;
			StatusColour = Bad;
			break;
		case fpv::ArmBlock::Switch:
			Status = TEXT("DISARM, THEN ARM AGAIN");
			StatusColour = Warn;
			break;
		default: Status = TEXT("DISARMED \u00B7 ") + ArmHint; break;
		}
	}
	if (!Status.IsEmpty())
	{
		const float Width = Status.Len() * 24 * Px * 0.6f;
		DrawRect(FLinearColor(0, 0, 0, 0.35f), W / 2 - Width / 2 - 12 * Px, H * 0.18f - 4 * Px, Width + 24 * Px, 40 * Px);
		Text(Status, W / 2, H * 0.18f, 24, StatusColour, 0.5f);
	}

	// battery warning, blinking
	if (!B.dead && Warning != fpv::BatteryWarning::Ok && bBlinkOn)
		Text(Warning == fpv::BatteryWarning::Critical ? TEXT("LAND NOW") : TEXT("LOW BATTERY"), W / 2, H * 0.70f, 34, Warning == fpv::BatteryWarning::Critical ? Bad : Warn, 0.5f);

	if (Pawn->IsHelpVisible()) DrawHelp(*Pawn);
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
	struct FHelpLine
	{
		const TCHAR* Text;
		bool bHeading;
	};
	static const FHelpLine Lines[] = {
		{ TEXT("Keyboard"), true },
		{ TEXT("W / S      throttle up / down"), false },
		{ TEXT("A / D      yaw"), false },
		{ TEXT("arrows     pitch and roll"), false },
		{ TEXT("Enter      arm / disarm"), false },
		{ TEXT("R continue from crash \u00B7 Shift+R start"), false },
		{ TEXT("M Acro/Angle \u00B7 C camera \u00B7 H hide help"), false },
		{ TEXT("Xbox / PlayStation"), true },
		{ TEXT("A arm      B continue (hold: start)"), false },
		{ TEXT("X mode     Y camera"), false },
	};
	const float Size = 17;
	const float LineH = Size * 1.45f * Px;
	const float BoxW = 44 * Size * 0.6f * Px + 24 * Px;
	const float BoxH = (int32(UE_ARRAY_COUNT(Lines)) + 1) * LineH + 16 * Px;
	const float X = Canvas->ClipX - BoxW - 16 * Px;
	const float Y = 22 * Px + 150 * Px;
	DrawRect(FLinearColor(0.03f, 0.04f, 0.06f, 0.6f), X, Y, BoxW, BoxH);
	const bool bPad = Pawn.GetInput().IsGamepad();
	Text(bPad ? TEXT("Flying with the controller") : TEXT("Flying with the keyboard"), X + 12 * Px, Y + 8 * Px, Size, bPad ? FLinearColor::FromSRGBColor(FColor(0x54, 0xe0, 0x8a)) : White, 0, false);
	for (int32 i = 0; i < int32(UE_ARRAY_COUNT(Lines)); i++)
		Text(Lines[i].Text, X + 12 * Px, Y + 8 * Px + (i + 1) * LineH, Size, Lines[i].bHeading ? Cyan : FLinearColor(0.9f, 0.92f, 0.95f), 0, false);
}

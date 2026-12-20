#include "FpvRadio.h"

#include "FPVMissions.h"
#include "Misc/ConfigCacheIni.h"

#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#include "Windows/AllowWindowsPlatformTypes.h"
THIRD_PARTY_INCLUDES_START
#include <mmsystem.h>
THIRD_PARTY_INCLUDES_END
#include "Windows/HideWindowsPlatformTypes.h"
#endif

namespace
{
#if PLATFORM_WINDOWS
/** USB vendors of RC radios in joystick mode: pid.codes (EdgeTX and OpenTX, 1209:4F54) and STMicro (older OpenTX radios, 0483:5710). */
bool IsRadioVendor(uint32 Vendor)
{
	return Vendor == 0x1209 || Vendor == 0x0483;
}
#endif

/** Setup: how far a stick must move from rest to count, and how long it must be held there. */
constexpr float StickMoved = 0.5f;
constexpr float SwitchMoved = 0.4f;
constexpr float HoldTime = 0.5f;
constexpr float RestTime = 1.5f;
constexpr float BackAtRest = 0.15f;
/** Ends step: travel from rest (raw units, a full stick is about 1) that counts as reaching an end; Enter accepts less. */
constexpr float EndTravel = 0.7f;
constexpr float EndTravelMin = 0.25f;
/** Throttle step: how far from the top it must come down to count as the bottom. */
constexpr float ThrottleTravel = 1.0f;

#if PLATFORM_WINDOWS
/** The name the radio gives itself over USB ("Radiomaster Boxer Joystick"), as Windows keeps it; else its USB id. */
FString ProductName(uint32 Vendor, uint32 Product)
{
	const FString Key = FString::Printf(TEXT("System\\CurrentControlSet\\Control\\MediaProperties\\PrivateProperties\\Joystick\\OEM\\VID_%04X&PID_%04X"), Vendor, Product);
	FString Name;
	if (!FWindowsPlatformMisc::QueryRegKey(HKEY_CURRENT_USER, *Key, TEXT("OEMName"), Name) || Name.IsEmpty())
		FWindowsPlatformMisc::QueryRegKey(HKEY_LOCAL_MACHINE, *Key, TEXT("OEMName"), Name);
	Name.TrimStartAndEndInline();
	Name.RemoveFromEnd(TEXT(" Joystick"));
	return Name.IsEmpty() ? FString::Printf(TEXT("USB radio %04X:%04X"), Vendor, Product) : Name;
}
#endif
} // namespace

// ---------------------------------------------------------------- reading

void FFpvRadio::Find()
{
	Device = -1;
#if PLATFORM_WINDOWS
	bool bAnyJoystick = false;
	GConfig->GetBool(TEXT("FpvRadio"), TEXT("AnyJoystick"), bAnyJoystick, GGameIni);
	const UINT Count = FMath::Min<UINT>(joyGetNumDevs(), 16);
	for (UINT Id = 0; Id < Count; Id++)
	{
		JOYINFOEX Info = {};
		Info.dwSize = sizeof(Info);
		Info.dwFlags = JOY_RETURNALL;
		if (joyGetPosEx(Id, &Info) != JOYERR_NOERROR) continue;
		JOYCAPSW Caps = {};
		if (joyGetDevCapsW(Id, &Caps, sizeof(Caps)) != JOYERR_NOERROR) continue;
		if (Caps.wNumAxes < 4 || (!bAnyJoystick && !IsRadioVendor(Caps.wMid))) continue;

		Device = int32(Id);
		Vendor = Caps.wMid;
		Product = Caps.wPid;
		const uint32 R[NumChannels][2] = {
			{ Caps.wXmin, Caps.wXmax }, { Caps.wYmin, Caps.wYmax }, { Caps.wZmin, Caps.wZmax },
			{ Caps.wRmin, Caps.wRmax }, { Caps.wUmin, Caps.wUmax }, { Caps.wVmin, Caps.wVmax },
		};
		FMemory::Memcpy(Range, R, sizeof(Range));
		DeviceName = ProductName(Vendor, Product);
		bFirstRead = true;
		bJustFound = true;
		SinceFound = 0;
		Load();
		UE_LOG(LogFpv, Display, TEXT("Radio found: %s, joystick %u, %u axes, %s. Roll CH%d, pitch CH%d, throttle CH%d, yaw CH%d, arm %s"),
			*DeviceName, Id, Caps.wNumAxes, bCalibrated ? TEXT("calibrated") : TEXT("not calibrated yet"),
			Roll_.Ch + 1, Pitch_.Ch + 1, Throttle_.Ch + 1, Yaw_.Ch + 1,
			ArmCh >= 0 ? *FString::Printf(TEXT("CH%d"), ArmCh + 1) : TEXT("Enter key"));
		return;
	}
#endif
}

bool FFpvRadio::Poll(float Dt)
{
	Motion = 0;
	bJustFound = false;
#if PLATFORM_WINDOWS
	if (Device < 0)
	{
		SinceSearch += Dt;
		if (SinceSearch < 2) return false;
		SinceSearch = 0;
		Find();
		if (Device < 0) return false;
	}
	JOYINFOEX Info = {};
	Info.dwSize = sizeof(Info);
	Info.dwFlags = JOY_RETURNALL;
	if (joyGetPosEx(UINT(Device), &Info) != JOYERR_NOERROR)
	{
		UE_LOG(LogFpv, Display, TEXT("Radio unplugged"));
		Device = -1;
		CancelSetup();
		return false;
	}
	const DWORD Value[NumChannels] = { Info.dwXpos, Info.dwYpos, Info.dwZpos, Info.dwRpos, Info.dwUpos, Info.dwVpos };
	float FrameMotion = 0;
	for (int32 i = 0; i < NumChannels; i++)
	{
		const double Lo = Range[i][0];
		const double Hi = Range[i][1] > Range[i][0] ? Range[i][1] : 65535.0;
		const float V = float(FMath::Clamp((double(Value[i]) - Lo) / (Hi - Lo) * 2 - 1, -1.0, 1.0));
		if (!bFirstRead)
		{
			const float D = FMath::Abs(V - Raw[i]);
			FrameMotion = FMath::Max(FrameMotion, D);
			if (i == Roll_.Ch || i == Pitch_.Ch || i == Throttle_.Ch || i == Yaw_.Ch) Motion = FMath::Max(Motion, D);
		}
		Raw[i] = V;
	}
	bFirstRead = false;
	SinceFound += Dt;
	if (IsInSetup()) UpdateSetup(Dt, FrameMotion);
	return true;
#else
	return false;
#endif
}

double FFpvRadio::Centred(const FAxis& A) const
{
	if (A.Ch < 0) return 0;
	const float V = Raw[A.Ch];
	const float Span = V >= A.Centre ? A.Max - A.Centre : A.Centre - A.Min;
	const double Out = Span > 0.01f ? FMath::Clamp((V - A.Centre) / Span, -1.f, 1.f) : 0.0;
	return A.bInvert ? -Out : Out;
}

double FFpvRadio::Throttle() const
{
	const FAxis& A = Throttle_;
	if (A.Ch < 0) return 0;
	const float Span = A.Max - A.Min;
	const double T = Span > 0.01f ? FMath::Clamp((Raw[A.Ch] - A.Min) / Span, 0.f, 1.f) : 0.0;
	return A.bInvert ? 1 - T : T;
}

bool FFpvRadio::ArmSwitch() const
{
	if (ArmCh < 0) return false;
	return bArmHigh ? Raw[ArmCh] > ArmMid : Raw[ArmCh] < ArmMid;
}

// ---------------------------------------------------------------- saved calibration

FString FFpvRadio::SectionName() const
{
	return FString::Printf(TEXT("FpvRadio.%04X.%04X"), Vendor, Product);
}

void FFpvRadio::Load()
{
	// until calibrated: the usual EdgeTX order, AETR, arm on CH5 high
	Roll_ = FAxis{ 0 };
	Pitch_ = FAxis{ 1 };
	Throttle_ = FAxis{ 2 };
	Yaw_ = FAxis{ 3 };
	ArmCh = 4;
	ArmMid = 0;
	bArmHigh = true;
	bCalibrated = false;

	const FString S = SectionName();
	bool bSaved = false;
	if (!GConfig->GetBool(*S, TEXT("Calibrated"), bSaved, GGameIni) || !bSaved) return;
	auto Axis = [&S](const TCHAR* Name, FAxis& A) {
		int32 Ch = A.Ch + 1;
		GConfig->GetInt(*S, *FString::Printf(TEXT("%sChannel"), Name), Ch, GGameIni);
		A.Ch = (Ch >= 1 && Ch <= NumChannels) ? Ch - 1 : -1;
		GConfig->GetBool(*S, *FString::Printf(TEXT("%sInvert"), Name), A.bInvert, GGameIni);
		GConfig->GetFloat(*S, *FString::Printf(TEXT("%sMin"), Name), A.Min, GGameIni);
		GConfig->GetFloat(*S, *FString::Printf(TEXT("%sCentre"), Name), A.Centre, GGameIni);
		GConfig->GetFloat(*S, *FString::Printf(TEXT("%sMax"), Name), A.Max, GGameIni);
	};
	Axis(TEXT("Roll"), Roll_);
	Axis(TEXT("Pitch"), Pitch_);
	Axis(TEXT("Throttle"), Throttle_);
	Axis(TEXT("Yaw"), Yaw_);
	int32 Arm = 0;
	GConfig->GetInt(*S, TEXT("ArmChannel"), Arm, GGameIni);
	ArmCh = (Arm >= 1 && Arm <= NumChannels) ? Arm - 1 : -1;
	GConfig->GetFloat(*S, TEXT("ArmMid"), ArmMid, GGameIni);
	GConfig->GetBool(*S, TEXT("ArmHigh"), bArmHigh, GGameIni);
	bCalibrated = true;
}

void FFpvRadio::Save()
{
	const FString S = SectionName();
	auto Axis = [&S](const TCHAR* Name, const FAxis& A) {
		GConfig->SetInt(*S, *FString::Printf(TEXT("%sChannel"), Name), A.Ch + 1, GGameIni);
		GConfig->SetBool(*S, *FString::Printf(TEXT("%sInvert"), Name), A.bInvert, GGameIni);
		GConfig->SetFloat(*S, *FString::Printf(TEXT("%sMin"), Name), A.Min, GGameIni);
		GConfig->SetFloat(*S, *FString::Printf(TEXT("%sCentre"), Name), A.Centre, GGameIni);
		GConfig->SetFloat(*S, *FString::Printf(TEXT("%sMax"), Name), A.Max, GGameIni);
	};
	GConfig->SetBool(*S, TEXT("Calibrated"), true, GGameIni);
	Axis(TEXT("Roll"), Roll_);
	Axis(TEXT("Pitch"), Pitch_);
	Axis(TEXT("Throttle"), Throttle_);
	Axis(TEXT("Yaw"), Yaw_);
	GConfig->SetInt(*S, TEXT("ArmChannel"), ArmCh + 1, GGameIni);
	GConfig->SetFloat(*S, TEXT("ArmMid"), ArmMid, GGameIni);
	GConfig->SetBool(*S, TEXT("ArmHigh"), bArmHigh, GGameIni);
	GConfig->Flush(false, GGameIni);
	UE_LOG(LogFpv, Display, TEXT("Radio calibrated and saved (%s): roll CH%d%s, pitch CH%d%s, throttle CH%d%s, yaw CH%d%s, arm %s"),
		*S, Roll_.Ch + 1, Roll_.bInvert ? TEXT(" reversed") : TEXT(""), Pitch_.Ch + 1, Pitch_.bInvert ? TEXT(" reversed") : TEXT(""),
		Throttle_.Ch + 1, Throttle_.bInvert ? TEXT(" reversed") : TEXT(""), Yaw_.Ch + 1, Yaw_.bInvert ? TEXT(" reversed") : TEXT(""),
		ArmCh >= 0 ? *FString::Printf(TEXT("CH%d"), ArmCh + 1) : TEXT("Enter key"));
}

// ---------------------------------------------------------------- the radio setup

void FFpvRadio::StartSetup()
{
	if (!IsConnected()) return;
	Step = EFpvRadioStep::Rest;
	Progress = 0;
	Timer = 0;
	bWaitRelease = false;
	Candidate = -1;
	NewRoll = NewPitch = NewThrottle = NewYaw = FAxis{ -1 };
	NewArmCh = -1;
}

void FFpvRadio::CancelSetup()
{
	Step = EFpvRadioStep::Off;
}

void FFpvRadio::SkipStep()
{
	if (Step == EFpvRadioStep::Arm && !bWaitRelease)
	{
		NewArmCh = -1;
		Step = EFpvRadioStep::Ends;
		Timer = 0;
		Progress = 0;
	}
	// a radio whose end points are turned down never reaches the usual travel: take what it has
	else if (Step == EFpvRadioStep::Ends && EndsCovered(EndTravelMin) > 0.999f)
		Finish();
}

float FFpvRadio::EndsCovered(float Travel) const
{
	const FAxis* Sticks[] = { &NewRoll, &NewPitch, &NewYaw, &NewThrottle };
	float Covered = 0;
	for (const FAxis* A : Sticks)
	{
		const int32 C = A->Ch;
		if (A == &NewThrottle)
			Covered += FMath::Min(1.f, (SeenMax[C] - SeenMin[C]) / (2 * Travel));
		else
			Covered += (FMath::Min(1.f, (SeenMax[C] - Rest[C]) / Travel) + FMath::Min(1.f, (Rest[C] - SeenMin[C]) / Travel)) / 2;
	}
	return Covered / 4;
}

void FFpvRadio::Finish()
{
	for (FAxis* A : { &NewRoll, &NewPitch, &NewYaw, &NewThrottle })
	{
		A->Min = SeenMin[A->Ch];
		A->Max = SeenMax[A->Ch];
		A->Centre = Rest[A->Ch];
	}
	Roll_ = NewRoll;
	Pitch_ = NewPitch;
	Yaw_ = NewYaw;
	Throttle_ = NewThrottle;
	ArmCh = NewArmCh;
	ArmMid = NewArmMid;
	bArmHigh = bNewArmHigh;
	bCalibrated = true;
	Save();
	Step = EFpvRadioStep::Done;
	Timer = 0;
	Progress = 1;
}

FString FFpvRadio::ChannelRole(int32 i) const
{
	const bool bSetup = IsInSetup() && Step != EFpvRadioStep::Done;
	const FAxis& R = bSetup ? NewRoll : Roll_;
	const FAxis& P = bSetup ? NewPitch : Pitch_;
	const FAxis& T = bSetup ? NewThrottle : Throttle_;
	const FAxis& Y = bSetup ? NewYaw : Yaw_;
	const int32 A = bSetup ? NewArmCh : ArmCh;
	if (i == R.Ch) return TEXT("Roll");
	if (i == P.Ch) return TEXT("Pitch");
	if (i == T.Ch) return TEXT("Throttle");
	if (i == Y.Ch) return TEXT("Yaw");
	if (i == A) return TEXT("Arm");
	return FString();
}

int32 FFpvRadio::Furthest(float& Dist, float& Sign) const
{
	int32 Best = -1;
	Dist = 0;
	Sign = 1;
	for (int32 i = 0; i < NumChannels; i++)
	{
		if (i == NewRoll.Ch || i == NewPitch.Ch || i == NewThrottle.Ch || i == NewYaw.Ch || i == NewArmCh) continue;
		// sticks are on the first four channels of nearly every radio, but any channel may be one
		const float D = Raw[i] - Rest[i];
		if (FMath::Abs(D) > Dist)
		{
			Best = i;
			Dist = FMath::Abs(D);
			Sign = D >= 0 ? 1.f : -1.f;
		}
	}
	return Best;
}

bool FFpvRadio::AllAtRest(float Tol) const
{
	for (int32 i = 0; i < NumChannels; i++)
		if (FMath::Abs(Raw[i] - Rest[i]) > Tol) return false;
	return true;
}

void FFpvRadio::UpdateSetup(float Dt, float FrameMotion)
{
	// every end a stick reaches counts, from the first step on
	if (Step > EFpvRadioStep::Rest)
		for (int32 i = 0; i < NumChannels; i++)
		{
			SeenMin[i] = FMath::Min(SeenMin[i], Raw[i]);
			SeenMax[i] = FMath::Max(SeenMax[i], Raw[i]);
		}

	switch (Step)
	{
	case EFpvRadioStep::Rest:
		// hands off: everything must sit still for a moment (not counting a just-found radio's first reads)
		Timer = FrameMotion < 0.01f && SinceFound > 0.5f ? Timer + Dt : 0;
		Progress = FMath::Min(1.f, Timer / RestTime);
		if (Timer >= RestTime)
		{
			for (int32 i = 0; i < NumChannels; i++) Rest[i] = SeenMin[i] = SeenMax[i] = Raw[i];
			UE_LOG(LogFpv, Display, TEXT("Radio setup: at rest %.2f %.2f %.2f %.2f %.2f %.2f"), Rest[0], Rest[1], Rest[2], Rest[3], Rest[4], Rest[5]);
			Step = EFpvRadioStep::Throttle;
			Timer = 0;
			Candidate = -1;
		}
		break;

	case EFpvRadioStep::Throttle:
	case EFpvRadioStep::Yaw:
	case EFpvRadioStep::Pitch:
	case EFpvRadioStep::Roll:
	case EFpvRadioStep::Arm:
	{
		const bool bArmStep = Step == EFpvRadioStep::Arm;
		if (bWaitRelease && Step == EFpvRadioStep::Throttle)
		{
			// the throttle has no spring, so where it sat at rest says nothing: after the top, the bottom
			// is wherever it is brought all the way down to, and that sets its direction
			const int32 C = NewThrottle.Ch;
			bool bOthersAtRest = true;
			for (int32 i = 0; i < NumChannels; i++)
				if (i != C && FMath::Abs(Raw[i] - Rest[i]) > BackAtRest) bOthersAtRest = false;
			const float Travel = FMath::Abs(Raw[C] - ThrottleTop);
			Timer = Travel > ThrottleTravel && bOthersAtRest && FrameMotion < 0.01f ? Timer + Dt : 0;
			Progress = 0.8f * FMath::Min(1.f, Travel / ThrottleTravel) + 0.2f * FMath::Min(1.f, Timer / 0.4f);
			if (Timer >= 0.4f)
			{
				NewThrottle.bInvert = Raw[C] > ThrottleTop;
				Rest[C] = Raw[C];
				UE_LOG(LogFpv, Display, TEXT("Radio setup: throttle CH%d, top %.2f, bottom %.2f%s"), C + 1, ThrottleTop, Raw[C], NewThrottle.bInvert ? TEXT(", reversed") : TEXT(""));
				Step = EFpvRadioStep::Yaw;
				bWaitRelease = false;
				Timer = 0;
				Progress = 0;
				Candidate = -1;
			}
			break;
		}
		if (bWaitRelease)
		{
			// back to rest before the next step, so one stick is never taken for two
			Progress = 1;
			Timer = AllAtRest(BackAtRest) ? Timer + Dt : 0;
			if (Timer >= 0.3f)
			{
				Step = EFpvRadioStep(uint8(Step) + 1);
				bWaitRelease = false;
				Timer = 0;
				Progress = 0;
				Candidate = -1;
			}
			break;
		}
		float Dist = 0, Sign = 1;
		const int32 C = Furthest(Dist, Sign);
		if (C >= 0 && Dist > (bArmStep ? SwitchMoved : StickMoved))
		{
			Timer = C == Candidate ? Timer + Dt : 0;
			Candidate = C;
		}
		else
		{
			Timer = 0;
			Candidate = -1;
		}
		Progress = FMath::Min(1.f, Timer / HoldTime);
		if (Timer < HoldTime) break;

		if (bArmStep)
		{
			NewArmCh = C;
			NewArmMid = (Rest[C] + Raw[C]) / 2;
			bNewArmHigh = Raw[C] > Rest[C];
			UE_LOG(LogFpv, Display, TEXT("Radio setup: arm switch CH%d, armed %s"), C + 1, bNewArmHigh ? TEXT("high") : TEXT("low"));
		}
		else if (Step == EFpvRadioStep::Throttle)
		{
			NewThrottle.Ch = C;
			ThrottleTop = Raw[C];
		}
		else
		{
			// yaw right, pitch forward and roll right are all positive
			FAxis& A = Step == EFpvRadioStep::Yaw ? NewYaw : Step == EFpvRadioStep::Pitch ? NewPitch : NewRoll;
			A.Ch = C;
			A.bInvert = Sign < 0;
			UE_LOG(LogFpv, Display, TEXT("Radio setup: %s CH%d%s"), Step == EFpvRadioStep::Yaw ? TEXT("yaw") : Step == EFpvRadioStep::Pitch ? TEXT("pitch") : TEXT("roll"), C + 1, A.bInvert ? TEXT(", reversed") : TEXT(""));
		}
		bWaitRelease = true;
		Timer = 0;
		break;
	}

	case EFpvRadioStep::Ends:
	{
		const float Covered = EndsCovered(EndTravel);
		Timer = Covered > 0.999f && AllAtRest(BackAtRest) ? Timer + Dt : 0;
		Progress = 0.9f * Covered + 0.1f * FMath::Min(1.f, Timer / 0.5f);
		if (Timer >= 0.5f) Finish();
		break;
	}

	case EFpvRadioStep::Done:
		Timer += Dt;
		if (Timer > 2.5f) Step = EFpvRadioStep::Off;
		break;

	default:
		break;
	}
}

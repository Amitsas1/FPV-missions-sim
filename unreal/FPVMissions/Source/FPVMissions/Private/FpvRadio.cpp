#include "FpvRadio.h"

#include "FPVMissions.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformProcess.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#include "Windows/AllowWindowsPlatformTypes.h"
THIRD_PARTY_INCLUDES_START
#ifndef DIRECTINPUT_VERSION
#define DIRECTINPUT_VERSION 0x0800
#endif
#include <dinput.h>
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
/** A game controller DirectInput lists. */
struct FFoundPad
{
	GUID Instance;
	uint32 Vendor = 0, Product = 0;
	FString Name;
};

BOOL CALLBACK OnPad(LPCDIDEVICEINSTANCEW Inst, LPVOID Ctx)
{
	FFoundPad Pad;
	Pad.Instance = Inst->guidInstance;
	// DirectInput's product GUID holds the USB ids: vendor in the low word, product in the high one
	Pad.Vendor = LOWORD(Inst->guidProduct.Data1);
	Pad.Product = HIWORD(Inst->guidProduct.Data1);
	Pad.Name = Inst->tszProductName;
	Pad.Name.TrimStartAndEndInline();
	Pad.Name.RemoveFromEnd(TEXT(" Joystick"));
	if (Pad.Name.IsEmpty()) Pad.Name = FString::Printf(TEXT("USB radio %04X:%04X"), Pad.Vendor, Pad.Product);
	static_cast<TArray<FFoundPad>*>(Ctx)->Add(Pad);
	return DIENUM_CONTINUE;
}
#endif
} // namespace

// ---------------------------------------------------------------- reading

FString FFpvRadio::ChannelLabel(int32 i)
{
	return i < NumAxes ? FString::Printf(TEXT("CH%d"), i + 1) : FString::Printf(TEXT("Button %d"), i - NumAxes + 1);
}

FFpvRadio::~FFpvRadio()
{
	Release();
#if PLATFORM_WINDOWS
	if (DirectInput) static_cast<IDirectInput8W*>(DirectInput)->Release();
	DirectInput = nullptr;
#endif
}

void FFpvRadio::Release()
{
#if PLATFORM_WINDOWS
	if (IDirectInputDevice8W* Dev = static_cast<IDirectInputDevice8W*>(Pad))
	{
		Dev->Unacquire();
		Dev->Release();
	}
#endif
	Pad = nullptr;
	Device = -1;
}

void FFpvRadio::Find()
{
	Release();
#if PLATFORM_WINDOWS
	if (!DirectInput)
	{
		IDirectInput8W* DI = nullptr;
		const HRESULT Hr = DirectInput8Create(GetModuleHandleW(nullptr), DIRECTINPUT_VERSION, IID_IDirectInput8W, reinterpret_cast<void**>(&DI), nullptr);
		if (FAILED(Hr) || !DI)
		{
			UE_LOG(LogFpv, Warning, TEXT("DirectInput is not available (0x%08X): no RC radio"), uint32(Hr));
			return;
		}
		DirectInput = DI;
	}
	IDirectInput8W* DI = static_cast<IDirectInput8W*>(DirectInput);
	bool bAnyJoystick = false;
	GConfig->GetBool(TEXT("FpvRadio"), TEXT("AnyJoystick"), bAnyJoystick, GGameIni);
	TArray<FFoundPad> Pads;
	DI->EnumDevices(DI8DEVCLASS_GAMECTRL, OnPad, &Pads, DIEDFL_ATTACHEDONLY);
	for (int32 Index = 0; Index < Pads.Num(); Index++)
	{
		const FFoundPad& Found = Pads[Index];
		if (!bAnyJoystick && !IsRadioVendor(Found.Vendor)) continue;
		IDirectInputDevice8W* Dev = nullptr;
		if (FAILED(DI->CreateDevice(Found.Instance, &Dev, nullptr)) || !Dev) continue;
		DIDEVCAPS Caps = {};
		Caps.dwSize = sizeof(Caps);
		if (FAILED(Dev->SetDataFormat(&c_dfDIJoystick2)) || FAILED(Dev->GetCapabilities(&Caps)) || Caps.dwAxes < 4)
		{
			Dev->Release();
			continue;
		}
		// every axis reads -1000..1000, with no dead zone (the game keeps its own)
		DIPROPRANGE R = {};
		R.diph.dwSize = sizeof(R);
		R.diph.dwHeaderSize = sizeof(DIPROPHEADER);
		R.diph.dwHow = DIPH_DEVICE;
		R.lMin = -1000;
		R.lMax = 1000;
		Dev->SetProperty(DIPROP_RANGE, &R.diph);
		DIPROPDWORD Dz = {};
		Dz.diph.dwSize = sizeof(Dz);
		Dz.diph.dwHeaderSize = sizeof(DIPROPHEADER);
		Dz.diph.dwHow = DIPH_DEVICE;
		Dz.dwData = 0;
		Dev->SetProperty(DIPROP_DEADZONE, &Dz.diph);
		const HRESULT Acq = Dev->Acquire();

		Pad = Dev;
		Device = Index;
		Buttons = FMath::Min<int32>(int32(Caps.dwButtons), NumButtons);
		Vendor = Found.Vendor;
		Product = Found.Product;
		DeviceName = Found.Name;
		bFirstRead = true;
		bJustFound = true;
		SinceFound = 0;
		Load();
		UE_LOG(LogFpv, Display, TEXT("Radio found: %s (%04X:%04X), %u axes, %u buttons%s, %s. Roll %s, pitch %s, throttle %s, yaw %s, arm %s"),
			*DeviceName, Vendor, Product, Caps.dwAxes, Caps.dwButtons, FAILED(Acq) ? *FString::Printf(TEXT(" (acquire 0x%08X)"), uint32(Acq)) : TEXT(""),
			bCalibrated ? TEXT("calibrated") : TEXT("not calibrated yet"),
			*ChannelLabel(Roll_.Ch), *ChannelLabel(Pitch_.Ch), *ChannelLabel(Throttle_.Ch), *ChannelLabel(Yaw_.Ch),
			ArmCh >= 0 ? *ChannelLabel(ArmCh) : TEXT("Enter key"));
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
	IDirectInputDevice8W* Dev = static_cast<IDirectInputDevice8W*>(Pad);
	DIJOYSTATE2 State = {};
	HRESULT Hr = Dev->Poll();
	if (FAILED(Hr))
	{
		Dev->Acquire();
		Dev->Poll();
	}
	Hr = Dev->GetDeviceState(sizeof(State), &State);
	if (Hr == DIERR_INPUTLOST || Hr == DIERR_NOTACQUIRED)
	{
		Dev->Acquire();
		Hr = Dev->GetDeviceState(sizeof(State), &State);
	}
	if (FAILED(Hr))
	{
		UE_LOG(LogFpv, Display, TEXT("Radio unplugged (0x%08X)"), uint32(Hr));
		Release();
		CancelSetup();
		return false;
	}
	// CH1..CH8 in the order EdgeTX sends them: X, Y, Z, X rotation, Y rotation, Z rotation, two sliders
	const LONG Axis[NumAxes] = { State.lX, State.lY, State.lZ, State.lRx, State.lRy, State.lRz, State.rglSlider[0], State.rglSlider[1] };
	float FrameMotion = 0;
	for (int32 i = 0; i < NumChannels; i++)
	{
		const float V = i < NumAxes ? FMath::Clamp(float(Axis[i]) / 1000.f, -1.f, 1.f)
			: (i - NumAxes < Buttons && (State.rgbButtons[i - NumAxes] & 0x80)) ? 1.f : -1.f;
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
	// DirectInput numbers the channels its own way (all 8 axes, then buttons): setups from the older winmm reading do not carry over
	return FString::Printf(TEXT("FpvRadioDI.%04X.%04X"), Vendor, Product);
}

namespace
{
/** The calibrations, one section per radio, in a file of their own: Game.ini is shared with the editor,
 *  which writes it back over on its way out and can drop what the game saved there. */
FString CalibrationFile()
{
	return FPaths::Combine(FPlatformProcess::UserSettingsDir(), TEXT("FPVMissions"), TEXT("Radio.ini"));
}

/** The file as sections of key=value lines, in order. */
using FRadioFile = TArray<TPair<FString, TArray<TPair<FString, FString>>>>;

FRadioFile ReadRadioFile()
{
	FRadioFile Out;
	TArray<FString> Lines;
	FFileHelper::LoadFileToStringArray(Lines, *CalibrationFile());
	for (FString Line : Lines)
	{
		Line.TrimStartAndEndInline();
		if (Line.IsEmpty() || Line.StartsWith(TEXT(";"))) continue;
		if (Line.StartsWith(TEXT("[")) && Line.EndsWith(TEXT("]")))
		{
			Out.Emplace(Line.Mid(1, Line.Len() - 2), TArray<TPair<FString, FString>>());
			continue;
		}
		FString Key, Value;
		if (!Out.IsEmpty() && Line.Split(TEXT("="), &Key, &Value)) Out.Last().Value.Emplace(Key.TrimEnd(), Value.TrimStart());
	}
	return Out;
}

bool WriteRadioFile(const FRadioFile& File)
{
	FString Text = TEXT("; FPV Missions: RC radio calibrations, one section per radio (USB vendor and product id)\r\n");
	for (const auto& Section : File)
	{
		Text += FString::Printf(TEXT("\r\n[%s]\r\n"), *Section.Key);
		for (const auto& KV : Section.Value) Text += FString::Printf(TEXT("%s=%s\r\n"), *KV.Key, *KV.Value);
	}
	const FString Path = CalibrationFile();
	IFileManager::Get().MakeDirectory(*FPaths::GetPath(Path), true);
	return FFileHelper::SaveStringToFile(Text, *Path, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
}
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
	TMap<FString, FString> Values;
	for (const auto& Section : ReadRadioFile())
	{
		if (Section.Key == S) for (const auto& KV : Section.Value) Values.Add(KV.Key, KV.Value);
	}
	if (Values.IsEmpty())
	{
		// a calibration from before it had its own file, if Game.ini still has it
		TArray<FString> Lines;
		if (GConfig->GetSection(*S, Lines, GGameIni))
		{
			for (const FString& Line : Lines)
			{
				FString Key, Value;
				if (Line.Split(TEXT("="), &Key, &Value)) Values.Add(Key, Value);
			}
		}
	}
	auto Get = [&Values](const FString& Key) -> const FString* { return Values.Find(Key); };
	auto GetBool = [&Get](const FString& Key, bool& Out) { if (const FString* V = Get(Key)) Out = V->ToBool(); };
	auto GetInt = [&Get](const FString& Key, int32& Out) { if (const FString* V = Get(Key)) Out = FCString::Atoi(**V); };
	auto GetFloat = [&Get](const FString& Key, float& Out) { if (const FString* V = Get(Key)) Out = FCString::Atof(**V); };
	bool bSaved = false;
	GetBool(TEXT("Calibrated"), bSaved);
	if (!bSaved) return;
	auto Axis = [&](const TCHAR* Name, FAxis& A) {
		int32 Ch = A.Ch + 1;
		GetInt(FString::Printf(TEXT("%sChannel"), Name), Ch);
		A.Ch = (Ch >= 1 && Ch <= NumChannels) ? Ch - 1 : -1;
		GetBool(FString::Printf(TEXT("%sInvert"), Name), A.bInvert);
		GetFloat(FString::Printf(TEXT("%sMin"), Name), A.Min);
		GetFloat(FString::Printf(TEXT("%sCentre"), Name), A.Centre);
		GetFloat(FString::Printf(TEXT("%sMax"), Name), A.Max);
	};
	Axis(TEXT("Roll"), Roll_);
	Axis(TEXT("Pitch"), Pitch_);
	Axis(TEXT("Throttle"), Throttle_);
	Axis(TEXT("Yaw"), Yaw_);
	int32 Arm = 0;
	GetInt(TEXT("ArmChannel"), Arm);
	ArmCh = (Arm >= 1 && Arm <= NumChannels) ? Arm - 1 : -1;
	GetFloat(TEXT("ArmMid"), ArmMid);
	GetBool(TEXT("ArmHigh"), bArmHigh);
	bCalibrated = true;
}

void FFpvRadio::Save()
{
	const FString S = SectionName();
	TArray<TPair<FString, FString>> Values;
	auto Put = [&Values](const FString& Key, const FString& Value) { Values.Emplace(Key, Value); };
	auto Axis = [&Put](const TCHAR* Name, const FAxis& A) {
		Put(FString::Printf(TEXT("%sChannel"), Name), FString::FromInt(A.Ch + 1));
		Put(FString::Printf(TEXT("%sInvert"), Name), A.bInvert ? TEXT("True") : TEXT("False"));
		Put(FString::Printf(TEXT("%sMin"), Name), FString::SanitizeFloat(A.Min));
		Put(FString::Printf(TEXT("%sCentre"), Name), FString::SanitizeFloat(A.Centre));
		Put(FString::Printf(TEXT("%sMax"), Name), FString::SanitizeFloat(A.Max));
	};
	Put(TEXT("Name"), DeviceName);
	Put(TEXT("Calibrated"), TEXT("True"));
	Axis(TEXT("Roll"), Roll_);
	Axis(TEXT("Pitch"), Pitch_);
	Axis(TEXT("Throttle"), Throttle_);
	Axis(TEXT("Yaw"), Yaw_);
	Put(TEXT("ArmChannel"), FString::FromInt(ArmCh + 1));
	Put(TEXT("ArmMid"), FString::SanitizeFloat(ArmMid));
	Put(TEXT("ArmHigh"), bArmHigh ? TEXT("True") : TEXT("False"));

	FRadioFile File = ReadRadioFile();
	File.RemoveAll([&S](const auto& Section) { return Section.Key == S; });
	File.Emplace(S, MoveTemp(Values));
	const bool bWritten = WriteRadioFile(File);
	UE_LOG(LogFpv, Display, TEXT("Radio calibrated and %s %s (%s): roll %s%s, pitch %s%s, throttle %s%s, yaw %s%s, arm %s"),
		bWritten ? TEXT("saved to") : TEXT("COULD NOT BE SAVED to"), *CalibrationFile(),
		*S, *ChannelLabel(Roll_.Ch), Roll_.bInvert ? TEXT(" reversed") : TEXT(""), *ChannelLabel(Pitch_.Ch), Pitch_.bInvert ? TEXT(" reversed") : TEXT(""),
		*ChannelLabel(Throttle_.Ch), Throttle_.bInvert ? TEXT(" reversed") : TEXT(""), *ChannelLabel(Yaw_.Ch), Yaw_.bInvert ? TEXT(" reversed") : TEXT(""),
		ArmCh >= 0 ? *ChannelLabel(ArmCh) : TEXT("Enter key"));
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

int32 FFpvRadio::Furthest(float& Dist, float& Sign, bool bAxesOnly) const
{
	int32 Best = -1;
	Dist = 0;
	Sign = 1;
	for (int32 i = 0; i < (bAxesOnly ? NumAxes : NumAxes + Buttons); i++)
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
			UE_LOG(LogFpv, Display, TEXT("Radio setup: at rest %.2f %.2f %.2f %.2f %.2f %.2f %.2f %.2f"), Rest[0], Rest[1], Rest[2], Rest[3], Rest[4], Rest[5], Rest[6], Rest[7]);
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
		const int32 C = Furthest(Dist, Sign, !bArmStep);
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
			UE_LOG(LogFpv, Display, TEXT("Radio setup: arm switch %s, armed %s"), *ChannelLabel(C), bNewArmHigh ? TEXT("high") : TEXT("low"));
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

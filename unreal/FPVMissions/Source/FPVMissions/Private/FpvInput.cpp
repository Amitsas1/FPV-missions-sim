#include "FpvInput.h"

#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"

namespace
{
/** Move Value towards Target by at most Step (keys feel like a stick, not a switch). */
double Approach(double Value, double Target, double Step)
{
	if (Value < Target) return FMath::Min(Target, Value + Step);
	return FMath::Max(Target, Value - Step);
}

/** Small stick wobble around centre is ignored; the rest is rescaled to stay smooth. */
double ApplyDeadband(double V, double Db)
{
	const double A = FMath::Abs(V);
	if (A <= Db) return 0;
	return FMath::Sign(V) * (A - Db) / (1 - Db);
}
} // namespace

const FFpvSticks& FFpvInput::Update(APlayerController* PC, float Dt)
{
	if (bScripted) return Script;
	bool bKeysUsed = false;
	bool bPadUsed = false;
	bool bRadioUsed = false;
	if (PC)
	{
		UpdateRadio(PC, Dt, bRadioUsed);
		if (Radio.IsInSetup()) return Idle;
		UpdateKeyboard(PC, Dt, bKeysUsed);
		UpdateGamepad(PC, Dt, bPadUsed);
	}
	if (bRadioUsed) Source = EFpvInputSource::Radio;
	if (bPadUsed) Source = EFpvInputSource::Gamepad;
	if (bKeysUsed) Source = EFpvInputSource::Keyboard;
	if (Source == EFpvInputSource::Radio && !Radio.IsConnected()) Source = EFpvInputSource::Keyboard;
	switch (Source)
	{
	case EFpvInputSource::Gamepad: return Pad;
	case EFpvInputSource::Radio: return Rad;
	default: return Keys;
	}
}

void FFpvInput::UpdateKeyboard(APlayerController* PC, float Dt, bool& bUsed)
{
	auto Down = [PC](const FKey& K) { return PC->IsInputKeyDown(K) ? 1.0 : 0.0; };
	auto Pressed = [PC](const FKey& K) { return PC->WasInputKeyJustPressed(K); };
	const FKey Flying[] = { EKeys::W, EKeys::S, EKeys::A, EKeys::D, EKeys::Up, EKeys::Down, EKeys::Left, EKeys::Right, EKeys::Enter, EKeys::SpaceBar };
	// flying the radio, Enter and Space are its arm switch when it has none (and never take over from it)
	const bool bRadio = Source == EFpvInputSource::Radio;
	for (const FKey& K : Flying)
		if (PC->IsInputKeyDown(K) && !(bRadio && (K == EKeys::Enter || K == EKeys::SpaceBar))) bUsed = true;

	if (Pressed(EKeys::Enter) || Pressed(EKeys::SpaceBar))
	{
		if (bRadio) bRadioArmLatch = !bRadioArmLatch;
		else Keys.bArm = !Keys.bArm;
	}
	// R restarts from the start, as in other sims; Shift+R picks up from the crash spot
	if (Pressed(EKeys::R)) Actions.Add(PC->IsInputKeyDown(EKeys::LeftShift) || PC->IsInputKeyDown(EKeys::RightShift) ? EFpvAction::Continue : EFpvAction::Reset);
	if (Pressed(EKeys::M)) Actions.Add(EFpvAction::Mode);
	if (Pressed(EKeys::C)) Actions.Add(EFpvAction::Camera);
	if (Pressed(EKeys::H)) Actions.Add(EFpvAction::Help);

	fpv::Sticks& S = Keys.Sticks;
	S.throttle = FMath::Clamp(S.throttle + (Down(EKeys::W) - Down(EKeys::S)) * 0.4 * Dt, 0.0, 1.0);
	S.yaw = Approach(S.yaw, Down(EKeys::D) - Down(EKeys::A), Dt * 2.5);
	S.roll = Approach(S.roll, Down(EKeys::Right) - Down(EKeys::Left), Dt * 2.5);
	S.pitch = Approach(S.pitch, Down(EKeys::Up) - Down(EKeys::Down), Dt * 2.5);
}

void FFpvInput::UpdateGamepad(APlayerController* PC, float Dt, bool& bUsed)
{
	// Unreal's sticks are already up/right positive (the browser's y is flipped)
	const double Lx = ApplyDeadband(PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftX), Deadband);
	const double Ly = ApplyDeadband(PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftY), Deadband);
	const double Rx = ApplyDeadband(PC->GetInputAnalogKeyState(EKeys::Gamepad_RightX), Deadband);
	const double Ry = ApplyDeadband(PC->GetInputAnalogKeyState(EKeys::Gamepad_RightY), Deadband);
	const FKey Buttons[] = { EKeys::Gamepad_FaceButton_Bottom, EKeys::Gamepad_FaceButton_Right, EKeys::Gamepad_FaceButton_Left, EKeys::Gamepad_FaceButton_Top };
	for (const FKey& K : Buttons)
		if (PC->IsInputKeyDown(K)) bUsed = true;
	// a stick moved well away from where it rests (the throttle stick rests in the middle)
	if (FMath::Abs(Lx) > 0.3 || FMath::Abs(Ly) > 0.3 || FMath::Abs(Rx) > 0.3 || FMath::Abs(Ry) > 0.3) bUsed = true;

	if (PC->WasInputKeyJustPressed(EKeys::Gamepad_FaceButton_Bottom)) Pad.bArm = !Pad.bArm;
	// B: tap to continue from the crash spot, hold to go back to the start
	if (PC->IsInputKeyDown(EKeys::Gamepad_FaceButton_Right))
	{
		BHeld += Dt;
		if (!bBFired && BHeld >= HoldForStart)
		{
			bBFired = true;
			Actions.Add(EFpvAction::Reset);
		}
	}
	else
	{
		if (BHeld > 0 && !bBFired) Actions.Add(EFpvAction::Continue);
		BHeld = 0;
		bBFired = false;
	}
	if (PC->WasInputKeyJustPressed(EKeys::Gamepad_FaceButton_Left)) Actions.Add(EFpvAction::Mode);
	if (PC->WasInputKeyJustPressed(EKeys::Gamepad_FaceButton_Top)) Actions.Add(EFpvAction::Camera);

	// Mode 2: left = throttle + yaw, right = pitch + roll. Mode 1: left = pitch + yaw, right = throttle + roll
	const double Thr = StickMode == 2 ? Ly : Ry;
	fpv::Sticks& S = Pad.Sticks;
	S.yaw = Lx;
	S.roll = Rx;
	S.pitch = StickMode == 2 ? Ry : Ly;
	if (bThrottleIsStick)
		S.throttle = (Thr + 1) / 2;
	else
		S.throttle = FMath::Clamp(S.throttle + Thr * 0.6 * Dt, 0.0, 1.0);
}

void FFpvInput::UpdateRadio(APlayerController* PC, float Dt, bool& bUsed)
{
	const bool bRead = Radio.Poll(Dt);
	// a radio that has never been set up opens the setup as soon as it is plugged in
	if (Radio.JustFound() && !Radio.IsCalibrated()) Radio.StartSetup();
	if (PC->WasInputKeyJustPressed(EKeys::K))
	{
		if (Radio.IsInSetup()) Radio.CancelSetup();
		else Radio.StartSetup();
	}
	if (Radio.IsInSetup())
	{
		if (PC->WasInputKeyJustPressed(EKeys::Enter) || PC->WasInputKeyJustPressed(EKeys::SpaceBar)) Radio.SkipStep();
		if (PC->WasInputKeyJustPressed(EKeys::BackSpace)) Radio.CancelSetup();
		// R starts the setup over, as in other sims
		if (PC->WasInputKeyJustPressed(EKeys::R)) Radio.StartSetup();
		// leaving the setup never arms by surprise: the drone's own checks want the switch off first
		Source = EFpvInputSource::Radio;
		bRadioArmLatch = false;
		return;
	}
	if (!bRead) return;
	if (Radio.StickMotion() > 0.02f) bUsed = true;
	fpv::Sticks& S = Rad.Sticks;
	S.throttle = Radio.Throttle();
	S.roll = Radio.Roll();
	S.pitch = Radio.Pitch();
	S.yaw = Radio.Yaw();
	Rad.bArm = Radio.HasArmSwitch() ? Radio.ArmSwitch() : bRadioArmLatch;
}

TArray<EFpvAction> FFpvInput::TakeActions()
{
	TArray<EFpvAction> Out = MoveTemp(Actions);
	Actions.Reset();
	return Out;
}

void FFpvInput::ResetSticks()
{
	Keys.Sticks.throttle = 0;
	Keys.bArm = false;
	Pad.bArm = false;
	bRadioArmLatch = false;
	if (!bThrottleIsStick) Pad.Sticks.throttle = 0;
}

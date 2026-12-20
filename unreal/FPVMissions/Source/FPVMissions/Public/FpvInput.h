#pragma once

#include "CoreMinimal.h"
#include "Fpv/Controller.h"
#include "FpvRadio.h"

class APlayerController;

/** One-shot buttons pressed this frame (port of InputAction in src/input/types.ts). */
enum class EFpvAction : uint8
{
	Continue,
	Reset,
	Mode,
	Camera,
	Help,
};

enum class EFpvInputSource : uint8
{
	Keyboard,
	Gamepad,
	Radio,
};

/** Sticks plus the arm switch, as every device hands them to the game. */
struct FFpvSticks
{
	fpv::Sticks Sticks;
	bool bArm = false;
};

/**
 * Keyboard and gamepad flying, polled from the player controller each frame.
 * Ports src/input/keyboard.ts, standardMap.ts and the device switching of
 * inputManager.ts: whichever device was used last flies, and each keeps its
 * own arm switch (so changing device never arms by surprise).
 *
 *   W/S throttle (stays) · A/D yaw · arrows pitch/roll · Enter/Space arm
 *   R back to the start · Shift+R continue from the crash · M Acro/Angle · C camera · H help
 *   Gamepad (Mode 2): left stick throttle + yaw, right stick pitch + roll;
 *   A arm · B continue (hold: start) · X mode · Y camera
 *   RC radio over USB (FFpvRadio): its sticks, its arm switch (or Enter) · K radio setup
 */
class FFpvInput
{
public:
	/** Seconds to hold B to go back to the start. */
	static constexpr float HoldForStart = 0.8f;

	EFpvInputSource Source = EFpvInputSource::Keyboard;
	int32 StickMode = 2;
	/** Gamepad throttle: stick position (true), or push to change and let go to keep it (false). */
	bool bThrottleIsStick = true;
	float Deadband = 0.08f;

	/** Read the devices; returns the sticks of whichever device flies. */
	const FFpvSticks& Update(APlayerController* PC, float Dt);
	/** Buttons pressed since the last call. */
	TArray<EFpvAction> TakeActions();
	/** After a continue or reset: throttle down and arm switch off on every device. */
	void ResetSticks();
	/** The arm switch and throttle of the device in use (for the OSD hints). */
	bool IsGamepad() const { return Source == EFpvInputSource::Gamepad; }
	bool IsRadio() const { return Source == EFpvInputSource::Radio; }
	const FFpvRadio& GetRadio() const { return Radio; }

	/** Scripted sticks instead of the devices (the -FpvDemo flight). */
	bool bScripted = false;
	FFpvSticks Script;

private:
	void UpdateKeyboard(APlayerController* PC, float Dt, bool& bUsed);
	void UpdateGamepad(APlayerController* PC, float Dt, bool& bUsed);
	void UpdateRadio(APlayerController* PC, float Dt, bool& bUsed);

	FFpvSticks Keys;
	FFpvSticks Pad;
	FFpvSticks Rad;
	/** Nothing flies while the radio setup is open. */
	FFpvSticks Idle;
	FFpvRadio Radio;
	/** A radio with no arm switch arms with Enter. */
	bool bRadioArmLatch = false;
	TArray<EFpvAction> Actions;
	float BHeld = 0;
	bool bBFired = false;
};

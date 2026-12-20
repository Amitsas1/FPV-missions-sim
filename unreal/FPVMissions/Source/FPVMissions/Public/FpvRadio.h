#pragma once

#include "CoreMinimal.h"

/** The steps of the radio setup, in order. */
enum class EFpvRadioStep : uint8
{
	Off,
	Rest,     // let go of the sticks, throttle down, arm switch off
	Throttle, // throttle all the way up, then all the way down
	Yaw,      // yaw all the way right
	Pitch,    // pitch all the way forward
	Roll,     // roll all the way right
	Arm,      // flip the arm switch (Enter: no arm switch)
	Ends,     // circle both sticks to every corner, then let go
	Done,
};

/**
 * A real RC radio plugged in over USB (EdgeTX or OpenTX in "USB Joystick" mode: RadioMaster,
 * Jumper, FrSky, TBS, BetaFPV...). Windows sees it as a plain HID joystick, which Unreal's own
 * input does not read, so it is polled here through DirectInput, as other FPV sims do: all 8 of
 * its axes (CH1..CH8) and the switches EdgeTX sends as buttons (CH9 and up in its joystick setup).
 * (The older winmm joystick API showed only 6 axes and no buttons, so an arm switch on the
 * others went unseen.)
 *
 * Every radio orders and scales its channels its own way, so the player calibrates it once in
 * the radio setup (K): the game watches each stick being moved and learns which channel it is,
 * which way it goes, and where its centre and ends are; then the arm switch. The result is
 * saved per radio (USB id) on this PC in %LOCALAPPDATA%\FPVMissions\Radio.ini, section [FpvRadioDI.VVVV.PPPP].
 * Until then a radio flies on the usual EdgeTX order (AETR, arm on CH5).
 */
class FFpvRadio
{
public:
	/** Axes (CH1..CH8, the sticks and any switch on an axis), then buttons (switches), as one list of channels. */
	static constexpr int32 NumAxes = 8;
	static constexpr int32 NumButtons = 24;
	static constexpr int32 NumChannels = NumAxes + NumButtons;

	FFpvRadio() = default;
	~FFpvRadio();
	FFpvRadio(const FFpvRadio&) = delete;
	FFpvRadio& operator=(const FFpvRadio&) = delete;

	/** "CH5" for an axis, "Button 3" for a switch sent as a button. */
	static FString ChannelLabel(int32 i);

	/** Look for the radio (every 2 s while there is none), read it and run the setup. True when it was read. */
	bool Poll(float Dt);

	bool IsConnected() const { return Device >= 0; }
	const FString& Name() const { return DeviceName; }
	/** Whether this radio has a saved calibration. */
	bool IsCalibrated() const { return bCalibrated; }
	/** Set for one Poll when a radio has just been plugged in (or found at start). */
	bool JustFound() const { return bJustFound; }

	double Roll() const { return Centred(Roll_); }
	double Pitch() const { return Centred(Pitch_); }
	double Yaw() const { return Centred(Yaw_); }
	/** 0 (stick at the bottom) to 1. */
	double Throttle() const;
	bool HasArmSwitch() const { return ArmCh >= 0; }
	bool ArmSwitch() const;
	int32 ArmChannel() const { return ArmCh; }

	/** How far the sticks moved since the last read (to tell that the radio is being flown). */
	float StickMotion() const { return Motion; }

	// ---- the radio setup
	void StartSetup();
	void CancelSetup();
	/** Enter during the setup: no arm switch (arm with Enter instead), or end the ends step with the travel seen so far. */
	void SkipStep();
	bool IsInSetup() const { return Step != EFpvRadioStep::Off; }
	EFpvRadioStep SetupStep() const { return Step; }
	/** 0..1: how long the current position has been held (or how much of the ends step is done). */
	float StepProgress() const { return Progress; }
	/** The step is done and waits for the sticks (or switch) to go back to rest. */
	bool IsWaitingRelease() const { return bWaitRelease; }
	/** How many buttons the radio has (its switches; 0 when it sends every switch as an axis). */
	int32 ButtonCount() const { return Buttons; }
	/** Raw channels, -1..1 (a button: -1 off, 1 on), for the setup screen's bars. */
	float RawChannel(int32 i) const { return Raw[i]; }
	/** What a channel was found to be: "Roll", "Arm"... or empty. */
	FString ChannelRole(int32 i) const;

private:
	/** One stick: its channel, direction, and its ends and centre in raw units (-1..1). */
	struct FAxis
	{
		int32 Ch = -1;
		bool bInvert = false;
		float Min = -1, Centre = 0, Max = 1;
	};

	double Centred(const FAxis& A) const;
	void Find();
	void Load();
	void Save();
	FString SectionName() const;
	void UpdateSetup(float Dt, float FrameMotion);
	/** The channel (not yet taken) furthest from rest, and how far: sticks are only axes, the arm switch may be a button. */
	int32 Furthest(float& Dist, float& Sign, bool bAxesOnly) const;
	/** Let go of the DirectInput device. */
	void Release();
	bool AllAtRest(float Tol) const;
	/** Ends step: 0..1, how much of every stick's travel (each way, at least Travel from rest) has been seen. */
	float EndsCovered(float Travel) const;
	/** Keep what the setup learnt, and save it. */
	void Finish();

	int32 Device = -1;
	/** DirectInput's interface and the radio's device (IDirectInput8W, IDirectInputDevice8W), Windows only. */
	void* DirectInput = nullptr;
	void* Pad = nullptr;
	int32 Buttons = 0;
	uint32 Vendor = 0, Product = 0;
	FString DeviceName;
	float Raw[NumChannels] = {};
	float Motion = 0;
	float SinceSearch = 1000;
	bool bFirstRead = true;
	bool bJustFound = false;
	/** Seconds since the radio was found: its first reads may not be its sticks yet. */
	float SinceFound = 0;
	bool bCalibrated = false;

	FAxis Roll_{ 0 }, Pitch_{ 1 }, Throttle_{ 2 }, Yaw_{ 3 };
	int32 ArmCh = 4;
	float ArmMid = 0;
	bool bArmHigh = true;

	// setup state
	EFpvRadioStep Step = EFpvRadioStep::Off;
	float Progress = 0;
	float Timer = 0;
	bool bWaitRelease = false;
	int32 Candidate = -1;
	float Rest[NumChannels] = {};
	float SeenMin[NumChannels] = {};
	float SeenMax[NumChannels] = {};
	FAxis NewRoll, NewPitch, NewThrottle, NewYaw;
	int32 NewArmCh = -1;
	float NewArmMid = 0;
	/** Throttle step: where the throttle stick was held at the top. */
	float ThrottleTop = 0;
	bool bNewArmHigh = true;
};

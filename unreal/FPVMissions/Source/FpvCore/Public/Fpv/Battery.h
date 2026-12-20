#pragma once

#include "Fpv/FpvApi.h"

/**
 * A 6S LiPo flight pack as the flight controller's sensors see it: port of
 * src/game/battery.ts (see there for the model). Current follows motor
 * speed, voltage sags over the internal resistance plus a slow
 * polarisation, and the motors' thrust follows the voltage squared.
 */
namespace fpv
{
struct BatteryConfig
{
	double cells = 6;
	double capacity = 1300;
	double maxCurrent = 120;
	double currentExponent = 2.4;
	double spinUpCurrent = 0.5;
	double baseCurrent = 0.6;
	double resistance = 0.024;
	double slowResistance = 0.008;
	double slowTau = 1.5;
	double lowCell = 3.5;
	double criticalCell = 3.3;
	double fullPowerCell = 3.8;
	double cutoffCell = 2.8;
	double cutoffTime = 0.3;
};

enum class BatteryWarning
{
	Ok,
	Low,
	Critical
};

/** LiPo resting voltage per cell by charge left (0 empty … 1 full). */
FPVCORE_API double restingCellVoltage(double charge);

class FPVCORE_API Battery
{
public:
	explicit Battery(const BatteryConfig& inCfg = BatteryConfig());

	BatteryConfig cfg;
	/** Pack voltage under load, volts, as the flight controller's ADC reads it (filtered). */
	double voltage = 0;
	/** Pack voltage under load right now, volts: what the ESCs get (0 once dead). */
	double loadVoltage = 0;
	/** Current drawn, amps (smoothed like a real current sensor). */
	double current = 0;
	/** Charge used, mAh. */
	double used = 0;
	/** Seconds since plugged in, and seconds armed on it (the OSD's ON and FLY timers). */
	double onTime = 0;
	double flyTime = 0;
	/** Battery management: on, the pack runs down and warns; off, it never empties. */
	bool drain = true;
	/** Flat or collapsed: no more power until a fresh pack goes in. */
	bool dead = false;
	/** mAh actually taken out of the pack (stays 0 while drain is off). Public so tests can tire the pack. */
	double spent = 0;

	/** A fresh, fully charged pack. */
	void plugIn();
	double charge() const;
	double restingVoltage() const;
	double cellVoltage() const { return voltage / cfg.cells; }
	/** Share of the rated thrust the motors can make now (1 = full). */
	double powerScale() const;
	/** Amps the motors draw at these speeds (0..1), given last step's speeds. */
	double motorCurrent(const double motor[4], double dt);
	void step(double dt, const double motor[4], bool armed);
	/** As step(), for a model that knows the ESCs' current itself (amps drawn by the motors). */
	void stepAmps(double dt, double motorAmps, bool armed);
	BatteryWarning warning() const;

private:
	double resistanceScale() const;
	double slowSag = 0;
	double underCutoff = 0;
	double lastMotor[4] = { 0, 0, 0, 0 };
};
} // namespace fpv

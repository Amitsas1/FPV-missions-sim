#include "Fpv/Battery.h"

#include <algorithm>
#include <cmath>

namespace fpv
{
namespace
{
constexpr double Ocv[12][2] = {
	{ 0, 3.27 }, { 0.05, 3.5 }, { 0.1, 3.6 }, { 0.2, 3.7 }, { 0.3, 3.75 }, { 0.4, 3.79 },
	{ 0.5, 3.83 }, { 0.6, 3.87 }, { 0.7, 3.92 }, { 0.8, 3.98 }, { 0.9, 4.07 }, { 1, 4.2 },
};
}

double restingCellVoltage(double chargeLeft)
{
	const double c = std::min(1.0, std::max(0.0, chargeLeft));
	for (int i = 1; i < 12; i++)
	{
		if (c <= Ocv[i][0])
		{
			const double c0 = Ocv[i - 1][0], v0 = Ocv[i - 1][1];
			return v0 + ((c - c0) / (Ocv[i][0] - c0)) * (Ocv[i][1] - v0);
		}
	}
	return Ocv[11][1];
}

Battery::Battery(const BatteryConfig& inCfg) : cfg(inCfg) { plugIn(); }

void Battery::plugIn()
{
	used = 0;
	spent = 0;
	dead = false;
	underCutoff = 0;
	current = 0;
	slowSag = 0;
	onTime = 0;
	flyTime = 0;
	for (double& m : lastMotor) m = 0;
	voltage = restingVoltage();
	loadVoltage = voltage;
}

double Battery::charge() const { return std::max(0.0, 1 - spent / cfg.capacity); }

double Battery::restingVoltage() const { return restingCellVoltage(charge()) * cfg.cells; }

double Battery::powerScale() const
{
	if (!drain) return 1;
	if (dead) return 0;
	const double k = std::min(1.0, std::max(0.0, cellVoltage() / cfg.fullPowerCell));
	return k * k;
}

double Battery::resistanceScale() const
{
	const double e = 1 - charge();
	return 1 + 0.6 * e * e * e;
}

double Battery::motorCurrent(const double motor[4], double dt)
{
	double amps = 0;
	// a weaker pack spins the props slower for the same command, and draws less
	const double rpm = std::sqrt(powerScale());
	for (int i = 0; i < 4; i++)
	{
		const double m = std::max(0.0, motor[i]) * rpm;
		amps += (cfg.maxCurrent / 4) * std::pow(m, cfg.currentExponent);
		const double spinUp = (m - lastMotor[i]) / dt;
		if (spinUp > 0) amps += cfg.spinUpCurrent * spinUp * m;
		lastMotor[i] = m;
	}
	return amps;
}

void Battery::step(double dt, const double motor[4], bool armed)
{
	double motorAmps = 0;
	if (armed && !dead)
		motorAmps = motorCurrent(motor, dt);
	else
		for (double& m : lastMotor) m = 0;
	stepAmps(dt, motorAmps, armed);
}

void Battery::stepAmps(double dt, double motorAmps, bool armed)
{
	if (!armed || dead) motorAmps = 0;
	const double amps = cfg.baseCurrent + motorAmps;
	// the current sensor reading settles in ~30 ms
	current += (amps - current) * (1 - std::exp(-dt / 0.03));
	used += (amps * dt) / 3.6;
	if (drain) spent += (amps * dt) / 3.6;

	const double r = resistanceScale();
	// polarisation: settles towards I × R_slow, slowly
	slowSag += (amps * cfg.slowResistance * r - slowSag) * (1 - std::exp(-dt / cfg.slowTau));
	const double target = restingVoltage() - amps * cfg.resistance * r - slowSag;
	loadVoltage = dead ? 0 : std::max(0.0, target);
	// the ADC is filtered too
	voltage += (target - voltage) * (1 - std::exp(-dt / 0.05));

	onTime += dt;
	if (armed) flyTime += dt;

	if (drain && !dead)
	{
		underCutoff = cellVoltage() < cfg.cutoffCell ? underCutoff + dt : 0;
		if (spent >= cfg.capacity || underCutoff > cfg.cutoffTime) dead = true;
	}
}

BatteryWarning Battery::warning() const
{
	if (!drain) return BatteryWarning::Ok;
	if (dead) return BatteryWarning::Critical;
	const double v = cellVoltage();
	if (v < cfg.criticalCell) return BatteryWarning::Critical;
	if (v < cfg.lowCell) return BatteryWarning::Low;
	return BatteryWarning::Ok;
}
} // namespace fpv

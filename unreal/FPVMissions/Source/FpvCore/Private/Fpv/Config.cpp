#include "Fpv/Config.h"

namespace fpv
{
FlightProfile softRates()
{
	FlightProfile p;
	p.rates.roll = { 50, 300, 0.4 };
	p.rates.pitch = { 50, 300, 0.4 };
	p.rates.yaw = { 50, 180, 0.3 };
	p.angleMaxTilt = 30;
	p.angleMaxRate = 300;
	return p;
}

FlightProfile radioRates()
{
	FlightProfile p;
	p.rates.roll = { 70, 670, 0.54 };
	p.rates.pitch = { 70, 670, 0.54 };
	p.rates.yaw = { 70, 670, 0.54 };
	p.angleMaxTilt = 55;
	p.angleMaxRate = 450;
	return p;
}

FlightConfig defaultConfig()
{
	FlightConfig c;
	c.profile = radioRates();
	return c;
}
} // namespace fpv

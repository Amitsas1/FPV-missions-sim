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

FlightConfig realConfig()
{
	FlightConfig c;
	c.model = FlightModel::Real;
	c.profile = radioRates();
	QuadConfig& q = c.quad;
	// 6S 1300 mAh freestyle build: ~450 g dry + ~200 g pack
	q.mass = 0.65;
	// motors on a 225 mm diagonal (true X)
	q.armLength = 0.08;
	// four 33 g motors at the arms, the pack on top: pitch (x), yaw (y), roll (z)
	q.inertia = Vec3{ 0.0016, 0.0025, 0.0015 };
	q.radius = 0.11;
	return c;
}
} // namespace fpv

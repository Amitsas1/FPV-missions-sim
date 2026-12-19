#pragma once

#include <algorithm>

namespace fpv
{
/**
 * Runs physics at a fixed rate (500 Hz) whatever the frame rate: port of
 * src/core/fixedStep.ts. Same inputs → same flight at 30 Hz and 240 Hz.
 */
class FixedStep
{
public:
	explicit FixedStep(double hz, double inMaxFrame = 0.1) : dt(1 / hz), maxFrame(inMaxFrame) {}

	const double dt;
	/** Steps taken by the last advance() call. */
	int lastSteps = 0;

	/** Run step(dt) for every whole tick in frameSeconds; returns how far (0..1) we are into the next tick. */
	template <typename F>
	double advance(double frameSeconds, F&& step)
	{
		acc += std::min(std::max(frameSeconds, 0.0), maxFrame);
		int n = 0;
		while (acc >= dt - 1e-9)
		{
			step(dt);
			acc -= dt;
			n++;
		}
		if (acc < 0) acc = 0;
		lastSteps = n;
		return acc / dt;
	}

	void reset() { acc = 0; }

private:
	const double maxFrame;
	double acc = 0;
};
} // namespace fpv

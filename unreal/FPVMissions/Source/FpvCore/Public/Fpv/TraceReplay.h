#pragma once

#include <string>

#include "Fpv/FpvApi.h"

/**
 * Replays a golden trace (unreal/core-tests/traces, written by
 * tools/golden-traces.ts from the web game's simulation) through this C++
 * core and measures how far it drifts from the web game.
 */
namespace fpv
{
struct TraceResult
{
	bool parsed = false;
	std::string error;
	std::string name;
	int rows = 0;
	/** Largest differences seen over the whole trace. */
	double maxPos = 0; // m
	double maxVel = 0; // m/s
	double maxQuat = 0; // quaternion components
	double maxRate = 0; // rad/s
	double maxMotor = 0; // 0..1
	double maxVolts = 0;
	/** Rows where armed / crashed / powerLost / upsideDown differ. */
	int flagMismatches = 0;
	/** First row with a flag mismatch, or -1. */
	int firstFlagMismatch = -1;
};

FPVCORE_API TraceResult replayTrace(const std::string& text);
} // namespace fpv

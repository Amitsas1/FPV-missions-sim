#pragma once

// FpvCore is plain C++ (no Unreal types), so it also builds with CMake for
// the tests in unreal/core-tests. Inside Unreal, UnrealBuildTool defines
// FPVCORE_API as DLLEXPORT / DLLIMPORT, which Unreal's platform header defines.
#if defined(__UNREAL__)
#include "HAL/Platform.h"
#endif

#ifndef FPVCORE_API
#define FPVCORE_API
#endif

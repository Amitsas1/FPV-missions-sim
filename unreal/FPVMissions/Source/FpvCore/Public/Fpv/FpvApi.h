#pragma once

// FpvCore is plain C++ (no Unreal headers), so it also builds with CMake for
// the tests in unreal/core-tests. Inside Unreal, UnrealBuildTool defines
// FPVCORE_API to export the classes from the module's DLL.
#ifndef FPVCORE_API
#define FPVCORE_API
#endif

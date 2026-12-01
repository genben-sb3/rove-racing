// Export macro for the RoveSim module.
// UnrealBuildTool defines ROVESIM_API as DLLEXPORT/DLLIMPORT. Those two come from Unreal's
// HAL/Platform.h, which the sim sources never include (no PCH, engine independent), so we
// provide them here. The standalone CMake build defines nothing and has no DLL boundary.
#pragma once
#ifndef ROVESIM_API
#define ROVESIM_API
#else
#ifndef DLLEXPORT
#if defined(_MSC_VER)
#define DLLEXPORT __declspec(dllexport)
#define DLLIMPORT __declspec(dllimport)
#else
#define DLLEXPORT __attribute__((visibility("default")))
#define DLLIMPORT __attribute__((visibility("default")))
#endif
#endif
#endif
#ifdef _MSC_VER
#pragma warning(disable : 4251)  // STL members in exported classes (same compiler on both sides)
#endif

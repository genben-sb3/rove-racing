// Export macro for the RoveSim module.
// UnrealBuildTool defines ROVESIM_API (dllexport/dllimport); the standalone CMake build has no DLL boundary.
#pragma once
#ifndef ROVESIM_API
#define ROVESIM_API
#endif
#ifdef _MSC_VER
#pragma warning(disable : 4251)  // STL members in exported classes (same compiler on both sides)
#endif

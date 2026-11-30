// Conversions between the simulation frame and Unreal.
//  sim: metres, track in the (x, z) plane, heading theta with forward = (sin t, cos t)
//  UE : centimetres, X forward/east, Y right/south, Z up, yaw measured from X towards Y
// Mapping: UE.X = 100 x, UE.Y = 100 z, yaw = 90 deg - theta (no mirroring needed:
// the sim's "right" (-tz, tx) lands on UE's right-hand side).
#pragma once
#include "CoreMinimal.h"
#include "rove/config.h"

namespace RoveCoords
{
	inline FVector ToUE(double X, double Z, double Height = 0.0) { return FVector(X * 100.0, Z * 100.0, Height * 100.0); }
	inline double YawDeg(double Heading) { return 90.0 - FMath::RadiansToDegrees(Heading); }
	inline FRotator ToRot(double Heading, double PitchDeg = 0.0, double RollDeg = 0.0) { return FRotator(PitchDeg, YawDeg(Heading), RollDeg); }
	inline FLinearColor Hex(uint32 RGB) { return FLinearColor(FColor((RGB >> 16) & 0xff, (RGB >> 8) & 0xff, RGB & 0xff)); }
}

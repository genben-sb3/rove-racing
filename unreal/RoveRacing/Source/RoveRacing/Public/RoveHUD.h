// Canvas HUD: position, lap, timing, speed/gear/revs, tyres, pit plan, aids, tower,
// start lights, pit stop overlay and the results table.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "RoveHUD.generated.h"

UCLASS()
class ROVERACING_API ARoveHUD : public AHUD
{
	GENERATED_BODY()

public:
	virtual void DrawHUD() override;

private:
	void Panel(float X, float Y, float W, float H, float Alpha = 0.72f);
	void Text(const FString& S, float X, float Y, const FLinearColor& C, float Scale, bool bCenter = false, bool bRight = false);
	float S = 1.f;  // UI scale (1 at 1080p)
};

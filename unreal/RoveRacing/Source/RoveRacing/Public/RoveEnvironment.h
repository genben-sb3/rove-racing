// Spawns the outdoor lighting rig: sun (atmosphere light), sky atmosphere, real-time sky light,
// volumetric clouds, height fog and a global post-process volume. Works in an empty level.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "RoveEnvironment.generated.h"

class ADirectionalLight;
class APostProcessVolume;

UCLASS()
class ROVERACING_API ARoveEnvironment : public AActor
{
	GENERATED_BODY()

public:
	ARoveEnvironment();
	/** "day" or "sunset". Skips anything the level already contains (e.g. your own sky setup).
	 *  bHeavyEffects: volumetric clouds + volumetric fog (expensive, only on "epic" quality). */
	void Setup(const FString& TimeOfDay, bool bHeavyEffects);

private:
	UPROPERTY() TObjectPtr<ADirectionalLight> Sun;
	UPROPERTY() TObjectPtr<APostProcessVolume> PostProcess;
};

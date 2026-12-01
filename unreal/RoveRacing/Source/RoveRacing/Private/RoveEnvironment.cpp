#include "RoveEnvironment.h"

#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/VolumetricCloudComponent.h"
#include "Engine/DirectionalLight.h"
#include "Engine/ExponentialHeightFog.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/SkyLight.h"
#include "Engine/World.h"
#include "EngineUtils.h"

ARoveEnvironment::ARoveEnvironment()
{
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

template <typename T>
static bool LevelHas(UWorld* World)
{
	for (TActorIterator<T> It(World); It; ++It) return true;
	return false;
}

void ARoveEnvironment::Setup(const FString& TimeOfDay, bool bHeavyEffects)
{
	UWorld* World = GetWorld();
	const bool bSunset = TimeOfDay.Equals(TEXT("sunset"), ESearchCase::IgnoreCase);
	const FTransform Origin = FTransform::Identity;

	if (!LevelHas<ADirectionalLight>(World))
	{
		Sun = World->SpawnActorDeferred<ADirectionalLight>(ADirectionalLight::StaticClass(), Origin);
		UDirectionalLightComponent* L = Cast<UDirectionalLightComponent>(Sun->GetLightComponent());
		L->SetMobility(EComponentMobility::Movable);
		L->SetIntensity(bSunset ? 6.f : 10.f);
		L->SetAtmosphereSunLight(true);
		L->SetCastShadows(true);
		L->LightSourceAngle = 0.6f;
		Sun->FinishSpawning(Origin);
		Sun->SetActorRotation(bSunset ? FRotator(-7, 205, 0) : FRotator(-42, 135, 0));
	}
	if (!LevelHas<ASkyAtmosphere>(World)) World->SpawnActor<ASkyAtmosphere>(ASkyAtmosphere::StaticClass(), Origin);
	if (bHeavyEffects && !LevelHas<AVolumetricCloud>(World)) World->SpawnActor<AVolumetricCloud>(AVolumetricCloud::StaticClass(), Origin);
	if (!LevelHas<ASkyLight>(World))
	{
		ASkyLight* Sky = World->SpawnActorDeferred<ASkyLight>(ASkyLight::StaticClass(), Origin);
		USkyLightComponent* S = Sky->GetLightComponent();
		S->SetMobility(EComponentMobility::Movable);
		S->bRealTimeCapture = true;
		S->SourceType = ESkyLightSourceType::SLS_CapturedScene;
		Sky->FinishSpawning(Origin);
		S->RecaptureSky();
	}
	if (!LevelHas<AExponentialHeightFog>(World))
	{
		AExponentialHeightFog* Fog = World->SpawnActor<AExponentialHeightFog>(AExponentialHeightFog::StaticClass(), Origin);
		UExponentialHeightFogComponent* F = Fog->GetComponent();
		F->SetFogDensity(bSunset ? 0.006f : 0.0035f);
		F->SetFogHeightFalloff(0.08f);
		F->SetVolumetricFog(bHeavyEffects);
	}
	if (!LevelHas<APostProcessVolume>(World))
	{
		PostProcess = World->SpawnActor<APostProcessVolume>(APostProcessVolume::StaticClass(), Origin);
		PostProcess->bUnbound = true;
		FPostProcessSettings& P = PostProcess->Settings;
		P.bOverride_AutoExposureBias = true; P.AutoExposureBias = bSunset ? 0.3f : 0.f;
		P.bOverride_MotionBlurAmount = true; P.MotionBlurAmount = 0.35f;
		P.bOverride_BloomIntensity = true; P.BloomIntensity = 0.45f;
		P.bOverride_VignetteIntensity = true; P.VignetteIntensity = 0.35f;
		P.bOverride_SceneFringeIntensity = true; P.SceneFringeIntensity = 0.25f;
	}
}

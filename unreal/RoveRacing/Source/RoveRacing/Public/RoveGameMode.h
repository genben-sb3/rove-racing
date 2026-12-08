// Owns the simulation (track + race), steps it at a fixed 120 Hz and drives all race actors.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "rove/race.h"
#include "RoveGameMode.generated.h"

class ARoveCarPawn;
class ARoveTrackActor;
class ARoveEnvironment;

/** Interpolation snapshot of a car before the last fixed step. */
struct FRovePrevState { double X = 0, Z = 0, Heading = 0; };

UENUM()
enum class ERovePhase : uint8 { Countdown, Racing, Finishing, Results };

UCLASS(Config = Game)
class ROVERACING_API ARoveGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	ARoveGameMode();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

	// ---- race settings (Config/DefaultGame.ini or a subclass)
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Race") FString TrackId = TEXT("park");   // park | coast
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Race") int32 Laps = 3;
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Race") FString Difficulty = TEXT("normal");
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Race") FString TeamId = TEXT("vortex");
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") FString Physics = TEXT("sim");
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") FString Wear = TEXT("race");
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") FString StartTyre = TEXT("medium");
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") FString Weather = TEXT("dry");   // dry | dynamic | rain | wet
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") bool bTractionControl = true;
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") bool bABS = true;
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") bool bStability = true;
	UPROPERTY(Config, EditAnywhere, Category = "Rove|Sim") bool bDamage = true;
	UPROPERTY(Config, EditAnywhere, Category = "Rove|World") FString TimeOfDay = TEXT("day");
	/** Graphics preset: low / medium / high / epic. */
	UPROPERTY(Config, EditAnywhere, Category = "Rove|World") FString Quality = TEXT("high");

	// ---- read access for HUD / controller
	const rove::Race* GetRace() const { return Race.Get(); }
	const rove::Track* GetTrack() const { return Track.Get(); }
	ERovePhase GetPhase() const { return Phase; }
	int32 GetCountdownLights() const { return CdLights; }
	bool IsLightsOut() const { return bLightsOut; }
	ARoveCarPawn* GetPlayerCar() const { return PlayerCar; }
	const FString& GetBanner() const { return Banner; }
	const FString& GetToast() const { return Toast; }
	FLinearColor GetToastColor() const { return ToastColor; }
	float GetToastAlpha() const { return FMath::Clamp(ToastTime, 0.f, 1.f); }

	// ---- player actions
	void CycleCamera();
	void CyclePitPlan();
	void ResetPlayer();
	void RestartRace();
	void SetPlayerControls(const rove::Controls& C) { PlayerControls = C; }

private:
	void SpawnCars();
	void StepSimulation(float DeltaSeconds);
	void HandleEvents();
	void SyncVisuals(float Alpha, float DeltaSeconds);
	void ApplyQuality();
	void ShowToast(const FString& Text, const FLinearColor& Color, float Seconds = 2.5f);

	TUniquePtr<rove::Track> Track;
	TUniquePtr<rove::Race> Race;
	rove::Controls PlayerControls;

	UPROPERTY() TArray<TObjectPtr<ARoveCarPawn>> CarActors;
	UPROPERTY() TObjectPtr<ARoveCarPawn> PlayerCar;
	UPROPERTY() TObjectPtr<ARoveTrackActor> TrackActor;
	UPROPERTY() TObjectPtr<ARoveEnvironment> Environment;

	TArray<FRovePrevState> Prev;

	ERovePhase Phase = ERovePhase::Countdown;
	double Accumulator = 0;
	float CdTime = 0, CdHold = 1.2f, FinishTimer = 0;
	int32 CdLights = 0;
	bool bLightsOut = false;
	float LightsOutTimer = 0;

	FString Banner, Toast;
	FLinearColor ToastColor = FLinearColor::White;
	float ToastTime = 0;
};

// Polls keyboard / gamepad and feeds the simulation; handles camera, pit plan, reset, pause, restart.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "RovePlayerController.generated.h"

UCLASS()
class ROVERACING_API ARovePlayerController : public APlayerController
{
	GENERATED_BODY()

public:
	ARovePlayerController();
	virtual void PlayerTick(float DeltaTime) override;
	virtual void BeginPlay() override;
};

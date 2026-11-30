// Visual car: mirrors one simulated rove::Car. Physics lives in the sim; this actor only renders.
// Parts (from tools/blender/rove_prepare_car.py, imported to /Game/Rove/Car):
//   SM_Body, SM_Driver, SM_SteeringWheel, SM_DRSFlap, SM_Hub_FL..RR (steer), SM_Wheel_FL..RR (spin + steer)
// Without the imported model a simple placeholder car made of engine shapes is used.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "RoveCarPawn.generated.h"

class UStaticMeshComponent;
class USpringArmComponent;
class UCameraComponent;
namespace rove { class Car; }

UCLASS()
class ROVERACING_API ARoveCarPawn : public APawn
{
	GENERATED_BODY()

public:
	ARoveCarPawn();

	void InitCar(rove::Car* InCar);
	/** Interpolated pose from the game mode (sim metres / radians). */
	void SyncFromSim(double X, double Z, double Heading, float DeltaSeconds);
	FString CycleCamera();
	void AddShake(double Amount) { Shake = FMath::Min(1.0, Shake + Amount); }
	const rove::Car* GetSimCar() const { return SimCar; }

	/** Content folder with the imported car parts. */
	UPROPERTY(EditAnywhere, Category = "Rove") FString CarAssetPath = TEXT("/Game/Rove/Car");

protected:
	UPROPERTY(VisibleAnywhere) TObjectPtr<USceneComponent> Root;
	UPROPERTY(VisibleAnywhere) TObjectPtr<USceneComponent> Chassis;  // pitch / roll
	UPROPERTY(VisibleAnywhere) TObjectPtr<UStaticMeshComponent> Body;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UStaticMeshComponent> Driver;
	UPROPERTY(VisibleAnywhere) TObjectPtr<USceneComponent> SteeringPivot;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UStaticMeshComponent> SteeringWheel;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UStaticMeshComponent> DRSFlap;
	UPROPERTY(VisibleAnywhere) TArray<TObjectPtr<USceneComponent>> Corners;      // steer pivots
	UPROPERTY(VisibleAnywhere) TArray<TObjectPtr<UStaticMeshComponent>> Hubs;
	UPROPERTY(VisibleAnywhere) TArray<TObjectPtr<UStaticMeshComponent>> Wheels;
	UPROPERTY(VisibleAnywhere) TObjectPtr<USpringArmComponent> ChaseArm;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UCameraComponent> ChaseCam;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UCameraComponent> CockpitCam;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UCameraComponent> TVCam;

private:
	UStaticMeshComponent* MakePart(const TCHAR* Name, USceneComponent* Parent);
	bool LoadModel();
	void BuildPlaceholder();
	void ApplyLivery();
	void SetCameraMode(int32 Mode);

	rove::Car* SimCar = nullptr;
	double WheelAngle = 0;
	double Shake = 0;
	double PitchVis = 0, RollVis = 0;
	int32 CameraMode = 0;
	bool bHasModel = false;
};

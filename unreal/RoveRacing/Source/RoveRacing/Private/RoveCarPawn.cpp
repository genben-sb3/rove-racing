#include "RoveCarPawn.h"

#include "Camera/CameraComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/SpringArmComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "RoveCoords.h"
#include "rove/car.h"

namespace
{
	// Pivot positions measured from the model (tools/blender/car_meta.reference.json), cm, car-local.
	const FVector CornerPos[4] = {
		FVector(180.4, -84.5, 35.5),  // FL
		FVector(179.3, 84.5, 35.5),   // FR
		FVector(-179.4, -84.5, 35.5), // RL
		FVector(-180.3, 84.5, 35.8),  // RR
	};
	const TCHAR* CornerName[4] = {TEXT("FL"), TEXT("FR"), TEXT("RL"), TEXT("RR")};
	const FVector SteeringPos(94.4, 0.6, 59.4);
	const FVector DRSPos(-223.0, -1.5, 96.5);
	const double TyreRadiusCm = 35.45;

	UStaticMesh* LoadMesh(const FString& Path)
	{
		return LoadObject<UStaticMesh>(nullptr, *Path, nullptr, LOAD_NoWarn | LOAD_Quiet);
	}
}

ARoveCarPawn::ARoveCarPawn()
{
	PrimaryActorTick.bCanEverTick = false;  // driven by the game mode

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent = Root;
	Chassis = CreateDefaultSubobject<USceneComponent>(TEXT("Chassis"));
	Chassis->SetupAttachment(Root);

	Body = MakePart(TEXT("Body"), Chassis);
	Driver = MakePart(TEXT("Driver"), Chassis);
	SteeringPivot = CreateDefaultSubobject<USceneComponent>(TEXT("SteeringPivot"));
	SteeringPivot->SetupAttachment(Chassis);
	SteeringPivot->SetRelativeLocation(SteeringPos);
	SteeringWheel = MakePart(TEXT("SteeringWheel"), SteeringPivot);
	DRSFlap = MakePart(TEXT("DRSFlap"), Chassis);
	DRSFlap->SetRelativeLocation(DRSPos);

	for (int32 i = 0; i < 4; i++)
	{
		USceneComponent* C = CreateDefaultSubobject<USceneComponent>(*FString::Printf(TEXT("Corner_%s"), CornerName[i]));
		C->SetupAttachment(Root);
		C->SetRelativeLocation(CornerPos[i]);
		Corners.Add(C);
		Hubs.Add(MakePart(*FString::Printf(TEXT("Hub_%s"), CornerName[i]), C));
		Wheels.Add(MakePart(*FString::Printf(TEXT("Wheel_%s"), CornerName[i]), C));
	}

	ChaseArm = CreateDefaultSubobject<USpringArmComponent>(TEXT("ChaseArm"));
	ChaseArm->SetupAttachment(Root);
	ChaseArm->SetRelativeLocation(FVector(0, 0, 120));
	ChaseArm->SetRelativeRotation(FRotator(-7, 0, 0));
	ChaseArm->TargetArmLength = 720;
	ChaseArm->bDoCollisionTest = false;
	ChaseArm->bEnableCameraLag = true;
	ChaseArm->CameraLagSpeed = 12;
	ChaseArm->bEnableCameraRotationLag = true;
	ChaseArm->CameraRotationLagSpeed = 7;
	ChaseArm->bInheritPitch = false;
	ChaseArm->bInheritRoll = false;
	ChaseCam = CreateDefaultSubobject<UCameraComponent>(TEXT("ChaseCam"));
	ChaseCam->SetupAttachment(ChaseArm);
	ChaseCam->SetFieldOfView(75);

	CockpitCam = CreateDefaultSubobject<UCameraComponent>(TEXT("CockpitCam"));
	CockpitCam->SetupAttachment(Chassis);
	CockpitCam->SetRelativeLocation(FVector(28, 0, 84));
	CockpitCam->SetFieldOfView(88);
	CockpitCam->SetAutoActivate(false);

	TVCam = CreateDefaultSubobject<UCameraComponent>(TEXT("TVCam"));  // low "T-cam" above the airbox
	TVCam->SetupAttachment(Chassis);
	TVCam->SetRelativeLocation(FVector(-10, 0, 128));
	TVCam->SetRelativeRotation(FRotator(-4, 0, 0));
	TVCam->SetFieldOfView(80);
	TVCam->SetAutoActivate(false);
}

UStaticMeshComponent* ARoveCarPawn::MakePart(const TCHAR* Name, USceneComponent* Parent)
{
	UStaticMeshComponent* M = CreateDefaultSubobject<UStaticMeshComponent>(Name);
	M->SetupAttachment(Parent);
	M->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	M->SetGenerateOverlapEvents(false);
	M->SetCastShadow(true);
	return M;
}

void ARoveCarPawn::InitCar(rove::Car* InCar)
{
	SimCar = InCar;
	bHasModel = LoadModel();
	if (!bHasModel) BuildPlaceholder();
	ApplyLivery();
	SetCameraMode(0);
}

bool ARoveCarPawn::LoadModel()
{
	auto Path = [&](const TCHAR* N) { return FString::Printf(TEXT("%s/%s.%s"), *CarAssetPath, N, N); };
	UStaticMesh* BodyMesh = LoadMesh(Path(TEXT("SM_Body")));
	if (!BodyMesh) return false;
	Body->SetStaticMesh(BodyMesh);
	Driver->SetStaticMesh(LoadMesh(Path(TEXT("SM_Driver"))));
	SteeringWheel->SetStaticMesh(LoadMesh(Path(TEXT("SM_SteeringWheel"))));
	DRSFlap->SetStaticMesh(LoadMesh(Path(TEXT("SM_DRSFlap"))));
	for (int32 i = 0; i < 4; i++)
	{
		Hubs[i]->SetStaticMesh(LoadMesh(Path(*FString::Printf(TEXT("SM_Hub_%s"), CornerName[i]))));
		Wheels[i]->SetStaticMesh(LoadMesh(Path(*FString::Printf(TEXT("SM_Wheel_%s"), CornerName[i]))));
	}
	return true;
}

void ARoveCarPawn::BuildPlaceholder()
{
	UStaticMesh* Cube = LoadMesh(TEXT("/Engine/BasicShapes/Cube.Cube"));
	UStaticMesh* Cyl = LoadMesh(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	Body->SetStaticMesh(Cube);
	Body->SetRelativeLocation(FVector(0, 0, 45));
	Body->SetRelativeScale3D(FVector(4.6, 0.9, 0.5));
	DRSFlap->SetStaticMesh(Cube);  // rear wing
	DRSFlap->SetRelativeLocation(FVector(-240, 0, 95));
	DRSFlap->SetRelativeScale3D(FVector(0.45, 1.0, 0.08));
	SteeringWheel->SetStaticMesh(Cube);  // front wing
	SteeringPivot->SetRelativeLocation(FVector(255, 0, 12));
	SteeringWheel->SetRelativeScale3D(FVector(0.5, 1.9, 0.06));
	Driver->SetStaticMesh(LoadMesh(TEXT("/Engine/BasicShapes/Sphere.Sphere")));
	Driver->SetRelativeLocation(FVector(20, 0, 82));
	Driver->SetRelativeScale3D(FVector(0.28));
	for (int32 i = 0; i < 4; i++)
	{
		Wheels[i]->SetStaticMesh(Cyl);
		Wheels[i]->SetRelativeScale3D(FVector(0.71, 0.71, i < 2 ? 0.36 : 0.42));
		Wheels[i]->SetRelativeRotation(FRotator(0, 0, 90));  // cylinder axis Z -> Y
	}
}

void ARoveCarPawn::ApplyLivery()
{
	if (!SimCar) return;
	const rove::Team& T = rove::TEAMS[SimCar->teamIndex];
	const FLinearColor Paint = RoveCoords::Hex(T.color), Accent = RoveCoords::Hex(T.accent);
	UMaterialInterface* Fallback = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"), nullptr, LOAD_NoWarn | LOAD_Quiet);

	auto Tint = [&](UStaticMeshComponent* C, int32 Slot, const FLinearColor& Col)
	{
		UMaterialInterface* Base = C->GetMaterial(Slot);
		if (!Base) Base = Fallback;
		if (!Base) return;
		UMaterialInstanceDynamic* MID = UMaterialInstanceDynamic::Create(Base, this);
		MID->SetVectorParameterValue(TEXT("Color"), Col);
		C->SetMaterial(Slot, MID);
	};
	TArray<UStaticMeshComponent*> Parts;
	Parts.Add(Body); Parts.Add(Driver); Parts.Add(SteeringWheel); Parts.Add(DRSFlap);
	for (int32 i = 0; i < 4; i++) { Parts.Add(Hubs[i]); Parts.Add(Wheels[i]); }
	if (bHasModel)
	{
		// slot names come from the Blender export (M_Paint, M_PaintAccent, M_Suit, M_Helmet)
		for (UStaticMeshComponent* C : Parts)
		{
			if (!C || !C->GetStaticMesh()) continue;
			const TArray<FName> Names = C->GetMaterialSlotNames();
			for (int32 s = 0; s < Names.Num(); s++)
			{
				const FString N = Names[s].ToString();
				if (N.Contains(TEXT("M_PaintAccent"))) Tint(C, s, Accent);
				else if (N.Contains(TEXT("M_Paint")) || N.Contains(TEXT("M_Suit"))) Tint(C, s, Paint);
				else if (N.Contains(TEXT("M_Helmet"))) Tint(C, s, FLinearColor::LerpUsingHSV(Paint, FLinearColor::White, 0.5f));
			}
		}
	}
	else
	{
		Tint(Body, 0, Paint);
		Tint(DRSFlap, 0, Accent);
		Tint(SteeringWheel, 0, Accent);
		Tint(Driver, 0, FLinearColor::White);
		for (int32 i = 0; i < 4; i++) Tint(Wheels[i], 0, FLinearColor(0.02f, 0.02f, 0.02f));
	}
}

void ARoveCarPawn::SyncFromSim(double X, double Z, double Heading, float DeltaSeconds)
{
	if (!SimCar) return;
	const rove::Car& C = *SimCar;
	SetActorLocationAndRotation(RoveCoords::ToUE(X, Z), RoveCoords::ToRot(Heading));

	// body pitch / roll from accelerations, a little chassis shake on curbs and grass
	const double Dt = FMath::Max((double)DeltaSeconds, 1e-4);
	const double TargetPitch = FMath::Clamp(C.accelLong * 0.075, -2.6, 2.6);
	const double TargetRoll = FMath::Clamp(C.accelLat * 0.06, -2.4, 2.4);
	PitchVis += (TargetPitch - PitchVis) * FMath::Min(1.0, 10 * Dt);
	RollVis += (TargetRoll - RollVis) * FMath::Min(1.0, 10 * Dt);
	double Bump = 0;
	if (C.surface == rove::Surface::Curb) Bump = 0.9;
	else if (C.surface == rove::Surface::Grass || C.surface == rove::Surface::Gravel) Bump = 1.6;
	const double Buzz = Bump * FMath::Min(1.0, C.speed / 30.0) * FMath::Sin(GetWorld()->GetTimeSeconds() * 90.0 + C.num);
	Chassis->SetRelativeLocation(FVector(0, 0, Buzz));
	Chassis->SetRelativeRotation(FRotator(PitchVis, 0, RollVis));

	// wheels: roll with the car, fronts steer
	WheelAngle = FMath::Fmod(WheelAngle - FMath::RadiansToDegrees(C.vf / (TyreRadiusCm / 100.0)) * Dt, 360.0);
	const double SteerDeg = FMath::RadiansToDegrees(C.steer * FMath::Max(0.12, 0.42 - C.speed * 0.004));
	for (int32 i = 0; i < 4; i++)
	{
		Corners[i]->SetRelativeRotation(FRotator(0, i < 2 ? SteerDeg : 0.0, 0));
		const FRotator Spin = bHasModel ? FRotator(WheelAngle, 0, 0) : FRotator(0, 0, 90) + FRotator(WheelAngle, 0, 0);
		Wheels[i]->SetRelativeRotation(Spin);
	}
	if (bHasModel) SteeringPivot->SetRelativeRotation(FRotator(0, 0, -C.steer * 75.0));

	// camera shake on impacts
	Shake = FMath::Max(0.0, Shake - Dt * 2.2);
	const double Amp = Shake * 6.0 + FMath::Square(FMath::Min(1.0, C.speed / 90.0)) * 0.6;
	ChaseCam->SetRelativeLocation(FVector(0, FMath::FRandRange(-Amp, Amp), FMath::FRandRange(-Amp, Amp)));
	ChaseCam->SetFieldOfView(72 + FMath::Min(1.0, C.speed / 90.0) * 14);
}

FString ARoveCarPawn::CycleCamera()
{
	SetCameraMode((CameraMode + 1) % 3);
	static const TCHAR* Names[3] = {TEXT("Chase"), TEXT("T-Cam"), TEXT("Cockpit")};
	return Names[CameraMode];
}

void ARoveCarPawn::SetCameraMode(int32 Mode)
{
	CameraMode = Mode;
	ChaseCam->SetActive(Mode == 0);
	TVCam->SetActive(Mode == 1);
	CockpitCam->SetActive(Mode == 2);
	// the helmet would block the cockpit view
	Driver->SetOwnerNoSee(Mode == 2);
	Driver->SetOnlyOwnerSee(false);
}

#include "RoveGameMode.h"

#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/GameUserSettings.h"
#include "GameFramework/PlayerController.h"
#include "ShaderCompiler.h"
#include "Kismet/GameplayStatics.h"
#include "RoveCarPawn.h"
#include "RoveCoords.h"
#include "RoveEnvironment.h"
#include "RoveHUD.h"
#include "RovePlayerController.h"
#include "RoveTrackActor.h"
#include "rove/pit.h"

namespace
{
	constexpr double SimStep = 1.0 / 120.0;
	std::string ToStd(const FString& S) { return std::string(TCHAR_TO_UTF8(*S)); }
}

ARoveGameMode::ARoveGameMode()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
	DefaultPawnClass = nullptr;  // cars are spawned and possessed by the game mode
	PlayerControllerClass = ARovePlayerController::StaticClass();
	HUDClass = ARoveHUD::StaticClass();
}

void ARoveGameMode::BeginPlay()
{
	Super::BeginPlay();

	Track = MakeUnique<rove::Track>(ToStd(TrackId));
	rove::RaceSettings S;
	S.laps = FMath::Clamp(Laps, 1, 50);
	S.difficulty = ToStd(Difficulty);
	S.teamId = ToStd(TeamId);
	S.physics = ToStd(Physics);
	S.wear = ToStd(Wear);
	S.startTyre = ToStd(StartTyre);
	S.weather = ToStd(Weather);
	S.tc = bTractionControl; S.abs = bABS; S.stab = bStability; S.damage = bDamage;
	S.seed = (uint32)FMath::RandRange(1, 1 << 30);
	Race = MakeUnique<rove::Race>(*Track, S);

	UWorld* World = GetWorld();
	FActorSpawnParameters P;
	P.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	TrackActor = World->SpawnActor<ARoveTrackActor>(FVector::ZeroVector, FRotator::ZeroRotator, P);
	TrackActor->Build(*Track);
	Environment = World->SpawnActor<ARoveEnvironment>(FVector::ZeroVector, FRotator::ZeroRotator, P);
	ApplyQuality();
	Environment->Setup(TimeOfDay, Quality.Equals(TEXT("epic"), ESearchCase::IgnoreCase));

	SpawnCars();
	CdHold = FMath::FRandRange(0.8f, 1.8f);
	Banner = TEXT("GET READY");
}

void ARoveGameMode::ApplyQuality()
{
	// 0 = low, 1 = medium, 2 = high, 3 = epic. Lumen GI/reflections only run from "high" up.
	// Render resolution is scaled down and upsampled with TSR - the biggest single performance lever.
	static const TCHAR* Names[] = {TEXT("low"), TEXT("medium"), TEXT("high"), TEXT("epic")};
	static const int32 ScreenPct[] = {55, 65, 75, 100};
	int32 Level = 2;
	for (int32 i = 0; i < 4; i++)
		if (Quality.Equals(Names[i], ESearchCase::IgnoreCase)) Level = i;
	if (UGameUserSettings* GUS = GEngine ? GEngine->GetGameUserSettings() : nullptr)
	{
		GUS->SetOverallScalabilityLevel(Level);
		GUS->ApplySettings(false);
	}
	if (GEngine)
	{
		GEngine->Exec(GetWorld(), *FString::Printf(TEXT("r.ScreenPercentage %d"), ScreenPct[Level]));
		if (Level < 3) GEngine->Exec(GetWorld(), TEXT("r.Shadow.Virtual.Enable 0"));  // classic shadow maps: much cheaper
	}
	UE_LOG(LogTemp, Display, TEXT("[Rove] graphics quality %s (scalability %d, screen %d%%)"), Names[Level], Level, ScreenPct[Level]);
}

void ARoveGameMode::EndPlay(const EEndPlayReason::Type Reason)
{
	Race.Reset();
	Track.Reset();
	Super::EndPlay(Reason);
}

void ARoveGameMode::SpawnCars()
{
	UWorld* World = GetWorld();
	FActorSpawnParameters P;
	P.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	Prev.SetNum((int32)Race->cars.size());
	for (int32 i = 0; i < (int32)Race->cars.size(); i++)
	{
		rove::Car* Car = Race->cars[i];
		ARoveCarPawn* A = World->SpawnActor<ARoveCarPawn>(RoveCoords::ToUE(Car->x, Car->z), RoveCoords::ToRot(Car->heading), P);
		A->InitCar(Car);
		CarActors.Add(A);
		Prev[i] = {Car->x, Car->z, Car->heading};
		if (Car->isPlayer) PlayerCar = A;
	}
	if (APlayerController* PC = World->GetFirstPlayerController())
	{
		if (PlayerCar) PC->Possess(PlayerCar);
	}
}

void ARoveGameMode::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (!Race) return;
	const float Dt = FMath::Min(DeltaSeconds, 0.1f);
	ToastTime -= Dt;
	if (ToastTime <= 0) Toast.Reset();

	switch (Phase)
	{
	case ERovePhase::Countdown:
	{
		// Uncooked builds compile shaders on demand: everything is grey and slow until they are done,
		// so hold the start lights until the compiler queue is empty.
		const int32 ShaderJobs = GShaderCompilingManager ? GShaderCompilingManager->GetNumRemainingJobs() : 0;
		if (ShaderJobs > 0 && CdTime < 1.2f)
		{
			Banner = FString::Printf(TEXT("SHADER WERDEN KOMPILIERT ... %d"), ShaderJobs);
			StepSimulation(Dt);
			break;
		}
		if (Banner.StartsWith(TEXT("SHADER"))) Banner = TEXT("GET READY");
		CdTime += Dt;
		const float Start = 1.2f, Gap = 0.9f;
		const int32 N = CdTime < Start ? 0 : FMath::Min(5, FMath::FloorToInt((CdTime - Start) / Gap) + 1);
		CdLights = N;
		if (N > 0) Banner.Reset();
		if (N == 5 && CdTime > Start + 4 * Gap + CdHold)
		{
			CdLights = 0;
			bLightsOut = true;
			LightsOutTimer = 1.5f;
			Race->start();
			Phase = ERovePhase::Racing;
			ShowToast(TEXT("GO!"), FLinearColor(0.2f, 1.f, 0.5f), 1.4f);
		}
		StepSimulation(Dt);
		break;
	}
	case ERovePhase::Racing:
	case ERovePhase::Finishing:
		StepSimulation(Dt);
		LightsOutTimer -= Dt;
		if (LightsOutTimer <= 0) bLightsOut = false;
		if (Phase == ERovePhase::Finishing)
		{
			FinishTimer += Dt;
			if (FinishTimer > 3.6f)
			{
				Race->finishAll();
				Phase = ERovePhase::Results;
				Banner.Reset();
			}
		}
		break;
	case ERovePhase::Results:
		StepSimulation(Dt);  // cars keep cruising behind the results screen
		break;
	}
}

void ARoveGameMode::StepSimulation(float DeltaSeconds)
{
	Accumulator += DeltaSeconds;
	int32 Steps = 0;
	const rove::Controls Idle{};
	while (Accumulator >= SimStep && Steps < 24)
	{
		for (int32 i = 0; i < (int32)Race->cars.size(); i++) Prev[i] = {Race->cars[i]->x, Race->cars[i]->z, Race->cars[i]->heading};
		const bool PlayerDriving = Phase == ERovePhase::Countdown || Phase == ERovePhase::Racing;
		Race->step(SimStep, PlayerDriving ? PlayerControls : Idle);
		Accumulator -= SimStep;
		Steps++;
	}
	if (Steps == 24) Accumulator = 0;  // running far behind: drop time instead of spiralling
	HandleEvents();
	SyncVisuals(float(Accumulator / SimStep), DeltaSeconds);
}

void ARoveGameMode::SyncVisuals(float Alpha, float DeltaSeconds)
{
	for (int32 i = 0; i < CarActors.Num(); i++)
	{
		const rove::Car* Car = Race->cars[i];
		const FRovePrevState& P = Prev[i];
		const double X = FMath::Lerp(P.X, Car->x, (double)Alpha);
		const double Z = FMath::Lerp(P.Z, Car->z, (double)Alpha);
		const double H = P.Heading + rove::wrapAngle(Car->heading - P.Heading) * Alpha;
		CarActors[i]->SyncFromSim(X, Z, H, DeltaSeconds);
	}
}

void ARoveGameMode::HandleEvents()
{
	const rove::Car* Player = Race->player;
	for (const rove::RaceEvent& E : Race->drainEvents())
	{
		switch (E.type)
		{
		case rove::RaceEvent::Type::Wall:
		case rove::RaceEvent::Type::CarHit:
		{
			const bool Involved = E.car == Player || E.other == Player;
			if (Involved && PlayerCar) PlayerCar->AddShake(FMath::Min(0.9, E.strength / 20.0));
			break;
		}
		case rove::RaceEvent::Type::Lap:
			if (E.car == Player && E.lap < Race->laps)
			{
				const FString Tag = E.fastest ? TEXT("  FASTEST LAP") : E.personalBest ? TEXT("  PERSONAL BEST") : TEXT("");
				ShowToast(FString::Printf(TEXT("LAP %d   %d:%06.3f%s"), E.lap, int(E.time) / 60, FMath::Fmod(E.time, 60.0), *Tag),
					E.fastest ? FLinearColor(0.8f, 0.4f, 1.f) : FLinearColor::White, 3.f);
				if (E.lap == int(Race->laps) - 1) Banner = TEXT("FINAL LAP");
			}
			break;
		case rove::RaceEvent::Type::Finish:
			if (E.car == Player)
			{
				Phase = ERovePhase::Finishing;
				FinishTimer = 0;
				Banner = FString::Printf(TEXT("CHEQUERED FLAG  -  P%d"), E.position);
			}
			break;
		case rove::RaceEvent::Type::PitOut:
			if (E.car == Player)
				ShowToast(FString::Printf(TEXT("PIT STOP %.1fs  -  %s%s"), E.time, UTF8_TO_TCHAR(rove::compoundInfo(E.compound).label),
					E.repaired ? TEXT("  -  NEW WING") : TEXT("")), FLinearColor(0.3f, 1.f, 0.6f), 3.f);
			break;
		case rove::RaceEvent::Type::Respawn:
			if (E.car == Player) ShowToast(TEXT("Back on track"), FLinearColor::White, 1.2f);
			break;
		case rove::RaceEvent::Type::Part:
			if (E.car == Player && PlayerCar) PlayerCar->AddShake(0.8);
			break;
		case rove::RaceEvent::Type::Puncture:
			if (E.car == Player) ShowToast(TEXT("PUNCTURE!  BOX THIS LAP"), FLinearColor(1.f, 0.25f, 0.2f), 3.f);
			break;
		case rove::RaceEvent::Type::Penalty:
			if (E.car == Player)
				ShowToast(FString::Printf(TEXT("%.0f SECOND PENALTY  -  %s"), E.seconds, *FString(UTF8_TO_TCHAR(E.reason.c_str())).ToUpper()), FLinearColor(1.f, 0.25f, 0.2f), 4.f);
			else
				ShowToast(FString::Printf(TEXT("%s  -  %.0fs PENALTY  -  %s"), UTF8_TO_TCHAR(E.car->code.c_str()), E.seconds, *FString(UTF8_TO_TCHAR(E.reason.c_str())).ToUpper()), FLinearColor(1.f, 0.85f, 0.2f), 2.6f);
			break;
		case rove::RaceEvent::Type::GiveBack:
			if (E.car == Player && E.other)
				ShowToast(FString::Printf(TEXT("ILLEGAL PASS ON %s  -  GIVE THE PLACE BACK"), UTF8_TO_TCHAR(E.other->code.c_str())), FLinearColor(1.f, 0.25f, 0.2f), 4.f);
			break;
		case rove::RaceEvent::Type::PlaceReturned:
			if (E.car == Player) ShowToast(TEXT("PLACE RETURNED  -  NO PENALTY"), FLinearColor(0.3f, 1.f, 0.6f), 2.5f);
			break;
		case rove::RaceEvent::Type::Retire:
			if (E.car == Player && (Phase == ERovePhase::Racing || Phase == ERovePhase::Countdown))
			{
				Phase = ERovePhase::Finishing;
				FinishTimer = 0;
				Banner = FString::Printf(TEXT("RETIRED  -  %s"), *FString(UTF8_TO_TCHAR(E.reason.c_str())).ToUpper());
			}
			else if (E.car != Player)
				ShowToast(FString::Printf(TEXT("%s OUT  -  %s"), UTF8_TO_TCHAR(E.car->code.c_str()), UTF8_TO_TCHAR(E.reason.c_str())), FLinearColor(1.f, 0.4f, 0.3f), 2.5f);
			break;
		default:
			break;
		}
	}
	if (Phase == ERovePhase::Racing && Banner == TEXT("FINAL LAP") && Player->lapsDone < int(Race->laps) - 1) Banner.Reset();
	// race control messages (flags, VSC, safety car) and the persistent neutralisation banner
	for (const rove::RaceMessage& M : Race->rc.messages)
	{
		const FLinearColor C = M.kind == "green" ? FLinearColor(0.3f, 1.f, 0.5f) : FLinearColor(1.f, 0.8f, 0.1f);
		ShowToast(UTF8_TO_TCHAR(M.text.c_str()), C, 2.5f);
	}
	Race->rc.messages.clear();
	if (Phase == ERovePhase::Racing)
	{
		if (Race->rc.scCar) Banner = Race->rc.scIn ? TEXT("SAFETY CAR IN THIS LAP") : TEXT("SAFETY CAR  -  NO OVERTAKING");
		else if (Race->rc.vsc) Banner = Race->rc.vscEnding ? TEXT("VSC ENDING") : TEXT("VIRTUAL SAFETY CAR  -  SLOW DOWN");
		else if (Banner.StartsWith(TEXT("SAFETY")) || Banner.StartsWith(TEXT("VIRTUAL")) || Banner.StartsWith(TEXT("VSC"))) Banner.Reset();
	}
}

void ARoveGameMode::ShowToast(const FString& Text, const FLinearColor& Color, float Seconds)
{
	Toast = Text;
	ToastColor = Color;
	ToastTime = Seconds;
}

void ARoveGameMode::CycleCamera()
{
	if (PlayerCar) ShowToast(FString::Printf(TEXT("Camera: %s"), *PlayerCar->CycleCamera()), FLinearColor::White, 1.f);
}

void ARoveGameMode::CyclePitPlan()
{
	if (!Race || Phase == ERovePhase::Results) return;
	rove::PitState& Pit = Race->player->pit;
	Pit.plan = (rove::Compound)(((int)Pit.plan + 1) % 3);
	ShowToast(FString::Printf(TEXT("Next stop: %s tyres"), UTF8_TO_TCHAR(rove::compoundInfo(Pit.plan).label)), FLinearColor::White, 1.3f);
}

void ARoveGameMode::ResetPlayer()
{
	if (Race && Phase == ERovePhase::Racing && !Race->player->finished && Race->player->pit.phase == rove::PitState::Phase::None
		&& !Race->player->limiter)  // not in the pit lane: that would skip the rest of it
		Race->respawn(*Race->player);
}

void ARoveGameMode::RestartRace()
{
	UGameplayStatics::OpenLevel(this, FName(*UGameplayStatics::GetCurrentLevelName(this)));
}

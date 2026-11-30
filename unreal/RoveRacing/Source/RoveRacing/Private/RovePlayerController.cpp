#include "RovePlayerController.h"

#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "RoveGameMode.h"

ARovePlayerController::ARovePlayerController()
{
	bShowMouseCursor = false;
	SetTickableWhenPaused(true);
}

void ARovePlayerController::BeginPlay()
{
	Super::BeginPlay();
	SetInputMode(FInputModeGameOnly());
}

void ARovePlayerController::PlayerTick(float DeltaTime)
{
	Super::PlayerTick(DeltaTime);
	ARoveGameMode* GM = GetWorld()->GetAuthGameMode<ARoveGameMode>();
	if (!GM) return;

	auto Down = [this](const FKey& K) { return IsInputKeyDown(K); };
	auto Pressed = [this](const FKey& K) { return WasInputKeyJustPressed(K); };

	rove::Controls C;
	double Steer = (Down(EKeys::D) || Down(EKeys::Right) ? 1.0 : 0.0) - (Down(EKeys::A) || Down(EKeys::Left) ? 1.0 : 0.0);
	const float PadX = GetInputAnalogKeyState(EKeys::Gamepad_LeftX);
	if (FMath::Abs(PadX) > 0.12f) Steer = FMath::Clamp((double)PadX, -1.0, 1.0);
	C.steer = Steer;
	C.throttle = FMath::Max(Down(EKeys::W) || Down(EKeys::Up) ? 1.0 : 0.0, (double)GetInputAnalogKeyState(EKeys::Gamepad_RightTriggerAxis));
	C.brake = FMath::Max(Down(EKeys::S) || Down(EKeys::Down) ? 1.0 : 0.0, (double)GetInputAnalogKeyState(EKeys::Gamepad_LeftTriggerAxis));
	C.handbrake = Down(EKeys::SpaceBar) || Down(EKeys::Gamepad_FaceButton_Bottom);
	C.drs = Down(EKeys::E) || Down(EKeys::Gamepad_RightShoulder);
	GM->SetPlayerControls(C);

	if (Pressed(EKeys::C) || Pressed(EKeys::Gamepad_FaceButton_Top)) GM->CycleCamera();
	if (Pressed(EKeys::B) || Pressed(EKeys::Gamepad_FaceButton_Right)) GM->CyclePitPlan();
	const bool bResults = GM->GetPhase() == ERovePhase::Results;
	if (Pressed(EKeys::R) || Pressed(EKeys::Gamepad_FaceButton_Left))
	{
		if (bResults) GM->RestartRace(); else GM->ResetPlayer();
	}
	if (bResults && (Pressed(EKeys::Enter) || Pressed(EKeys::Gamepad_Special_Right))) GM->RestartRace();
	if (!bResults && (Pressed(EKeys::P) || Pressed(EKeys::Escape) || Pressed(EKeys::Gamepad_Special_Right)))
		UGameplayStatics::SetGamePaused(this, !UGameplayStatics::IsGamePaused(this));
}

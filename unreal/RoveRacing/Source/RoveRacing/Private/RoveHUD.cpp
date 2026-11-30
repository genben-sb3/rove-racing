#include "RoveHUD.h"

#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Kismet/GameplayStatics.h"
#include "RoveCoords.h"
#include "RoveGameMode.h"
#include "rove/race.h"

namespace
{
	FString FormatTime(double T)
	{
		if (!(T < 1e17)) return TEXT("--:--.---");
		const int32 M = int32(T / 60);
		return FString::Printf(TEXT("%d:%06.3f"), M, T - M * 60);
	}
	FLinearColor CompoundColor(rove::Compound C) { return RoveCoords::Hex(rove::compoundInfo(C).color); }
	FLinearColor TempColor(double T, const rove::CompoundInfo& C)
	{
		if (T < C.optLo - 12) return FLinearColor(0.15f, 0.4f, 1.f);
		if (T < C.optLo) return FLinearColor(0.3f, 0.75f, 1.f);
		if (T > C.optHi + 8) return FLinearColor(1.f, 0.15f, 0.1f);
		if (T > C.optHi) return FLinearColor(1.f, 0.55f, 0.15f);
		return FLinearColor(0.2f, 0.9f, 0.45f);
	}
}

void ARoveHUD::Panel(float X, float Y, float W, float H, float Alpha)
{
	DrawRect(FLinearColor(0.02f, 0.025f, 0.035f, Alpha), X, Y, W, H);
}

void ARoveHUD::Text(const FString& Str, float X, float Y, const FLinearColor& C, float Scale, bool bCenter, bool bRight)
{
	UFont* Font = GEngine->GetLargeFont();
	float W = 0, H = 0;
	GetTextSize(Str, W, H, Font, Scale * S);
	if (bCenter) X -= W / 2;
	if (bRight) X -= W;
	DrawText(Str, FLinearColor(0, 0, 0, 0.6f), X + 2 * S, Y + 2 * S, Font, Scale * S);
	DrawText(Str, C, X, Y, Font, Scale * S);
}

void ARoveHUD::DrawHUD()
{
	Super::DrawHUD();
	ARoveGameMode* GM = GetWorld()->GetAuthGameMode<ARoveGameMode>();
	if (!GM || !GM->GetRace() || !Canvas) return;
	const rove::Race& R = *GM->GetRace();
	const rove::Car& P = *R.player;
	const float W = Canvas->ClipX, H = Canvas->ClipY;
	S = H / 1080.f;
	const FLinearColor White = FLinearColor::White, Muted(0.6f, 0.64f, 0.72f), Accent(1.f, 0.23f, 0.19f), Yellow(1.f, 0.82f, 0.12f);
	const ERovePhase Phase = GM->GetPhase();

	if (Phase != ERovePhase::Results)
	{
		// ---- position + lap (top left)
		Panel(30 * S, 28 * S, 190 * S, 112 * S);
		DrawRect(Accent, 30 * S, 28 * S, 6 * S, 112 * S);
		Text(FString::Printf(TEXT("P%d"), P.pos), 50 * S, 32 * S, White, 2.2f);
		Text(FString::Printf(TEXT("/%d"), (int32)R.cars.size()), 150 * S, 52 * S, Muted, 1.0f);
		Text(FString::Printf(TEXT("LAP %d/%d"), FMath::Min(P.lapsDone + 1, (int32)R.laps), (int32)R.laps), 50 * S, 104 * S, White, 0.9f);

		// ---- timer (top centre)
		Panel(W / 2 - 150 * S, 24 * S, 300 * S, 92 * S);
		Text(FormatTime(FMath::Max(0.0, R.time)), W / 2, 28 * S, White, 1.5f, true);
		Text(FString::Printf(TEXT("LAST %s   BEST %s"), *FormatTime(P.lastLap > 0 ? P.lastLap : 1e18), *FormatTime(P.bestLap)), W / 2, 84 * S, Muted, 0.6f, true);

		// ---- timing tower (left)
		const float TY = 170 * S;
		const int32 NCars = (int32)R.order.size();
		Panel(30 * S, TY, 250 * S, (24.f * NCars + 12.f) * S);
		for (int32 i = 0; i < NCars; i++)
		{
			const rove::Car* C = R.order[i];
			const float Y = TY + 6 * S + i * 24 * S;
			if (C->isPlayer) DrawRect(FLinearColor(1.f, 0.82f, 0.12f, 0.25f), 32 * S, Y, 246 * S, 23 * S);
			Text(FString::Printf(TEXT("%d"), i + 1), 40 * S, Y, Muted, 0.6f);
			DrawRect(RoveCoords::Hex(rove::TEAMS[C->teamIndex].color), 66 * S, Y + 4 * S, 5 * S, 15 * S);
			Text(UTF8_TO_TCHAR(C->code.c_str()), 78 * S, Y, C->isPlayer ? Yellow : White, 0.6f);
			DrawRect(CompoundColor(C->tyres.compound), 140 * S, Y + 6 * S, 12 * S, 12 * S);
			const bool InPit = !C->finished && (C->limiter || C->inPitCrew);
			const FString Gap = C->retired ? TEXT("OUT") : InPit ? TEXT("PIT") : i == 0 ? (C->finished ? TEXT("FIN") : TEXT("LEAD")) : FString::Printf(TEXT("+%.1f"), C->gapLeader);
			Text(Gap, 272 * S, Y, InPit ? Yellow : Muted, 0.6f, false, true);
		}

		// ---- speed, gear, revs (bottom right)
		const float BX = W - 360 * S, BY = H - 170 * S;
		Panel(BX, BY, 330 * S, 140 * S);
		const int32 Lit = FMath::RoundToInt(FMath::Clamp(P.rpmNorm, 0.0, 1.0) * 16);
		for (int32 i = 0; i < 16; i++)
		{
			const FLinearColor C = i < 7 ? FLinearColor(0.15f, 1.f, 0.45f) : i < 12 ? FLinearColor(1.f, 0.2f, 0.15f) : FLinearColor(0.25f, 0.6f, 1.f);
			DrawRect(i < Lit ? C : FLinearColor(1, 1, 1, 0.1f), BX + 14 * S + i * 19 * S, BY + 10 * S, 15 * S, 9 * S);
		}
		const FString Gear = P.gear < 0 ? TEXT("R") : P.gear == 0 ? TEXT("N") : FString::FromInt(P.gear);
		Text(Gear, BX + 40 * S, BY + 36 * S, Yellow, 2.6f, true);
		Text(FString::Printf(TEXT("%d"), FMath::RoundToInt(P.speed * 3.6)), BX + 270 * S, BY + 30 * S, White, 2.8f, false, true);
		Text(TEXT("KM/H"), BX + 316 * S, BY + 92 * S, Muted, 0.55f, false, true);
		if (P.limiter) Text(TEXT("PIT LIMITER 80"), BX + 165 * S, BY - 34 * S, Yellow, 0.7f, true);

		// ---- tyres, pit plan, aids, damage (bottom left)
		const float LX = 30 * S, LY = H - 170 * S;
		Panel(LX, LY, 330 * S, 140 * S);
		const rove::CompoundInfo& CI = rove::compoundInfo(P.tyres.compound);
		DrawRect(CompoundColor(P.tyres.compound), LX + 14 * S, LY + 14 * S, 44 * S, 44 * S);
		Text(FString::Chr((TCHAR)CI.shortName), LX + 36 * S, LY + 18 * S, FLinearColor::Black, 1.1f, true);
		const bool ShowWear = R.wearMult > 0;
		auto Axle = [&](const TCHAR* Label, double Wear, double Temp, float Y)
		{
			Text(Label, LX + 72 * S, Y, Muted, 0.55f);
			DrawRect(FLinearColor(1, 1, 1, 0.1f), LX + 100 * S, Y + 4 * S, 120 * S, 14 * S);
			DrawRect(TempColor(Temp, CI), LX + 100 * S, Y + 4 * S, 120 * S * (ShowWear ? (float)Wear : 1.f), 14 * S);
			Text(ShowWear ? FString::Printf(TEXT("%d%%"), FMath::RoundToInt(Wear * 100)) : TEXT(""), LX + 160 * S, Y + 1 * S, FLinearColor::Black, 0.45f, true);
			Text(FString::Printf(TEXT("%d C"), FMath::RoundToInt(Temp)), LX + 232 * S, Y, Muted, 0.55f);
		};
		Axle(TEXT("F"), P.tyres.wearF, P.tyres.tempF, LY + 12 * S);
		Axle(TEXT("R"), P.tyres.wearR, P.tyres.tempR, LY + 38 * S);
		Text(TEXT("BOX:"), LX + 14 * S, LY + 76 * S, Muted, 0.6f);
		DrawRect(CompoundColor(P.pit.plan), LX + 68 * S, LY + 80 * S, 16 * S, 16 * S);
		Text(FString::Printf(TEXT("%s  [B]"), UTF8_TO_TCHAR(rove::compoundInfo(P.pit.plan).label)), LX + 92 * S, LY + 76 * S, White, 0.6f);
		const bool Sim = P.model == rove::PhysicsModel::Sim;
		if (Sim)
		{
			auto Aid = [&](const TCHAR* L, bool Enabled, bool Active, float X)
			{
				DrawRect(Active ? Yellow : FLinearColor(1, 1, 1, Enabled ? 0.12f : 0.04f), X, LY + 108 * S, 52 * S, 22 * S);
				Text(L, X + 26 * S, LY + 108 * S, Active ? FLinearColor::Black : (Enabled ? White : Muted), 0.5f, true);
			};
			Aid(TEXT("TC"), P.assist.tc, P.tcCut > 0.05, LX + 14 * S);
			Aid(TEXT("ABS"), P.assist.abs, P.absOn > 0.05, LX + 72 * S);
			Aid(TEXT("ESP"), P.assist.stab, false, LX + 130 * S);
			if (R.rc.drsEnabled) Aid(TEXT("DRS"), P.drsAvail || P.drs > 0.5, P.drs > 0.5, LX + 188 * S);
		}
		if (P.damage >= 0.05) Text(FString::Printf(TEXT("DMG %d%%"), FMath::RoundToInt(P.damage * 100)), LX + 250 * S, LY + 106 * S, Accent, 0.6f);
		Text(FString::Printf(TEXT("FUEL %.1f kg"), P.fuel), LX + 200 * S, LY + 78 * S, Muted, 0.5f);

		// ---- start lights
		if (Phase == ERovePhase::Countdown || GM->IsLightsOut())
		{
			const float LW = 5 * 70 * S + 30 * S, LXo = W / 2 - LW / 2, LYo = 150 * S;
			Panel(LXo, LYo, LW, 90 * S, 0.85f);
			for (int32 i = 0; i < 5; i++)
				DrawRect(i < GM->GetCountdownLights() ? FLinearColor(1.f, 0.1f, 0.05f) : FLinearColor(0.15f, 0.03f, 0.03f), LXo + 25 * S + i * 70 * S, LYo + 18 * S, 54 * S, 54 * S);
		}
		// ---- pit stop overlay
		if (P.pit.phase == rove::PitState::Phase::Service)
		{
			Panel(W / 2 - 170 * S, H * 0.3f, 340 * S, 140 * S, 0.85f);
			DrawRect(Yellow, W / 2 - 170 * S, H * 0.3f, 340 * S, 5 * S);
			Text(TEXT("PIT STOP"), W / 2, H * 0.3f + 12 * S, Yellow, 0.7f, true);
			Text(FString::Printf(TEXT("%.1f"), FMath::Max(0.0, P.pit.t)), W / 2, H * 0.3f + 36 * S, White, 2.0f, true);
			const float Frac = P.pit.total > 0 ? 1.f - float(P.pit.t / P.pit.total) : 1.f;
			DrawRect(FLinearColor(1, 1, 1, 0.12f), W / 2 - 140 * S, H * 0.3f + 100 * S, 280 * S, 8 * S);
			DrawRect(FLinearColor(0.3f, 1.f, 0.5f), W / 2 - 140 * S, H * 0.3f + 100 * S, 280 * S * FMath::Clamp(Frac, 0.f, 1.f), 8 * S);
			Text(FString::Printf(TEXT("%s tyres%s"), UTF8_TO_TCHAR(rove::compoundInfo(P.pit.plan).label), P.pit.repair ? TEXT(" + front wing") : TEXT("")), W / 2, H * 0.3f + 112 * S, Muted, 0.55f, true);
		}
		// box call from the pit wall
		const bool Worn = R.wearMult > 0 && FMath::Min(P.tyres.wearF, P.tyres.wearR) < 0.38;
		if ((Worn || P.damage > 0.35) && P.pit.phase == rove::PitState::Phase::None && R.laps - P.lapsDone >= 2 && P.q.u > -1000 && P.q.u < -330)
			Text(TEXT("BOX THIS LAP  -  PIT ENTRY ON THE RIGHT"), W / 2, H * 0.22f, Yellow, 0.9f, true);
	}

	// ---- banner + toast
	if (!GM->GetBanner().IsEmpty()) Text(GM->GetBanner(), W / 2, H * 0.24f, White, 1.4f, true);
	if (!GM->GetToast().IsEmpty())
	{
		FLinearColor C = GM->GetToastColor();
		C.A = GM->GetToastAlpha();
		Text(GM->GetToast(), W / 2, H * 0.33f, C, 1.0f, true);
	}
	if (UGameplayStatics::IsGamePaused(this)) Text(TEXT("PAUSED  -  P to resume"), W / 2, H * 0.45f, White, 1.4f, true);

	// ---- results
	if (Phase == ERovePhase::Results)
	{
		const float PW = 900 * S, PH = (150.f + 34.f * (float)R.order.size()) * S, PX = W / 2 - PW / 2, PY = H / 2 - PH / 2;
		Panel(PX, PY, PW, PH, 0.88f);
		Text(TEXT("RACE RESULT"), PX + 30 * S, PY + 20 * S, White, 1.3f);
		const std::vector<rove::RaceResult> Res = R.results();
		for (int32 i = 0; i < (int32)Res.size(); i++)
		{
			const rove::RaceResult& Rr = Res[i];
			const float Y = PY + 90 * S + i * 34 * S;
			if (Rr.car->isPlayer) DrawRect(FLinearColor(1.f, 0.82f, 0.12f, 0.18f), PX + 20 * S, Y - 2 * S, PW - 40 * S, 32 * S);
			Text(FString::Printf(TEXT("%d"), Rr.pos), PX + 40 * S, Y, White, 0.75f);
			DrawRect(RoveCoords::Hex(rove::TEAMS[Rr.car->teamIndex].color), PX + 80 * S, Y + 4 * S, 6 * S, 22 * S);
			Text(FString::Printf(TEXT("%s  %s"), UTF8_TO_TCHAR(Rr.car->code.c_str()), UTF8_TO_TCHAR(Rr.car->name.c_str())), PX + 96 * S, Y, White, 0.75f);
			Text(Rr.finished ? FormatTime(Rr.time) : Rr.retired ? FString::Printf(TEXT("DNF %s"), UTF8_TO_TCHAR(Rr.reason.c_str())) : FString(TEXT("DNF")), PX + 520 * S, Y, White, 0.75f, false, true);
			Text(Rr.pos == 1 ? TEXT("-") : Rr.hasGap ? FString::Printf(TEXT("+%.3f"), Rr.gap) : TEXT("-"), PX + 650 * S, Y, Muted, 0.75f, false, true);
			Text(FormatTime(Rr.bestLap), PX + 790 * S, Y, Muted, 0.75f, false, true);
			for (int32 t = 0; t < (int32)Rr.tyres.size(); t++) DrawRect(CompoundColor(Rr.tyres[t]), PX + 810 * S + t * 18 * S, Y + 8 * S, 14 * S, 14 * S);
		}
		Text(TEXT("R / Enter: race again"), W / 2, PY + PH - 44 * S, Muted, 0.7f, true);
	}
}

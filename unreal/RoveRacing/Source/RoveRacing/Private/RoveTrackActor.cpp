#include "RoveTrackActor.h"

#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "ProceduralMeshComponent.h"
#include "RoveCoords.h"
#include "rove/config.h"
#include "rove/pit.h"
#include "rove/track.h"

namespace
{
	/** Simple mesh buffer. Every face is emitted twice (both windings) so nothing depends on
	 *  the engine's winding convention; the ground-level ribbons are cheap. */
	struct FMeshBuf
	{
		TArray<FVector> V;
		TArray<int32> T;
		TArray<FVector> N;
		TArray<FVector2D> UV;

		void Quad(const FVector& A, const FVector& B, const FVector& C, const FVector& D, const FVector& Normal, double UVScale = 400.0)
		{
			const int32 Base = V.Num();
			for (const FVector* P : {&A, &B, &C, &D})
			{
				V.Add(*P);
				N.Add(Normal);
				UV.Add(FVector2D(P->X / UVScale, P->Y / UVScale));
			}
			T.Append({Base, Base + 1, Base + 2, Base, Base + 2, Base + 3});
			// back side
			const int32 B2 = V.Num();
			for (const FVector* P : {&A, &B, &C, &D})
			{
				V.Add(*P);
				N.Add(-Normal);
				UV.Add(FVector2D(P->X / UVScale, P->Y / UVScale));
			}
			T.Append({B2, B2 + 2, B2 + 1, B2, B2 + 3, B2 + 2});
		}
	};

	FVector At(const rove::Track& Tr, int32 i, double D, double H) { return RoveCoords::ToUE(Tr.cx[i] + Tr.nx[i] * D, Tr.cz[i] + Tr.nz[i] * D, H); }
	FVector Lerp3(const FVector& A, const FVector& B, double T) { return A + (B - A) * T; }

	/** Ribbon between lateral offsets A(i)..B(i) for every sample where Use(i) is true. */
	template <typename FUse, typename FA, typename FB>
	void Ribbon(FMeshBuf& M, const rove::Track& Tr, double H, FUse Use, FA A, FB B)
	{
		const int32 N = Tr.N;
		for (int32 i = 0; i < N; i++)
		{
			const int32 j = (i + 1) % N;
			if (!Use(i) || !Use(j)) continue;
			M.Quad(At(Tr, i, A(i), H), At(Tr, i, B(i), H), At(Tr, j, B(j), H), At(Tr, j, A(j), H), FVector::UpVector);
		}
	}

	/** Vertical wall along lateral offset D(i), from height H0 to H1 (m). */
	template <typename FUse, typename FD>
	void Wall(FMeshBuf& M, const rove::Track& Tr, double H0, double H1, FUse Use, FD D)
	{
		const int32 N = Tr.N;
		for (int32 i = 0; i < N; i++)
		{
			const int32 j = (i + 1) % N;
			if (!Use(i) || !Use(j)) continue;
			const FVector Nrm = FVector(Tr.nx[i], Tr.nz[i], 0);
			M.Quad(At(Tr, i, D(i), H0), At(Tr, j, D(j), H0), At(Tr, j, D(j), H1), At(Tr, i, D(i), H1), Nrm);
		}
	}
}

ARoveTrackActor::ARoveTrackActor()
{
	PrimaryActorTick.bCanEverTick = false;
	Surfaces = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Surfaces"));
	RootComponent = Surfaces;
	Surfaces->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Structures = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Structures"));
	Structures->SetupAttachment(Surfaces);
	Structures->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	TreeTrunks = CreateDefaultSubobject<UHierarchicalInstancedStaticMeshComponent>(TEXT("TreeTrunks"));
	TreeTrunks->SetupAttachment(Surfaces);
	TreeTrunks->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	TreeCrowns = CreateDefaultSubobject<UHierarchicalInstancedStaticMeshComponent>(TEXT("TreeCrowns"));
	TreeCrowns->SetupAttachment(Surfaces);
	TreeCrowns->SetCollisionEnabled(ECollisionEnabled::NoCollision);
}

UMaterialInterface* ARoveTrackActor::SurfaceMaterial(const TCHAR* Name, const FLinearColor& FallbackColor)
{
	const FString Path = FString::Printf(TEXT("%s/%s.%s"), *MaterialPath, Name, Name);
	if (UMaterialInterface* M = LoadObject<UMaterialInterface>(nullptr, *Path, nullptr, LOAD_NoWarn | LOAD_Quiet)) return M;
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	UMaterialInstanceDynamic* MID = UMaterialInstanceDynamic::Create(Base, this);
	MID->SetVectorParameterValue(TEXT("Color"), FallbackColor);
	return MID;
}

void ARoveTrackActor::Build(const rove::Track& Tr)
{
	const int32 N = Tr.N;
	auto All = [](int32) { return true; };
	enum { SGround, SAsphalt, SPit, SGravel, SCurbRed, SCurbWhite, SLines, SCount };
	FMeshBuf M[SCount];

	// ground: one big grass plane around the circuit
	double MinX = 1e9, MaxX = -1e9, MinZ = 1e9, MaxZ = -1e9;
	for (int32 i = 0; i < N; i++)
	{
		MinX = FMath::Min(MinX, Tr.cx[i]); MaxX = FMath::Max(MaxX, Tr.cx[i]);
		MinZ = FMath::Min(MinZ, Tr.cz[i]); MaxZ = FMath::Max(MaxZ, Tr.cz[i]);
	}
	const double Pad = 900;
	M[SGround].Quad(RoveCoords::ToUE(MinX - Pad, MinZ - Pad, -0.03), RoveCoords::ToUE(MaxX + Pad, MinZ - Pad, -0.03),
		RoveCoords::ToUE(MaxX + Pad, MaxZ + Pad, -0.03), RoveCoords::ToUE(MinX - Pad, MaxZ + Pad, -0.03), FVector::UpVector);

	Ribbon(M[SAsphalt], Tr, 0.02, All, [&](int32 i) { return -Tr.hw[i]; }, [&](int32 i) { return Tr.hw[i]; });
	Ribbon(M[SPit], Tr, 0.02, [&](int32 i) { return Tr.pitActive[i] != 0; },
		[&](int32 i) { return FMath::Max(Tr.pitE[i], Tr.hw[i]); }, [&](int32 i) { return Tr.pitOuter[i]; });
	Ribbon(M[SGravel], Tr, 0.008, [&](int32 i) { return Tr.gravelL[i] > 0; },
		[&](int32 i) { return -(Tr.hw[i] + rove::Track::CURB_W + Tr.gravelL[i]); }, [&](int32 i) { return -(Tr.hw[i] + rove::Track::CURB_W); });
	Ribbon(M[SGravel], Tr, 0.008, [&](int32 i) { return Tr.gravelR[i] > 0; },
		[&](int32 i) { return Tr.hw[i] + rove::Track::CURB_W; }, [&](int32 i) { return Tr.hw[i] + rove::Track::CURB_W + Tr.gravelR[i]; });

	// curbs: 1 m red/white stripes (each 3 m sample segment split in three)
	for (int32 i = 0; i < N; i++)
	{
		const int32 j = (i + 1) % N;
		for (int32 Side = -1; Side <= 1; Side += 2)
		{
			const bool On = Side < 0 ? (Tr.curbL[i] && Tr.curbL[j]) : (Tr.curbR[i] && Tr.curbR[j]);
			if (!On) continue;
			const double A0 = Side * Tr.hw[i], A1 = Side * (Tr.hw[i] + rove::Track::CURB_W);
			const double B0 = Side * Tr.hw[j], B1 = Side * (Tr.hw[j] + rove::Track::CURB_W);
			for (int32 k = 0; k < 3; k++)
			{
				const double T0 = k / 3.0, T1 = (k + 1) / 3.0;
				const FVector P00 = Lerp3(At(Tr, i, A0, 0.035), At(Tr, j, B0, 0.035), T0), P01 = Lerp3(At(Tr, i, A1, 0.035), At(Tr, j, B1, 0.035), T0);
				const FVector P10 = Lerp3(At(Tr, i, A0, 0.035), At(Tr, j, B0, 0.035), T1), P11 = Lerp3(At(Tr, i, A1, 0.035), At(Tr, j, B1, 0.035), T1);
				M[((i * 3 + k) & 1) ? SCurbWhite : SCurbRed].Quad(P00, P01, P11, P10, FVector::UpVector);
			}
		}
	}

	// white edge lines + start/finish line
	Ribbon(M[SLines], Tr, 0.03, All, [&](int32 i) { return -Tr.hw[i] + 0.1; }, [&](int32 i) { return -Tr.hw[i] + 0.45; });
	Ribbon(M[SLines], Tr, 0.03, [&](int32 i) { return !Tr.pitActive[i] || Tr.sToU(Tr.S[i]) < rove::PIT::u0 + 40 || Tr.sToU(Tr.S[i]) > rove::PIT::u3 - 40; },
		[&](int32 i) { return Tr.hw[i] - 0.45; }, [&](int32 i) { return Tr.hw[i] - 0.1; });
	{
		const rove::TrackPoint A = Tr.pointAt(-0.4, -Tr.hw[0]), B = Tr.pointAt(-0.4, Tr.hw[0]);
		const rove::TrackPoint C = Tr.pointAt(0.4, Tr.hw[0]), D = Tr.pointAt(0.4, -Tr.hw[0]);
		M[SLines].Quad(RoveCoords::ToUE(A.x, A.z, 0.032), RoveCoords::ToUE(B.x, B.z, 0.032), RoveCoords::ToUE(C.x, C.z, 0.032), RoveCoords::ToUE(D.x, D.z, 0.032), FVector::UpVector);
		// grid boxes
		for (int32 k = 0; k < rove::GRID_SIZE; k++)
		{
			const rove::Track::GridSlot G = Tr.gridSlot(k);
			const double S0 = G.s + 1.4, S1 = G.s + 1.75;
			const rove::TrackPoint P0 = Tr.pointAt(S0, G.d - 1.3), P1 = Tr.pointAt(S0, G.d + 1.3), P2 = Tr.pointAt(S1, G.d + 1.3), P3 = Tr.pointAt(S1, G.d - 1.3);
			M[SLines].Quad(RoveCoords::ToUE(P0.x, P0.z, 0.032), RoveCoords::ToUE(P1.x, P1.z, 0.032), RoveCoords::ToUE(P2.x, P2.z, 0.032), RoveCoords::ToUE(P3.x, P3.z, 0.032), FVector::UpVector);
		}
	}

	struct FSurfDef { const TCHAR* Name; FLinearColor Color; };
	const FSurfDef Defs[SCount] = {
		{TEXT("MI_Grass"), FLinearColor(0.05f, 0.16f, 0.03f)},
		{TEXT("MI_Asphalt"), FLinearColor(0.035f, 0.035f, 0.04f)},
		{TEXT("MI_PitLane"), FLinearColor(0.05f, 0.05f, 0.055f)},
		{TEXT("MI_Gravel"), FLinearColor(0.42f, 0.36f, 0.26f)},
		{TEXT("MI_CurbRed"), FLinearColor(0.7f, 0.03f, 0.02f)},
		{TEXT("MI_CurbWhite"), FLinearColor(0.85f, 0.85f, 0.85f)},
		{TEXT("MI_Line"), FLinearColor(0.9f, 0.9f, 0.9f)},
	};
	for (int32 s = 0; s < SCount; s++)
	{
		Surfaces->CreateMeshSection_LinearColor(s, M[s].V, M[s].T, M[s].N, M[s].UV, {}, {}, false);
		Surfaces->SetMaterial(s, SurfaceMaterial(Defs[s].Name, Defs[s].Color));
	}

	// ---- structures: barriers, pit wall, pit boxes, garages, grandstand
	enum { SBarrier, SPitWall, SGarage, SStand, SStructCount };
	FMeshBuf B[SStructCount];
	Wall(B[SBarrier], Tr, 0.0, 1.0, All, [&](int32 i) { return Tr.barR[i]; });
	Wall(B[SBarrier], Tr, 0.0, 1.0, All, [&](int32 i) { return -Tr.barL[i]; });
	auto PitWallOn = [&](int32 i) { return Tr.pitWall[i] != 0; };
	Wall(B[SPitWall], Tr, 0.0, 1.0, PitWallOn, [&](int32 i) { return Tr.hw[i] + rove::PIT::wallA; });
	Wall(B[SPitWall], Tr, 0.0, 1.0, PitWallOn, [&](int32 i) { return Tr.hw[i] + rove::PIT::wallB; });
	Ribbon(B[SPitWall], Tr, 1.0, PitWallOn, [&](int32 i) { return Tr.hw[i] + rove::PIT::wallA; }, [&](int32 i) { return Tr.hw[i] + rove::PIT::wallB; });

	// garages behind the pit lane: one block per team, open front
	const double GarageLat0 = Tr.hw[0] + rove::PIT::gap + rove::PIT::width + 1.5, GarageLat1 = GarageLat0 + 11.0;
	auto Box = [&](FMeshBuf& Buf, double S0, double S1, double L0, double L1, double H)
	{
		const rove::TrackPoint A0 = Tr.pointAt(S0, L0), A1 = Tr.pointAt(S0, L1), B0 = Tr.pointAt(S1, L0), B1 = Tr.pointAt(S1, L1);
		const FVector a0 = RoveCoords::ToUE(A0.x, A0.z), a1 = RoveCoords::ToUE(A1.x, A1.z), b0 = RoveCoords::ToUE(B0.x, B0.z), b1 = RoveCoords::ToUE(B1.x, B1.z);
		const FVector Up(0, 0, H * 100);
		Buf.Quad(a0 + Up, a1 + Up, b1 + Up, b0 + Up, FVector::UpVector, 200);
		Buf.Quad(a1, b1, b1 + Up, a1 + Up, FVector(0, 0, 0) + (a1 - a0).GetSafeNormal(), 200);
		Buf.Quad(a0, a1, a1 + Up, a0 + Up, -(b0 - a0).GetSafeNormal(), 200);
		Buf.Quad(b0, b1, b1 + Up, b0 + Up, (b0 - a0).GetSafeNormal(), 200);
	};
	const double L = Tr.length;
	const double BayLen = (2 * 144.0) / rove::TEAMS.size();
	for (int32 k = 0; k < (int32)rove::TEAMS.size(); k++)
	{
		const double U0 = -144 + BayLen * k + 0.3, U1 = U0 + BayLen - 0.6;
		Box(B[SGarage], U0 < 0 ? U0 + L : U0, U1 < 0 ? U1 + L : U1, GarageLat0, GarageLat1, 5.6);
	}
	// grandstand opposite the pits (stepped)
	for (int32 Row = 0; Row < 6; Row++)
	{
		const double Lat0 = -(Tr.hw[0] + 12 + Row * 2.2), Lat1 = Lat0 - 2.2;
		Box(B[SStand], L - 260, L + 40, Lat1, Lat0, 1.0 + Row * 1.1);
	}

	const FSurfDef SDefs[SStructCount] = {
		{TEXT("MI_Barrier"), FLinearColor(0.55f, 0.57f, 0.6f)},
		{TEXT("MI_Concrete"), FLinearColor(0.7f, 0.7f, 0.68f)},
		{TEXT("MI_Garage"), FLinearColor(0.75f, 0.77f, 0.8f)},
		{TEXT("MI_Concrete"), FLinearColor(0.5f, 0.5f, 0.52f)},
	};
	for (int32 s = 0; s < SStructCount; s++)
	{
		Structures->CreateMeshSection_LinearColor(s, B[s].V, B[s].T, B[s].N, B[s].UV, {}, {}, false);
		Structures->SetMaterial(s, SurfaceMaterial(SDefs[s].Name, SDefs[s].Color));
	}

	// painted team pit boxes
	for (int32 k = 0; k < (int32)rove::TEAMS.size(); k++)
	{
		rove::Car Dummy;
		Dummy.teamIndex = k;
		const rove::PitBox PB = rove::boxFor(Tr, Dummy);
		FMeshBuf Pb;
		const rove::TrackPoint P0 = Tr.pointAt(PB.s - 4.5, PB.lat - 1.2), P1 = Tr.pointAt(PB.s - 4.5, PB.lat + 1.2);
		const rove::TrackPoint P2 = Tr.pointAt(PB.s + 4.5, PB.lat + 1.2), P3 = Tr.pointAt(PB.s + 4.5, PB.lat - 1.2);
		Pb.Quad(RoveCoords::ToUE(P0.x, P0.z, 0.03), RoveCoords::ToUE(P1.x, P1.z, 0.03), RoveCoords::ToUE(P2.x, P2.z, 0.03), RoveCoords::ToUE(P3.x, P3.z, 0.03), FVector::UpVector);
		const int32 Sec = SStructCount + k;
		Structures->CreateMeshSection_LinearColor(Sec, Pb.V, Pb.T, Pb.N, Pb.UV, {}, {}, false);
		UMaterialInterface* Base = SurfaceMaterial(TEXT("MI_Line"), FLinearColor::White);
		UMaterialInstanceDynamic* MID = UMaterialInstanceDynamic::Create(Base, this);
		MID->SetVectorParameterValue(TEXT("Color"), RoveCoords::Hex(rove::TEAMS[k].color));
		Structures->SetMaterial(Sec, MID);
	}

	BuildScenery(Tr);
}

void ARoveTrackActor::BuildScenery(const rove::Track& Tr)
{
	UStaticMesh* Cyl = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	UStaticMesh* Cone = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cone.Cone"));
	if (!Cyl || !Cone) return;
	TreeTrunks->SetStaticMesh(Cyl);
	TreeCrowns->SetStaticMesh(Cone);
	TreeTrunks->SetMaterial(0, SurfaceMaterial(TEXT("MI_Bark"), FLinearColor(0.12f, 0.07f, 0.04f)));
	TreeCrowns->SetMaterial(0, SurfaceMaterial(TEXT("MI_Foliage"), FLinearColor(0.04f, 0.13f, 0.04f)));

	FRandomStream Rand(2024);
	double MinX = 1e9, MaxX = -1e9, MinZ = 1e9, MaxZ = -1e9;
	for (int32 i = 0; i < Tr.N; i++)
	{
		MinX = FMath::Min(MinX, Tr.cx[i]); MaxX = FMath::Max(MaxX, Tr.cx[i]);
		MinZ = FMath::Min(MinZ, Tr.cz[i]); MaxZ = FMath::Max(MaxZ, Tr.cz[i]);
	}
	int32 Placed = 0;
	for (int32 Attempt = 0; Attempt < 9000 && Placed < 1400; Attempt++)
	{
		const double X = Rand.FRandRange(MinX - 500, MaxX + 500), Z = Rand.FRandRange(MinZ - 500, MaxZ + 500);
		double Best = 1e18;
		for (int32 i = 0; i < Tr.N; i += 2) Best = FMath::Min(Best, FMath::Square(X - Tr.cx[i]) + FMath::Square(Z - Tr.cz[i]));
		if (Best < 38.0 * 38.0) continue;  // keep run-off areas and the paddock clear
		if (FMath::Abs(Z) < 70 && X > -420 && X < 420) continue;
		const double H = Rand.FRandRange(7.0, 16.0), W = H * Rand.FRandRange(0.32, 0.45);
		const FVector Base = RoveCoords::ToUE(X, Z);
		TreeTrunks->AddInstance(FTransform(FRotator::ZeroRotator, Base + FVector(0, 0, H * 15), FVector(W * 0.12, W * 0.12, H * 0.3)));
		TreeCrowns->AddInstance(FTransform(FRotator(0, Rand.FRandRange(0.0, 360.0), 0), Base + FVector(0, 0, H * 30 + H * 35), FVector(W, W, H * 0.7)));
		Placed++;
	}
}

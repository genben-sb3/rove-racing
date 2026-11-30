// Builds the circuit geometry from the simulation track (procedural meshes + instanced scenery).
// Surface materials are loaded from /Game/Rove/Materials (created by Scripts/setup_project.py);
// without them a tinted engine material is used so the game always runs.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "RoveTrackActor.generated.h"

class UProceduralMeshComponent;
class UHierarchicalInstancedStaticMeshComponent;
class UMaterialInterface;
namespace rove { class Track; }

UCLASS()
class ROVERACING_API ARoveTrackActor : public AActor
{
	GENERATED_BODY()

public:
	ARoveTrackActor();
	void Build(const rove::Track& Track);

	UPROPERTY(EditAnywhere, Category = "Rove") FString MaterialPath = TEXT("/Game/Rove/Materials");

protected:
	UPROPERTY(VisibleAnywhere) TObjectPtr<UProceduralMeshComponent> Surfaces;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UProceduralMeshComponent> Structures;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UHierarchicalInstancedStaticMeshComponent> TreeTrunks;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UHierarchicalInstancedStaticMeshComponent> TreeCrowns;

private:
	UMaterialInterface* SurfaceMaterial(const TCHAR* Name, const FLinearColor& FallbackColor);
	void BuildScenery(const rove::Track& Track);
};

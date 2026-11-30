using UnrealBuildTool;

// Engine-independent simulation core (plain C++17, shared with the headless CMake build in /sim).
public class RoveSim : ModuleRules
{
	public RoveSim(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.NoPCHs;
		bUseUnity = false;
		bEnableExceptions = true;
		PublicDependencyModuleNames.AddRange(new string[] { "Core" });
	}
}

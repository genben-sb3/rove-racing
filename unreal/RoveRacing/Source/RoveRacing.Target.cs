using UnrealBuildTool;

public class RoveRacingTarget : TargetRules
{
	public RoveRacingTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.AddRange(new string[] { "RoveSim", "RoveRacing" });
	}
}

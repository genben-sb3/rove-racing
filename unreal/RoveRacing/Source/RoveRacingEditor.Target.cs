using UnrealBuildTool;

public class RoveRacingEditorTarget : TargetRules
{
	public RoveRacingEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.AddRange(new string[] { "RoveSim", "RoveRacing" });
	}
}

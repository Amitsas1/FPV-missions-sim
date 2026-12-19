using UnrealBuildTool;

public class FPVMissionsTarget : TargetRules
{
	public FPVMissionsTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.V8;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
		ExtraModuleNames.Add("FPVMissions");
	}
}

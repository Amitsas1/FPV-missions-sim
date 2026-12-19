using UnrealBuildTool;

public class FPVMissionsEditorTarget : TargetRules
{
	public FPVMissionsEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.V8;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
		ExtraModuleNames.Add("FPVMissions");
	}
}

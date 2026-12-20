using UnrealBuildTool;

public class FPVMissions : ModuleRules
{
	public FPVMissions(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine", "InputCore", "EnhancedInput", "Slate", "SlateCore", "FpvCore" });
		// the Windows joystick API, to read RC radios over USB (FpvRadio.cpp)
		if (Target.Platform == UnrealTargetPlatform.Win64) PublicSystemLibraries.Add("winmm.lib");
	}
}

using UnrealBuildTool;

public class FPVMissions : ModuleRules
{
	public FPVMissions(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine", "InputCore", "EnhancedInput", "Slate", "SlateCore", "FpvCore" });
		// DirectInput, to read RC radios over USB: all 8 axes and the switches sent as buttons (FpvRadio.cpp)
		if (Target.Platform == UnrealTargetPlatform.Win64) PublicSystemLibraries.AddRange(new string[] { "dinput8.lib", "dxguid.lib" });
	}
}

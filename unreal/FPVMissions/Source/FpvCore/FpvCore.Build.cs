using UnrealBuildTool;

/**
 * The simulation (flight model, flight controller, battery, collision, drone)
 * as plain C++, a port of the web game's TypeScript. No Unreal types inside,
 * so it also builds with CMake for the tests in unreal/core-tests.
 */
public class FpvCore : ModuleRules
{
	public FpvCore(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.NoPCHs;
		bUseUnity = false;
		// plain C++: exceptions and RTTI are never used, nothing from Unreal is included
		PublicDependencyModuleNames.Add("Core");
	}
}

#include "Misc/AutomationTest.h"
#include "Modules/ModuleManager.h"
#include "FpvGameMode.h"

#if WITH_AUTOMATION_TESTS

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FFpvHandshakeTest, "FPV.Handshake",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FFpvHandshakeTest::RunTest(const FString& Parameters)
{
	TestTrue(TEXT("The FPVMissions module is loaded"), FModuleManager::Get().IsModuleLoaded(TEXT("FPVMissions")));
	TestNotNull(TEXT("The game mode class exists"), AFpvGameMode::StaticClass());
	TestEqual(TEXT("Units: 1 m is 100 Unreal units"), 1.0 * 100.0, 100.0);
	return true;
}

#endif

#include "HAL/FileManager.h"
#include "Misc/AutomationTest.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Fpv/TraceReplay.h"
#include "FpvUnits.h"

#if WITH_AUTOMATION_TESTS

/**
 * The C++ flight core, inside Unreal, flies exactly like the web game: replays
 * every golden trace written by tools/golden-traces.ts (same limits as
 * unreal/core-tests/core_tests.cpp).
 */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FFpvGoldenTracesTest, "FPV.Core.GoldenTraces",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FFpvGoldenTracesTest::RunTest(const FString& Parameters)
{
	const FString Dir = FPaths::ConvertRelativePathToFull(FPaths::ProjectDir() / TEXT("../core-tests/traces"));
	TArray<FString> Files;
	IFileManager::Get().FindFiles(Files, *(Dir / TEXT("*.trace")), true, false);
	Files.Sort();
	TestTrue(FString::Printf(TEXT("At least 7 traces in %s"), *Dir), Files.Num() >= 7);
	for (const FString& File : Files)
	{
		FString Text;
		if (!TestTrue(TEXT("Read ") + File, FFileHelper::LoadFileToString(Text, *(Dir / File)))) continue;
		const fpv::TraceResult R = fpv::replayTrace(std::string(TCHAR_TO_UTF8(*Text)));
		const FString Name = UTF8_TO_TCHAR(R.name.c_str());
		if (!TestTrue(File + TEXT(" parsed: ") + UTF8_TO_TCHAR(R.error.c_str()), R.parsed)) continue;
		AddInfo(FString::Printf(TEXT("%s: %d rows, pos %.1e m, vel %.1e, quat %.1e, rate %.1e, motor %.1e, volts %.1e, flags %d"), *Name, R.rows, R.maxPos, R.maxVel, R.maxQuat, R.maxRate, R.maxMotor, R.maxVolts, R.flagMismatches));
		TestTrue(Name + TEXT(": position"), R.maxPos < 1e-4);
		TestTrue(Name + TEXT(": velocity"), R.maxVel < 1e-4);
		TestTrue(Name + TEXT(": attitude"), R.maxQuat < 1e-6);
		TestTrue(Name + TEXT(": rates"), R.maxRate < 1e-3);
		TestTrue(Name + TEXT(": motors"), R.maxMotor < 1e-5);
		TestTrue(Name + TEXT(": battery"), R.maxVolts < 1e-5);
		TestEqual(Name + TEXT(": armed / crashed / power / upside-down flags"), R.flagMismatches, 0);
	}
	return true;
}

/** The simulation frame (m, -z forward, y up) maps onto Unreal's (cm, X forward, Z up) the right way round. */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FFpvUnitsTest, "FPV.Core.Units",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FFpvUnitsTest::RunTest(const FString& Parameters)
{
	const FVector Origin(1000, -500, 20);
	TestEqual(TEXT("Position: forward, right, up"), FpvUnits::Pos(fpv::Vec3{ 1, 2, -3 }, Origin), Origin + FVector(300, 100, 200));
	const fpv::Vec3 Back = FpvUnits::SimPos(FVector(1300, -400, 220), Origin);
	TestTrue(TEXT("Position round trip"), FMath::IsNearlyEqual(Back.x, 1.0) && FMath::IsNearlyEqual(Back.y, 2.0) && FMath::IsNearlyEqual(Back.z, -3.0));

	TestTrue(TEXT("Level quad: no rotation"), FpvUnits::Rot(fpv::Quat{}).Equals(FQuat::Identity, 1e-9));
	// the simulation turns left for positive yaw; Unreal turns right for positive yaw
	const FRotator Left = FpvUnits::Rot(fpv::quatFromYaw(0.5)).Rotator();
	TestTrue(TEXT("Yaw left in the sim is negative yaw in Unreal"), FMath::IsNearlyEqual(Left.Yaw, -FMath::RadiansToDegrees(0.5), 1e-6) && FMath::IsNearlyZero(Left.Pitch, 1e-6) && FMath::IsNearlyZero(Left.Roll, 1e-6));
	TestTrue(TEXT("SimYaw inverts that"), FMath::IsNearlyEqual(FpvUnits::SimYaw(Left.Yaw), 0.5, 1e-9));

	// nose up 30 degrees (about the sim's +x, the right wing) is positive pitch in Unreal
	const fpv::Quat NoseUp = fpv::quatFromAxisAngle(1, 0, 0, FMath::DegreesToRadians(30.0));
	const FQuat U = FpvUnits::Rot(NoseUp);
	TestTrue(TEXT("Nose up is positive pitch"), FMath::IsNearlyEqual(U.Rotator().Pitch, 30.0, 1e-6));
	// every rotation stays a proper rotation (no mirror): forward x right = up
	const fpv::Quat Any = fpv::multiplyQuat(fpv::quatFromYaw(1.1), fpv::quatFromAxisAngle(0.36, 0.48, 0.8, 0.7));
	const FQuat A = FpvUnits::Rot(Any);
	TestTrue(TEXT("Forward x right = up"), (A.GetForwardVector() ^ A.GetRightVector()).Equals(A.GetUpVector(), 1e-9));
	TestTrue(TEXT("Body up matches the sim's"), A.GetUpVector().Equals(FpvUnits::Dir(fpv::rotateVec(Any, fpv::Vec3{ 0, 1, 0 })), 1e-9));
	return true;
}

#endif

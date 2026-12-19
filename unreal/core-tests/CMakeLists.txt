# Builds the FpvCore simulation without Unreal and checks it against the
# web game's golden traces. Works on Linux, macOS and Windows (MSVC).
#
#   cmake -S unreal/core-tests -B build/core-tests
#   cmake --build build/core-tests --config Release
#   ctest --test-dir build/core-tests -C Release --output-on-failure
cmake_minimum_required(VERSION 3.16)
project(FpvCoreTests CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(CORE ${CMAKE_CURRENT_SOURCE_DIR}/../FPVMissions/Source/FpvCore)
file(GLOB CORE_SOURCES ${CORE}/Private/Fpv/*.cpp)
add_library(fpvcore STATIC ${CORE_SOURCES})
target_include_directories(fpvcore PUBLIC ${CORE}/Public)
if(MSVC)
  target_compile_options(fpvcore PRIVATE /W4 /WX /utf-8)
else()
  target_compile_options(fpvcore PRIVATE -Wall -Wextra -Wshadow -Werror)
endif()

add_executable(core_tests core_tests.cpp)
target_link_libraries(core_tests PRIVATE fpvcore)
if(MSVC)
  target_compile_options(core_tests PRIVATE /utf-8)
endif()
enable_testing()
add_test(NAME core_tests COMMAND core_tests ${CMAKE_CURRENT_SOURCE_DIR}/traces)

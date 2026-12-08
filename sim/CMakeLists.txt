cmake_minimum_required(VERSION 3.16)
project(rove_sim CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# Engine-independent simulation core. The sources live in the Unreal project
# (unreal/RoveRacing/Source/RoveSim) so there is exactly one copy; this CMake build
# compiles them headless for tests and tuning.
set(ROVE_SIM_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../unreal/RoveRacing/Source/RoveSim)
add_library(rove_sim STATIC
  ${ROVE_SIM_DIR}/Private/track.cpp ${ROVE_SIM_DIR}/Private/tyres.cpp ${ROVE_SIM_DIR}/Private/car.cpp
  ${ROVE_SIM_DIR}/Private/ai.cpp ${ROVE_SIM_DIR}/Private/pit.cpp ${ROVE_SIM_DIR}/Private/race.cpp
  ${ROVE_SIM_DIR}/Private/damage.cpp ${ROVE_SIM_DIR}/Private/race_control.cpp ${ROVE_SIM_DIR}/Private/rules.cpp
  ${ROVE_SIM_DIR}/Private/weather.cpp)
target_include_directories(rove_sim PUBLIC ${ROVE_SIM_DIR}/Public)
if(MSVC)
  target_compile_options(rove_sim PRIVATE /W4)
else()
  target_compile_options(rove_sim PRIVATE -Wall -Wextra -Wno-unused-parameter)
endif()

add_executable(track_dump tests/track_dump.cpp)
target_link_libraries(track_dump rove_sim)
add_executable(race_sim tests/race_sim.cpp)
target_link_libraries(race_sim rove_sim)
add_executable(crash_test tests/crash_test.cpp)
target_link_libraries(crash_test rove_sim)
add_executable(trace tests/trace.cpp)
target_link_libraries(trace rove_sim)
add_executable(trace2 tests/trace2.cpp)
target_link_libraries(trace2 rove_sim)

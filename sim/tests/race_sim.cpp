// Headless race: prints pit stops, incidents and the classification.
// usage: race_sim [laps] [easy|normal|hard] [wear off|real|race] [seed] [sim|arcade]
#include <cstdio>
#include <cstdlib>
#include <string>
#include "rove/race.h"

using namespace rove;

int main(int argc, char** argv) {
  RaceSettings s;
  s.laps = argc > 1 ? std::atoi(argv[1]) : 4;
  s.difficulty = argc > 2 ? argv[2] : "normal";
  s.wear = argc > 3 ? argv[3] : "race";
  s.seed = argc > 4 ? (uint32_t)std::atoi(argv[4]) : 11;
  s.physics = argc > 5 ? argv[5] : "sim";
  Track track;
  Race race(track, s);
  printf("wearMult %.2f\n", race.wearMult);
  race.start();
  const double dt = 1.0 / 120;
  double t = 0;
  int walls = 0, hits = 0, strong = 0, respawns = 0;
  auto running = [&] { for (Car* c : race.cars) if (!c->finished) return true; return false; };
  while (t < s.laps * 110 && running()) {
    Controls pc{};
    if (!race.player->finished) pc = race.player->ai->control(dt, race.cars, AIDriver::Mode::Race);
    race.step(dt, pc);
    t += dt;
    for (const RaceEvent& e : race.drainEvents()) {
      switch (e.type) {
        case RaceEvent::Type::PitIn:
          printf("%.1fs %s PIT IN  lap %d tyres %s wear %.0f%% dmg %.2f\n", t, e.car->code.c_str(), e.car->lapsDone + 1,
                 compoundInfo(e.car->tyres.compound).id, std::min(e.car->tyres.wearF, e.car->tyres.wearR) * 100, e.car->damage);
          break;
        case RaceEvent::Type::PitOut:
          printf("%.1fs %s PIT OUT -> %s (%.1fs stationary)\n", t, e.car->code.c_str(), compoundInfo(e.compound).id, e.time);
          break;
        case RaceEvent::Type::Wall: walls++; break;
        case RaceEvent::Type::CarHit: hits++; if (e.strength > 6) strong++; break;
        case RaceEvent::Type::Respawn: respawns++; break;
        default: break;
      }
    }
  }
  printf("sim time %.1f walls %d car %d strong %d respawn %d\n", t, walls, hits, strong, respawns);
  for (const RaceResult& r : race.results()) {
    printf("%d %s %s best %.2f stops %d ", r.pos, r.car->code.c_str(), r.finished ? std::to_string(r.time).substr(0, 6).c_str() : "DNF",
           r.bestLap > 1e17 ? 0.0 : r.bestLap, r.stops);
    for (size_t i = 0; i < r.tyres.size(); i++) printf("%s%s", i ? ">" : "", compoundInfo(r.tyres[i]).id);
    printf(" laps");
    for (double l : r.car->lapTimes) printf(" %.1f", l);
    printf("\n");
  }
}

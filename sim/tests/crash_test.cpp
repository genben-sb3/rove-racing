// Forced crash scenario, same output as web/tools/crash-test.mjs (for parity checks).
// usage: crash_test [laps] [crashAt s] [steer] [seed]
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>

#include "rove/race.h"

using namespace rove;

static std::string fx2(double v) { char b[32]; snprintf(b, sizeof b, "%.2f", v); return b; }
static std::string num(double v) {  // JS +x.toFixed(2) -> shortest number
  char b[32]; snprintf(b, sizeof b, "%.2f", v);
  std::string s = b;
  while (s.find('.') != std::string::npos && (s.back() == '0' || s.back() == '.')) { bool dot = s.back() == '.'; s.pop_back(); if (dot) break; }
  return s;
}

int main(int argc, char** argv) {
  const int laps = argc > 1 ? atoi(argv[1]) : 5;
  const double crashAt = argc > 2 ? atof(argv[2]) : 30, crashSteer = argc > 3 ? atof(argv[3]) : 1;
  const uint32_t seed = argc > 4 ? (uint32_t)atoi(argv[4]) : 11;
  const bool manual = argc > 5 && std::string(argv[5]) == "manual";   // player drives a manual gearbox (fixed shift policy)
  const std::string trackId = argc > 6 ? argv[6] : "park";
  const std::string weather = argc > 7 ? argv[7] : "dry";
  const std::string setupArg = argc > 8 && std::string(argv[8]) != "-" ? argv[8] : "";   // "wing,bias,gearing,ride" ("-" = none)
  const std::string physics = argc > 9 ? argv[9] : "sim";   // sim | arcade
  RaceSettings s;
  s.laps = laps; s.difficulty = "normal"; s.teamId = "vortex"; s.seed = seed; s.wear = "race";
  s.gearbox = manual ? "manual" : "auto";
  s.weather = weather;
  s.physics = physics;
  if (argc > 10 && std::string(argv[10]) == "perf")
    s.teamPerf = {{"aurum", 1.04, 1.03, 1.05}, {"vortex", 1.02, 1.04, 1.0}, {"phantom", 0.97, 0.98, 0.96}};
  if (!setupArg.empty()) sscanf(setupArg.c_str(), "%d,%d,%d,%d", &s.setup.wing, &s.setup.brakeBias, &s.setup.gearing, &s.setup.ride);
  Track track(trackId);
  Race race(track, s);
  race.start();
  const double dt = 1.0 / 120;
  double t = 0;
  race.aiControlHook = [&](Car& c, Controls& ctl) {
    if (c.code == "OKA" && t > crashAt && t < crashAt + 1.5) { ctl.steer = crashSteer; ctl.throttle = 1; ctl.brake = 0; }
  };
  std::map<std::string, int> drsSteps;
  std::vector<std::string> drsOrder;
  double scSeen = 0, vscSeen = 0;
  size_t maxDebris = 0;
  Car* P = race.player;
  auto running = [&] { for (Car* c : race.cars) if (!c->finished && !c->retired) return true; return false; };
  while (t < laps * 120 && running()) {
    Controls pc{};
    if (!P->finished && !P->retired) pc = P->ai->control(dt, race.cars, AIDriver::Mode::Race);
    if (manual) { pc.shiftUp = P->rpmNorm > 0.95; pc.shiftDown = P->rpmNorm < 0.45 && P->manualGear > 1 && P->brake > 0.3; }
    race.step(dt, pc);
    t += dt;
    for (Car* c : race.cars) if (c->drsOpen) { if (!drsSteps.count(c->code)) drsOrder.push_back(c->code); drsSteps[c->code]++; }
    if (race.rc.scCar) scSeen += dt;
    if (race.rc.vsc) vscSeen += dt;
    maxDebris = std::max(maxDebris, race.rc.debris.size());
    for (const RaceMessage& m : race.rc.messages) printf("%.1fs RC: %s\n", t, m.text.c_str());
    race.rc.messages.clear();
    for (const RaceEvent& e : race.drainEvents()) {
      const Car* c = e.car;
      switch (e.type) {
        case RaceEvent::Type::Part: printf("%.1fs %s LOST %s\n", t, c->code.c_str(), e.part.c_str()); break;
        case RaceEvent::Type::Retire: printf("%.1fs %s RETIRED (%s)\n", t, c->code.c_str(), e.reason.c_str()); break;
        case RaceEvent::Type::Puncture: printf("%.1fs %s PUNCTURE wheel %d (debris)\n", t, c->code.c_str(), e.wheel); break;
        case RaceEvent::Type::Wall:
          if (e.strength > 8) {
            const Damage& d = c->dmg;
            printf("%.1fs %s hits wall %.1f m/s  dmg {\"wl\":\"%s\",\"wr\":\"%s\",\"r\":\"%s\",\"f\":\"%s\",\"s\":[\"%s\",\"%s\",\"%s\",\"%s\"],\"p\":[%s,%s,%s,%s]}\n",
                   t, c->code.c_str(), e.strength, fx2(d.wingL).c_str(), fx2(d.wingR).c_str(), fx2(d.rear).c_str(), fx2(d.floor).c_str(),
                   fx2(d.susp[0]).c_str(), fx2(d.susp[1]).c_str(), fx2(d.susp[2]).c_str(), fx2(d.susp[3]).c_str(),
                   num(d.punct[0]).c_str(), num(d.punct[1]).c_str(), num(d.punct[2]).c_str(), num(d.punct[3]).c_str());
          }
          break;
        case RaceEvent::Type::CarHit:
          if (e.strength > 6) printf("%.1fs contact %s-%s %.1f m/s (%s %.1f)\n", t, e.car->code.c_str(), e.other->code.c_str(), e.strength, e.culprit->code.c_str(), e.blame);
          break;
        case RaceEvent::Type::Penalty: printf("%.1fs %s PENALTY %ss %s\n", t, c->code.c_str(), num(e.seconds).c_str(), e.reason.c_str()); break;
        case RaceEvent::Type::GiveBack: printf("%.1fs %s GIVE BACK %s\n", t, c->code.c_str(), e.other->code.c_str()); break;
        case RaceEvent::Type::PlaceReturned: printf("%.1fs %s RETURNED %s\n", t, c->code.c_str(), e.other->code.c_str()); break;
        case RaceEvent::Type::PitIn: {
          const bool p = c->dmg.punct[0] > 0 || c->dmg.punct[1] > 0 || c->dmg.punct[2] > 0 || c->dmg.punct[3] > 0;
          printf("%.1fs %s PIT IN  dmg %.2f punct %s\n", t, c->code.c_str(), c->damage, p ? "true" : "false");
          break;
        }
        case RaceEvent::Type::PitOut: printf("%.1fs %s PIT OUT %s %.1fs %s\n", t, c->code.c_str(), compoundInfo(e.compound).id, e.time, e.repaired ? "+repair" : ""); break;
        default: break;
      }
    }
  }
  printf("time %.1f  SC %.1fs  VSC %.1fs  maxDebris %zu\n", t, scSeen, vscSeen, maxDebris);
  printf("DRS open seconds {");
  for (size_t i = 0; i < drsOrder.size(); i++) printf("%s %s: %s", i ? "," : "", drsOrder[i].c_str(), num(drsSteps[drsOrder[i]] * dt).c_str());
  printf(" }\n");
  for (const RaceResult& r : race.results()) {
    printf("%d %s ", r.pos, r.car->code.c_str());
    if (r.finished) printf("%.2f", r.time); else printf("DNF (%s)", r.reason.c_str());
    printf(" stops %d ", r.stops);
    for (size_t i = 0; i < r.tyres.size(); i++) printf("%s%s", i ? ">" : "", compoundInfo(r.tyres[i]).id);
    printf(" dmg %.2f\n", r.car->damage);
  }
  if (manual) printf("player gear %d best %.3f\n", P->manualGear, P->bestLap > 1e17 ? INFINITY : P->bestLap);
}

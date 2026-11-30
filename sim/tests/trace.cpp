#include <cstdio>
#include "rove/race.h"
using namespace rove;
int main() {
  RaceSettings s; s.laps = 5; s.difficulty = "normal"; s.teamId = "vortex"; s.seed = 11; s.wear = "race";
  Track track; Race race(track, s); race.start();
  const double dt = 1.0 / 120; double t = 0; int n = 0; Car* P = race.player;
  while (t < 600) {
    Controls pc{}; if (!P->finished) pc = P->ai->control(dt, race.cars, AIDriver::Mode::Race);
    race.step(dt, pc); t += dt; n++; race.drainEvents(); race.rc.messages.clear();
    printf("%d", n);
    for (size_t i = 0; i < race.cars.size(); i++) { Car* c = race.cars[i];
      printf("%s %s %.17g %.17g %.17g %.17g %.17g %.17g %.17g %.17g", i ? " |" : "", c->code.c_str(), c->x, c->vx, c->yawRate, c->tyres.wearR, c->tyres.tempR, c->throttle, c->brake, c->steer); }
    printf("\n");
  }
}

#include <cstdio>
#include "rove/race.h"
using namespace rove;
int main() {
  RaceSettings s; s.laps = 5; s.difficulty = "normal"; s.teamId = "vortex"; s.seed = 11; s.wear = "race";
  Track track; Race race(track, s); race.start();
  const double dt = 1.0 / 120; Car* P = race.player;
  for (int n = 1; n <= 27; n++) {
    race.step(dt, P->ai->control(dt, race.cars, AIDriver::Mode::Race)); race.drainEvents();
    Car* c = nullptr; for (Car* x : race.cars) if (x->code == "KOW") c = x;
    printf("%d x=%.17g z=%.17g vx=%.17g vz=%.17g heading=%.17g yawRate=%.17g steer=%.17g throttle=%.17g brake=%.17g hb=%.17g drs=%.17g axF=%.17g fuel=%.17g tow=%.17g accelLong=%.17g accelLat=%.17g speedCap=%.17g tF=%.17g tR=%.17g wF=%.17g\n",
      n, c->x, c->z, c->vx, c->vz, c->heading, c->yawRate, c->steer, c->throttle, c->brake, c->hb, c->drs, c->axF, c->fuel, c->tow, c->accelLong, c->accelLat, c->speedCap, c->tyres.tempF, c->tyres.tempR, c->tyres.wearF);
  }
}

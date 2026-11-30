#include <cstdio>
#include "rove/track.h"
int main() {
  rove::Track t;
  double vs = 0; for (double v : t.line.speed) vs += v;
  double lap = 0; for (int i = 0; i < t.N; i++) lap += t.line.seg[i] / t.line.speed[i];
  int curbs = 0, gravel = 0, pit = 0; for (int i = 0; i < t.N; i++) { curbs += t.curbL[i] + t.curbR[i]; gravel += t.gravelL[i] > 0; pit += t.pitActive[i]; }
  printf("N %d length %.9f lineLen %.9f speedSum %.9f idealLap %.9f curbs %d gravel %d pit %d\n", t.N, t.length, t.line.length, vs, lap, curbs, gravel, pit);
  for (int i : {0, 100, 500, 1000}) printf("p%d %.9f %.9f off %.9f spd %.9f barR %.6f\n", i, t.cx[i], t.cz[i], t.line.off[i], t.line.speed[i], t.barR[i]);
  auto q = t.query(305.3, 12.7, -1); printf("q i %d s %.9f d %.9f surf %s\n", q.i, q.s, q.d, rove::surfaceName(t.surface(q)));
  auto g = t.gridSlot(5); printf("grid5 %.9f %.9f %.9f\n", g.x, g.z, g.heading);
}

// Prints a few samples of a circuit (default park) for a JS/C++ comparison: node web/tools/track-dump.mjs <id>
#include <cstdio>
#include "rove/track.h"
int main(int argc, char** argv) {
  rove::Track t(argc > 1 ? argv[1] : "park");
  for (int i : {0, 100, 300, 500, 700, 900, 1100, 1290}) {
    if (i >= t.N) break;
    printf("%d %.17g %.17g %.17g %.17g %.9g %.17g %.17g\n", i, t.h[i], t.slope[i], t.vk[i], t.hw[i], t.barL[i], t.line.off[i], t.line.speed[i]);
  }
  printf("N %d L %.17g\n", t.N, t.length);
}

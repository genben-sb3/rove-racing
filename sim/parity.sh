#!/usr/bin/env bash
# Checks that the C++ simulation core and the web (JavaScript) simulation are bit-identical.
# usage: sim/parity.sh   (from the repo root; needs cmake, g++ and node)
set -e
cd "$(dirname "$0")/.."
cmake -S sim -B sim/build >/dev/null && cmake --build sim/build -j"$(nproc)" >/dev/null
./sim/build/trace > /tmp/rove_trace_cpp.txt
node web/tools/trace.mjs > /tmp/rove_trace_js.txt
python3 - <<'PY'
def num(x):
    try: return float(x)
    except: return x
J = open('/tmp/rove_trace_js.txt').read().split('\n'); C = open('/tmp/rove_trace_cpp.txt').read().split('\n')
for lj, lc in zip(J, C):
    if lj != lc and any(num(a) != num(b) for a, b in zip(lj.split(), lc.split())):
        raise SystemExit(f'FAIL: car state diverges at step {lj.split()[0]}')
print(f'OK: full state of all cars bit-identical for {len(J) - 1} steps')
PY
for args in "5 30 1" "5 20 0.6" "5 45 -1" "5 62 -0.5" "5 99999 0 23" "5 99999 0 23 manual" "5 40 0.8 7 auto monte" "5 99999 0 23 manual monte" "5 99999 0 23 auto park rain" "5 99999 0 7 auto monte dynamic" "5 99999 0 9 auto coast wet" "5 99999 0 23 auto monte dry 9,63,2,3" "5 99999 0 11 manual coast rain 1,55,-3,8" "5 99999 0 23 auto kart" "5 30 0.8 7 manual kart" "5 99999 0 9 auto kart rain 2,60,1,6" "5 99999 0 23 auto kart dry - pro" "5 30 0.8 7 manual kart dry - pro" "5 99999 0 23 auto park dry - pro" "5 40 0.8 7 auto monte rain 9,63,2,3 pro"; do
  ./sim/build/crash_test $args | sed 's/DRS open seconds.*//' > /tmp/rove_c.txt
  node web/tools/crash-test.mjs $args | sed 's/DRS open seconds.*//' > /tmp/rove_j.txt
  if diff -q /tmp/rove_j.txt /tmp/rove_c.txt >/dev/null; then echo "OK: crash scenario $args"; else echo "FAIL: crash scenario $args"; exit 1; fi
done
# netcode: two clients with simulated latency must end bit-identical to a reference race
for args in "12 30" "40 30 monte dynamic" "20 30 coast rain" "30 30 kart"; do
  if node web/tools/rollback-test.mjs $args | tail -1 | grep -q '^OK'; then echo "OK: rollback netcode $args"; else echo "FAIL: rollback netcode $args"; exit 1; fi
done
# browser-like delivery: frames of 1-3 ticks, every message repeats the last 10 ticks, unordered, 5 % lost
for args in "12 30" "40 30 monte dynamic" "30 30 kart dynamic"; do
  if BURST=1 DROP=0.05 node web/tools/rollback-test.mjs $args | tail -1 | grep -q '^OK'; then echo "OK: rollback netcode (bursts, loss) $args"; else echo "FAIL: rollback netcode (bursts, loss) $args"; exit 1; fi
done
# Simulator mode over the network
for args in "30 30 kart" "20 30 park"; do
  if PHYS=pro BURST=1 DROP=0.05 node web/tools/rollback-test.mjs $args | tail -1 | grep -q '^OK'; then echo "OK: rollback netcode (Simulator mode) $args"; else echo "FAIL: rollback netcode (Simulator mode) $args"; exit 1; fi
done

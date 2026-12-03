# Mobile improvements stay outside the Simulation

Making the phone version feel better is done only by shaping the Control State (Input Assists, touch mapping), presentation and UI, never by changing the Simulation. The Simulation must stay bit-identical between JS and C++, and tuning it for one device would break that and diverge from the Unreal version. Changes that do belong in the Simulation (AI opponents, slipstream strength, tyre compound differences) are handled as their own piece of work that updates JS and C++ together.

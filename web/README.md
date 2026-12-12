# Rove Racing — browser open-wheel racing

A complete, playable open-wheel racing game built with **Three.js** and plain JavaScript/CSS.
All team names, liveries, emblems, sponsors and drivers are original/fictional.

**Play online:** https://genben-sb3.github.io/rove-racing/ (every push to `main` goes live; the title screen shows the version).

**Take it with you:** on the title screen, *Download* saves the whole game as one HTML file (open it in any browser, no internet needed); *Install app* (Chrome / Edge / Android) puts it on the home screen. The online version also works offline after the first visit and picks up a new version on the next start, never during a race. Multiplayer needs internet.

## Multiplayer

Title screen → **Multiplayer**. One player creates a room and passes on the 5-letter code, the others join with it (2–8 drivers, the AI fills the grid). Works over the internet and in the same Wi-Fi.

- The host's title screen decides circuit, laps, opponents, weather and tyre wear; everyone keeps their own team, driver aids, gearbox and start tyres.
- Every client runs the whole race itself: the simulation is deterministic, so only the drivers' inputs travel (WebRTC data channel, PeerJS cloud for finding each other). Rollback netcode keeps your own car instant; other cars are predicted and corrected. The host compares state hashes every second.
- No pause in multiplayer: while the pause or pit menu is open, the car's own AI drives it as an **autopilot** (its controls go out like the driver's inputs, so every client simulates the same); the menus stay see-through so the race is visible. Pit choices (tyres, repairs, box call) reach the shared race at once as commands, so with a box call the autopilot drives into the pit lane while the menu is still open; *Discard changes* sends the old plan back.
- Everybody sends a heartbeat every second; a driver silent for 8 s has left and the AI takes over that car. A driver who is still connected but keeps the others waiting (frozen or background tab, very slow device) is shown as „WAITING FOR …“ and after 6 s handed to the AI too; their own screen says so and keeps showing the same race. If the host leaves, the race ends for everybody and the guests return to the menu.
- Inputs travel once per frame (all ticks of that frame in one message) on a second, unordered data channel, so a lost packet no longer holds up the ones behind it; every message repeats the last 10 ticks, which fills such a gap with the next packet. Slow frames are caught up in real time (up to a quarter second), so a slow PC no longer falls behind and makes the others wait. The input delay is chosen from the lobby pings (25 ms on a good connection, up to 58 ms on a slow one), and when a late input moves another car, its model slides to the corrected spot in about 0.1 s instead of jumping.
- Hard networks (some mobile carriers, strict company Wi-Fi) may need a TURN relay: store it in the browser console as `localStorage.setItem('rove.turn.v1', JSON.stringify({ urls: 'turn:host:3478', username: '…', credential: '…' }))`.
- Tests: `node tools/rollback-test.mjs` (two clients with simulated latency, also part of `sim/parity.sh`) and `node tools/e2e/multiplayer.mjs` (two headless browsers over the real network).

## Run it

Requires Node.js 18+.

```bash
npm install
npm run dev        # open the printed URL (http://localhost:5173)
```

Or build a single self-contained file and open it directly (double-click works, no server needed):

```bash
npm run build      # produces dist/index.html
```

## Controls

| Key | Action |
|---|---|
| W / ↑ | Accelerate |
| S / ↓ | Brake, then reverse |
| A / ← , D / → | Steer |
| Space | Handbrake (drift) |
| E / Q (or RB / LB) | Shift up / down (manual gearbox, Options) |
| C | Cycle camera: Chase → Far chase → Hood → Cockpit |
| R | Reset onto the track (if stuck) |
| Esc / P | Pause |
| M | Mute |

### Modes, aids & progression

- **Tracks**: *Rove Park* (3.7 km, technical, parkland with forest and mountains), *Vela Coast* (4.1 km, fast and flowing, long straights; sea and beach beyond the back straight, pier, lighthouse, boats, palms, rocks, blue-white curbs, TecPro barriers, white paddock buildings) and *Monte Rove* (3.9 km, hardcore: 58 m of elevation change with a downhill braking zone into a tight first corner, climbing esses, a blind crest, a chicane at the bottom of the hill, a narrow double-apex and a mountain sector; track 18 % narrower outside the pit straight, half the run-off, hardest tyre nomination, abrasive asphalt; alpine scenery with snow-capped mountains). Each circuit profile in `tracks.js` carries the layout, DRS zones, medals, tyre nomination, scenery theme, height profile (keypoints, smooth S-curves), width and run-off scale. Records, ghosts and medal times are kept per track.
- **Hazards** (per circuit, in the simulation): oil, dirt and bumps reduce grip, crosswind pushes the car sideways, boulders are solid obstacles, wall sections have no run-off, wet stretches stay wet, fog zones and a rock tunnel limit the view. Warning boards stand before each one. Monte Rove has the full set, Vela Coast a sea breeze and sand.
- **Weather** (title screen: Dry, Changeable, Rain, Wet track): rain soaks the road sample by sample, the racing line dries first, hot circuits dry faster. Intermediates suit a damp track, full wets standing water; slicks lose up to 60 % grip and aquaplane at speed. The AI changes tyres when the weather turns; the HUD shows rain, forecast and how wet the road is under you. Each circuit has its own temperature (Vela Coast 38 °C, Rove Park 32 °C, Monte Rove 21 °C), which moves the tyre windows and the drying.
- **Opponents**: Rookie, Pro, Champion and **World Class** (the fastest the AI drives cleanly: about 0.5–1 s a lap quicker than Champion, the whole grid close together).
- **Cornering**: the tyre keeps about 89 % of its grip when it slides past the peak (a slide can be caught instead of turning into a spin), and the stability assist (on by default) catches a stepping-out rear earlier and harder. A car 8 % too fast into the corners slides about a third as long as before.
- **Tyres**: the tread temperature reacts within seconds: corners heat it, a long straight cools it by 10–25 °C. Race wear (the default) lets a medium set last about 1.6 race distances (soft ~90 %, hard much longer) and is scaled at most 5× for short races, so one slide no longer eats a set.
- **Pit-stop menu** (B, the BOX button on the HUD or the pause menu): pick any of the five tyres with the expected stint length, choose whether to repair the front and / or rear wing (with the time each costs), and ask for the box call. Leaving damage on saves time in the pits.
- **Problem Report** („Report a problem“ in the pause menu and the multiplayer lobby, or the prompt after an error): opens a pre-filled GitHub issue with version, device, browser, GPU, network type, settings, race and multiplayer statistics (rollbacks, stalls, desyncs, pings), a frame-rate history and the last errors. You add a sentence and submit it (needs a GitHub account). Nothing is sent automatically; no names or room codes are included.
- **Skins** (title screen): car paint (11 presets, own colours, 6 patterns, gloss / matte / metallic / chrome), driver (helmet colours and design, race suit, also in the cockpit view) and wheels (rim colour and finish). Tyre sidewalls keep the compound colours. Visual only; other players see your skin in multiplayer.
- **Owner mode**: the admin panel and the Signature skin (holographic paint) only unlock on a device opened once with `?owner=<code>` (`?owner=off` locks it again). Only a hash of the code is in the source.
- **Admin panel** (owner only; F8 or „Admin“ in the pause menu, single player only): fly (keyboard WASD / Space / Shift, or the normal driving controls plus ▲▼ buttons on touch screens), super speed, light car, perfect tyres, invincible, opponent pace / freeze / retire, teleport, slow motion / fast forward, event log, telemetry and JSON export. Using any cheat marks the session: no lap records, ghosts or career stats are saved. Off in multiplayer.
- **Resume countdown**: after a pause the race restarts with a 3-second countdown; pausing again during it is possible.
- **Hills** live in the simulation (JS and C++ alike): gravity pulls along the gradient, crests take load off the tyres and compressions add it (grip follows), the AI's speed profile and brake-distance estimate know both, cameras, scenery and effects follow the road height.
- **Career** (title screen → Career): your own driver (name, number) climbs three series — Rove Junior Series (Rookie opponents, 3 laps), Rove Formula 2 (Pro, 4 laps), Rove Grand Prix (Champion, 5 laps). A season is every circuit in a shuffled order with its own weather. You start in one of the two weakest teams; each team sets a target position per race (top team P1 ... last team P7), beating or missing it moves your reputation (counts more in higher series). Top 3 in the championship are promoted; at the end of a season teams whose reputation bar you clear make offers. Teams differ in the pace of their drivers (top team's drivers a little faster); your own car is the same in every team. Saved in the browser; career history, wins, podiums and titles on the career card.
- **Career story** (`story.js`): every series is a chapter (The Outsider, The Rivalry, The Crown). A **rival** (one of the AI drivers, a little quicker than their team) climbs the series with you; head-to-head score on the career card. An **inbox** collects messages from your team boss, race engineer Ines Varga, the rival, the press and the fans after every race and season. Every weekend has **three goals**: the team target plus two bonus goals (finish ahead of the rival, gain 3 places, fastest lap, clean race, no flashbacks, podium, tyre saving), each worth reputation and fans; about every other round a **weekend event** changes things (gearbox change: start from the back, sponsor showcase: front row, grudge match: the rival beside you, reverse grid by the standings, storm warning, big crowd: double rewards). **Milestones** (first podium, first win, win from P6 or lower, rain master, perfect weekend, flawless win, rival beaten 5 times, 50k fans, 10 wins). Seasons have 6 rounds (every circuit twice); a bad day costs at most 8 reputation.
- **Flashback** (single player, F / Backspace, gamepad Back, ⏪ on the HUD): rewinds the race about 4 s, three times per race (not in time trial, qualifying or multiplayer). The race is saved twice a second with the same snapshots the multiplayer rollback uses.
- **Championship**: one race on every circuit; team, opponents' level and race length are fixed at the start of the season. Points 25-18-15-12-10-8-6-4-2-1, driver and team standings after every round (saved in the browser).
- **Qualifying** (race and championship): three timed laps alone on soft tyres (rain tyres when wet), track limits do not count (every lap stands); the AI drivers then set their laps and the grid is sorted by time.
- **Car setup** (title screen): wing level, brake bias, gearing, suspension, per circuit. **Auto setup** drives about 25 simulated laps with the AI on this circuit, weather and tyres and keeps the fastest setup (e.g. Rove Park: full wing, about 2.5 s a lap; Vela Coast: low wing, long gears). It can run before every race; results are cached per circuit and conditions. In multiplayer every driver races with their own setup.
- **Time trial**: you alone on track, endless laps. Your best lap is saved and replayed as a translucent **ghost**. Medals per track (Rove Park: Gold 1:09.5, Silver 1:13.5, Bronze 1:19.0; Vela Coast: Gold 1:03.0, Silver 1:06.5, Bronze 1:11.5; Monte Rove: Gold 1:12.5, Silver 1:16.5, Bronze 1:22.5).
- **Gearbox** (Options): automatic, or manual with E / Q, paddles RB / LB on a gamepad. In manual the engine pulls weakly below the gear's working band and hits the limiter at the top; a downshift that would over-rev is refused.
- **DRS** opens by itself whenever race control allows it (from lap 2, within 1 s of the car ahead at the detection point, not under yellow / VSC / SC) and closes when you brake.
- **Cockpit view** (`cockpit.js`): real-world steering wheel with carbon body, suede grips, LCD (position, lap, gear, speed, last / best lap, DRS, tyre temperatures, pit limiter and penalty banners), rev strip with flag LEDs, twelve labelled backlit buttons, five rotary dials with scales, shift and clutch paddles, quick-release boss; gloved hands with fingers, forearms in the suit; padded head surround, six-point harness, dash cowl with wind deflector, halo pillar and ring, pitot tube; live mirrors rendered from behind the car 20 times a second, reusing the frame's shadow map (desktop, or High quality on phones; Auto quality turns them off when the frame rate drops); the dash display redraws 12 times a second; helmet visor frame overlay.
- **Music**: a generated action loop, or your own audio files (Options → Own music). Game sounds are kept quiet and sparse.
- **Controller / wheel** (Options): standard gamepads work out of the box; a steering wheel is set up by pressing *Assign* and moving the control (steering axis, throttle and brake pedals as axes or buttons), plus a steering range (full / ½ / ⅓ of the axis for 900° wheels). Rumble on crashes where supported.
- **Racing line** (on/off, also in the pause menu): coloured by your speed vs. the target speed ahead: green = go, yellow = at the limit, red = brake now.
- **Options**: time of day (Midday / Sunset), graphics, sound, steering sensitivity (phones: Low / Normal / High changes both the maximum lock and how direct the swipe / tilt responds around the centre; also in the pause menu).
- Speed-lines effect above ~230 km/h and in the slipstream.
- Career stats on the title screen (races, wins, podiums) and best finish per difficulty on the results screen.

### Mobile

Phones and tablets switch to the mobile version automatically (touch detected):

- **Steering** (title screen or pause menu): *Swipe* (floating thumb-stick on the left half, analog), *Tilt* (hold the phone like a wheel; re-centres at the start and on resume), or *Buttons* (◀ ▶).
- **Auto gas** (on by default): the car accelerates by itself and you only brake.
- ⟲ button resets you onto the track, HB = handbrake, little wheel icon shows the tilt input.
- Starting a race goes fullscreen and locks landscape (Android). In portrait the game pauses and asks you to rotate.
- Vibration on start lights and crashes (Android), lower render resolution and 1024 px shadows for phone GPUs.
- Installable: "Add to Home Screen" runs it fullscreen in landscape (also the way to get fullscreen on iPhone).

To play on your phone in the same Wi-Fi: `npm run dev -- --host` and open the printed network URL. Note: iOS only allows tilt steering over **HTTPS** (or from the built `dist/index.html` served via HTTPS).
Gamepads work too: left stick steer, RT gas, LT brake, A handbrake, RB / LB shift, Start pause, Y camera, X reset, B next tyres.

## Features

- 3.7 km closed circuit: long main straight, fast sweepers, slow corners, curbs, gravel traps, tyre walls, ad-covered barriers, trackside scenery, pit lane with garages, pit wall and an 80 km/h limiter
- Player car + 7 AI cars (8-car grid, you start P6). Procedural open-wheel model: lofted monocoque with nose, sidepods with undercut, airbox and shark fin, halo, wishbones and pushrods, two-element front wing and rear wing with DRS flap and endplates, detailed wheels (tyre profile, rim spokes, brake disc), driver helmet; per-team livery texture (accent stripe, sponsors, emblem) under clear-coat paint with environment reflections. Geometry is shared between all cars, only materials differ
- Speed-sensitive grip with downforce, traction circle, handbrake drift, curb/grass/gravel slowdown, slipstream
- Impulse-based collisions with walls and other cars (sparks, spin, sound)
- Racing-line AI: speed profile from track curvature, overtaking, avoidance, difficulty levels; holds its lane next to cars alongside, brakes early for stranded or spinning cars ahead and stays by the pit wall when slow
- Sporting rules (FIA-style): two dry compounds mandatory, track limits (only when the car is clearly off, a car width beyond the white line; 5 warnings before the first 5 s penalty), no overtaking under yellow / VSC / safety car (a place taken illegally can be handed back within 8 s; passing a car that is off the track, spinning or crawling is always fine), causing a collision (5 s, 10 s for a heavy hit, AI cars included), blue flags, penalties in the classification
- Start lights countdown, configurable laps (1–15), 8 checkpoints per lap with split deltas, lap timing, live positions and gaps, finish + results table (with fast-forwarded final classification)
- HUD: speed, gear, rev lights, lap, position, timer, last/best lap, minimap, timing tower
- Title screen (team, laps, difficulty, graphics, sound), pause menu (resume / restart / camera / sound / controls / quit), results screen
- Procedural WebAudio: engines (per car, stereo + doppler), tyre squeal, wind, rumble, impacts, beeps
- Responsive layout (desktop, tablet, phone portrait/landscape), adaptive resolution in both directions (at most ~2.3 million pixels on PCs, ~1.6 on phones; lowered below 50 fps and raised again when there is headroom), then mirrors and shadows, in *Auto* graphics mode, auto-pause when the tab is hidden

## Project layout

```
index.html              page shell (title: Rove Racing)
src/App.tsx             thin host that mounts the game
src/game/
  main.js               renderer, game loop, state machine, glue
  config.js             teams, drivers, physics/difficulty constants
  tracks.js             circuit profiles (control points, DRS zones, medals, tyre nomination)
  track.js              spline circuit from a profile, queries, pit lane, racing line, speed profile
  world.js              track meshes, barriers, pit buildings, gantry, scenery, sky
  physics.js            car dynamics + wall/car collisions
  ai.js                 AI drivers
  race.js               grid, laps, checkpoints, positions, results
  carModel.js           procedural open-wheel car + livery decals
  emblems.js            original team emblems
  camera.js             chase / far / hood / cockpit / title orbit
  fx.js                 particles + skid marks
  audio.js              WebAudio sound
  input.js              keyboard / touch / gamepad
  ui.js, game.css       DOM interface
tools/                  headless dev tools (track plot, AI/physics simulation)
```

## Dev tools

```bash
node tools/plot-track.mjs coast          # renders tools/track-<id>.png + track stats (park|coast|monte)
node tools/track-dump.mjs monte          # samples of height / width / racing line (compare with sim/build/track_dump)
node tools/sim-test.mjs normal 3 coast   # headless 3-lap AI race (easy|normal|hard, track id)
node tools/digital-test.mjs   # keyboard-style driver, pit lane and respawn checks
```

# Rove Racing

An open-wheel racing game whose deterministic simulation is shared between the web version and the Unreal version.

## Language

### Driving and control

**Simulation**:
The deterministic car and race model that produces bit-identical results in JS and C++. It takes a control state as input and knows nothing about the device it came from.
_Avoid_: Physics engine, game logic

**Control State**:
The per-tick driver command handed to the Simulation: steer, throttle, brake, handbrake, DRS.
_Avoid_: Input, controls

**Steering Mode**:
How a touch player produces steering on a phone: Swipe, Tilt or Buttons.
_Avoid_: Control scheme, input method

**Input Assist**:
A help that shapes the Control State before it reaches the Simulation, such as Auto Gas. It never changes the Simulation itself.
_Avoid_: Driving aid (when meaning this), steering help

**Driving Aid**:
A help that lives inside the Simulation and the player can toggle: traction control, ABS, stability control.
_Avoid_: Assist (unqualified)

**Physics Mode**:
How strict the Simulation drives, chosen per race: Easy (the car follows the steering), Standard (tyre physics with a helping hand) or Simulator (load transfer, load-sensitive tyres, less steering help, the kart's solid axle).
_Avoid_: Difficulty (that is the opponents' pace), realism level

**Auto Gas**:
An Input Assist that holds full throttle whenever the player is not braking.

### Racing

**Slipstream**:
The reduced air drag a car gets when driving close behind another car.
_Avoid_: Tow, draft, Windschatten

**Compound**:
One of the five dry tyre rubbers, C1 (hardest) to C5 (softest), each with its own grip, wear and temperature window.
_Avoid_: Tyre type

**Nomination**:
The three Compounds chosen for a circuit and presented to the player as Soft, Medium and Hard.
_Avoid_: Allocation

**Setup**:
The player's car adjustments for one circuit: wing level, brake bias, gearing and suspension. The default Setup drives exactly like the car without one.
_Avoid_: Tuning, configuration

**Auto Setup**:
Finding the fastest Setup for a circuit, weather and tyre by simulating test laps with each candidate.
_Avoid_: Optimiser

**Qualifying**:
A short session of timed laps before a race; the best valid lap of each driver decides the grid order.
_Avoid_: Quali session, practice

**Career**:
The player's own driver going through seasons in three series, with team targets per race, a reputation and team offers between seasons.
_Avoid_: Story mode, campaign

**Skin**:
The player's visual paint job for car, driver (helmet, suit) and wheels; never affects the simulation.
_Avoid_: Livery (that is the team's own design), cosmetics

**Championship**:
A season of one race per formula circuit with driver and team standings from the race points.
_Avoid_: Career, season mode

**Vehicle Class**:
The kind of car a race is run with: Formula or Kart. The circuit decides it, so every car in a race has the same class; the class sets the car's dimensions and physics, the road width, the pit lane and the speed profile.
_Avoid_: Car type, category

**Kart**:
The light Vehicle Class without downforce, raced only on the kart circuit (Rove Kart Ring); it has no mandatory compound change and stays out of the Championship and Career calendars.
_Avoid_: Go-kart

### Diagnostics

**Problem Report**:
A player-initiated GitHub issue, pre-filled from inside the game with recent errors, device, settings and frame-rate data.
_Avoid_: Telemetry, crash report, logs

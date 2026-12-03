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

### Diagnostics

**Problem Report**:
A player-initiated GitHub issue, pre-filled from inside the game with recent errors, device, settings and frame-rate data.
_Avoid_: Telemetry, crash report, logs

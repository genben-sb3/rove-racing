// Circuit profiles. Everything a circuit needs beyond the generic track builder: the spline control
// points (metres; index 0 is mid main-straight heading +x, +z is to the right, the pit lane sits on
// the right of the main straight between u = -300 and +300), DRS zones (u metres from the line),
// time-trial medals, tyre nomination and surface abrasion, plus the height profile (keypoints
// [fraction of the lap, metres], smooth S-curves in between; empty = flat), the width scale and the
// run-off scale, and the vehicle class raced there (`vehicle`, config.js VEHICLES; default formula).
// Mirrored in RoveSim/Private/track.cpp.

export const TRACKS = [
  {
    id: 'park',
    name: 'Rove Park',
    blurb: '3.7 km · technical · 8 corners',
    theme: 'park',       // scenery set (world.js): parkland, forest, mountains
    controlPoints: [
      [0, 0], [150, 0], [310, 0], [470, 0],
      [575, 30], [640, 100], [650, 190],
      [610, 270], [530, 310], [455, 370], [460, 450], [530, 500],
      [600, 560], [595, 650], [520, 710],
      [410, 730], [310, 700], [220, 650], [130, 650], [60, 710],
      [-30, 770], [-150, 775], [-250, 730],
      [-310, 650], [-300, 560], [-230, 490], [-180, 410], [-220, 330],
      [-330, 290], [-430, 230], [-470, 130], [-440, 40],
      [-380, -10], [-300, 0], [-150, 0],
    ],
    drsZones: [
      { det: -1750, a: -1600, b: -1360 },  // back stretch
      { det: -430, a: -130, b: 620 },      // main straight
    ],
    medals: [69.5, 73.5, 79.0],            // gold, silver, bronze (s)
    allocation: { soft: 'C4', medium: 'C3', hard: 'C2' },
    abrasion: 1.0,
    ambient: 32,
    elevation: [], widthScale: 1, runoffScale: 1,
    hazards: [],
  },
  {
    id: 'coast',
    name: 'Vela Coast',
    blurb: '4.1 km · fast and flowing · long straights',
    theme: 'coast',      // scenery set: sea beyond the back straight, dunes, palms, white buildings
    controlPoints: [
      [0, 0], [200, 0], [420, 0],
      [600, 30], [740, 130], [800, 290],          // T1: long fast right-hander
      [780, 450], [690, 560], [540, 610],         // T2: opens onto the back straight
      [330, 625], [100, 635], [-130, 645], [-360, 655],   // back straight (DRS)
      [-520, 640], [-600, 560], [-560, 470],      // T3/T4: fast chicane at the end of the straight
      [-460, 420], [-380, 340], [-430, 250],      // T5/T6: flowing esses
      [-560, 190], [-660, 110], [-660, 10],       // T7: long left sweep...
      [-590, -50], [-470, -20], [-250, 0],        // ...feeding the main straight
    ],
    drsZones: [
      { det: -2000, a: -1960, b: -1720 },  // back straight (second half: a zone must not cross u = +-L/2)
      { det: -430, a: -200, b: 540 },      // main straight
    ],
    medals: [63.0, 66.5, 71.5],
    allocation: { soft: 'C5', medium: 'C4', hard: 'C3' },
    abrasion: 0.9,
    ambient: 38,
    elevation: [], widthScale: 1, runoffScale: 1,
    hazards: [
      { type: 'wind', u: -1900, len: 450, force: 2.2 },        // sea breeze across the back straight
      { type: 'dirt', u: -1620, len: 30, lat: 4.5, width: 5 }, // sand blown onto the chicane entry
    ],
  },
  {
    id: 'monte',
    name: 'Monte Rove',
    blurb: '4.3 km · hardcore · hills, blind crest, narrow, little run-off',
    theme: 'alpine',     // scenery set: snow-capped mountains, dark pines, grey rock
    controlPoints: [
      [0, 0], [200, 0], [400, 0],
      [530, 40], [575, 140], [530, 240],         // T1: downhill braking into a tight right
      [440, 290], [385, 380], [410, 480],        // T2-T3: climbing esses
      [490, 550], [565, 630], [560, 730],        // T4: long climbing right sweep
      [480, 800], [360, 810], [262, 756],        // T5: blind crest, fast left over the top
      [205, 655], [120, 585], [0, 565],          // T6: downhill left
      [-120, 605], [-205, 695], [-325, 705],     // T7-T8: chicane at the bottom of the hill
      [-425, 645], [-472, 540], [-432, 440],     // T9: double-apex right, narrow
      [-505, 360], [-605, 300], [-645, 195],     // T10-T11: mountain sector, left-left
      [-600, 95], [-520, 35], [-400, 0], [-200, 0],
    ],
    drsZones: [
      { det: -520, a: -300, b: 480 },            // main straight only
    ],
    medals: [72.5, 76.5, 82.5],
    allocation: { soft: 'C3', medium: 'C2', hard: 'C1' },
    abrasion: 1.15,
    ambient: 21,
    // [lap fraction, metres]: down into T1, 50 m climb through the esses and the sweep, blind crest,
    // downhill to the chicane, back up through the mountain sector
    elevation: [[0, 0], [0.07, -4], [0.14, -11], [0.25, 10], [0.33, 32], [0.40, 42], [0.46, 26], [0.54, 2], [0.62, -16], [0.71, -8], [0.80, 9], [0.90, 7], [0.96, 1]],
    widthScale: 0.82, runoffScale: 0.5,
    // hazards (u = metres from the start line, + ahead / - behind; lat + = right):
    // bumps on the downhill braking into T1, dirt dragged onto the exit of the esses, rock face right on the
    // edge of the climbing sweep, crosswind over the blind crest, a wet shaded stretch on the way down, fog in
    // the valley, oil in the chicane, boulders in the narrow double-apex and the mountain sector, a tunnel
    hazards: [
      { type: 'bumps', u: 440, len: 90 },
      { type: 'dirt', u: 880, len: 35, lat: 3.2, width: 6 },
      { type: 'walls', u: 1040, len: 280 },
      { type: 'wind', u: 1480, len: 230, force: 3.2 },
      { type: 'wet', u: -1960, len: 90, level: 0.65 },
      { type: 'fog', u: -1790, len: 420 },
      { type: 'oil', u: -1520, len: 26, lat: -1.4, width: 5 },
      { type: 'walls', u: -1340, len: 260 },
      { type: 'rock', u: -1190, lat: -4.6, r: 1.4 },
      { type: 'tunnel', u: -880, len: 130 },
      { type: 'bumps', u: -730, len: 70 },
      { type: 'rock', u: -690, lat: 6.0, r: 1.2 },
      { type: 'dirt', u: -440, len: 40, lat: -3.0, width: 6 },
    ],
  },
  {
    id: 'kart',
    name: 'Rove Kart Ring',
    blurb: 'Karts · 1.3 km · tight and twisty · 12 corners',
    theme: 'park',
    vehicle: 'kart',     // vehicle class for this circuit (config.js VEHICLES): karts, narrow road, short pit lane
    controlPoints: [
      [0, 0], [90, 0], [175, 0],                  // start / finish straight
      [214, 5], [236, 26], [242, 58],             // T1: right
      [240, 100], [230, 124], [208, 134],         // T2: tight right onto the infield
      [176, 132], [150, 118], [122, 110],         // T3: left kink
      [96, 118], [82, 140], [80, 172],            // T4: right
      [82, 236], [78, 260], [66, 274],            // T5: hairpin right ...
      [50, 277], [38, 266], [36, 246],            // ... 180 degrees round
      [28, 222], [6, 208], [-26, 210],            // T6: left
      [-58, 220], [-86, 214], [-102, 194],        // T7/T8: right-left
      [-126, 176], [-166, 180], [-196, 196],      // T9: right
      [-222, 192], [-236, 166], [-230, 128],      // T10: tight right sweeper
      [-214, 80], [-196, 44], [-172, 16],         // T11: fast left-right
      [-140, 2], [-80, 0],                        // T12: onto the straight
    ],
    drsZones: [],
    medals: [54.0, 57.0, 62.0],
    allocation: { soft: 'C5', medium: 'C4', hard: 'C3' },
    abrasion: 0.8,
    ambient: 26,
    elevation: [], widthScale: 1, runoffScale: 1,
    hazards: [],
  },
];

export const DEFAULT_TRACK = TRACKS[0].id;
/** Circuits of the formula series (championship and career calendars); the kart circuit stands apart. */
export const FORMULA_TRACKS = TRACKS.filter((t) => !t.vehicle || t.vehicle === 'formula');
export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];

const MEDAL_META = [['gold', 'Gold'], ['silver', 'Silver'], ['bronze', 'Bronze']];
/** Medal table of a profile: [{ id, label, time }] best first. */
export const medalsOf = (profile) => MEDAL_META.map(([id, label], i) => ({ id, label, time: profile.medals[i] }));
export const medalFor = (profile, t) => medalsOf(profile).find((m) => t <= m.time) || null;

// Circuit profiles. Everything a circuit needs beyond the generic track builder: the spline control
// points (metres; index 0 is mid main-straight heading +x, +z is to the right, the pit lane sits on
// the right of the main straight between u = -300 and +300), DRS zones (u metres from the line),
// time-trial medals, tyre nomination and surface abrasion. Mirrored in RoveSim/Private/track.cpp.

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
  },
];

export const DEFAULT_TRACK = TRACKS[0].id;
export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];

const MEDAL_META = [['gold', 'Gold'], ['silver', 'Silver'], ['bronze', 'Bronze']];
/** Medal table of a profile: [{ id, label, time }] best first. */
export const medalsOf = (profile) => MEDAL_META.map(([id, label], i) => ({ id, label, time: profile.medals[i] }));
export const medalFor = (profile, t) => medalsOf(profile).find((m) => t <= m.time) || null;

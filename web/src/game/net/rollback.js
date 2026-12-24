// Rollback netcode core, independent of the transport. Every client runs the same deterministic race at
// a fixed tick (1/120 s). Only the human drivers' Control States travel over the network. Inputs that have
// not arrived yet are predicted (the driver's last known input); when the real one differs, the race is
// rolled back to that tick and simulated forward again.
import { COMPOUNDS } from '../tyres.js';
import { saveRace, loadRace, hashRace } from './snapshot.js';

export const TICK = 1 / 120;
const SNAP_EVERY = 4;   // snapshot every 4th tick; a rollback re-simulates from the nearest earlier one
const IDLE = Object.freeze({ steer: 0, throttle: 0, brake: 0, handbrake: false, drs: false, shiftUp: false, shiftDown: false });

/** Control State <-> compact array (what goes over the wire). */
export const packCtl = (c) => [Math.round(c.steer * 1000) / 1000, Math.round(c.throttle * 100) / 100, Math.round(c.brake * 100) / 100, (c.handbrake ? 1 : 0) | (c.drs ? 2 : 0) | (c.shiftUp ? 4 : 0) | (c.shiftDown ? 8 : 0)];
export const unpackCtl = (a) => ({ steer: a[0], throttle: a[1], brake: a[2], handbrake: !!(a[3] & 1), drs: !!(a[3] & 2), shiftUp: !!(a[3] & 4), shiftDown: !!(a[3] & 8) });
// a fifth element is a command given at that very tick (see CMD); it counts once and is never predicted
const sameCtl = (a, b) => a === b || (a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4]);
const noCmd = (a) => (a && a.length > 4 ? a.slice(0, 4) : a);
/**
 * Commands: things a driver does besides driving. They change the shared race, so they travel inside an input
 * and every client carries them out at the same tick.
 */
export const CMD = {
  /** Pit choice: the tyre and three yes/no choices. */
  pit: (p) => `p:${p.plan}:${p.fixWing ? 1 : 0}:${p.fixRear ? 1 : 0}:${p.want ? 1 : 0}`,
  /** Back on track. */
  reset: () => 'r',
  /** Driver aids and gearbox. */
  aids: (a) => `a:${a.tc ? 1 : 0}:${a.abs ? 1 : 0}:${a.stab ? 1 : 0}:${a.manual ? 1 : 0}`,
};
function runCommand(race, id, cmd) {
  const c = race.cars.find((x) => x.id === id), [k, ...a] = String(cmd).split(':');
  if (!c) return;
  if (k === 'p' && c.pit) {
    if (Object.hasOwn(COMPOUNDS, a[0])) c.pit.plan = a[0];
    c.pit.fixWing = a[1] === '1'; c.pit.fixRear = a[2] === '1'; c.pit.want = a[3] === '1';
  } else if (k === 'r') { if (race.canReset(c)) race.respawn(c); }
  else if (k === 'a') {
    c.assist = { tc: a[0] === '1', abs: a[1] === '1', stab: a[2] === '1' };
    c.manual = a[3] === '1'; c.manualGear = Math.max(1, c.gear);
  }
}
/** Ticks of old inputs kept for a player who is taken over by the AI (see tail). */
const KEEP_INPUTS = 120;

/** Delete a map's oldest ticks. Keys are inserted (nearly) in order, so stop at the first one to keep. */
function prune(map, before) { for (const k of map.keys()) { if (k >= before) break; map.delete(k); } }

export class RollbackSession {
  /**
   * @param race      the race at tick 0 (every client builds it from the same settings + seed)
   * @param humanIds  ids of all human cars
   * @param localId   the human driven on this client
   * @param opts.delay        local input delay in ticks (fewer rollbacks)
   * @param opts.maxRollback  how far back a late input may reach; further ahead the session waits
   * @param opts.onTick(race, tick) called before each simulated tick (start the race, scripted events)
   */
  constructor(race, humanIds, localId, { delay = 2, maxRollback = 40, onTick = null } = {}) {
    this.race = race;
    this.humanIds = humanIds;
    this.localId = localId;
    this.delay = delay;
    this.maxRollback = maxRollback;
    this.onTick = onTick;
    this.tick = 0;                       // ticks simulated so far
    this.inputs = new Map(humanIds.map((id) => [id, new Map()]));   // id -> tick -> packed ctl (confirmed)
    this.used = new Map(humanIds.map((id) => [id, new Map()]));     // id -> tick -> packed ctl actually simulated
    this.last = new Map(humanIds.map((id) => [id, packCtl(IDLE)])); // last confirmed input (prediction)
    this.confirmed = new Map(humanIds.map((id) => [id, -1]));       // highest tick with all inputs up to it known
    this.snaps = new Map();              // tick -> snapshot of the state before simulating that tick
    this.hashes = new Map();             // tick (multiple of 120) -> hash of the state before that tick
    this.rollbackFrom = Infinity;
    this.events = [];                    // events of newly simulated ticks (re-simulated ticks do not repeat them)
    this.presented = 0;                  // ticks whose events were already handed out
    this.stats = { rollbacks: 0, resimTicks: 0, stalls: 0 };
    this.dropped = new Set();            // humans that left: they keep their last input / autopilot
    this.latest = new Map(humanIds.map((id) => [id, -1]));          // highest input tick received per human
    this.remoteAdv = new Map();          // id -> frame advantage that peer reported
    // the first `delay` ticks happen before anyone can send input: every client fills them with idle
    for (const id of humanIds) for (let t = 0; t < delay; t++) this.receive(id, t, packCtl(IDLE));
  }

  /** Local driver input for the next tick (applied `delay` ticks later). Returns [tick, packed] to send. */
  localInput(ctl, cmd = null) {
    const t = this.tick + this.delay;
    const p = packCtl(ctl);
    if (cmd) p.push(cmd);
    this.receive(this.localId, t, p);
    return [t, p];
  }

  /** An input of any human for a tick (local or from the network). */
  receive(id, t, packed) {
    const m = this.inputs.get(id);
    // known already: in the map, or at / below the confirmed watermark (old ticks are pruned from the map,
    // and repeated inputs in later messages must not bring them back as "new" and trigger a rollback)
    if (!m || t <= this.confirmed.get(id) || m.has(t)) return;
    if (t > this.latest.get(id)) this.latest.set(id, t);
    m.set(t, packed);
    // advance the confirmed watermark
    let c = this.confirmed.get(id);
    while (m.has(c + 1)) c++;
    this.confirmed.set(id, c);
    if (c >= t) this.last.set(id, m.get(c));
    // a tick already simulated with a different (predicted) input -> roll back to it
    if (t < this.tick) {
      const u = this.used.get(id).get(t);
      if (!sameCtl(u, packed)) this.rollbackFrom = Math.min(this.rollbackFrom, t);
    }
  }

  /** Input of a human for tick t: confirmed, or predicted from the last confirmed one. */
  inputFor(id, t) {
    const m = this.inputs.get(id);
    if (m.has(t)) return m.get(t);
    // prediction: last known input at or before t
    let best = null;
    for (let k = Math.min(t, this.confirmed.get(id)); k >= 0 && best === null; k--) if (m.has(k)) best = m.get(k);
    return noCmd(best || this.last.get(id)) || packCtl(IDLE);
  }

  /** Lowest tick up to which every human's inputs are known. */
  minConfirmed() {
    let m = Infinity;
    for (const id of this.humanIds) if (!this.dropped.has(id)) m = Math.min(m, this.confirmed.get(id));
    return m === Infinity ? this.tick : m;
  }

  /** May the session simulate another tick, or is it too far ahead of the slowest peer? */
  canAdvance() { return this.tick - this.minConfirmed() < this.maxRollback; }

  simulateTick(t) {
    // (re-)simulated ticks refresh their snapshot. A tick at or below the confirmed watermark can never be
    // rolled back to again (every input up to it is known), so a re-simulation skips those snapshots:
    // after a late packet most of the replayed ticks are confirmed, and copying the race is the costly part.
    if (t % SNAP_EVERY === 0) {
      if (t > this.minConfirmed() - SNAP_EVERY) this.snaps.set(t, saveRace(this.race));
      else this.snaps.delete(t);
    }
    if (t % 120 === 0) this.hashes.set(t, hashRace(this.race));
    if (this.onTick) this.onTick(this.race, t);
    const byId = {};
    for (const id of this.humanIds) {
      const p = this.inputFor(id, t);
      this.used.get(id).set(t, p);
      byId[id] = unpackCtl(p);
      if (p.length > 4) runCommand(this.race, id, p[4]);
    }
    this.race.step(TICK, { byId });
    const ev = this.race.drainEvents();
    if (t >= this.presented) { for (const e of ev) this.events.push(e); this.presented = t + 1; }
  }

  /** Re-simulate from the earliest tick a late input changed (no new tick). */
  settle() {
    if (this.rollbackFrom < this.tick) {
      const from = this.rollbackFrom - (this.rollbackFrom % SNAP_EVERY);
      const snap = this.snaps.get(from);
      if (snap) {
        this.race = loadRace(snap);
        this.stats.rollbacks++;
        for (let t = from; t < this.tick; t++) { this.simulateTick(t); this.stats.resimTicks++; }
      } else this.stats.lostRollback = (this.stats.lostRollback || 0) + 1;   // too late: would desync
    }
    this.rollbackFrom = Infinity;
  }

  /** Simulate one more tick (after rolling back if a late input changed the past). Returns false if stalled. */
  advance() {
    this.settle();
    if (!this.canAdvance()) { this.stats.stalls++; return false; }
    this.simulateTick(this.tick);
    this.tick++;
    // forget what can no longer be rolled back to
    const keep = Math.min(this.minConfirmed(), this.tick - 1) - 2 - SNAP_EVERY;
    prune(this.snaps, keep);
    prune(this.hashes, keep - 600);
    for (const id of this.humanIds) { prune(this.used.get(id), keep); prune(this.inputs.get(id), keep - KEEP_INPUTS); }
    return true;
  }

  /**
   * Frame advantage: how many ticks this client runs ahead of the slowest remote driver (their newest
   * input minus their input delay). Peers exchange it; the one further ahead waits a little.
   */
  advantage() {
    let slowest = Infinity;
    for (const id of this.humanIds) if (id !== this.localId && !this.dropped.has(id)) slowest = Math.min(slowest, this.latest.get(id) - this.delay);
    return slowest === Infinity ? 0 : this.tick - slowest;
  }
  /** Ticks to skip now to even out the advantage with the peers (0 = run normally). */
  syncWait() {
    let theirs = -Infinity;
    for (const [id, a] of this.remoteAdv) if (!this.dropped.has(id)) theirs = Math.max(theirs, a);
    if (theirs === -Infinity) return 0;
    const diff = this.advantage() - theirs;
    return diff > 2 ? Math.min(3, Math.floor(diff / 2)) : 0;
  }

  /** Hash of the state at a fully confirmed tick (for desync checks between clients), or null. */
  confirmedHash() {
    this.settle();   // a late input may still have to be re-simulated before the snapshot is final
    const c = this.minConfirmed();
    const t = c - (c % 120);
    if (t <= 0 || t >= this.tick || t === this.lastHashTick) return null;
    this.lastHashTick = t;
    const h = this.hashes.get(t);
    return h === undefined ? null : [t, h];
  }

  drainEvents() { const e = this.events; this.events = []; return e; }

  /**
   * Forget a human's inputs after tick c (the host never got them, so nobody else used them) and
   * re-simulate the ticks they changed with the prediction everybody else used. Returns false if that
   * reaches further back than the kept snapshots.
   */
  forgetAfter(id, c) {
    const m = this.inputs.get(id);
    if (!m) return true;
    for (const k of [...m.keys()]) if (k > c) m.delete(k);
    this.confirmed.set(id, Math.min(this.confirmed.get(id), c));
    this.latest.set(id, Math.min(this.latest.get(id), c));
    if (m.has(c)) this.last.set(id, m.get(c));
    let from = Infinity;
    for (const [t, u] of this.used.get(id)) if (t > c && t < from && !sameCtl(u, this.inputFor(id, t))) from = t;
    if (from === Infinity) return true;
    this.rollbackFrom = Math.min(this.rollbackFrom, from);
    return this.snaps.has(from - (from % SNAP_EVERY));
  }

  /** The newest inputs of a human up to tick c, as [first tick, list]: what everyone must have when it is dropped. */
  tail(id, c) {
    const m = this.inputs.get(id); let from = c + 1;
    while (m.has(from - 1)) from--;
    const list = []; for (let k = from; k <= c; k++) list.push(m.get(k));
    return [from, list];
  }

  /**
   * A human left: its car is driven by the AI from tick `at` on (set by onTick). Every client must have used
   * exactly the same inputs of it: `tail` fills in what this client is still missing up to tick c, and
   * whatever arrived beyond c is forgotten. Returns false if that reaches back too far (this race diverged).
   */
  dropHuman(id, at = Infinity, c = null, tail = null) {
    let ok = true;
    if (this.dropped.has(id)) return ok;
    if (tail && c != null) tail[1].forEach((p, j) => this.receive(id, tail[0] + j, p));
    if (c != null) ok = this.forgetAfter(id, c);
    this.dropped.add(id);
    if (at < this.tick) { this.rollbackFrom = Math.min(this.rollbackFrom, at); ok = ok && this.snaps.has(at - (at % SNAP_EVERY)); }
    return ok;
  }
}

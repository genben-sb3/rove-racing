// Multiplayer rooms over WebRTC (PeerJS). The host creates a room with a short code; guests connect to the
// host only (star). The host owns the lobby (player list, race settings, seed, grid) and relays every
// driver's inputs to everybody. Lobby and race-control messages are small objects on a reliable, ordered
// data channel. Inputs travel on a second, unordered JSON channel per guest ('fast'): a late packet no longer
// holds up the ones behind it (no head-of-line blocking), and every input message repeats the last few
// ticks, so a lost one is filled in by the next.
import { Peer } from 'peerjs';

const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
const CONNECT_TIMEOUT = 20000;

const PREFIX = 'rove-racing-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from({ length: 5 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
/** Grid order for human drivers: mid-field first, then towards the back and the front. */
const HUMAN_SLOTS = [5, 4, 6, 3, 7, 2, 1, 0];
export const MAX_PLAYERS = 8;

const driverCode = (name, used) => {
  const letters = (name || 'Driver').toUpperCase().replace(/[^A-Z]/g, '') + 'XXX';
  let c = letters.slice(0, 3);
  for (let k = 2; used.has(c) && k < 9; k++) c = letters.slice(0, 2) + String(k);
  return c;
};

/**
 * @param opts.onUpdate(lobby)                players / settings / status changed
 * @param opts.onStart(startMsg)              the race starts ({ settings, humans, localId, startTick })
 * @param opts.onInput(id, tick, list, adv)  a driver's inputs for ticks tick, tick+1, ... (one message per frame)
 * @param opts.onDrop(id, tick)               a driver left during the race (their car goes on autopilot)
 * @param opts.onDesync(tick)                 clients disagree about the race state
 * @param opts.onClosed(reason)               the room is gone (host left, network error)
 * @param opts.iceServers                     STUN / TURN servers
 */
export class Lobby {
  constructor(opts) {
    this.opts = opts;
    this.peer = null;
    this.conns = new Map();      // host: playerId -> DataConnection; guest: 'host' -> DataConnection
    this.fast = new Map();       // the same keys -> unordered input channel (falls back to conns while not open)
    this.players = [];           // [{ id, name, code, teamId, host, profile }]
    this.settings = null;        // race settings chosen by the host
    this.code = '';
    this.isHost = false;
    this.localId = null;
    this.status = 'idle';        // idle | connecting | lobby | racing | closed
    this.error = '';
    this.racing = false;
    this.hashes = new Map();     // host: tick -> hash (own) for desync checks
    this.pings = new Map();      // playerId -> round trip ms
    this.nextId = 1;
    this.early = [];             // host: guest hashes of ticks we have not confirmed yet [tick, hash, id]
    this.hashChecks = 0;         // host: how many guest hashes were compared (diagnostics)
    this.lastSeen = new Map();   // host: playerId -> time of the last message; guest: 'host' -> time
    this.watchdog = setInterval(() => this.checkAlive(), 1000);
    this.desyncs = 0;
  }

  peerOptions() {
    const o = { debug: 0 };
    if (this.opts.iceServers) o.config = { iceServers: this.opts.iceServers };
    return o;
  }

  update() { this.opts.onUpdate && this.opts.onUpdate(this); }

  // ------------------------------------------------------------------ host
  host(name, profile, settings) {
    this.isHost = true;
    this.code = makeCode();
    this.settings = settings;
    this.status = 'connecting';
    this.update();
    this.peer = new Peer(PREFIX + this.code, this.peerOptions());
    this.peer.on('open', () => {
      if (this.localId) return;   // back on the matchmaking server: the room is still the same
      this.localId = 'h0';
      this.players = [{ id: 'h0', name, code: driverCode(name, new Set()), teamId: profile.teamId, host: true, profile }];
      this.status = 'lobby';
      this.update();
      // round trips already in the lobby: shown next to each name and used to pick the input delay
      this.pingTimer = setInterval(() => this.sendAll({ t: 'ping', at: performance.now() }), 2000);
    });
    this.peer.on('connection', (conn) => this.acceptGuest(conn));
    this.peer.on('error', (err) => {
      // The room lives on its direct connections. Losing the matchmaking server (or one guest failing to
      // connect) only means that nobody new can join until it is back (see 'disconnected').
      if (this.status !== 'connecting') return;
      if (err.type === 'unavailable-id') { this.peer.destroy(); this.host(name, profile, settings); return; }   // code taken: new code
      this.fail(`Network: ${err.type || err.message}`);
    });
    this.peer.on('disconnected', () => {
      if (this.status !== 'lobby' && this.status !== 'racing') return;
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => { const p = this.peer; if (p && p.disconnected && !p.destroyed) p.reconnect(); }, 3000);
    });
  }

  acceptGuest(conn) {
    if (conn.label === 'fast') {
      // a known guest's input channel (opened after the welcome, carries its id)
      conn.on('data', (msg) => {
        const id = conn.metadata && conn.metadata.id;
        if (!id || !this.conns.has(id)) return;
        if (this.fast.get(id) !== conn) { conn.playerId = id; this.fast.set(id, conn); }
        if (msg && msg.t === 'in') this.hostReceive(conn, msg);
      });
      conn.on('close', () => { for (const [id, c] of this.fast) if (c === conn) this.fast.delete(id); });
      return;
    }
    conn.on('data', (msg) => this.hostReceive(conn, msg));
    conn.on('close', () => this.guestLeft(conn));
    conn.on('error', () => this.guestLeft(conn));
  }

  /**
   * Heartbeat: everybody sends a small message every second during a race (timers keep running in a
   * background tab, unlike the game loop), and a peer that stays silent for 8 s counts as gone (WebRTC
   * notices a closed tab only late). A peer that is connected but falls behind is handled by the game
   * (dropPlayer), not here.
   */
  checkAlive() {
    if (!this.racing) return;
    const now = performance.now();
    if (this.isHost) {
      this.sendAll({ t: 'hb' });
      for (const [id, conn] of this.conns) {
        const seen = this.lastSeen.get(id) || now;
        if (now - seen > 8000) { this.guestLeft(conn); try { conn.close(); } catch (e) { /* ignore */ } }
      }
    } else {
      const c = this.conns.get('host'); if (c && c.open) c.send({ t: 'hb' });
      if (now - (this.lastSeen.get('host') || now) > 10000) this.fail('Connection to the host lost');
    }
  }

  hostReceive(conn, msg) {
    this.lastSeen.set(conn.playerId, performance.now());
    switch (msg.t) {
      case 'hello': {
        if (conn.playerId) return;
        // different versions simulate the race differently: they would drift apart
        if (msg.v !== VERSION) { conn.send({ t: 'refused', reason: `different game versions (host ${VERSION}, you ${msg.v || 'older'})` }); setTimeout(() => conn.close(), 300); return; }
        if (this.racing) { conn.send({ t: 'refused', reason: 'race already running' }); setTimeout(() => conn.close(), 300); return; }
        if (this.players.length >= MAX_PLAYERS) { conn.send({ t: 'refused', reason: 'room is full' }); setTimeout(() => conn.close(), 300); return; }
        const id = `h${this.nextId++}`;
        conn.playerId = id;
        this.conns.set(id, conn);
        const used = new Set(this.players.map((p) => p.code));
        this.players.push({ id, name: String(msg.name || 'Driver').slice(0, 16), code: driverCode(msg.name, used), teamId: msg.profile && msg.profile.teamId, host: false, profile: msg.profile || {} });
        conn.send({ t: 'welcome', id, code: this.code });
        this.broadcastLobby();
        break;
      }
      case 'profile': {
        const p = this.players.find((x) => x.id === conn.playerId);
        if (p) { p.profile = msg.profile || {}; p.teamId = p.profile.teamId; this.broadcastLobby(); }
        break;
      }
      case 'in':
        if (msg.id !== conn.playerId) return;
        if ((this.players.find((x) => x.id === msg.id) || {}).left) return;   // taken over by the AI: inputs no longer count
        this.opts.onInput(msg.id, msg.k, msg.p, msg.a);
        this.sendFast(msg, conn.playerId);
        break;
      case 'hash': {
        if ((this.players.find((x) => x.id === conn.playerId) || {}).left) break;   // no longer drives in this race
        const mine = this.hashes.get(msg.k);
        // the guest got there first: compare as soon as our own hash of that tick is known
        if (mine === undefined) { if (this.early.length < 200) this.early.push([msg.k, msg.h, conn.playerId]); } else this.checkHash(msg.k, mine, msg.h);
        break;
      }
      case 'pong': this.pings.set(conn.playerId, Math.round(performance.now() - msg.at)); if (!this.racing) this.update(); break;
      default: break;
    }
  }

  checkHash(tick, mine, theirs) {
    this.hashChecks++;
    if (mine === theirs) return;
    this.desyncs++; (this.desyncTicks = this.desyncTicks || []).push(tick);
    if (this.desyncTold) return;   // said once per race
    this.desyncTold = true;
    this.sendAll({ t: 'desync', k: tick }); this.opts.onDesync && this.opts.onDesync(tick);
  }

  guestLeft(conn) {
    if (this.status === 'closed') return;
    const id = conn.playerId;
    if (!id || !this.conns.has(id)) return;
    this.conns.delete(id);
    const f = this.fast.get(id); if (f) { this.fast.delete(id); try { f.close(); } catch (e) { /* ignore */ } }
    this.pings.delete(id);
    this.lastSeen.delete(id);
    if (this.racing) this.dropPlayer(id, 'left');
    else {
      this.players = this.players.filter((p) => p.id !== id);
      this.broadcastLobby();
    }
  }

  /**
   * Host: from a tick shortly ahead, everyone drives this player's car with the AI (it left, or it is
   * connected but so far behind that the others would wait for it). reason: 'left' | 'lag'
   */
  dropPlayer(id, reason = 'left') {
    if (!this.isHost || !this.racing) return;
    const p = this.players.find((x) => x.id === id);
    if (!p || p.left || p.host) return;
    p.left = true;
    const c = this.opts.confirmedOf ? this.opts.confirmedOf(id) : null;   // their last input everyone will have
    const tick = Math.max((this.opts.currentTick ? this.opts.currentTick() : 0) + 30, (c ?? -1) + 1);
    const tail = this.opts.tailOf && c != null ? this.opts.tailOf(id, c) : null;   // their last inputs, for whoever missed some
    (this.dropLog = this.dropLog || []).push(`${p.code} ${reason} @${tick}`);   // diagnostics (Problem Report)
    this.sendAll({ t: 'drop', id, k: tick, why: reason, c, tail });
    this.opts.onDrop && this.opts.onDrop(id, tick, reason, c, tail);
    this.update();
  }

  lobbyMsg() { return { t: 'lobby', players: this.players.map(({ id, name, code, teamId, host }) => ({ id, name, code, teamId, host })), settings: this.settings, code: this.code }; }
  broadcastLobby() { this.sendAll(this.lobbyMsg()); this.update(); }
  setSettings(settings) { this.settings = settings; if (this.isHost && this.status === 'lobby') this.broadcastLobby(); }

  sendAll(msg) { for (const c of this.conns.values()) if (c.open) c.send(msg); }
  /** Inputs: over the unordered channel where it is open, else the reliable one. */
  sendFast(msg, exceptId) {
    for (const [id, c] of this.conns) {
      if (id === exceptId) continue;
      const f = this.fast.get(id);
      if (f && f.open) f.send(msg); else if (c.open) c.send(msg);
    }
  }

  /** Host: start the race for everybody. */
  start() {
    if (!this.isHost || this.status !== 'lobby') return;
    const seed = (Math.random() * 1e9) | 0;
    const humans = this.players.map((p, k) => ({
      id: p.id, name: p.name, code: p.code, num: 3 + k * 7, teamId: p.teamId || (p.profile && p.profile.teamId), slot: HUMAN_SLOTS[k],
      tc: p.profile.tc, abs: p.profile.abs, stab: p.profile.stab, gearbox: p.profile.gearbox, startTyre: p.profile.startTyre, setup: p.profile.setups ? p.profile.setups[this.settings.track] : undefined, skin: p.profile.skin || null,
    }));
    const startTick = Math.round((1.2 + 4 * 0.9 + 0.8 + (seed % 1000) / 1000) * 120);   // lights out
    // input delay for everyone (must be the same on every client): a few ticks more on slow connections
    // means fewer and smaller corrections of the other cars (3 ticks = 25 ms ... 7 ticks = 58 ms)
    const rtt = Math.max(0, ...[...this.pings.values()].filter((x) => isFinite(x)));
    const delay = Math.max(3, Math.min(7, 3 + Math.round(rtt / 50)));
    const msg = { t: 'start', settings: { ...this.settings, mode: 'race', seed, humans }, startTick, delay };
    this.racing = true; this.status = 'racing';
    this.hashes.clear(); this.early = []; this.desyncTold = false;
    for (const id of this.conns.keys()) this.lastSeen.set(id, performance.now());
    this.sendAll(msg);
    this.opts.onStart({ ...msg, localId: this.localId });
    this.update();
  }

  /** Host: race over, back to the lobby (players who left are removed). */
  backToLobby() {
    this.racing = false;
    if (this.isHost) { this.players = this.players.filter((p) => !p.left); this.status = 'lobby'; this.sendAll({ t: 'end' }); this.broadcastLobby(); }
    else { this.status = 'lobby'; this.update(); }
  }

  // ------------------------------------------------------------------ guest
  join(code, name, profile) {
    this.isHost = false;
    this.code = code.toUpperCase().trim();
    this.status = 'connecting';
    this.update();
    this.peer = new Peer(this.peerOptions());
    // the matchmaking server or the host may never answer
    clearTimeout(this.joinTimer);
    this.joinTimer = setTimeout(() => { if (this.status === 'connecting') this.fail('Could not connect (check the code and your network)'); }, CONNECT_TIMEOUT);
    this.peer.on('open', () => {
      const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
      this.conns.set('host', conn);
      const t0 = setTimeout(() => { if (this.status === 'connecting') this.fail('Room not found (check the code)'); }, 12000);
      conn.on('open', () => { clearTimeout(t0); conn.send({ t: 'hello', name, profile, v: VERSION }); });
      conn.on('data', (msg) => this.guestReceive(msg));
      conn.on('close', () => this.fail(this.status === 'closed' ? this.error : 'The host left the room'));
      conn.on('error', () => this.fail('Connection to the host lost'));
    });
    // once in the room only the direct connection to the host counts
    this.peer.on('error', (err) => this.status === 'connecting' && this.fail(err.type === 'peer-unavailable' ? 'Room not found (check the code)' : `Network: ${err.type || err.message}`));
  }

  guestReceive(msg) {
    this.lastSeen.set('host', performance.now());
    switch (msg.t) {
      case 'welcome': this.localId = msg.id; this.status = 'lobby'; this.openFast(); this.update(); break;
      case 'refused': this.fail(`Cannot join: ${msg.reason}`); break;
      case 'lobby': this.players = msg.players; this.settings = msg.settings; this.status = this.racing ? 'racing' : 'lobby'; this.update(); break;
      case 'start': this.lastSeen.set('host', performance.now()); this.racing = true; this.status = 'racing'; this.opts.onStart({ ...msg, localId: this.localId }); this.update(); break;
      case 'in': this.opts.onInput(msg.id, msg.k, msg.p, msg.a); break;
      case 'drop': this.opts.onDrop && this.opts.onDrop(msg.id, msg.k, msg.why, msg.c, msg.tail); { const p = this.players.find((x) => x.id === msg.id); if (p) p.left = true; } this.update(); break;
      case 'desync': this.opts.onDesync && this.opts.onDesync(msg.k); break;
      case 'end': this.racing = false; this.status = 'lobby'; this.opts.onEnd && this.opts.onEnd(); this.update(); break;
      case 'ping': { const c = this.conns.get('host'); if (c && c.open) c.send({ t: 'pong', at: msg.at }); break; }
      default: break;
    }
  }

  /** Guest: the unordered input channel to the host (inputs use the reliable one until it is open). */
  openFast() {
    if (!this.peer || this.fast.has('host')) return;
    try {
      const f = this.peer.connect(PREFIX + this.code, { reliable: false, serialization: 'json', label: 'fast', metadata: { id: this.localId } });
      this.fast.set('host', f);
      f.on('data', (msg) => { if (msg && msg.t === 'in') this.guestReceive(msg); });
      f.on('open', () => f.send({ t: 'hb' }));   // lets the host know the channel belongs to us
      f.on('close', () => this.fast.delete('host'));
      f.on('error', () => this.fast.delete('host'));
    } catch (e) { /* stay on the reliable channel */ }
  }

  /** Guest: tell the host about a changed team / aids before the start. */
  sendProfile(profile) { const c = this.conns.get('host'); if (!this.isHost && c && c.open) c.send({ t: 'profile', profile }); }

  // ------------------------------------------------------------------ race traffic
  /** Inputs for ticks tick, tick+1, ... (list of packed Control States), sent once per frame. */
  sendInput(id, tick, list, adv) {
    const msg = { t: 'in', id, k: tick, p: list };
    if (adv !== undefined) msg.a = adv;
    this.sendFast(msg);
  }

  sendHash(tick, h) {
    if (this.isHost) {
      this.early = this.early.filter(([k, g, id]) => { if (k !== tick) return k > tick; if (!(this.players.find((x) => x.id === id) || {}).left) this.checkHash(k, h, g); return false; });
      this.hashes.set(tick, h); for (const k of this.hashes.keys()) if (k < tick - 1200) this.hashes.delete(k);
      return;
    }
    const c = this.conns.get('host'); if (c && c.open) c.send({ t: 'hash', k: tick, h });
  }

  // ------------------------------------------------------------------ teardown
  fail(reason) {
    if (this.status === 'closed') return;
    this.error = reason;
    this.status = 'closed';
    this.racing = false;
    this.update();
    this.opts.onClosed && this.opts.onClosed(reason);
    this.close();
  }

  close() {
    this.status = 'closed';   // our own closing connections must not report 'the host left'
    clearTimeout(this.reconnectTimer); clearTimeout(this.joinTimer);
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = null; }
    for (const c of [...this.conns.values(), ...this.fast.values()]) { try { c.close(); } catch (e) { /* ignore */ } }
    this.conns.clear(); this.fast.clear();
    if (this.peer) { try { this.peer.destroy(); } catch (e) { /* ignore */ } this.peer = null; }
  }
}

// Owner mode: the admin panel and the signature skin are for the game's owner only. Unlocked once per
// device by opening the game with ?owner=<code>; the code is kept in this browser and checked against a
// hash (the code itself is not in the source). ?owner=off locks the device again.
const OWNER_HASH = 'd48f354acf3ab081f429704191c95af1111b333f857e27966e422e8dfc2a4070';
const KEY = 'rove.owner.v1';
let owner = false;
let ready = null;
const listeners = [];

async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Reads ?owner= and the stored code; resolves with { owner, tried } (tried: a code was given in the URL). */
export function initOwner() {
  if (ready) return ready;
  ready = (async () => {
    let tried = false;
    try {
      const u = new URL(location.href);
      const p = u.searchParams.get('owner');
      if (p !== null) {
        tried = p !== 'off';
        if (p === 'off') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p);
        u.searchParams.delete('owner');
        history.replaceState(null, '', u.toString());
      }
      const code = localStorage.getItem(KEY);
      owner = !!code && !!(crypto && crypto.subtle) && (await sha256('rove-owner:' + code)) === OWNER_HASH;
      if (code && !owner) localStorage.removeItem(KEY);
    } catch (e) { owner = false; }
    for (const f of listeners) f(owner);
    return { owner, tried };
  })();
  return ready;
}
export const isOwner = () => owner;
/** Called once the check is done (right away if it already is). */
export function onOwner(f) { listeners.push(f); if (ready) ready.then(() => f(owner)); }

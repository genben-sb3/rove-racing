// End-to-end multiplayer test with two headless browsers over the real PeerJS cloud + WebRTC.
// Needs playwright (npm i -D playwright; npx playwright install chromium) and a build in web/dist.
// usage (from web/): node tools/e2e/multiplayer.mjs
// Full race to the results (1 lap, coast), back to the lobby; then a second race where the guest drops out.
import { chromium } from 'playwright';
const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const [bA, bB] = await Promise.all([launch(), launch()]);
const open = async (b, tag) => {
  const page = await (await b.newContext({ viewport: { width: 640, height: 320 } })).newPage();
  page.on('pageerror', (e) => console.log(tag, 'PAGEERROR', e.message));
  await page.goto(process.env.ROVE_URL || new URL('../../dist/index.html', import.meta.url).href);
  await page.waitForFunction(() => window.__rove && window.__rove.state === 'title', null, { timeout: 60000 });
  await page.evaluate(() => { localStorage.clear(); document.querySelector('[data-seg="quality"] button[data-v="low"]').click(); });
  return page;
};
const [A, B] = await Promise.all([open(bA, 'A'), open(bB, 'B')]);
await A.evaluate(() => { document.querySelector('[data-seg="track"] button[data-v="coast"]').click(); document.querySelector('[data-act="laps-"]').click(); document.querySelector('[data-act="laps-"]').click(); });
await A.click('[data-act="lbOpen"]'); await A.fill('.lb-name', 'Anna'); await A.click('[data-act="lbHost"]');
await A.waitForSelector('.lb-code-big b', { timeout: 30000 });
const code = await A.textContent('.lb-code-big b');
await B.click('[data-act="lbOpen"]'); await B.fill('.lb-name', 'Ben'); await B.fill('.lb-code', code); await B.click('[data-act="lbJoin"]');
await A.waitForFunction(() => document.querySelectorAll('.lb-player').length === 2, null, { timeout: 30000 });
const drive = async () => { for (const p of [A, B]) await p.evaluate(() => { const g = window.__rove; g.renderer.render = () => {}; const me0 = g.race.player.ai; const drv = Object.assign(Object.create(Object.getPrototypeOf(me0)), me0, { ctl: { ...me0.ctl } }); g.input.read = () => { drv.car = g.race.player; return { ...drv.control(1 / 120, g.race.cars, 'race') }; }; }); };   // a private copy of the AI: the car's own AI drives the cool-down lap after the flag
await A.click('[data-act="lbStart"]');
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__rove.net, null, { timeout: 30000 })));
await drive();
console.log('race 1 started (1 lap)');
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__rove.state === 'results', null, { timeout: 480000 })));
const res = await Promise.all([A, B].map((p) => p.$$eval('.res-table tbody tr', (rows) => rows.map((r) => r.children[1].textContent.trim() + ' ' + r.children[3].textContent.trim()).join(' | '))));
console.log('A results:', res[0]); console.log('B results:', res[1]); console.log('results identical:', res[0] === res[1]);
console.log('desyncs', await A.evaluate(() => JSON.stringify(window.__rove.lobby.desyncTicks || [])), 'finish ticks', await A.evaluate(() => window.__rove.race.cars.filter((c) => c.human).map((c) => c.code + '@' + Math.round(c.finishTime * 120)).join(' ')), 'checks', await A.evaluate(() => window.__rove.lobby.hashChecks));
await A.click('[data-act="again"]');
await A.waitForFunction(() => !document.querySelector('.lobby').hidden && document.querySelector('[data-act="lbStart"]'), null, { timeout: 20000 });
await B.click('[data-act="again"]');
await B.waitForTimeout(1500);
console.log('back in lobby: A', await A.isVisible('.lobby'), 'B', await B.isVisible('.lobby'), 'players', await A.$$eval('.lb-player', (e) => e.length));
// race 2: guest disconnects after a few seconds
await A.click('[data-act="lbStart"]');
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__rove.net && window.__rove.state === 'racing', null, { timeout: 60000 })));
await drive();
await A.waitForTimeout(4000);
// lag: the guest stays connected but its game stops (like a frozen / background tab)
await B.evaluate(() => { const s = window.__rove.net.session; s._adv = s.advance; s.advance = () => false; });
await A.waitForTimeout(3000);
console.log('host while waiting:', await A.evaluate(() => document.querySelector('.banner') ? document.querySelector('.banner').textContent : ''));
await A.waitForTimeout(6000);
console.log('after lag drop:', JSON.stringify(await A.evaluate(() => { const g = window.__rove, c = g.race.cars.find((x) => x.id === 'h1'); return { state: g.state, h1auto: c && c.autopilot, running: g.net && g.net.session.tick, lobby: g.lobby.status }; })),
  JSON.stringify(await B.evaluate(() => { const g = window.__rove; return { state: g.state, net: !!g.net, lobby: g.lobby && g.lobby.status, toast: document.querySelector('.toast') && document.querySelector('.toast').textContent }; })));
await B.evaluate(() => { const s = window.__rove.net.session; s.advance = s._adv; });
await A.waitForTimeout(8000);
console.log('after the guest is back:', JSON.stringify(await A.evaluate(() => ({ desyncs: window.__rove.lobby.desyncs, checks: window.__rove.lobby.hashChecks, drops: window.__rove.lobby.dropLog }))), 'guest diverged:', await B.evaluate(() => !!window.__rove.net.diverged));
await bB.close();
console.log('guest closed its browser');
await A.waitForTimeout(6000);
console.log('host after drop:', JSON.stringify(await A.evaluate(() => { const g = window.__rove, c = g.race.cars.find((x) => x.id === 'h1'); return { state: g.state, tick: g.net && g.net.session.tick, h1auto: c && c.autopilot, h1speed: c && Math.round(c.speed * 3.6), stalls: g.net && g.net.session.stats.stalls, toast: document.querySelector('.toast').textContent }; })));
await bA.close();

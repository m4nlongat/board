// Tracked bets: how each kind of ticket is graded, and what the slip may send.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { gradeTicket, createBets } from '../lib/bets.js';
import { gradeProp } from '../lib/tracked.js';

const leg = (o = {}) => ({ gid: '1', mkt: 's', side: 'home', line: -3.5, odds: -110, state: 'open', ...o });
const ticket = (legs, o = {}) => ({ status: 'open', stake: 50, odds: 100, legs, ...o });

test('a ticket closes on an object or on the bare word the NHL engine returns', () => {
  for (const got of [{ state: 'won', final: '3-2' }, 'won']) { const b = ticket([leg({ odds: 120 })]); assert.equal(gradeTicket(b, () => got), true); assert.equal(b.status, 'won'); assert.equal(b.net, 60); }
});
test('nothing is graded before a result exists', () => { const b = ticket([leg()]); gradeTicket(b, () => null); assert.equal(b.status, 'open'); });
test('a parlay loses on its first lost leg and waits for every leg to win', () => {
  const b = ticket([leg({ gid: 'a' }), leg({ gid: 'b' })]); gradeTicket(b, (l) => (l.gid === 'a' ? 'won' : null)); assert.equal(b.status, 'open');
  gradeTicket(b, () => 'lost'); assert.equal(b.status, 'lost'); assert.equal(b.net, -50);
});
test('a void leg returns the stake on a single', () => { const b = ticket([leg()]); gradeTicket(b, () => 'void'); assert.equal(b.status, 'push'); assert.equal(b.net, 0); });
test('a player bet is graded on what he did, and voided when he sat out', () => {
  const p = (side, line) => ({ mkt: 'prop', side, line }), state = (x) => (typeof x === 'string' ? x : x?.state);
  assert.equal(state(gradeProp(p('over', 64.5), { v: 70 })), 'won'); assert.equal(state(gradeProp(p('under', 64.5), { v: 70 })), 'lost');
  assert.equal(state(gradeProp(p('over', 70), { v: 70 })), 'push'); assert.equal(state(gradeProp(p('over', 0.5), { v: 0 })), 'lost');
  assert.equal(state(gradeProp(p('over', 0.5), { out: true })), 'void'); assert.ok(!gradeProp(p('over', 0.5), null));
});
test('a parlay read off a slip pays its printed price, unless a leg came back', () => {
  const two = () => [leg({ gid: 'a' }), leg({ gid: 'b' })];
  const fixed = ticket(two(), { odds: 612, fixed: true }); gradeTicket(fixed, () => 'won'); assert.equal(fixed.status, 'won'); assert.equal(fixed.net, 306);
  const built = ticket(two(), { odds: 612 }); gradeTicket(built, () => 'won'); assert.equal(built.net, 132.23);
  const pushed = ticket(two(), { odds: 612, fixed: true }); gradeTicket(pushed, (l) => (l.gid === 'a' ? 'push' : 'won')); assert.equal(pushed.status, 'won'); assert.equal(pushed.net, 45.45);
});
test('a tracked leg keeps the fair chance it was taken at, and nothing that is not a chance', async () => {
  const all = {}, bets = createBets({ store: { get: (k, d) => (all[k] ||= d), save() {} }, sport: 'nfl' });
  const post = async (body) => { const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', headers: { 'content-type': 'application/json' } }), res = { writeHead(s) { this.status = s; }, end(b) { this.body = JSON.parse(String(b)); } }; await bets.handle(req, res, { rest: '/bets', deviceId: 'dev1' }); return res; };
  const one = await post({ stake: 25, book: 'dk', legs: [{ gid: '1', mkt: 's', side: 'away', line: 10.5, odds: -110, p: 0.512345 }] }); assert.equal(one.status, 201); assert.equal(one.body.legs[0].p, 0.5123); assert.ok(!one.body.fixed);
  for (const p of [0, 1, 1.4, -0.2, 'x']) assert.ok(!('p' in (await post({ stake: 25, legs: [{ gid: '1', mkt: 'ml', side: 'home', odds: -150, p }] })).body.legs[0]));
  const par = await post({ stake: 20, odds: 612, fixed: true, legs: [{ gid: '1', mkt: 'ml', side: 'home', p: 0.5 }, { gid: '2', mkt: 'ml', side: 'away', p: 0.4 }] }); assert.equal(par.body.fixed, true); assert.equal(par.body.odds, 612);
  assert.ok(!(await post({ stake: 20, odds: 612, fixed: true, legs: [{ gid: '1', mkt: 'ml', side: 'home', odds: -150 }] })).body.fixed, 'one leg is not a parlay');
});

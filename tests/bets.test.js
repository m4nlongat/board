// Tracked bets: how each kind of ticket is graded, and what the slip may send.
import test from 'node:test';
import assert from 'node:assert/strict';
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

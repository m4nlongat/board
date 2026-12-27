// SportsGameOdds pacing, against a stand-in provider (no real prices, no network): the limits it reports and the requests it receives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSgo } from '../lib/sgo.js';

const usage = (month = {}, minute = {}) => Response.json({ data: { tier: 'test', rateLimits: { 'per-minute': { 'max-requests': 10, ...minute }, 'per-month': month } } });
const games = (n) => Response.json({ data: Array.from({ length: n }, () => ({})) });
async function run({ events = () => games(0), limits = () => usage(), ms = 500, ...opts }, check) {
  const real = globalThis.fetch, sent = [];
  globalThis.fetch = async (url) => { const p = new URL(url).pathname; if (p.endsWith('/account/usage')) return limits(sent.length); sent.push(Date.now()); return events(sent.length); };
  const sgo = createSgo({ apiKey: 'test', pollMs: 1, emptyMs: 1, ...opts });
  try { sgo.start(); await new Promise((r) => setTimeout(r, ms)); await check(sent, sgo.health().rate, sgo); } finally { sgo.close(); globalThis.fetch = real; }
}

test('never more than the share of the per-minute limit, across all four leagues', () => run({ windowMs: 400, ms: 2200 }, (sent, rate) => {
  const worst = Math.max(...sent.map((a) => sent.filter((b) => b >= a && b < a + 400).length));
  assert.ok(sent.length > 8, 'it keeps polling'); assert.ok(worst <= 8, `most in one window: ${worst}`); assert.equal(rate.budgetPerMinute, 8);
}));
test('a 429 holds every league, not only the one that hit it', () => run({ events: () => new Response('{}', { status: 429 }), windowMs: 400, cooldownMs: 700, ms: 2200 }, (sent) => {
  assert.ok(sent.length >= 2 && sent.length <= 4); for (let i = 1; i < sent.length; i++) assert.ok(sent[i] - sent[i - 1] >= 650);
}));
test('nothing is sent while the plan reports its allowance spent', () => run({ limits: () => usage({ 'max-entities': 2500, 'current-entities': 2513 }) }, (sent, rate) => {
  assert.equal(sent.length, 0); assert.match(rate.paused, /month entity allowance used \(2513 of 2500\)/); assert.equal(rate.sentLastMinute, 0);
}));
test('one 429 on a spent allowance is the last request sent', () => run({ events: () => new Response('{}', { status: 429 }), limits: (n) => usage({ 'max-entities': 2500, 'current-entities': n ? 2500 : 0 }), cooldownMs: 50 }, (sent, rate) => {
  assert.equal(sent.length, 1); assert.ok(rate.paused);
}));
test('entities are counted as they arrive, so polling stops at the cap before a 429', () => run({ events: () => games(50), limits: () => usage({ 'max-entities': 100, 'current-entities': 0 }) }, (sent, rate) => {
  assert.equal(sent.length, 2); assert.match(rate.paused, /100 of 100/);
}));
test('a monthly allowance is spread over 30 days, counting games billed without odds', () => run({ events: () => games(15), limits: () => usage({ 'max-entities': 100_000, 'current-entities': 0 }), pollMs: 4000 }, (_s, rate) => {
  assert.equal(rate.pollEveryMs, Math.ceil(60 * 30 * 86400_000 / 80_000));
}));
test('an unlimited plan polls at the configured speed', () => run({ events: () => games(15), limits: () => usage({ 'max-entities': 'unlimited' }, { 'max-requests': 300 }), pollMs: 4000 }, (_s, rate) => {
  assert.equal(rate.pollEveryMs, 4000); assert.equal(rate.paused, null);
}));
test('requests from another process on the key fill the window too', () => run({ limits: () => usage({}, { 'current-requests': 9 }) }, (sent) => assert.equal(sent.length, 0)));
test('a preview uses one request a minute of a ten-a-minute plan', () => run({ share: 0.1 }, (sent) => assert.equal(sent.length, 1)));
test('it resumes when the allowance resets', () => run({ limits: () => usage({ 'max-entities': 2500, 'current-entities': 2500 }) }, async (sent, rate, sgo) => {
  assert.ok(rate.paused); const f = globalThis.fetch; globalThis.fetch = async (u) => (new URL(u).pathname.endsWith('/usage') ? usage({ 'max-entities': 2500, 'current-entities': 0 }) : f(u));
  await sgo.checkPlan(); await new Promise((r) => setTimeout(r, 100)); assert.equal(sgo.health().rate.paused, null); assert.ok(sent.length > 0);
}));

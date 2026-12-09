/*
 * Pocket Checker — verdict logic tests.
 * Run:  node --test test/verdict.test.js
 * Fixtures are the REAL CoinGecko values captured live on 2026-12-03T23:55:53Z
 * (same numbers as sample-data.js) — verdicts below were derived from them by hand.
 */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const V = require("../verdict.js");

// Fixture shape matches app.js normalise() output.
const SOL = { id: "solana", name: "Solana", symbol: "SOL", current_price: 68.94, market_cap: 40876899270, market_cap_rank: 7, total_volume: 9407263378, chg: { "24h": -2.05932, "7d": -2.5509, "30d": -25.4847 } };
const JUP = { id: "jupiter-exchange-solana", name: "Jupiter", symbol: "JUP", current_price: 0.237315, market_cap: 787735392, market_cap_rank: 75, total_volume: 66497237, chg: { "24h": 4.02935, "7d": -0.0211, "30d": -4.8948 } };
const BONK = { id: "bonk", name: "Bonk", symbol: "BONK", current_price: 0.00000206, market_cap: 181680820, market_cap_rank: 161, total_volume: 34531538, chg: { "24h": -1.59146, "7d": -5.1906, "30d": -27.3212 } };
const PYTH = { id: "pyth-network", name: "Pyth Network", symbol: "PYTH", current_price: 0.04639777, market_cap: 365380442, market_cap_rank: 110, total_volume: 32847540, chg: { "24h": -3.71417, "7d": -4.2677, "30d": -28.2572 } };

function check(text, coin) { return V.evaluateClaim(V.parseClaim(text), coin); }

test("hype claim 'up 10% today' against a coin that actually fell -> NOT TRUE with the real number", () => {
  const r = check("SOL is up 10% today!", SOL);
  assert.strictEqual(r.verdict, "not-true");
  assert.match(r.sentence, /down 2\.06% today/);
});

test("true claim passes: JUP really is up ~4% today", () => {
  const r = check("JUP is up 4% today", JUP);
  assert.strictEqual(r.verdict, "true");
  assert.match(r.sentence, /up 4\.03% today/);
});

test("small real move does not satisfy a big claim (tolerance is not a rubber stamp)", () => {
  const r = check("JUP is up 20% today", JUP); // actual +4.03%
  assert.strictEqual(r.verdict, "not-true");
});

test("down claim with period: SOL down this month", () => {
  const r = check("SOL is down 20% this month", SOL); // actual -25.48%
  assert.strictEqual(r.verdict, "true");
  assert.match(r.sentence, /down 25\.48% this month/);
});

test("rank claim: SOL really is top 10", () => {
  const r = check("SOL is a top 10 coin", SOL);
  assert.strictEqual(r.verdict, "true");
  assert.match(r.sentence, /#7/);
});

test("rank claim: JUP is NOT top 10", () => {
  const r = check("JUP is a top 10 coin!", JUP);
  assert.strictEqual(r.verdict, "not-true");
  assert.match(r.sentence, /#75/);
});

test("volume claim with a real number: BONK over $100M/day is false ($34.5M actual)", () => {
  const r = check("BONK does over $100 million in volume a day!", BONK);
  assert.strictEqual(r.verdict, "not-true");
  assert.match(r.sentence, /\$34\.53 million/);
});

test("vague volume claim cannot be verified — and the app says why", () => {
  const r = check("BONK has huge volume right now!", BONK);
  assert.strictEqual(r.verdict, "cant-verify");
  assert.match(r.sentence, /too vague/);
});

test("market cap claim: PYTH over $1 billion is false ($365M actual)", () => {
  const r = check("PYTH is worth over $1 billion!", PYTH);
  assert.strictEqual(r.verdict, "not-true");
  assert.match(r.sentence, /\$365\.38 million/);
});

test("market cap claim that holds: SOL over $1 billion", () => {
  const r = check("SOL is worth over $1 billion", SOL);
  assert.strictEqual(r.verdict, "true");
  assert.match(r.sentence, /\$40\.88 billion/);
});

test("'10x' with no starting point is refused, not guessed", () => {
  const r = check("BONK did a 10x!", BONK);
  assert.strictEqual(r.verdict, "cant-verify");
  assert.match(r.sentence, /from when/);
});

test("'2x this month' against a coin down 25% this month -> NOT TRUE", () => {
  const r = check("SOL did a 2x this month!", SOL);
  assert.strictEqual(r.verdict, "not-true");
});

test("price-level claim: SOL over $50 is true, over $100 is not", () => {
  assert.strictEqual(check("SOL is over $50", SOL).verdict, "true");
  assert.strictEqual(check("SOL is over $100", SOL).verdict, "not-true");
});

test("missing data yields CAN'T VERIFY, never a fabricated verdict", () => {
  const empty = { name: "GhostCoin", symbol: "GST", current_price: null, market_cap: null, market_cap_rank: null, total_volume: null, chg: { "24h": null, "7d": null, "30d": null } };
  assert.strictEqual(check("GhostCoin is up 5% today", empty).verdict, "cant-verify");
  assert.strictEqual(check("GhostCoin is a top 10 coin", empty).verdict, "cant-verify");
  assert.strictEqual(check("GhostCoin is worth over $1 billion", empty).verdict, "cant-verify");
});

test("gibberish claim is honestly unverifiable", () => {
  const r = check("this coin is going to the moon trust me bro", SOL);
  assert.strictEqual(r.verdict, "cant-verify");
});

test("formatters stay plain-language", () => {
  assert.strictEqual(V.fmtMoney(40876899270), "$40.88 billion");
  assert.strictEqual(V.fmtMoney(34531538), "$34.53 million");
  assert.strictEqual(V.fmtPrice(68.94), "$68.94");
  assert.strictEqual(V.fmtPrice(0.00000206), "$0.00000206");
});

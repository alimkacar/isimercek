import test from "node:test";
import assert from "node:assert/strict";
import { calculateCondensate } from "../public/core.mjs";
import { turgutlu, demoEmissionFactors } from "../public/fixtures.mjs";
import { runSensitivity, breakEvenPct, CONDENSATE_PARAMS } from "../public/sensitivity.mjs";

const clone = value => structuredClone(value);
const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);
const run = (params = CONDENSATE_PARAMS, scenario = turgutlu.condensate, baseline = turgutlu.baseline, options) =>
  runSensitivity(calculateCondensate, baseline, scenario, demoEmissionFactors, params, options);
const rowOf = (result, key) => result.rows.find(row => row.key === key);
const gasSavings = (overrides = {}) =>
  calculateCondensate(turgutlu.baseline, { ...turgutlu.condensate, ...overrides }, demoEmissionFactors).gasSavingsSm3;

test("S01 base matches the turgutlu reference (554,561.67 TL, 9.74 months)", () => {
  const result = run();
  assert.equal(result.status, "calculated");
  assert.equal(result.deltaPct, 20);
  near(result.base.netSavingsTl, 554561.67, 0.01);
  near(result.base.simplePaybackMonths, 9.74, 0.01);
});

test("S02 flow +20% raises net savings by exactly the gas part", () => {
  const row = rowOf(run(), "additionalLiquidFlowKgPerHour");
  const gas = gasSavings();
  near(row.high.netSavingsTl - run().base.netSavingsTl, 0.2 * gas * 18.5, 1e-6);
  near(run().base.netSavingsTl - row.low.netSavingsTl, 0.2 * gas * 18.5, 1e-6);
  assert.equal(row.lowValue, 800);
  assert.equal(row.highValue, 1200);
  near(row.swingTl, 0.4 * gas * 18.5, 1e-6);
});

test("S03 deltaT mode scales (return - makeup) and keeps makeup fixed", () => {
  const input = clone(turgutlu.condensate);
  const row = rowOf(run(CONDENSATE_PARAMS, input), "returnTemperatureC");
  assert.equal(row.mode, "deltaT");
  assert.equal(row.baseValue, 60);
  near(row.lowValue, 20 + 48);
  near(row.highValue, 20 + 72);
  const expected = calculateCondensate(turgutlu.baseline, { ...input, returnTemperatureC: 92 }, demoEmissionFactors);
  near(row.high.netSavingsTl, expected.netSavingsTl, 1e-9);
  assert.equal(input.makeupTemperatureC, 20);
});

test("S04 deltaT high side is clamped at 100 C and flagged", () => {
  const input = { ...clone(turgutlu.condensate), returnTemperatureC: 95 };
  const row = rowOf(run(CONDENSATE_PARAMS, input), "returnTemperatureC");
  assert.equal(row.clamped, true);
  assert.equal(row.highValue, 100);
  assert.equal(row.high.status, "calculated");
});

test("S05 efficiency fraction is clamped to 1 and flagged; other rows are not", () => {
  const result = run();
  const row = rowOf(result, "boilerEfficiencyLhv");
  assert.equal(row.clamped, true);
  assert.equal(row.highValue, 1);
  near(row.lowValue, 0.72);
  assert.equal(rowOf(result, "gasPriceTlPerSm3").clamped, false);
});

test("S06 params with missing base value are skipped; unknown net savings blocks", () => {
  const input = clone(turgutlu.condensate);
  delete input.investmentTl;
  const result = run(CONDENSATE_PARAMS, input);
  assert.equal(result.status, "calculated");
  assert.equal(rowOf(result, "investmentTl"), undefined);
  assert.equal(result.rows.length, CONDENSATE_PARAMS.length - 1);
  const noPrice = run(CONDENSATE_PARAMS, { ...clone(turgutlu.condensate), gasPriceTlPerSm3: null });
  assert.equal(noPrice.status, "blocked");
  assert.equal(noPrice.reasons[0].code, "net_savings_unknown");
});

test("S07 blocked base returns blocked with reasons and no rows", () => {
  const input = { ...clone(turgutlu.condensate), flowBasis: null };
  const result = run(CONDENSATE_PARAMS, input);
  assert.equal(result.status, "blocked");
  assert.equal(result.rows.length, 0);
  assert.equal(result.mostInfluential, null);
  assert.equal(result.reasons[0].code, "flow_basis_unconfirmed");
});

test("S08 high run exceeding baseline gas is reported as blocked, not thrown", () => {
  const baseline = { ...clone(turgutlu.baseline), gasSm3: 35000 };
  const row = rowOf(run(CONDENSATE_PARAMS, turgutlu.condensate, baseline), "additionalLiquidFlowKgPerHour");
  assert.equal(row.high.status, "blocked");
  assert.equal(row.high.reasons[0].code, "baseline_exceeded");
  assert.equal(row.high.netSavingsTl, null);
  assert.equal(row.swingTl, null);
  assert.equal(row.low.status, "calculated");
});

test("S09 InputError in a perturbed run becomes an error row", () => {
  // Çalışma saati 8760 sınırına çok yakın: +%20 sınırı aşar.
  const input = { ...clone(turgutlu.condensate), operatingHours: 8000 };
  const row = rowOf(run(CONDENSATE_PARAMS, input), "operatingHours");
  assert.equal(row.high.status, "error");
  assert.match(row.high.error, /operatingHours/);
  assert.equal(row.swingTl, null);
});

test("S10 inputs are never mutated", () => {
  const baseline = clone(turgutlu.baseline), input = clone(turgutlu.condensate), factors = clone(demoEmissionFactors);
  runSensitivity(calculateCondensate, baseline, input, factors, CONDENSATE_PARAMS, { deltaPct: 30 });
  breakEvenPct(calculateCondensate, baseline, input, factors, "investmentTl", 15);
  assert.deepEqual(baseline, turgutlu.baseline);
  assert.deepEqual(input, turgutlu.condensate);
  assert.deepEqual(factors, demoEmissionFactors);
});

test("S11 rows are sorted by swing descending and mostInfluential is the first", () => {
  const result = run();
  const swings = result.rows.map(row => row.swingTl);
  assert.deepEqual([...swings].sort((a, b) => b - a), swings);
  assert.equal(result.mostInfluential, result.rows[0].key);
  // Yatırım net tasarrufu etkilemez.
  near(rowOf(result, "investmentTl").swingTl, 0, 1e-9);
  assert.equal(result.rows.at(-1).key, "investmentTl");
  // Yatırım ±%20 → geri ödeme ±%20.
  near(rowOf(result, "investmentTl").high.simplePaybackMonths, run().base.simplePaybackMonths * 1.2, 1e-9);
});

test("S12 deltaPct option changes the perturbation size", () => {
  const row = rowOf(run(CONDENSATE_PARAMS, turgutlu.condensate, turgutlu.baseline, { deltaPct: 10 }),
    "operatingHours");
  assert.equal(row.lowValue, 3600);
  assert.equal(row.highValue, 4400);
});

test("S13 breakEvenPct for investment to reach 15 months matches the analytic value", () => {
  const net = 554561.67;
  const analytic = (15 / 12 * net / 450000 - 1) * 100; // ≈ +54.04 %
  const pct = breakEvenPct(calculateCondensate, turgutlu.baseline, turgutlu.condensate,
    demoEmissionFactors, "investmentTl", 15);
  near(pct, analytic, 0.01);
  assert.ok(pct > 53.9 && pct < 54.2);
});

test("S14 breakEvenPct for gas price solves price drop that pushes payback to 15 months", () => {
  const pct = breakEvenPct(calculateCondensate, turgutlu.baseline, turgutlu.condensate,
    demoEmissionFactors, "gasPriceTlPerSm3", 15);
  const gas = gasSavings();
  // net(p) = gas*18.5*(1+p) - 8000*4.2 - 10000 ; yatırım/net*12 = 15
  const needNet = 450000 * 12 / 15;
  const analytic = ((needNet + 8000 * 4.2 + 10000) / (gas * 18.5) - 1) * 100;
  near(pct, analytic, 1e-6);
  assert.ok(pct < 0);
});

test("S15 breakEvenPct returns null when target is not bracketed in -90..+300", () => {
  assert.equal(breakEvenPct(calculateCondensate, turgutlu.baseline, turgutlu.condensate,
    demoEmissionFactors, "investmentTl", 1000), null);
  assert.equal(breakEvenPct(calculateCondensate, turgutlu.baseline, turgutlu.condensate,
    demoEmissionFactors, "notAKey", 15), null);
});

test("S16 breakEvenPct supports deltaT params and tolerates blocked regions", () => {
  const pct = breakEvenPct(calculateCondensate, turgutlu.baseline, turgutlu.condensate,
    demoEmissionFactors, { key: "returnTemperatureC", mode: "deltaT" }, 20);
  assert.ok(pct !== null && pct < 0, `pct=${pct}`); // ΔT düşünce geri ödeme uzar
  const input = { ...turgutlu.condensate, returnTemperatureC: 20 + 60 * (1 + pct / 100) };
  near(calculateCondensate(turgutlu.baseline, input, demoEmissionFactors).simplePaybackMonths, 20, 1e-6);
});

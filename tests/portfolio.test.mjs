import test from "node:test";
import assert from "node:assert/strict";
import { calculateCondensate, calculateBaseline } from "../public/core.mjs";
import { turgutlu, demoEmissionFactors } from "../public/fixtures.mjs";
import { buildPortfolio, toCsv } from "../public/portfolio.mjs";

const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);
const measure = (overrides = {}) => ({
  status: "calculated", measure: "x", energyCarrier: "gas", period: { kind: "year" },
  finalEnergySavingsKWh: 1000, electricitySavingsKWh: 0, gasSavingsSm3: 100,
  netSavingsTl: 1000, investmentTl: 2000, simplePaybackMonths: 24, emissionsReductionTco2: 0.5,
  ...overrides
});
const entries = () => [
  { id: "a", title: "A yavaş", result: measure({ simplePaybackMonths: 24 }) },
  { id: "b", title: "B hızlı", result: measure({ simplePaybackMonths: 6, netSavingsTl: 4000, investmentTl: 2000 }) },
  { id: "c", title: "C geri ödemesiz", result: measure({ simplePaybackMonths: null, netSavingsTl: 500 }) },
  { id: "d", title: "D geri ödemesiz yüksek", result: measure({ simplePaybackMonths: null, netSavingsTl: 900 }) },
  { id: "e", title: "E hesaplanmadı", result: { status: "blocked", reasons: [{ code: "x", message: "Veri eksik." }] } }
];

test("P01 rows are sorted by payback asc, nulls last, then net savings desc", () => {
  const portfolio = buildPortfolio(entries());
  assert.deepEqual(portfolio.rows.map(row => row.id), ["b", "a", "d", "c"]);
  assert.equal(portfolio.count, 4);
});

test("P02 non-calculated entries are skipped with the first reason", () => {
  const { skipped, rows } = buildPortfolio(entries());
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].id, "e");
  assert.equal(skipped[0].reason, "Veri eksik.");
  assert.equal(rows.some(row => row.id === "e"), false);
});

test("P03 totals sum known columns and combined payback uses total investment / total TL", () => {
  const { totals, partial, known } = buildPortfolio(entries());
  assert.equal(totals.gasSm3, 400);
  assert.equal(totals.netSavingsTl, 1000 + 4000 + 500 + 900);
  assert.equal(totals.investmentTl, 8000);
  near(totals.paybackMonths, 8000 / 6400 * 12);
  assert.equal(partial, false);
  assert.equal(known.netSavingsTl, 4);
});

test("P04 unknown values make the column total null and flag partial", () => {
  const list = entries();
  list[0].result = measure({ investmentTl: null, emissionsReductionTco2: null });
  const { totals, partial, known } = buildPortfolio(list);
  assert.equal(totals.investmentTl, null);
  assert.equal(totals.tco2, null);
  assert.equal(totals.paybackMonths, null);
  assert.equal(totals.netSavingsTl, 6400);
  assert.equal(partial, true);
  assert.equal(known.investmentTl, 3);
});

test("P05 condensate result is normalized (netEnergy, model investment, -additional electricity)", () => {
  const result = calculateCondensate(turgutlu.baseline, turgutlu.condensate, demoEmissionFactors);
  const { rows, totals } = buildPortfolio([{ id: "kondens", title: "Kondens", result }]);
  const row = rows[0];
  assert.equal(row.finalEnergyKWh, result.netEnergySavingsKWh);
  assert.equal(row.investmentTl, 450000);
  assert.equal(row.electricityKWh, -8000);
  assert.equal(row.gasSm3, result.gasSavingsSm3);
  near(row.paybackMonths, 9.74, 0.01);
  near(totals.netSavingsTl, 554561.67, 0.01);
  near(totals.paybackMonths, 9.74, 0.01);
});

test("P06 interaction warning is always present", () => {
  for (const list of [entries(), []]) {
    const { warnings } = buildPortfolio(list);
    const w = warnings.find(item => item.code === "interaction");
    assert.ok(w);
    assert.match(w.message, /birbirini etkiler/);
    assert.match(w.message, /üst sınır/);
  }
});

test("P07 baseline overruns raise gas and electricity warnings and shares are computed", () => {
  const baseline = calculateBaseline({ ...turgutlu.baseline, gasSm3: 300, electricityKWh: 1000 }, demoEmissionFactors);
  const list = [{ id: "a", title: "A", result: measure({ gasSavingsSm3: 200, electricitySavingsKWh: 600 }) },
    { id: "b", title: "B", result: measure({ gasSavingsSm3: 150, electricitySavingsKWh: 500 }) }];
  const { warnings, shareOfBaseline } = buildPortfolio(list, { baseline });
  assert.ok(warnings.some(w => w.code === "gas_exceeds_baseline"));
  assert.ok(warnings.some(w => w.code === "electricity_exceeds_baseline"));
  near(shareOfBaseline.gasPct, 350 / 300 * 100);
  near(shareOfBaseline.electricityPct, 110);
});

test("P08 no baseline warnings when within baseline; shares null without baseline", () => {
  const baseline = calculateBaseline(turgutlu.baseline, demoEmissionFactors);
  const result = calculateCondensate(turgutlu.baseline, turgutlu.condensate, demoEmissionFactors);
  const withBase = buildPortfolio([{ id: "k", title: "K", result }], { baseline });
  assert.equal(withBase.warnings.some(w => w.code.endsWith("exceeds_baseline")), false);
  near(withBase.shareOfBaseline.gasPct, 100 * result.gasSavingsSm3 / 815000);
  near(withBase.shareOfBaseline.finalEnergyPct, 100 * result.netEnergySavingsKWh / baseline.totalFinalEnergyKWh);
  assert.equal(buildPortfolio([{ id: "k", title: "K", result }]).shareOfBaseline, null);
});

test("P09 empty portfolio yields unknown (null) totals, not zero; no payback or partial flag", () => {
  const p = buildPortfolio([]);
  assert.equal(p.count, 0);
  assert.equal(p.totals.netSavingsTl, null);
  assert.equal(p.totals.paybackMonths, null);
  assert.equal(p.partial, false);
});

test("P10 CSV: BOM, semicolons, decimal comma, header, totals row, empty for unknown", () => {
  const list = entries();
  list[0].result = measure({ investmentTl: null, netSavingsTl: 1234.567, simplePaybackMonths: 9.744 });
  const csv = toCsv(buildPortfolio(list));
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  const lines = csv.slice(1).trim().split("\r\n");
  const header = lines[0].split(";");
  assert.equal(header.length, 8);
  assert.equal(header[0], "Önlem");
  assert.match(header[3], /Sm³/);
  const rowA = lines.find(line => line.startsWith("A yavaş")).split(";");
  assert.equal(rowA.length, 8);
  assert.equal(rowA[4], "1234,57");
  assert.equal(rowA[5], "");
  assert.equal(rowA[6], "9,74");
  assert.equal(rowA[3], "100");
  assert.ok(lines.some(line => line.startsWith("Toplam (üst sınır);")));
  assert.equal(csv.includes("1234.57"), false);
});

test("P11 CSV lists skipped measures and warnings; quotes and formula prefixes are escaped", () => {
  const list = [{ id: "x", title: "=SUM(A1);\"x\"", result: measure() },
    { id: "y", title: "Y", result: { status: "blocked", reasons: [{ message: "Eksik; veri" }] } }];
  const csv = toCsv(buildPortfolio(list));
  assert.ok(csv.includes("\"'=SUM(A1);\"\"x\"\"\""));
  assert.ok(csv.includes("Hesaplanmadı: Y;\"Eksik; veri\""));
  assert.ok(csv.includes("Uyarı;"));
});

test("P12 inputs are not mutated by buildPortfolio", () => {
  const list = entries(), copy = structuredClone(list);
  buildPortfolio(list);
  assert.deepEqual(list, copy);
});

test("tek enerji türünü etkileyen önlemlerde diğer tür 0 sayılır; toplamlar tamamlanır", () => {
  const gasOnly = { status: "calculated", energyCarrier: "gas", finalEnergySavingsKWh: 1000, electricitySavingsKWh: null,
    gasSm3: undefined, gasSavingsSm3: 100, netSavingsTl: 1850, investmentTl: 1000, simplePaybackMonths: 6.5, emissionsReductionTco2: 0.2 };
  const electricOnly = { status: "calculated", energyCarrier: "electricity", finalEnergySavingsKWh: 500, electricitySavingsKWh: 500,
    gasSavingsSm3: null, netSavingsTl: 2100, investmentTl: 500, simplePaybackMonths: 2.9, emissionsReductionTco2: 0.24 };
  const p = buildPortfolio([{ id: "g", title: "Gaz", result: gasOnly }, { id: "e", title: "Elektrik", result: electricOnly }]);
  assert.equal(p.totals.gasSm3, 100);
  assert.equal(p.totals.electricityKWh, 500);
  assert.equal(p.partial, false);
});

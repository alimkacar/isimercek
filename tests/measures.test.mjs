import test from "node:test";
import assert from "node:assert/strict";
import { InputError } from "../public/core.mjs";
import {
  calculateCompressedAirLeak, calculateSteamTrapLoss, calculatePipeInsulation,
  saturatedVaporEnthalpy, MEASURES
} from "../public/measures.mjs";
import { annualPeriod, monthlyPeriod, demoEmissionFactors, turgutlu } from "../public/fixtures.mjs";

const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `${actual} ≈ ${expected} değil`);

const baseline = { ...turgutlu.baseline, period: { ...annualPeriod } };
const air = (extra = {}) => ({
  period: { ...annualPeriod }, systemPresent: true, compressorKw: 30, unloadedPowerKw: 6, loadSeconds: 120,
  unloadSeconds: 480, pressurizedHours: 6000, targetLeakFraction: 0.1,
  electricityPriceTlPerKWh: 4.2, repairCostTl: 30000, ...extra
});
const trap = (extra = {}) => ({
  period: { ...annualPeriod }, steamPresent: true, failedOpenCount: 3, orificeMm: 6,
  pressureBarGauge: 10, openFraction: 0.5, operatingHours: 4000, makeupTemperatureC: 80,
  boilerEfficiencyLhv: 0.9, gasPriceTlPerSm3: 18.5, repairCostTl: 6000, ...extra
});
const pipe = (extra = {}) => ({
  period: { ...annualPeriod }, steamPresent: true, bareLengthM: 100, outerDiameterMm: 60.3,
  surfaceTemperatureC: 150, ambientTemperatureC: 20, emissivity: 0.9, operatingHours: 4000,
  insulationEfficiency: 0.9, boilerEfficiencyLhv: 0.9, gasPriceTlPerSm3: 18.5,
  investmentTl: 100000, ...extra
});

/* ------------------------------------------------------------ Basınçlı hava */
test("hava: kaçak oranı, gücü ve tasarruf elle hesaplanan değerlerle eşleşir", () => {
  const r = calculateCompressedAirLeak(baseline, air());
  assert.equal(r.status, "calculated");
  assert.equal(r.resultType, "scenario_not_measured");
  assert.equal(r.measure, "compressed_air");
  assert.equal(r.energyCarrier, "electricity");
  // leak = 120/(120+480) = 0.2; artımlı güç = 30-6 = 24 kW
  // leakPower = 24*0.2 = 4.8 kW; leakEnergy = 4.8*6000 = 28800 kWh
  near(r.details.leakFraction, 0.2);
  near(r.details.leakPowerKw, 4.8);
  near(r.details.leakEnergyKWh, 28800);
  // savings = 24 * (0.2-0.1) * 6000 = 14400 kWh
  near(r.finalEnergySavingsKWh, 14400);
  near(r.electricitySavingsKWh, 14400);
  assert.equal(r.gasSavingsSm3, null);
  // percent = 14400/1350000*100 = 1.0667
  near(r.percentOfBaseline, 100 * 14400 / 1350000);
  // net = 14400*4.2 = 60480 TL; payback = 30000/60480*12 = 5.9524 ay
  near(r.netSavingsTl, 60480);
  assert.equal(r.investmentTl, 30000);
  near(r.simplePaybackMonths, 30000 / 60480 * 12);
  assert.deepEqual(r.missingMoneyInputs, []);
  assert.equal(r.details.belowTarget, false);
  assert.match(r.model.scope, /VSD/);
  assert.ok(r.model.source.includes("Tip Sheet #3"));
});

test("hava: sistem yok -> ineligible no_compressed_air", () => {
  const r = calculateCompressedAirLeak(baseline, { period: { ...annualPeriod }, systemPresent: false });
  assert.equal(r.status, "ineligible");
  assert.equal(r.reasons[0].code, "no_compressed_air");
});

test("hava: sistem varlığı bilinmiyor -> blocked eligibility_unknown", () => {
  const r = calculateCompressedAirLeak(baseline, air({ systemPresent: null }));
  assert.equal(r.status, "blocked");
  assert.equal(r.reasons[0].code, "eligibility_unknown");
});

test("hava: eksik girdiler alan bazında missing_input verir", () => {
  const r = calculateCompressedAirLeak(baseline, air({ compressorKw: null, loadSeconds: undefined }));
  assert.equal(r.status, "blocked");
  assert.deepEqual(r.reasons.map(x => x.field).sort(), ["compressorKw", "loadSeconds"]);
  assert.ok(r.reasons.every(x => x.code === "missing_input"));
});

test("hava: hedef kaçaktan düşük/eşitse belowTarget ve sıfır tasarruf", () => {
  const r = calculateCompressedAirLeak(baseline, air({ targetLeakFraction: 0.2 }));
  assert.equal(r.status, "calculated");
  assert.equal(r.details.belowTarget, true);
  assert.equal(r.finalEnergySavingsKWh, 0);
  assert.equal(r.simplePaybackMonths, null); // net tasarruf 0
  const higher = calculateCompressedAirLeak(baseline, air({ targetLeakFraction: 0.5 }));
  assert.equal(higher.finalEnergySavingsKWh, 0);
  assert.equal(higher.details.belowTarget, true);
});

test("hava: birim sınırları InputError fırlatır", () => {
  assert.throws(() => calculateCompressedAirLeak(baseline, air({ targetLeakFraction: 1 })), InputError);
  assert.throws(() => calculateCompressedAirLeak(baseline, air({ loadSeconds: 0, unloadSeconds: 0 })), InputError);
  assert.throws(() => calculateCompressedAirLeak(baseline, air({ compressorKw: 0 })), InputError);
  assert.throws(() => calculateCompressedAirLeak(baseline, air({ unloadedPowerKw: 30 })), InputError);
  assert.throws(() => calculateCompressedAirLeak(baseline, air({ pressurizedHours: 8761 })), InputError);
  assert.throws(() => calculateCompressedAirLeak(baseline, air({ period: { ...monthlyPeriod } })), InputError);
});

test("hava: aylık dönemde geri ödeme hesaplanmaz; faktörle CO2 çıkar", () => {
  const monthly = { ...baseline, period: { ...monthlyPeriod }, electricityKWh: 42000 };
  // 720 saat: savings = 24*0.1*720 = 1728 kWh
  const r = calculateCompressedAirLeak(monthly, air({ period: { ...monthlyPeriod }, pressurizedHours: 720 }),
    demoEmissionFactors);
  assert.equal(r.status, "calculated");
  near(r.finalEnergySavingsKWh, 1728);
  assert.equal(r.simplePaybackMonths, null);
  assert.match(r.paybackUnavailableReason, /yıllıklaştırma/);
  // CO2 = 1728/1000*0.474 = 0.819072 t
  near(r.emissionsReductionTco2, 0.819072);
});

test("hava: faktör yoksa CO2 null; fiyat/maliyet eksikse TL null ve liste dolu", () => {
  const r = calculateCompressedAirLeak(baseline, air({ electricityPriceTlPerKWh: null, repairCostTl: null }));
  assert.equal(r.emissionsReductionTco2, null);
  assert.equal(r.netSavingsTl, null);
  assert.equal(r.investmentTl, null);
  assert.deepEqual(r.missingMoneyInputs, ["electricityPriceTlPerKWh", "repairCostTl"]);
  assert.equal(r.simplePaybackMonths, null);
});

test("hava: elektrik bazı yok -> hesaplanır ama percentOfBaseline null; aşım -> baseline_exceeded", () => {
  const noBase = calculateCompressedAirLeak({ ...baseline, electricityKWh: null }, air());
  assert.equal(noBase.status, "calculated");
  assert.equal(noBase.percentOfBaseline, null);
  const exceeded = calculateCompressedAirLeak({ ...baseline, electricityKWh: 10000 }, air());
  assert.equal(exceeded.status, "blocked");
  assert.equal(exceeded.reasons[0].code, "baseline_exceeded");
});

/* ------------------------------------------------------------ Buhar kapanı */
test("kapan: Napier SI sabiti lb/sa formülüyle tutarlı", () => {
  // 24.24 lb/h per psia*in2 -> kg/h per bar*mm2:
  // 24.24 * 0.45359237 * 14.50377 / 645.16 = 0.247179
  const si = 24.24 * 0.45359237 * 14.50377 / 645.16;
  near(si, 0.24718, 1e-4);
  const r = calculateSteamTrapLoss(baseline, trap());
  // 1 kapan, tam açık referans: 0.24718 * 11.01325 * 36 = 98.0012 kg/sa
  near(r.details.kgPerHourPerTrap, 0.24718 * 11.01325 * 36);
});

test("kapan: elle hesaplanan zincir (entalpi, buhar, yakıt, gaz)", () => {
  const r = calculateSteamTrapLoss(baseline, trap());
  assert.equal(r.status, "calculated");
  assert.equal(r.measure, "steam_traps");
  assert.equal(r.energyCarrier, "gas");
  // P_abs = 10 + 1.01325 = 11.01325 bar; h_g = 2777.1 + (2783.8-2777.1)*(1.01325/2) = 2780.4944 kJ/kg
  near(r.details.pressureBarAbs, 11.01325);
  near(r.details.hgKJPerKg, 2780.4943875);
  // kg/sa = 98.00118; kayıp = 3*0.5*98.00118*4000 = 588007.1 kg
  near(r.details.steamLossKg, 588007.109, 1e-6);
  // ısı/kg (taze su 80 C) = 2780.4944 - 4.186*80 = 2445.6144 kJ; kWh = 588007.1*2445.6144/3600 = 399455.2
  near(r.details.heatPerKgKJ, 2445.6143875);
  near(r.details.lostHeatKWh, 399455.179, 1e-6);
  // yakıt = 399455.2/0.9 = 443839.1 kWh; gaz = 443839.1/9.59 = 46281.4 Sm3
  near(r.finalEnergySavingsKWh, 443839.088, 1e-6);
  near(r.gasSavingsSm3, 46281.448, 1e-6);
  assert.equal(r.electricitySavingsKWh, null);
  near(r.percentOfBaseline, 46281.448 / 815000 * 100, 1e-6);
  // net = 46281.448*18.5 = 856206.8 TL; geri ödeme = 6000/856206.8*12 = 0.0841 ay
  near(r.netSavingsTl, 856206.79, 1e-6);
  near(r.simplePaybackMonths, 6000 / 856206.79 * 12, 1e-5);
  // CO2 = 443839.1/1000*0.20196
  const withFactors = calculateSteamTrapLoss(baseline, trap(), demoEmissionFactors);
  near(withFactors.emissionsReductionTco2, 443.839088 * 0.20196, 1e-6);
});

test("kapan: entalpi tablosu düğüm noktaları ve enterpolasyon", () => {
  near(saturatedVaporEnthalpy(1), 2674.9);
  near(saturatedVaporEnthalpy(20), 2798.3);
  near(saturatedVaporEnthalpy(11), 2777.1 + (2783.8 - 2777.1) / 2); // 2780.45
  assert.throws(() => saturatedVaporEnthalpy(0.9), InputError);
  assert.throws(() => saturatedVaporEnthalpy(20.1), InputError);
});

test("kapan: tablo dışı basınç InputError (barg 19 -> 20.01 bar mutlak)", () => {
  assert.throws(() => calculateSteamTrapLoss(baseline, trap({ pressureBarGauge: 19 })), InputError);
  assert.throws(() => calculateSteamTrapLoss(baseline, trap({ pressureBarGauge: -0.5 })), InputError);
  // Napier yalnız kritik akışta geçerli: mutlak basınç < 2 bar reddedilir (0.5 barg = 1.51 bar)
  assert.throws(() => calculateSteamTrapLoss(baseline, trap({ pressureBarGauge: 0.5 })), InputError);
  assert.throws(() => calculateSteamTrapLoss(baseline, trap({ failedOpenCount: 1.5 })), InputError);
  assert.throws(() => calculateSteamTrapLoss(baseline, trap({ openFraction: 1.2 })), InputError);
  assert.throws(() => calculateSteamTrapLoss(baseline, trap({ makeupTemperatureC: 101 })), InputError);
});

test("kapan: arızalı kapan sayısı 0 -> hesaplanır, sıfır tasarruf", () => {
  const r = calculateSteamTrapLoss(baseline, trap({ failedOpenCount: 0 }));
  assert.equal(r.status, "calculated");
  assert.equal(r.finalEnergySavingsKWh, 0);
  assert.equal(r.gasSavingsSm3, 0);
  assert.equal(r.netSavingsTl, 0);
  assert.equal(r.simplePaybackMonths, null);
});

test("kapan: durum kapıları ve eksik girdiler (openFraction varsayılanı yok)", () => {
  assert.equal(calculateSteamTrapLoss(baseline, trap({ steamPresent: false })).reasons[0].code, "no_steam");
  assert.equal(calculateSteamTrapLoss(baseline, trap({ steamPresent: null })).reasons[0].code, "eligibility_unknown");
  const r = calculateSteamTrapLoss({ ...baseline, gasSm3: null, gasLhvKWhPerSm3: null },
    trap({ openFraction: null }));
  assert.equal(r.status, "blocked");
  assert.deepEqual(r.reasons.map(x => x.field).sort(),
    ["baseline.gasLhvKWhPerSm3", "baseline.gasSm3", "openFraction"]);
});

test("kapan: gaz tasarrufu tesis gazını aşarsa baseline_exceeded", () => {
  const r = calculateSteamTrapLoss({ ...baseline, gasSm3: 20000 }, trap());
  assert.equal(r.status, "blocked");
  assert.equal(r.reasons[0].code, "baseline_exceeded");
});

/* ------------------------------------------------------------ Boru yalıtımı */
test("yalıtım: referans nokta 60.3 mm, 150/20 C, e=0.9 -> yaklaşık 460 W/m", () => {
  const r = calculatePipeInsulation(baseline, pipe());
  assert.equal(r.status, "calculated");
  assert.equal(r.measure, "steam_insulation");
  // dT = 130; D = 0.0603 m; h_c = 1.32*(130/0.0603)^0.25 = 1.32*6.8141 = 8.9946
  near(r.details.hConvection, 8.99457, 1e-4);
  // Ts = 423.15, Ta = 293.15; (Ts^4-Ta^4) = 3.2060e10-7.3852e9 = 2.4675e10
  // h_r = 0.9*5.670374e-8*2.4675e10/130 = 9.6869
  near(r.details.hRadiation, 9.68687, 1e-4);
  // q = (8.9946+9.6869)*pi*0.0603*130 = 18.6815*24.6256 = 460.07 W/m
  assert.ok(Math.abs(r.details.wattsPerMeter - 460) / 460 <= 0.03);
  near(r.details.wattsPerMeter, 460.0667, 1e-5);
});

test("yalıtım: enerji ve gaz zinciri elle hesaplanan değerlerle eşleşir", () => {
  const r = calculatePipeInsulation(baseline, pipe());
  // çıplak kayıp = 460.0667*100*4000/1000 = 184026.7 kWh
  near(r.details.bareLossKWh, 184026.696, 1e-6);
  // geri kazanılan = 184026.7*0.9 = 165624.03 kWh; yakıt = /0.9 = 184026.7 kWh
  near(r.details.recoveredHeatKWh, 165624.027, 1e-6);
  near(r.finalEnergySavingsKWh, 184026.696, 1e-6);
  // gaz = 184026.7/9.59 = 19189.4 Sm3
  near(r.gasSavingsSm3, 19189.4365, 1e-6);
  near(r.percentOfBaseline, 19189.4365 / 815000 * 100, 1e-6);
  // net = 19189.4365*18.5 = 355004.6 TL; geri ödeme = 100000/355004.6*12 = 3.38 ay
  near(r.netSavingsTl, 355004.576, 1e-6);
  near(r.simplePaybackMonths, 100000 / 355004.576 * 12, 1e-5);
  assert.equal(r.investmentTl, 100000);
  assert.match(r.model.scope, /eşdeğer boru uzunluğu/);
});

test("yalıtım: yüzey <= ortam, emisivite ve etkinlik sınırları InputError", () => {
  assert.throws(() => calculatePipeInsulation(baseline, pipe({ surfaceTemperatureC: 20 })), InputError);
  assert.throws(() => calculatePipeInsulation(baseline, pipe({ surfaceTemperatureC: 10 })), InputError);
  assert.throws(() => calculatePipeInsulation(baseline, pipe({ emissivity: 1.1 })), InputError);
  assert.throws(() => calculatePipeInsulation(baseline, pipe({ insulationEfficiency: 1 })), InputError);
  assert.throws(() => calculatePipeInsulation(baseline, pipe({ bareLengthM: 0 })), InputError);
});

test("yalıtım: kapılar, aylık dönem ve baseline_exceeded", () => {
  assert.equal(calculatePipeInsulation(baseline, pipe({ steamPresent: false })).status, "ineligible");
  assert.equal(calculatePipeInsulation(baseline, pipe({ steamPresent: null })).status, "blocked");
  const missingEmissivity = calculatePipeInsulation(baseline, pipe({ emissivity: null }));
  assert.equal(missingEmissivity.reasons[0].field, "emissivity");
  const monthly = calculatePipeInsulation({ ...baseline, period: { ...monthlyPeriod } },
    pipe({ period: { ...monthlyPeriod }, operatingHours: 700 }));
  assert.equal(monthly.status, "calculated");
  assert.equal(monthly.simplePaybackMonths, null);
  const exceeded = calculatePipeInsulation({ ...baseline, gasSm3: 1000 }, pipe());
  assert.equal(exceeded.reasons[0].code, "baseline_exceeded");
});

/* ------------------------------------------------------------ Ortak */
test("üç önlem aynı sonuç alan adlarını taşır", () => {
  const results = [
    calculateCompressedAirLeak(baseline, air()),
    calculateSteamTrapLoss(baseline, trap()),
    calculatePipeInsulation(baseline, pipe())
  ];
  for (const r of results) {
    for (const key of ["status", "resultType", "measure", "energyCarrier", "period",
      "finalEnergySavingsKWh", "electricitySavingsKWh", "gasSavingsSm3", "netSavingsTl", "investmentTl",
      "missingMoneyInputs", "simplePaybackMonths", "paybackUnavailableReason", "emissionsReductionTco2",
      "percentOfBaseline", "details", "model"])
      assert.ok(key in r, `${r.measure}: ${key} eksik`);
    for (const key of ["formula", "scope", "source", "inputs"]) assert.ok(r.model[key]);
  }
  assert.equal(results[0].gasSavingsSm3 === null, true);
  assert.equal(results[1].electricitySavingsKWh === null, true);
});

test("girdiler ve baseline değiştirilmez", () => {
  const b = JSON.stringify(baseline);
  const inputs = [air(), trap(), pipe()];
  const copies = inputs.map(x => JSON.stringify(x));
  calculateCompressedAirLeak(baseline, inputs[0], demoEmissionFactors);
  calculateSteamTrapLoss(baseline, inputs[1], demoEmissionFactors);
  calculatePipeInsulation(baseline, inputs[2], demoEmissionFactors);
  assert.equal(JSON.stringify(baseline), b);
  inputs.forEach((x, i) => assert.equal(JSON.stringify(x), copies[i]));
});

test("MEASURES üst verisi: üç önlem, Türkçe etiket, birim ve ipucu içerir", () => {
  assert.deepEqual(MEASURES.map(m => m.id), ["compressed_air", "steam_traps", "steam_insulation"]);
  for (const m of MEASURES) {
    assert.ok(m.title && ["electricity", "gas"].includes(m.carrier));
    assert.ok(m.fields.length >= 7);
    for (const field of m.fields) {
      assert.ok(field.key && field.label && field.unit && field.hint, `${m.id}.${field.key}`);
    }
  }
  const leak = MEASURES[0].fields.find(x => x.key === "loadSeconds");
  assert.match(leak.hint, /10 dakikalık/);
});

test("baseline veya dönem uyumsuzluğu InputError", () => {
  assert.throws(() => calculateCompressedAirLeak({ ...baseline, electricityKWh: -1 }, air()), InputError);
  assert.throws(() => calculateSteamTrapLoss(baseline, trap({ period: null })), InputError);
  assert.throws(() => calculatePipeInsulation(baseline, null), InputError);
});

/**
 * IsıMercek önlem hesapları: basınçlı hava kaçağı, buhar kapanı kaybı, çıplak buhar hattı yalıtımı.
 * Ağ, yapay zeka, kalıcılık veya örtük varsayılan yoktur. Tüm girdiler açıkça verilen döneme aittir.
 * Sonuçlar ölçüm değil senaryodur (resultType: scenario_not_measured).
 */
import { InputError, validateBaseline } from "./core.mjs";

const missing = value => value === null || value === undefined;
const issue = (errors, field, message) => errors.push({ field, message });
const numeric = (value, field, errors, { min = 0, max = Infinity, positive = false } = {}) => {
  if (missing(value)) return;
  if (typeof value !== "number" || !Number.isFinite(value) ||
      value < min || value > max || (positive && value <= 0)) {
    issue(errors, field, `Sonlu sayı olmalı; ${positive ? "0'dan büyük" : `en az ${min}`}, en fazla ${max}.`);
  }
};
const exclusiveMax = (value, field, errors, limit) => {
  if (!missing(value) && typeof value === "number" && Number.isFinite(value) && value >= limit)
    issue(errors, field, `${limit} değerinden küçük olmalı.`);
};
const triState = (value, field, errors) => {
  if (!missing(value) && typeof value !== "boolean")
    issue(errors, field, "true, false veya null olmalı.");
};
function finiteResults(values) {
  const errors = Object.entries(values).filter(([, value]) => !missing(value) && !Number.isFinite(value))
    .map(([field]) => ({ field, message: "Hesap sayısal sınırı aşıyor; girdileri kontrol edin." }));
  if (errors.length) throw new InputError(errors);
}
const stopped = (status, code, message) => ({ status, reasons: [{ code, message }] });

function dateMillis(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

// core.mjs ile aynı dönem kuralları (core.mjs'te dışa aktarılmadığı için kopya).
function checkPeriod(period, errors, prefix = "period") {
  if (!period || typeof period !== "object") {
    issue(errors, prefix, "Başlangıç ve bitiş tarihli dönem gerekli.");
    return null;
  }
  const start = dateMillis(period.start), end = dateMillis(period.end);
  if (start === null || end === null || end < start) {
    issue(errors, prefix, "Geçerli ve sıralı YYYY-MM-DD tarihleri gerekli.");
    return null;
  }
  if (!["month", "year", "custom"].includes(period.kind))
    issue(errors, `${prefix}.kind`, "month, year veya custom olmalı.");
  if (typeof period.label !== "string" || !period.label.trim())
    issue(errors, `${prefix}.label`, "Dönemi açıklayan etiket gerekli.");
  if (period.kind === "year" &&
      (period.start.slice(5) !== "01-01" || period.end !== `${period.start.slice(0, 4)}-12-31`))
    issue(errors, prefix, "Yıllık dönem tam takvim yılı olmalı; diğer aralıklar custom olmalı.");
  if (period.kind === "month" &&
      (period.start.slice(8) !== "01" || period.start.slice(0, 7) !== period.end.slice(0, 7) ||
       new Date(end + 86400000).getUTCDate() !== 1))
    issue(errors, prefix, "Aylık dönem tam takvim ayı olmalı; diğer aralıklar custom olmalı.");
  const calendarHours = (end - start) / 3600000 + 24;
  return period.kind === "year" ? Math.min(calendarHours, 8760) : calendarHours;
}

function validateFactors(factors) {
  if (missing(factors)) return;
  if (typeof factors !== "object" || Array.isArray(factors))
    throw new InputError([{ field: "factors", message: "Katsayılar nesne olmalı." }]);
  const errors = [];
  for (const [key, basis] of [["electricity", "electricity"], ["gas", "LHV"]]) {
    const factor = factors[key];
    if (missing(factor)) continue;
    if (missing(factor.value)) issue(errors, `factors.${key}.value`, "Katsayı gerekli.");
    numeric(factor.value, `factors.${key}.value`, errors);
    if (factor.unit !== "tCO2/MWh" || factor.energyBasis !== basis)
      issue(errors, `factors.${key}`, `Birim tCO2/MWh ve enerji bazı ${basis} olmalı.`);
    if (!Number.isInteger(factor.year) || factor.year < 1900 ||
        typeof factor.source !== "string" || !factor.source.trim() ||
        typeof factor.isDemoAssumption !== "boolean")
      issue(errors, `factors.${key}`, "Yıl, kaynak ve isDemoAssumption bilgileri gerekli.");
  }
  if (errors.length) throw new InputError(errors);
}

const SIGMA = 5.670374419e-8;       // Stefan-Boltzmann sabiti, W/(m²·K⁴)
const WATER_CP_KJ = 4.186;          // kJ/(kg·K)
const ATM_BAR = 1.01325;            // bar

/**
 * DOE Steam Tip Sheet #1 (Napier): kayıp [lb/h] = 24.24 · P[psia] · D[in]².
 * SI dönüşümü: 1 lb = 0,45359237 kg; 1 psia = 0,0689476 bar → 1 bar = 14,5038 psia; 1 in² = 645,16 mm².
 * kg/h = 24.24 · 0.45359237 · 14.5038 / 645.16 · P[bar,abs] · d[mm]² = 0.24718 · P · d².
 */
export const NAPIER_KG_PER_H_PER_BAR_MM2 = 0.24718;

// IAPWS-IF97 doymuş buhar entalpisi h_g [kJ/kg], mutlak basınç [bar].
const STEAM_TABLE = [[1, 2674.9], [2, 2706.2], [3, 2724.9], [4, 2738.1], [5, 2748.1],
  [6, 2756.2], [7, 2762.8], [8, 2768.3], [9, 2773.0], [10, 2777.1], [12, 2783.8],
  [14, 2788.9], [16, 2792.8], [18, 2795.9], [20, 2798.3]];

export function saturatedVaporEnthalpy(pressureBarAbs) {
  const first = STEAM_TABLE[0], last = STEAM_TABLE[STEAM_TABLE.length - 1];
  if (typeof pressureBarAbs !== "number" || !Number.isFinite(pressureBarAbs) ||
      pressureBarAbs < first[0] || pressureBarAbs > last[0])
    throw new InputError([{ field: "pressureBarGauge", message: "Mutlak basınç 1-20 bar aralığında olmalı (tablo kapsamı)." }]);
  for (let i = 1; i < STEAM_TABLE.length; i++) {
    const [p0, h0] = STEAM_TABLE[i - 1], [p1, h1] = STEAM_TABLE[i];
    if (pressureBarAbs <= p1) return h0 + (h1 - h0) * (pressureBarAbs - p0) / (p1 - p0);
  }
  return last[1];
}

/**
 * Ortak ön kontrol: doğrulama, dönem eşleşmesi, uygunluk kapısı, eksik girdi.
 * Durdurma gerekiyorsa durum nesnesi, aksi halde null döner (hata durumunda InputError fırlatır).
 */
function gate(baseline, input, factors, spec) {
  const baselineCheck = validateBaseline(baseline);
  if (!baselineCheck.valid) throw new InputError(baselineCheck.errors);
  validateFactors(factors);
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new InputError([{ field: "input", message: "Girdi nesne olmalı." }]);
  const errors = [];
  const maximumHours = checkPeriod(input.period, errors, "period");
  triState(input[spec.presenceKey], spec.presenceKey, errors);
  for (const [key, options] of Object.entries(spec.rules)) numeric(input[key], key, errors, options);
  const hoursKey = spec.hoursKey;
  if (!missing(input[hoursKey]) && maximumHours !== null && input[hoursKey] > maximumHours)
    issue(errors, hoursKey, `Bu dönem için ${maximumHours} saati aşamaz.`);
  spec.extra?.(input, errors);
  if (errors.length) throw new InputError(errors);
  for (const key of ["kind", "start", "end"])
    if (input.period[key] !== baseline.period[key])
      throw new InputError([{ field: "period", message: "Tesis verisi dönemi ile önlem dönemi aynı olmalı." }]);
  if (input[spec.presenceKey] === false) return stopped("ineligible", spec.noCode, spec.noMessage);
  if (input[spec.presenceKey] !== true)
    return stopped("blocked", "eligibility_unknown", spec.unknownMessage);
  const absent = spec.required.filter(key => missing(input[key]));
  for (const key of spec.baselineRequired ?? [])
    if (missing(baseline[key])) absent.push(`baseline.${key}`);
  if (absent.length)
    return { status: "blocked", reasons: absent.map(field => ({ code: "missing_input", field, message: `${field} gerekli.` })) };
  return null;
}

const baselineExceeded = what => stopped("blocked", "baseline_exceeded",
  `Hesaplanan ${what} tasarrufu aynı dönemdeki tesis tüketimini aşıyor; girdiler çelişkili.`);

/** Her üç önlem için ortak sonuç gövdesi. */
function assemble({ baseline, input, factors, measure, carrier, energySavingsKWh, gasSavingsSm3,
  priceKey, investmentKey, details, model }) {
  const electricitySavingsKWh = carrier === "electricity" ? energySavingsKWh : null;
  const gasSaved = carrier === "gas" ? gasSavingsSm3 : null;
  const price = input[priceKey], investment = input[investmentKey];
  const missingMoneyInputs = [priceKey, investmentKey].filter(key => missing(input[key]));
  const savedQuantity = carrier === "electricity" ? electricitySavingsKWh : gasSaved;
  const netSavingsTl = missing(price) ? null : savedQuantity * price;
  const investmentTl = missing(investment) ? null : investment;
  const simplePaybackMonths = input.period.kind === "year" && investmentTl !== null &&
    netSavingsTl !== null && netSavingsTl > 0 ? investmentTl / netSavingsTl * 12 : null;
  const paybackUnavailableReason = simplePaybackMonths !== null ? null :
    input.period.kind !== "year" ? "Aylık veya özel dönemden otomatik yıllıklaştırma yapılmaz." :
    "Yatırım/onarım maliyeti, birim fiyat ve pozitif net yıllık tasarruf gerekli.";
  let emissionsReductionTco2 = null;
  if (carrier === "electricity" && !missing(factors?.electricity))
    emissionsReductionTco2 = electricitySavingsKWh / 1000 * factors.electricity.value;
  if (carrier === "gas" && !missing(factors?.gas))
    emissionsReductionTco2 = energySavingsKWh / 1000 * factors.gas.value;
  const carrierBaseline = carrier === "electricity" ? baseline.electricityKWh : baseline.gasSm3;
  const percentOfBaseline = !missing(carrierBaseline) && carrierBaseline > 0
    ? savedQuantity / carrierBaseline * 100 : null;
  finiteResults({ energySavingsKWh, netSavingsTl, simplePaybackMonths, emissionsReductionTco2, percentOfBaseline });
  return {
    status: "calculated", resultType: "scenario_not_measured", measure, energyCarrier: carrier,
    period: { ...baseline.period },
    finalEnergySavingsKWh: energySavingsKWh, electricitySavingsKWh, gasSavingsSm3: gasSaved,
    netSavingsTl, investmentTl, missingMoneyInputs, simplePaybackMonths, paybackUnavailableReason,
    emissionsReductionTco2, percentOfBaseline, details,
    model: { ...model, inputs: { ...input, period: { ...input.period },
      ...(carrier === "gas" ? { gasLhvKWhPerSm3: baseline.gasLhvKWhPerSm3 } : {}) } }
  };
}

const SOURCE_AMO = "ABD DOE Advanced Manufacturing Office ipucu sayfaları";

/* ---------------------------------------------------------------- 1. Basınçlı hava */
export function calculateCompressedAirLeak(baseline, input = {}, factors = null) {
  const stop = gate(baseline, input, factors, {
    presenceKey: "systemPresent", hoursKey: "pressurizedHours",
    noCode: "no_compressed_air", noMessage: "Basınçlı hava sistemi bulunmuyor.",
    unknownMessage: "Basınçlı hava sisteminin varlığı doğrulanmalı.",
    rules: {
      compressorKw: { positive: true }, unloadedPowerKw: {}, loadSeconds: {}, unloadSeconds: {}, pressurizedHours: {},
      targetLeakFraction: {}, electricityPriceTlPerKWh: {}, repairCostTl: {}
    },
    extra: (data, errors) => {
      exclusiveMax(data.targetLeakFraction, "targetLeakFraction", errors, 1);
      if (typeof data.compressorKw === "number" && typeof data.unloadedPowerKw === "number" &&
          Number.isFinite(data.compressorKw) && data.unloadedPowerKw >= data.compressorKw)
        issue(errors, "unloadedPowerKw", "Boşta güç, kompresör yük gücünden küçük olmalı.");
      if (!missing(data.loadSeconds) && !missing(data.unloadSeconds) &&
          typeof data.loadSeconds === "number" && typeof data.unloadSeconds === "number" &&
          data.loadSeconds + data.unloadSeconds <= 0)
        issue(errors, "loadSeconds", "Yükte ve boşta sürelerinin toplamı 0'dan büyük olmalı.");
    },
    required: ["compressorKw", "unloadedPowerKw", "loadSeconds", "unloadSeconds", "pressurizedHours", "targetLeakFraction"]
  });
  if (stop) return stop;
  const { compressorKw, unloadedPowerKw, loadSeconds, unloadSeconds, pressurizedHours, targetLeakFraction } = input;
  const leakFraction = loadSeconds / (loadSeconds + unloadSeconds);
  // Kaçağın artımlı gücü: yükteki güç eksi boşta güç.
  const incrementalPowerKw = compressorKw - unloadedPowerKw;
  const leakPowerKw = incrementalPowerKw * leakFraction;
  const leakEnergyKWh = leakPowerKw * pressurizedHours;
  const belowTarget = leakFraction <= targetLeakFraction;
  const savingsKWh = incrementalPowerKw * Math.max(0, leakFraction - targetLeakFraction) * pressurizedHours;
  finiteResults({ leakFraction, leakPowerKw, leakEnergyKWh, savingsKWh });
  if (!missing(baseline.electricityKWh) && savingsKWh > baseline.electricityKWh)
    return baselineExceeded("elektrik");
  return assemble({
    baseline, input, factors, measure: "compressed_air", carrier: "electricity",
    energySavingsKWh: savingsKWh, priceKey: "electricityPriceTlPerKWh", investmentKey: "repairCostTl",
    details: { leakFraction, incrementalPowerKw, unloadedPowerKw, leakPowerKw, leakEnergyKWh, targetLeakFraction, belowTarget, pressurizedHours },
    model: {
      formula: "kaçak oranı = yükte / (yükte + boşta); tasarruf_kWh = (kompresör_kW − boşta_kW) × max(0, kaçak oranı − hedef) × basınçlı saat",
      scope: "Yük/boşta (load/unload) kompresörler için geçerlidir; hız kontrollü (VSD) veya modülasyonlu kompresörler için uygun değildir. Üretim dışı ölçüm varsayar. Boşta çalışma gücü artımlı güçten düşülür. Kaçak oranı ölçüm dönemi için temsili kabul edilir; birden çok kompresör için uygun değildir.",
      source: `${SOURCE_AMO}: Compressed Air Tip Sheet #3 (kaçak tahmini, yük/boşta yöntemi)`
    }
  });
}

/* ---------------------------------------------------------------- 2. Buhar kapanı */
export function calculateSteamTrapLoss(baseline, input = {}, factors = null) {
  const stop = gate(baseline, input, factors, {
    presenceKey: "steamPresent", hoursKey: "operatingHours",
    noCode: "no_steam", noMessage: "Buhar sistemi bulunmuyor.",
    unknownMessage: "Buhar sisteminin varlığı doğrulanmalı.",
    rules: {
      failedOpenCount: {}, orificeMm: { positive: true }, pressureBarGauge: {},
      openFraction: { positive: true, max: 1 }, operatingHours: {},
      makeupTemperatureC: { max: 100 }, boilerEfficiencyLhv: { positive: true, max: 1 },
      gasPriceTlPerSm3: {}, repairCostTl: {}
    },
    extra: (data, errors) => {
      if (!missing(data.failedOpenCount) && typeof data.failedOpenCount === "number" &&
          !Number.isInteger(data.failedOpenCount))
        issue(errors, "failedOpenCount", "Tam sayı olmalı.");
      if (typeof data.pressureBarGauge === "number" && Number.isFinite(data.pressureBarGauge)) {
        const abs = data.pressureBarGauge + ATM_BAR;
        if (abs < 2)
          issue(errors, "pressureBarGauge", "Napier eşitliği yalnız kritik akışta geçerlidir; mutlak basınç en az 2 bar (yaklaşık 0,99 barg) olmalı.");
        else if (abs > 20)
          issue(errors, "pressureBarGauge", "Mutlak basınç 1-20 bar aralığında olmalı (en çok 18,98 barg).");
      }
    },
    required: ["failedOpenCount", "orificeMm", "pressureBarGauge", "openFraction", "operatingHours",
      "makeupTemperatureC", "boilerEfficiencyLhv"],
    baselineRequired: ["gasSm3", "gasLhvKWhPerSm3"]
  });
  if (stop) return stop;
  const { failedOpenCount, orificeMm, pressureBarGauge, openFraction, operatingHours,
    makeupTemperatureC, boilerEfficiencyLhv } = input;
  const pressureBarAbs = pressureBarGauge + ATM_BAR;
  const hgKJPerKg = saturatedVaporEnthalpy(pressureBarAbs);
  const kgPerHourPerTrap = NAPIER_KG_PER_H_PER_BAR_MM2 * pressureBarAbs * orificeMm ** 2;
  const steamLossKg = failedOpenCount * openFraction * kgPerHourPerTrap * operatingHours;
  const heatPerKgKJ = hgKJPerKg - WATER_CP_KJ * makeupTemperatureC;
  const lostHeatKWh = steamLossKg * heatPerKgKJ / 3600;
  const fuelKWh = lostHeatKWh / boilerEfficiencyLhv;
  const gasSm3 = fuelKWh / baseline.gasLhvKWhPerSm3;
  finiteResults({ kgPerHourPerTrap, steamLossKg, lostHeatKWh, fuelKWh, gasSm3 });
  if (gasSm3 > baseline.gasSm3) return baselineExceeded("gaz");
  return assemble({
    baseline, input, factors, measure: "steam_traps", carrier: "gas",
    energySavingsKWh: fuelKWh, gasSavingsSm3: gasSm3, priceKey: "gasPriceTlPerSm3", investmentKey: "repairCostTl",
    details: { pressureBarAbs, kgPerHourPerTrap, hgKJPerKg, heatPerKgKJ, steamLossKg, lostHeatKWh,
      fuelKWh, failedOpenCount, openFraction },
    model: {
      formula: "kg/sa = 0,24718 × P[bar,mutlak] × d[mm]² (Napier, 24,24·P[psia]·D[in]² SI karşılığı); " +
        "yakıt_kWh = adet × açıklık oranı × kg/sa × saat × (h_g − 4,186·T_taze_su) / 3600 / verim",
      scope: "Açık arızalı kapan buhar kaçağı; DOE'nin 24,24 sabiti yaklaşık 0,6 boşalma katsayısını (Cd≈0,6) zaten içerir (ideal Napier ≈40,4), bu yüzden açıklık oranı yalnız kısmi açıklığı ifade eder ve kullanıcı değerlendirmesidir (varsayılan yok). Kaybolan buhar taze su ile yerine konur. Napier yalnız kritik akışta (mutlak basınç ≥ 2 bar) geçerlidir. Kondens yükü ve geri akış basıncı ayrı modellenmez. Doymuş buhar entalpisi 1-20 bar mutlak aralığında tablodan doğrusal enterpolasyonla alınır.",
      source: `${SOURCE_AMO}: Steam Tip Sheet #1 (Napier eşitliği, 24,24 sabiti Cd≈0,6 içerir); IAPWS-IF97 doymuş buhar tablosu`
    }
  });
}

/* ---------------------------------------------------------------- 3. Boru yalıtımı */
export function calculatePipeInsulation(baseline, input = {}, factors = null) {
  const stop = gate(baseline, input, factors, {
    presenceKey: "steamPresent", hoursKey: "operatingHours",
    noCode: "no_steam", noMessage: "Buhar sistemi bulunmuyor.",
    unknownMessage: "Buhar sisteminin varlığı doğrulanmalı.",
    rules: {
      bareLengthM: { positive: true }, outerDiameterMm: { positive: true },
      surfaceTemperatureC: { min: -50, max: 700 }, ambientTemperatureC: { min: -50, max: 100 },
      emissivity: { positive: true, max: 1 }, operatingHours: {},
      insulationEfficiency: { positive: true }, boilerEfficiencyLhv: { positive: true, max: 1 },
      gasPriceTlPerSm3: {}, investmentTl: {}
    },
    extra: (data, errors) => {
      exclusiveMax(data.insulationEfficiency, "insulationEfficiency", errors, 1);
      if (typeof data.surfaceTemperatureC === "number" && typeof data.ambientTemperatureC === "number" &&
          Number.isFinite(data.surfaceTemperatureC) && Number.isFinite(data.ambientTemperatureC) &&
          data.surfaceTemperatureC <= data.ambientTemperatureC)
        issue(errors, "surfaceTemperatureC", "Yüzey sıcaklığı ortam sıcaklığından yüksek olmalı.");
    },
    required: ["bareLengthM", "outerDiameterMm", "surfaceTemperatureC", "ambientTemperatureC", "emissivity",
      "operatingHours", "insulationEfficiency", "boilerEfficiencyLhv"],
    baselineRequired: ["gasSm3", "gasLhvKWhPerSm3"]
  });
  if (stop) return stop;
  const { bareLengthM, outerDiameterMm, surfaceTemperatureC, ambientTemperatureC, emissivity,
    operatingHours, insulationEfficiency, boilerEfficiencyLhv } = input;
  const diameterM = outerDiameterMm / 1000;
  const deltaT = surfaceTemperatureC - ambientTemperatureC;
  const tsK = surfaceTemperatureC + 273.15, taK = ambientTemperatureC + 273.15;
  const hConvection = 1.32 * (deltaT / diameterM) ** 0.25;
  const hRadiation = emissivity * SIGMA * (tsK ** 4 - taK ** 4) / (tsK - taK);
  const wattsPerMeter = (hConvection + hRadiation) * Math.PI * diameterM * deltaT;
  const bareLossKWh = wattsPerMeter * bareLengthM * operatingHours / 1000;
  const recoveredHeatKWh = bareLossKWh * insulationEfficiency;
  const fuelKWh = recoveredHeatKWh / boilerEfficiencyLhv;
  const gasSm3 = fuelKWh / baseline.gasLhvKWhPerSm3;
  finiteResults({ hConvection, hRadiation, wattsPerMeter, bareLossKWh, recoveredHeatKWh, fuelKWh, gasSm3 });
  if (gasSm3 > baseline.gasSm3) return baselineExceeded("gaz");
  return assemble({
    baseline, input, factors, measure: "steam_insulation", carrier: "gas",
    energySavingsKWh: fuelKWh, gasSavingsSm3: gasSm3, priceKey: "gasPriceTlPerSm3", investmentKey: "investmentTl",
    details: { hConvection, hRadiation, wattsPerMeter, bareLossKWh, recoveredHeatKWh, fuelKWh, deltaT },
    model: {
      formula: "h_c = 1,32·(ΔT/D)^0,25; h_r = ε·σ·(Ts⁴−Ta⁴)/(Ts−Ta); q[W/m] = (h_c+h_r)·π·D·ΔT; " +
        "yakıt_kWh = q·L·saat/1000 × yalıtım etkinliği / verim",
      scope: "Çıplak yatay boru, durgun hava, tek yüzey sıcaklığı. Vana ve flanşlar eşdeğer boru uzunluğu olarak bareLengthM'e eklenmelidir. Durgun iç hava varsayılır; hava akımında kayıp artar. 1,32 sabiti yüksek sıcaklıkta taşınımı yaklaşık %10 fazla verebilir. Rüzgâr, dikey hat, yalıtımlı kısım ve yalıtım malzemesi iç ısı geçişi modellenmez; etkinlik kullanıcı girdisidir.",
      source: "ASHRAE Fundamentals basitleştirilmiş doğal taşınım bağıntısı (h_c=1,32·(ΔT/D)^0,25) ve Stefan-Boltzmann ışınım; " +
        `${SOURCE_AMO}: Steam Tip Sheet #2 yaklaşımı`
    }
  });
}

/* ---------------------------------------------------------------- Arayüz üst verisi */
const f = (key, label, unit, hint, extra = {}) => ({ key, label, unit, hint, ...extra });

export const MEASURES = [
  {
    id: "compressed_air", title: "Basınçlı hava kaçakları", carrier: "electricity",
    presenceKey: "systemPresent",
    fields: [
      f("compressorKw", "Kompresör motor gücü", "kW", "Kompresör etiketindeki veya sayaçtaki yükte çalışma gücü."),
      f("unloadedPowerKw", "Boşta güç", "kW", "Etiket/veri sayfası veya ölçüm; kompresör boşta beklemeden duruyorsa 0."),
      f("loadSeconds", "Yükte kalma süresi", "sn", "Üretim yokken 10 dakikalık yükte/boşta süre ölçümü (yükte kısmı)."),
      f("unloadSeconds", "Boşta kalma süresi", "sn", "Aynı 10 dakikalık ölçümde kompresörün boşta kaldığı süre."),
      f("pressurizedHours", "Hattın basınçlı kaldığı süre", "saat", "Dönem içinde hat basınç altında kaldığı saat; üretim dışı saatler dahil."),
      f("targetLeakFraction", "Hedef kaçak oranı", "0–1", "Onarım sonrası kabul edeceğiniz kaçak payı; örn. 0,10 yüzde 10 demektir."),
      f("electricityPriceTlPerKWh", "Elektrik birim fiyatı", "TL/kWh", "Fatura birim fiyatı (vergiler dahil/hariç tutarlı olsun).", { optional: true }),
      f("repairCostTl", "Kaçak onarım maliyeti", "TL", "Servis veya malzeme teklifi.", { optional: true })
    ]
  },
  {
    id: "steam_traps", title: "Buhar kapanı kayıpları", carrier: "gas",
    presenceKey: "steamPresent",
    fields: [
      f("failedOpenCount", "Açık arızalı kapan sayısı", "adet", "Kapan kontrolünde (ultrasonik/termal) açık kalmış olarak bulunan kapan sayısı."),
      f("orificeMm", "Kapan delik çapı", "mm", "Kapan katalog veya etiket bilgisi; yoksa üreticiden sorulur."),
      f("pressureBarGauge", "Hat işletme basıncı", "barg", "Kazan çıkışı veya hat manometresi; ölçü birimi barg (manometre)."),
      f("openFraction", "Kısmi açıklık oranı", "0–1", "1 = tam açık kalmış kapan; kısmi kaçakta ultrasonik/termal kontrole göre 0-1 arası değerlendirme."),
      f("operatingHours", "Buhar hattı çalışma saati", "saat", "Dönem içinde hattın basınç altında olduğu saat."),
      f("makeupTemperatureC", "Taze su sıcaklığı", "°C", "Kaybolan buharın yerine konan taze su (şebeke/arıtma çıkışı) termometresi."),
      f("boilerEfficiencyLhv", "Kazan verimi (AID)", "0–1", "Son verim ölçümü veya baca gazı analizi; alt ısıl değere göre."),
      f("gasPriceTlPerSm3", "Doğal gaz birim fiyatı", "TL/Sm³", "Gaz faturası birim fiyatı.", { optional: true }),
      f("repairCostTl", "Kapan onarım/değişim maliyeti", "TL", "Servis veya malzeme teklifi.", { optional: true })
    ]
  },
  {
    id: "steam_insulation", title: "Buhar hattı yalıtımı", carrier: "gas",
    presenceKey: "steamPresent",
    fields: [
      f("bareLengthM", "Yalıtımsız boru uzunluğu", "m", "Hat turunda ölçülen çıplak boy; vana ve flanşları eşdeğer boru boyu olarak ekleyin."),
      f("outerDiameterMm", "Boru dış çapı", "mm", "Boru üzerindeki ölçü veya proje; örn. DN50 için yaklaşık 60,3 mm."),
      f("surfaceTemperatureC", "Boru yüzey sıcaklığı", "°C", "Temassız/kızılötesi termometre ile çıplak yüzeyde ölçüm."),
      f("ambientTemperatureC", "Ortam sıcaklığı", "°C", "Hattın bulunduğu mekânın hava sıcaklığı."),
      f("emissivity", "Yüzey yayma katsayısı", "0–1", "Boyalı/oksitli çelik için yaklaşık 0,8-0,9; parlak metalde çok düşüktür."),
      f("operatingHours", "Hat çalışma saati", "saat", "Dönem içinde hattın sıcak kaldığı saat."),
      f("insulationEfficiency", "Yalıtım etkinliği", "0–1", "Yalıtım teklifinde veya malzeme verisinde çıplak kaybın giderilen payı; örn. 0,90."),
      f("boilerEfficiencyLhv", "Kazan verimi (AID)", "0–1", "Son verim ölçümü veya baca gazı analizi; alt ısıl değere göre."),
      f("gasPriceTlPerSm3", "Doğal gaz birim fiyatı", "TL/Sm³", "Gaz faturası birim fiyatı.", { optional: true }),
      f("investmentTl", "Yalıtım yatırım maliyeti", "TL", "Yalıtım uygulama teklifi.", { optional: true })
    ]
  }
];

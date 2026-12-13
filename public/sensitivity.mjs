/**
 * Duyarlılık analizi: tek girdiyi ±%δ değiştirip net tasarruf ve geri ödeme etkisini ölçer.
 * `calc` (baseline, input, factors) imzalı herhangi bir hesap fonksiyonudur
 * (calculateCondensate veya önlem hesapları). Girdiler asla değiştirilmez.
 */
import { InputError } from "./core.mjs";

// (0, 1] aralığında kalması gereken oran/verim anahtarları.
const FRACTION_KEYS = new Set(["boilerEfficiencyLhv", "openFraction", "emissivity"]);
// Kesin olarak 1'den küçük olması gereken oranlar (hesap 1'i reddeder): 0,99'a kıstırılır.
const STRICT_FRACTION_KEYS = new Set(["targetLeakFraction", "insulationEfficiency"]);
const MAX_RETURN_TEMPERATURE_C = 100;

export const CONDENSATE_PARAMS = [
  { key: "additionalLiquidFlowKgPerHour", label: "Kondens debisi (kg/sa)" },
  { key: "returnTemperatureC", label: "Dönüş–taze su sıcaklık farkı (°C)", mode: "deltaT" },
  { key: "operatingHours", label: "Çalışma saati (sa/yıl)" },
  { key: "gasPriceTlPerSm3", label: "Doğal gaz fiyatı (TL/Sm³)" },
  { key: "investmentTl", label: "Yatırım tutarı (TL)" },
  { key: "boilerEfficiencyLhv", label: "Kazan verimi (LHV)" }
];

const isNum = value => typeof value === "number" && Number.isFinite(value);

const normalizeParam = param => typeof param === "string" ? { key: param } : param;

/** Girdinin bir kopyasını, parametreyi pct (%) kadar değiştirerek döndürür. */
function perturb(input, param, pct) {
  const { key, mode = "value" } = param;
  const factor = 1 + pct / 100;
  const next = { ...input };
  let clamped = false;
  if (mode === "deltaT") {
    const makeup = input.makeupTemperatureC;
    const delta = input[key] - makeup;
    let value = makeup + delta * factor;
    if (value > MAX_RETURN_TEMPERATURE_C) { value = MAX_RETURN_TEMPERATURE_C; clamped = true; }
    next[key] = value;
    return { input: next, value, clamped };
  }
  let value = input[key] * factor;
  if (FRACTION_KEYS.has(key) || STRICT_FRACTION_KEYS.has(key) || param.fraction) {
    const upper = STRICT_FRACTION_KEYS.has(key) ? 0.99 : 1;
    if (value > upper) { value = upper; clamped = true; }
    if (value <= 0) { value = Number.MIN_VALUE; clamped = true; }
  }
  next[key] = value;
  return { input: next, value, clamped };
}

function baseValue(input, param) {
  const { key, mode = "value" } = param;
  if (!input || !isNum(input[key])) return null;
  if (mode === "deltaT") return isNum(input.makeupTemperatureC) ? input[key] - input.makeupTemperatureC : null;
  return input[key];
}

function run(calc, baseline, input, factors) {
  try {
    const result = calc(baseline, input, factors);
    const status = result?.status ?? "unknown";
    if (status !== "calculated") {
      return { status, netSavingsTl: null, simplePaybackMonths: null,
        reasons: result?.reasons ?? [], result };
    }
    return { status, netSavingsTl: result.netSavingsTl ?? null,
      simplePaybackMonths: result.simplePaybackMonths ?? null, result };
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    return { status: "error", netSavingsTl: null, simplePaybackMonths: null,
      error: error.message, result: null };
  }
}

const summary = ({ status, netSavingsTl, simplePaybackMonths, error, reasons }) => ({
  status, netSavingsTl, simplePaybackMonths,
  ...(error ? { error } : {}), ...(reasons?.length ? { reasons } : {})
});

export function runSensitivity(calc, baseline, input, factors, params, { deltaPct = 20 } = {}) {
  const base = run(calc, baseline, input, factors);
  const blocked = reasons => ({
    status: "blocked", deltaPct, base: { netSavingsTl: null, simplePaybackMonths: null },
    reasons, rows: [], mostInfluential: null
  });
  if (base.status !== "calculated")
    return blocked(base.error ? [{ code: "input_error", message: base.error }] : base.reasons);
  if (!isNum(base.netSavingsTl))
    return blocked([{ code: "net_savings_unknown", message: "Net tasarruf hesaplanamadığı için duyarlılık çıkarılamaz." }]);

  const rows = [];
  for (const raw of params ?? []) {
    const param = normalizeParam(raw);
    const value = baseValue(input, param);
    if (value === null) continue;
    const lo = perturb(input, param, -deltaPct);
    const hi = perturb(input, param, +deltaPct);
    const low = run(calc, baseline, lo.input, factors);
    const high = run(calc, baseline, hi.input, factors);
    const swingTl = isNum(low.netSavingsTl) && isNum(high.netSavingsTl)
      ? Math.abs(high.netSavingsTl - low.netSavingsTl) : null;
    rows.push({
      key: param.key, label: param.label ?? param.key, mode: param.mode ?? "value",
      baseValue: value, lowValue: lo.value, highValue: hi.value,
      clamped: lo.clamped || hi.clamped,
      low: summary(low), high: summary(high), swingTl
    });
  }
  rows.sort((a, b) => (b.swingTl ?? -1) - (a.swingTl ?? -1));
  return {
    status: "calculated", deltaPct,
    base: { netSavingsTl: base.netSavingsTl, simplePaybackMonths: base.simplePaybackMonths },
    rows, mostInfluential: isNum(rows[0]?.swingTl) && rows[0].swingTl > 0 ? rows[0].key : null
  };
}

/**
 * Bir girdinin yüzde kaç değişince geri ödeme hedefe eşit olur? (−%90..+%300)
 * `key` metin ya da { key, mode } olabilir. Aralıkta kesişim yoksa null.
 * Geri ödeme tanımsız (net ≤ 0) → sonsuz, hesaplanamayan nokta → geçersiz sayılır.
 */
export function breakEvenPct(calc, baseline, input, factors, key, targetPaybackMonths,
  { minPct = -90, maxPct = 300, steps = 78 } = {}) {
  const param = normalizeParam(key);
  if (baseValue(input, param) === null || !isNum(targetPaybackMonths)) return null;
  const f = pct => {
    const { input: next } = perturb(input, param, pct);
    const out = run(calc, baseline, next, factors);
    if (out.status !== "calculated") return NaN;
    const months = out.simplePaybackMonths;
    return (months === null ? Infinity : months) - targetPaybackMonths;
  };
  const sign = x => x > 0 ? 1 : x < 0 ? -1 : 0;
  const grid = Array.from({ length: steps + 1 }, (_, i) => minPct + (maxPct - minPct) * i / steps);
  if (!grid.includes(0)) grid.push(0);
  grid.sort((a, b) => a - b);
  const values = grid.map(f);
  let best = null;
  const consider = pct => { if (best === null || Math.abs(pct) < Math.abs(best)) best = pct; };
  for (let i = 0; i < grid.length; i++) {
    if (values[i] === 0) consider(grid[i]);
    if (i === grid.length - 1) break;
    const [fa, fb] = [values[i], values[i + 1]];
    if (Number.isNaN(fa) || Number.isNaN(fb) || fa === 0 || fb === 0 || sign(fa) === sign(fb)) continue;
    let [a, b, fA] = [grid[i], grid[i + 1], fa];
    for (let n = 0; n < 80; n++) {
      const mid = (a + b) / 2;
      const fm = f(mid);
      if (Number.isNaN(fm)) break;
      if (sign(fm) === sign(fA)) { a = mid; fA = fm; } else b = mid;
    }
    consider((a + b) / 2);
  }
  return best;
}

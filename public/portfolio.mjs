/**
 * Önlem portföyü: birden çok önlem sonucunu ortak şemada toplar.
 * Toplamlar üst sınırdır; önlemler birbirini etkiler. Bilinmeyen (null) değerler
 * sıfır sayılmaz: sütunda bir satır bile null ise toplam null olur.
 */
const missing = value => value === null || value === undefined;
const isNum = value => typeof value === "number" && Number.isFinite(value);
const numOrNull = value => isNum(value) ? value : null;

export const PORTFOLIO_COLUMNS = ["finalEnergyKWh", "electricityKWh", "gasSm3",
  "netSavingsTl", "investmentTl", "tco2"];

function normalize({ id, title, result }) {
  // Kondens: ek elektrik bir artıştır; elektrik "tasarrufu" = −ek elektrik.
  // Tek enerji türünü etkileyen önlemlerde (energyCarrier) diğer tür bilinmeyen değil, etkisizdir: 0.
  const carrier = result.energyCarrier;
  const electricityKWh = carrier === "gas" && missing(result.electricitySavingsKWh) ? 0
    : "electricitySavingsKWh" in result ? numOrNull(result.electricitySavingsKWh)
    : isNum(result.additionalElectricityKWh) ? 0 - result.additionalElectricityKWh : null;
  const gasSm3 = carrier === "electricity" && missing(result.gasSavingsSm3) ? 0 : numOrNull(result.gasSavingsSm3);
  return {
    id, title: title ?? id,
    finalEnergyKWh: numOrNull(result.finalEnergySavingsKWh ?? result.netEnergySavingsKWh),
    electricityKWh,
    gasSm3,
    netSavingsTl: numOrNull(result.netSavingsTl),
    investmentTl: numOrNull(result.investmentTl ?? result.model?.inputs?.investmentTl),
    paybackMonths: numOrNull(result.simplePaybackMonths),
    tco2: numOrNull(result.emissionsReductionTco2),
    annual: result.period?.kind === "year"
  };
}

const firstReason = result => result?.reasons?.[0]?.message ??
  (result?.status ? `Durum: ${result.status}` : "Sonuç yok.");

const compareNullsLast = (a, b, dir) =>
  a === null && b === null ? 0 : a === null ? 1 : b === null ? -1 : dir * (a - b);

export function buildPortfolio(entries, { baseline = null } = {}) {
  const rows = [], skipped = [];
  for (const entry of entries ?? []) {
    if (entry?.result?.status === "calculated") rows.push(normalize(entry));
    else skipped.push({ id: entry?.id ?? null, title: entry?.title ?? entry?.id ?? null,
      status: entry?.result?.status ?? "missing", reason: firstReason(entry?.result) });
  }
  rows.sort((a, b) => compareNullsLast(a.paybackMonths, b.paybackMonths, 1) ||
    compareNullsLast(a.netSavingsTl, b.netSavingsTl, -1));

  const totals = {}, known = {};
  for (const column of PORTFOLIO_COLUMNS) {
    const values = rows.map(row => row[column]);
    known[column] = values.filter(value => value !== null).length;
    totals[column] = rows.length > 0 && values.every(value => value !== null)
      ? values.reduce((sum, value) => sum + value, 0) : null;
  }
  // Birleşik geri ödeme yalnız tüm satırlar yıllık dönemdeyse anlamlıdır (aylık tasarruf yıllık sayılmaz).
  const allAnnual = rows.length > 0 && rows.every(row => row.annual);
  totals.paybackMonths = allAnnual && isNum(totals.investmentTl) && isNum(totals.netSavingsTl) && totals.netSavingsTl > 0
    ? totals.investmentTl / totals.netSavingsTl * 12 : null;
  const partial = PORTFOLIO_COLUMNS.some(column => totals[column] === null) && rows.length > 0;

  const warnings = [{
    code: "interaction",
    message: "Önlemler birbirini etkiler: kapan onarımı kondens debisini, yalıtım dönüş sıcaklığını değiştirir. Toplam bir üst sınırdır; ayrı ayrı hesaplanan tasarruflar tam olarak toplanamaz."
  }];
  if (partial) warnings.push({ code: "partial_totals",
    message: "Bazı önlemlerde bilinmeyen değerler var; ilgili toplamlar hesaplanamadı." });
  if (skipped.length) warnings.push({ code: "skipped_measures",
    message: `${skipped.length} önlem hesaplanamadığı için toplama dahil edilmedi.` });

  const share = (total, base) => isNum(total) && isNum(base) && base > 0 ? 100 * total / base : null;
  let shareOfBaseline = null;
  if (baseline) {
    const baseEnergy = baseline.totalFinalEnergyKWh;
    shareOfBaseline = {
      gasPct: share(totals.gasSm3, baseline.gasSm3),
      electricityPct: share(totals.electricityKWh, baseline.electricityKWh),
      finalEnergyPct: share(totals.finalEnergyKWh, baseEnergy),
      tco2Pct: share(totals.tco2, baseline.emissions?.totalTco2)
    };
    if (isNum(totals.gasSm3) && isNum(baseline.gasSm3) && totals.gasSm3 > baseline.gasSm3)
      warnings.push({ code: "gas_exceeds_baseline",
        message: "Toplam gaz tasarrufu dönem gaz tüketimini aşıyor; önlemler çakışıyor veya girdiler çelişkili." });
    if (isNum(totals.electricityKWh) && isNum(baseline.electricityKWh) && totals.electricityKWh > baseline.electricityKWh)
      warnings.push({ code: "electricity_exceeds_baseline",
        message: "Toplam elektrik tasarrufu dönem elektrik tüketimini aşıyor; önlemler çakışıyor veya girdiler çelişkili." });
  }

  return { rows, skipped, totals, known, count: rows.length, partial, warnings, shareOfBaseline };
}

const formatNumber = value => {
  if (!isNum(value)) return "";
  return String(Math.round(value * 100) / 100).replace(".", ",");
};
const formatText = value => {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // CSV formül enjeksiyonu önlemi
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** Excel tr-TR için: noktalı virgül ayırıcı, ondalık virgül, UTF-8 BOM. */
export function toCsv(portfolio) {
  const header = ["Önlem", "Nihai enerji tasarrufu (kWh)", "Elektrik tasarrufu (kWh)",
    "Doğal gaz tasarrufu (Sm³)", "Net tasarruf (TL)", "Yatırım (TL)",
    "Geri ödeme (ay)", "Emisyon azaltımı (tCO2)"];
  const line = (label, row) => [formatText(label), formatNumber(row.finalEnergyKWh),
    formatNumber(row.electricityKWh), formatNumber(row.gasSm3), formatNumber(row.netSavingsTl),
    formatNumber(row.investmentTl), formatNumber(row.paybackMonths), formatNumber(row.tco2)].join(";");
  const lines = [header.join(";")];
  for (const row of portfolio.rows) lines.push(line(row.title, row));
  lines.push(line("Toplam (üst sınır)", { ...portfolio.totals }));
  for (const item of portfolio.skipped)
    lines.push([formatText(`Hesaplanmadı: ${item.title}`), formatText(item.reason)].join(";"));
  for (const warning of portfolio.warnings)
    lines.push([formatText("Uyarı"), formatText(warning.message)].join(";"));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

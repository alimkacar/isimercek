/**
 * IsıMercek izleme (M&V) çekirdeği: aylık tablo ayrıştırma, taban çizgisi regresyonu,
 * tasarruf ve CUSUM takibi. Saf fonksiyonlar; DOM, ağ, kalıcılık ve örtük varsayılan yok.
 * Bilinmeyen değer null'dır, asla 0 yapılmaz. Girdiler değiştirilmez.
 *
 * Yöntem kaynakları:
 *  - ISO 50006: Enerji performans göstergesi (EnPI) ve enerji referans çizgisi (EnB);
 *    EnB, ilgili değişken (burada üretim tonu) ile enerji tüketimi arasındaki regresyonla kurulur.
 *  - IPMVP (EVO) Option C: tüm tesis ölçümü. Tasarruf = (taban çizgisinden beklenen tüketim) − (gerçek tüketim);
 *    taban çizgisi dönemi ile raporlama dönemi çakışmaz.
 *  - ASHRAE Guideline 14: aylık veride CV(RMSE) ≤ %15 (R² ≥ 0,75 pratik bir eşiktir, G14 sınırı değildir).
 *  - CUSUM: aylık tasarrufların kümülatif toplamı; eğimin kırılması performans kaymasını gösterir.
 */
import { parseNumber } from './helpers.mjs';

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const fmt = (v, d = 0) => isNum(v) ? v.toLocaleString('tr-TR', { maximumFractionDigits: d }) : 'bilinmiyor';

const MONTH_NAMES = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
const asciiLower = s => s.toLocaleLowerCase('tr-TR')
  .replace(/ç/g, 'c').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ü/g, 'u')
  .replace(/̇/g, '');
const monthKey = (year, month) => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
const monthIndex = key => { const [y, m] = key.split('-').map(Number); return y * 12 + (m - 1); };

/** 'YYYY-MM', 'MM.YYYY', 'MM/YYYY' veya 'Ocak 2023' biçimini 'YYYY-MM' yapar; geçersizse null. */
function parseMonth(text) {
  const t = text.trim();
  let year, month, m;
  if ((m = /^(\d{4})-(\d{1,2})$/.exec(t))) { year = +m[1]; month = +m[2]; }
  else if ((m = /^(\d{1,2})[./](\d{4})$/.exec(t))) { month = +m[1]; year = +m[2]; }
  else if ((m = /^(\S+)\s+(\d{4})$/.exec(t))) { month = MONTH_NAMES.indexOf(asciiLower(m[1])) + 1; year = +m[2]; }
  else return null;
  return month >= 1 && month <= 12 ? monthKey(year, month) : null;
}

/**
 * Aylık tabloyu ayrıştırır: ay; enerji; üretim (ton). Ayraç `;`, sekme, `|` veya 2+ boşluk
 * (hiçbiri yoksa tek boşlukla da okunur). Sayılar parseNumber ile (1.350.000 / 9,59).
 * Boş satır ve rakam içermeyen başlık satırı atlanır. Boş üretim null kalır; satırlar aya göre sıralanır.
 */
export function parseMonthlyTable(text) {
  const rows = [], errors = [], seen = new Set();
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = i + 1, trimmed = raw.trim();
    if (!trimmed || !/\d/.test(trimmed)) return;
    const fail = message => errors.push({ line, message });
    let cells;
    if (/[;\t|]/.test(trimmed)) cells = trimmed.split(/[;\t|]/).map(c => c.trim());
    else {
      cells = trimmed.split(/\s{2,}/).map(c => c.trim());
      if (cells.length === 1) {
        const tokens = trimmed.split(/\s+/);
        const head = tokens.length > 1 && /^\d{4}$/.test(tokens[1]) && !/^\d/.test(tokens[0]) ? 2 : 1;
        cells = [tokens.slice(0, head).join(' '), ...tokens.slice(head)];
      }
    }
    if (cells.length < 2) return fail('Ay ile birlikte en az enerji değeri gerekli (ay; enerji; üretim ton).');
    if (cells.length > 3) return fail('En fazla üç sütun olmalı: ay; enerji; üretim (ton).');
    const month = parseMonth(cells[0]);
    if (!month) return fail(`Ay anlaşılamadı: "${cells[0]}". 2023-01, 01.2023, 01/2023 veya Ocak 2023 yazın.`);
    let energy, productionTon;
    try { energy = parseNumber(cells[1], 'Enerji'); } catch (e) { return fail(e.message); }
    try { productionTon = parseNumber(cells[2] ?? '', 'Üretim'); } catch (e) { return fail(e.message); }
    if ((energy !== null && energy < 0) || (productionTon !== null && productionTon < 0))
      return fail('Enerji ve üretim negatif olamaz.');
    if (seen.has(month)) return fail(`${month} ayı birden fazla kez girilmiş.`);
    seen.add(month);
    rows.push({ month, energy, productionTon });
  });
  rows.sort((a, b) => a.month.localeCompare(b.month));
  return { rows, errors };
}

const blocked = (code, message, extra = {}) => ({ status: 'blocked', reasons: [{ code, message, ...extra }] });
const complete = r => r && typeof r.month === 'string' && isNum(r.energy) && isNum(r.productionTon);

/**
 * Taban çizgisi: enerji = a + b·üretim (en küçük kareler, ISO 50006 EnB / IPMVP Option C).
 * a = aylık taban yük (üretimden bağımsız), b = ton başına değişken tüketim.
 * En az 6 tam satır ve üretimde değişim gerekir; ASHRAE G14 eşikleri uyarı olarak döner.
 */
export function fitBaseline(rows) {
  const data = (Array.isArray(rows) ? rows : []).filter(complete).map(r => ({ ...r }))
    .sort((a, b) => a.month.localeCompare(b.month));
  const n = data.length;
  if (n < 6) return blocked('insufficient_data', `Regresyon için en az 6 ay enerji ve üretim verisi gerekli; şu an ${n} tam ay var. 12 ay önerilir.`, { n });
  const meanX = data.reduce((s, r) => s + r.productionTon, 0) / n;
  const sumE = data.reduce((s, r) => s + r.energy, 0), meanY = sumE / n;
  const sxx = data.reduce((s, r) => s + (r.productionTon - meanX) ** 2, 0);
  if (sxx <= 1e-12 * n * (meanX * meanX + 1))
    return blocked('no_production_variance', 'Üretim her ay aynı; taban yük ile ton başı tüketim ayrılamaz. Üretimi farklı aylar ekleyin.', { n });
  const sxy = data.reduce((s, r) => s + (r.productionTon - meanX) * (r.energy - meanY), 0);
  const slope = sxy / sxx, intercept = meanY - slope * meanX;
  const residuals = data.map(r => {
    const predicted = intercept + slope * r.productionTon;
    return { month: r.month, productionTon: r.productionTon, actual: r.energy, predicted, residual: r.energy - predicted };
  });
  const ssRes = residuals.reduce((s, r) => s + r.residual ** 2, 0);
  const ssTot = data.reduce((s, r) => s + (r.energy - meanY) ** 2, 0);
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : null;
  const rmse = Math.sqrt(ssRes / (n - 2));
  const cvRmsePct = meanY > 0 ? 100 * rmse / meanY : null;
  const baseLoadSharePct = sumE > 0 && intercept >= 0 ? 100 * intercept * n / sumE : null;

  const warnings = [];
  const warn = (code, message) => warnings.push({ code, message });
  if (r2 !== null && r2 < 0.75) warn('weak_fit', `R² = ${fmt(r2, 2)} (< 0,75): üretim enerjiyi yeterince açıklamıyor (pratik eşik; yüksek taban yüklü tesislerde düşük R² olağandır, CV(RMSE)'ye de bakın).`);
  if (cvRmsePct !== null && cvRmsePct > 15) warn('cvrmse_high', `CV(RMSE) = %${fmt(cvRmsePct, 1)} (ASHRAE G14 aylık sınır %15): tahminlerdeki sapma tasarruf iddiası için yüksek.`);
  if (slope <= 0) warn('nonpositive_slope', 'Ton başı eğim sıfır veya negatif: üretim arttıkça tüketim artmıyor; veriyi ve üretim ölçümünü kontrol edin.');
  if (intercept < 0) warn('negative_base_load', 'Taban yük negatif çıktı: model fiziksel olarak anlamsız; veri aralığı dar veya sapmalı olabilir.');
  if (n < 12) warn('short_baseline', `Taban çizgisi ${n} aydan oluşuyor; mevsim etkisini görmek için 12 ay önerilir.`);
  if (monthIndex(data[n - 1].month) - monthIndex(data[0].month) + 1 !== n)
    warn('gaps', 'Taban çizgisi aylarında boşluk var; ardışık 12 ay önerilir.');

  const tons = data.map(r => r.productionTon);
  return {
    status: 'fitted', n, intercept, slope, r2, cvRmsePct, baseLoadSharePct,
    productionRange: { min: Math.min(...tons), max: Math.max(...tons) },
    residuals, warnings
  };
}

/**
 * Raporlama dönemi takibi (IPMVP Option C): beklenen = a + b·üretim; tasarruf = beklenen − gerçek;
 * CUSUM = kümülatif tasarruf. Taban çizgisi ayları (model.residuals) ile çakışan raporlama ayı reddedilir.
 * Eksik değerli aylar `skipped` ile listelenir, toplama girmez. Taban çizgisi üretim aralığının
 * ±%10 dışındaki aylar 'extrapolation' uyarısı alır.
 */
export function trackSavings(model, reportingRows, { monthlyTarget = null } = {}) {
  if (!model || model.status !== 'fitted' || !isNum(model.intercept) || !isNum(model.slope))
    return blocked('invalid_model', 'Önce geçerli bir taban çizgisi modeli kurulmalı.');
  if (monthlyTarget !== null && (!isNum(monthlyTarget) || monthlyTarget < 0))
    return blocked('invalid_target', 'Aylık hedef sıfır veya pozitif bir sayı olmalı; hedef yoksa boş bırakın.');
  const input = (Array.isArray(reportingRows) ? reportingRows : []).filter(r => r && typeof r.month === 'string');
  const sorted = input.map(r => ({ ...r })).sort((a, b) => a.month.localeCompare(b.month));
  const base = new Set((model.residuals || []).map(r => r.month));
  const overlap = [...new Set(sorted.filter(r => base.has(r.month)).map(r => r.month))];
  if (overlap.length) return blocked('baseline_overlap', `Raporlama ayları taban çizgisiyle çakışıyor: ${overlap.join(', ')}. Uygulama sonrası ayları ayrı girin.`, { months: overlap });
  const dup = sorted.filter((r, i) => i > 0 && r.month === sorted[i - 1].month).map(r => r.month);
  if (dup.length) return blocked('duplicate_month', `Aynı ay birden fazla girilmiş: ${[...new Set(dup)].join(', ')}.`, { months: dup });

  const range = model.productionRange;
  const out = [];
  let cusum = 0, cumulativeTarget = 0, evaluated = 0, sumSaved = 0, sumExpected = 0, sumActual = 0;
  const hasTarget = monthlyTarget !== null;
  for (const r of sorted) {
    if (!isNum(r.energy) || !isNum(r.productionTon)) {
      out.push({ month: r.month, productionTon: isNum(r.productionTon) ? r.productionTon : null, actual: isNum(r.energy) ? r.energy : null,
        expected: null, savings: null, savingsPct: null, cusum: null, target: null, cumulativeTarget: null, warnings: [],
        skipped: `${r.month}: ${!isNum(r.energy) ? 'enerji' : 'üretim'} değeri eksik; ay hesaba katılmadı.` });
      continue;
    }
    const expected = model.intercept + model.slope * r.productionTon;
    const savings = expected - r.energy;
    cusum += savings; evaluated++; sumSaved += savings; sumExpected += expected; sumActual += r.energy;
    if (hasTarget) cumulativeTarget += monthlyTarget;
    const warnings = [];
    if (range && (r.productionTon < range.min * 0.9 || r.productionTon > range.max * 1.1))
      warnings.push({ code: 'extrapolation', message: `${r.month}: üretim ${fmt(r.productionTon, 1)} ton, taban çizgisi aralığının (${fmt(range.min, 1)}–${fmt(range.max, 1)} ton) ±%10 dışında; beklenen tüketim güvenilir değil.` });
    out.push({ month: r.month, productionTon: r.productionTon, actual: r.energy, expected, savings,
      savingsPct: expected > 0 ? 100 * savings / expected : null, cusum,
      target: hasTarget ? monthlyTarget : null, cumulativeTarget: hasTarget ? cumulativeTarget : null, warnings });
  }

  // Plan.mjs 'monitor' kuralı: son üç ardışık değerlendirilen ay hedefin yarısının altındaysa uyar.
  let alert = null;
  const done = out.filter(r => r.skipped === undefined);
  if (hasTarget && monthlyTarget > 0 && done.length >= 3) {
    const last3 = done.slice(-3);
    const consecutive = monthIndex(last3[2].month) - monthIndex(last3[0].month) === 2 && monthIndex(last3[1].month) - monthIndex(last3[0].month) === 1;
    if (consecutive && last3.every(r => r.savings < 0.5 * monthlyTarget))
      alert = { code: 'below_half_target', months: last3.map(r => r.month),
        message: `Son üç ayda (${last3.map(r => r.month).join(', ')}) tasarruf üst üste aylık hedefin yarısının (${fmt(monthlyTarget / 2)}) altında kaldı. Besleme/kondens debisini ve flash/hat kayıplarını yeniden ölçün.` };
  }
  const totalTarget = hasTarget && evaluated ? monthlyTarget * evaluated : null;
  const totalSavings = evaluated ? sumSaved : null;
  return {
    status: 'tracked', signConvention: 'Pozitif tasarruf = beklenen − gerçek > 0 (daha az tüketim).', rows: out,
    summary: {
      evaluatedMonths: evaluated, skippedMonths: out.length - evaluated,
      totalSavings, totalExpected: evaluated ? sumExpected : null, totalActual: evaluated ? sumActual : null,
      totalSavingsPct: evaluated && sumExpected > 0 ? 100 * sumSaved / sumExpected : null,
      totalTarget, achievedPct: totalTarget > 0 ? 100 * totalSavings / totalTarget : null, alert
    }
  };
}

/**
 * Hesaplanmış yıllık önlem sonuçlarından (gasSavingsSm3 alanı) aylık doğal gaz hedefi.
 * Yalnızca status 'calculated' ve period.kind 'year' olanlar toplanır; hiçbiri yoksa null.
 */
export function targetFromResults(results) {
  const used = (Array.isArray(results) ? results : []).filter(r =>
    r && r.status === 'calculated' && r.period?.kind === 'year' && isNum(r.gasSavingsSm3));
  if (!used.length) return null;
  const annualGasSm3 = used.reduce((s, r) => s + r.gasSavingsSm3, 0);
  return {
    monthlyGasSm3: annualGasSm3 / 12, annualGasSm3, count: used.length,
    label: `${used.length} önlem: yıllık ${fmt(annualGasSm3)} Sm³ ÷ 12 = ayda ${fmt(annualGasSm3 / 12)} Sm³`
  };
}

/** Kondens geri kazanımı senaryo sonucu için ince sarmalayıcı. */
export function targetFromCondensate(scenarioResult) {
  const t = targetFromResults([scenarioResult]);
  return t && { ...t, label: `Kondens geri kazanımı: yıllık ${fmt(t.annualGasSm3)} Sm³ ÷ 12 = ayda ${fmt(t.monthlyGasSm3)} Sm³` };
}

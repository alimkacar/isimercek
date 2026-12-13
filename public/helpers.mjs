import { preparationSteps } from './guidance.mjs';
import { MEASURES } from './measures.mjs';

/** Turkish form parsing. Blank stays unknown; malformed numbers never become zero. */
export function parseNumber(value, label = 'Değer') {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') throw new Error(`${label}: geçerli bir sayı girin.`);
  let text = value.trim();
  const sign = text.startsWith('-') ? '-' : '';
  if (sign) text = text.slice(1);
  let normalized;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text) && !/^0\./.test(text)) {
    normalized = text.replaceAll('.', '').replace(',', '.');
  } else if (/^\d+(,\d+)?$/.test(text)) {
    normalized = text.replace(',', '.');
  } else if (/^\d+\.\d+$/.test(text)) {
    normalized = text;
  } else {
    throw new Error(`${label}: 1350000 veya 1.350.000; ondalık için 9,59 biçimini kullanın.`);
  }
  const number = Number(sign + normalized);
  if (!Number.isFinite(number)) throw new Error(`${label}: sayı çok büyük.`);
  return number;
}

const format = (value, digits = 2) => typeof value === 'number' && Number.isFinite(value)
  ? value.toLocaleString('tr-TR', { maximumFractionDigits: digits }) : 'Bilinmiyor / hesaplanmadı';
const fieldNames = {
  electricityKWh: 'Elektrik (kWh)', gasSm3: 'Doğal gaz (Sm³)', productionTon: 'Üretim (ton)',
  gasLhvKWhPerSm3: 'Gaz alt ısıl değeri (kWh/Sm³)', annualHours: 'Dönem çalışma saati', employees: 'Çalışan sayısı',
};

const known = value => typeof value === 'number' && Number.isFinite(value);
const units = { 'oran (0-1)': '', '0–1': '' };
const inputValue = (field, value) => known(value) ? `${format(value, 4)}${units[field.unit] ?? ` ${field.unit}`}` : 'Bilinmiyor (boş bırakıldı)';

/** Önlem bölümleri: girdiler, sonuçlar, formül/kapsam ve duyarlılığın en etkili girdisi. */
function measureLines(report) {
  const lines = [];
  for (const measure of MEASURES) {
    const entry = report.measures?.[measure.id];
    if (!entry || entry.touched === false) continue;
    const r = entry.result || {};
    lines.push('', `${measure.title.toLocaleUpperCase('tr-TR')} — SENARYO, ÖLÇÜLMÜŞ DEĞİL`);
    if (report.demo) lines.push('Temsili girdiler: gerçek ölçüm değildir.');
    if (r.status !== 'calculated') {
      lines.push(r.status === 'ineligible' ? 'Bu koşulda uygun değil.' : 'Hesaplanmadı.');
      for (const reason of r.reasons || []) lines.push(`- ${reason.message}`);
      continue;
    }
    lines.push('Girdiler:');
    for (const field of measure.fields) lines.push(`- ${field.label}: ${inputValue(field, entry.input?.[field.key])}`);
    lines.push(`Nihai enerji tasarrufu (kWh): ${format(r.finalEnergySavingsKWh)}`);
    if (r.energyCarrier === 'electricity') lines.push(`Elektrik tasarrufu (kWh): ${format(r.electricitySavingsKWh)}`);
    else lines.push(`Doğal gaz tasarrufu (Sm³): ${format(r.gasSavingsSm3)}`);
    lines.push(`Net tasarruf (TL): ${format(r.netSavingsTl)}`, `Yatırım/onarım (TL): ${format(r.investmentTl)}`,
      `Basit geri ödeme (ay): ${known(r.simplePaybackMonths) ? format(r.simplePaybackMonths) : r.paybackUnavailableReason || 'Hesaplanmadı'}`,
      `Emisyon azalması (tCO2): ${format(r.emissionsReductionTco2)}`,
      `Aynı enerji türündeki dönem tüketimine oranı (%): ${format(r.percentOfBaseline)}`);
    for (const [key, value] of Object.entries(r.details || {})) if (known(value)) lines.push(`Ayrıntı ${key}: ${format(value, 4)}`);
    lines.push(`Hesap: ${r.model?.formula || ''}`, `Kapsam: ${r.model?.scope || ''}`, `Kaynak: ${r.model?.source || ''}`);
    lines.push(...sensitivityLines(entry.sensitivity));
  }
  return lines;
}

function sensitivityLines(sensitivity) {
  if (!sensitivity) return [];
  if (sensitivity.status !== 'calculated') return ['Duyarlılık hesaplanamadı.'];
  const top = sensitivity.rows?.find(row => row.key === sensitivity.mostInfluential);
  const lines = [`Duyarlılık (±%${sensitivity.deltaPct}, her seferinde tek girdi; senaryo, ölçülmüş değil):`];
  if (top) for (const row of sensitivity.rows.filter(item => known(item.swingTl) && item.swingTl >= top.swingTl * (1 - 1e-9) && top.swingTl > 0))
    lines.push(`- En etkili girdi: ${row.label}; net tasarruf ${format(row.low.netSavingsTl, 0)} – ${format(row.high.netSavingsTl, 0)} TL`);
  return lines;
}

/** Önlem özeti bölümü: satırlar, toplamlar (üst sınır), uyarılar, hesaplanamayanlar. */
function portfolioLines(portfolio) {
  const lines = ['', 'ÖNLEM ÖZETİ — SENARYO, ÖLÇÜLMÜŞ DEĞİL'];
  for (const row of portfolio.rows || []) lines.push(`- ${row.title}: enerji ${format(row.finalEnergyKWh, 0)} kWh · elektrik ${format(row.electricityKWh, 0)} kWh · gaz ${format(row.gasSm3, 0)} Sm³ · net ${format(row.netSavingsTl, 0)} TL · yatırım ${format(row.investmentTl, 0)} TL · geri ödeme ${format(row.paybackMonths, 1)} ay · ${format(row.tco2, 2)} tCO2`);
  const t = portfolio.totals || {};
  if (!(portfolio.rows || []).length) {
    lines.push('Hesaplanan önlem yok; toplam verilmedi.');
    for (const item of portfolio.skipped || []) lines.push(`Hesaplanmadı — ${item.title}: ${item.reason}`);
    return lines;
  }
  lines.push(`Toplam (üst sınır): enerji ${format(t.finalEnergyKWh, 0)} kWh · elektrik ${format(t.electricityKWh, 0)} kWh · gaz ${format(t.gasSm3, 0)} Sm³ · net ${format(t.netSavingsTl, 0)} TL · yatırım ${format(t.investmentTl, 0)} TL · tCO2 ${format(t.tco2, 2)}`,
    `Birleşik basit geri ödeme (ay): ${known(t.paybackMonths) ? format(t.paybackMonths, 1) : 'Hesaplanamadı (yıllık dönem, yatırım ve pozitif net tasarruf gerekir)'}`);
  const share = portfolio.shareOfBaseline;
  if (share) lines.push(`Dönem tüketimine oranı: gaz %${format(share.gasPct, 1)} · elektrik %${format(share.electricityPct, 1)} · toplam nihai enerji %${format(share.finalEnergyPct, 1)} · emisyon %${format(share.tco2Pct, 1)}`);
  for (const warning of portfolio.warnings || []) lines.push(`Uyarı: ${warning.message}`);
  for (const item of portfolio.skipped || []) lines.push(`Hesaplanmadı — ${item.title}: ${item.reason}`);
  return lines;
}

export function buildReportText(report) {
  const p = report.profile || {};
  const b = report.baseline || {};
  const r = report.ranking || {};
  const s = report.scenario || {};
  const period = p.period || b.period || {};
  const lines = ['ISIMERCEK — ENERJI ON INCELEME RAPORU', '',
    `Tesis: ${p.name || 'İsimsiz tesis'}`, `Oluşturma: ${report.generatedAt || ''}`,
    `Dönem: ${period.start || '?'} — ${period.end || '?'} (${period.kind === 'year' ? 'yıllık' : period.kind === 'month' ? 'aylık' : 'belirtilmedi'})`,
    report.demo ? 'TEMSİLİ DEMO: Gerçek tesis ölçümü veya doğrulanmış saha tasarrufu değildir.' : 'Kullanıcı girdileri; saha doğrulaması yapılmadı.', '', 'GİRDİLER'];
  for (const [key, name] of Object.entries(fieldNames)) lines.push(`${name}: ${format(p[key] ?? b[key])}`);
  lines.push(`NAICS: ${p.naics || 'Bilinmiyor'}`,
    `Yıllık dönem teyidi: ${p.annualPeriodConfirmed === true ? 'Evet' : 'Hayır'}`);
  const equipmentNames = { steam: 'Buhar sistemi', cooling: 'Soğutma', compressedAir: 'Basınçlı hava veya inert gaz' };
  const states = { present: 'Var', absent: 'Yok', unknown: 'Bilinmiyor' };
  for (const [key, name] of Object.entries(equipmentNames)) lines.push(`${name}: ${states[p.equipment?.[key]] || 'Bilinmiyor'}`);
  lines.push('', 'MEVCUT DURUM',
    `Toplam nihai enerji (kWh): ${format(b.totalFinalEnergyKWh)}`,
    `Enerji yoğunluğu (kWh/ton): ${format(b.energyIntensityKWhPerTon)}`, '', 'DENEYSEL MODEL');
  lines.push('Eğitim: 751 etüt; doğrulama: 151; zamansal test: 179. Kaynak: ABD ITAC gerçek etüt kayıtları.',
    'nDCG@3: model 0,8191; alt sektör sıklığı karşılaştırması 0,8431. Model karşılaştırmayı geçmedi.',
    'Benzerlik skoru teknik uygunluk, başarı veya tasarruf olasılığı değildir. Türkiye saha doğrulaması yoktur.');
  for (const [key, label] of [['recommendations', 'İnceleme adayı'], ['needsConfirmation', 'Ekipman teyidi gerekli'], ['excluded', 'Sistem yok']]) {
    for (const entry of r[key] || []) lines.push(`${label}: ${entry.name} ${typeof entry.score === 'number' ? `(skor ${format(entry.score, 3)})` : ''}${entry.reason ? ' — ' + entry.reason : ''}`);
  }
  for (const entry of [...(r.reasons || []), ...(r.warnings || [])]) lines.push(`Model notu: ${entry.message}`);
  lines.push('', 'KONDENS SENARYOSU — HESAPLANAN POTANSİYEL');
  if (s.status === 'calculated') {
    lines.push(`Geri kazanılan ısı (kWh): ${format(s.recoveredHeatKWh)}`,
      `Gaz tasarrufu (Sm³): ${format(s.gasSavingsSm3)}`,
      `Ek elektrik (kWh): ${format(s.additionalElectricityKWh)}`,
      `Net enerji azalması (kWh): ${format(s.netEnergySavingsKWh)}`,
      `Net enerji azalması (%): ${format(s.finalEnergyReductionPercent)}`,
      `Net dönem tasarrufu (TL): ${format(s.netSavingsTl)}`,
      `Basit geri ödeme (ay): ${format(s.simplePaybackMonths)}`,
      `Emisyon azalması (tCO2): ${format(s.emissionsReductionTco2)}`,
      'Gerçekleşmiş etki değildir. Debi, sıcaklık, çalışma saati, teknik uygunluk ve fiyatlar saha teyidi gerektirir.',
      `Hesap: ${s.model?.formula || ''}`, `Kapsam: ${s.model?.scope || ''}`,
      'Senaryo girdileri: ' + JSON.stringify(s.model?.inputs || {}, null, 2));
    if (s.paybackUnavailableReason) lines.push(s.paybackUnavailableReason);
  } else for (const entry of s.reasons || [{ message: 'Senaryo hesaplanmadı.' }]) lines.push(entry.message);
  if (s.status === 'calculated') {
    lines.push(...sensitivityLines(report.condensateSensitivity));
    for (const item of report.condensateBreakEven || []) lines.push(`- ${item}`);
  }
  lines.push(...measureLines(report));
  if (report.portfolio) lines.push(...portfolioLines(report.portfolio));
  if (Array.isArray(report.monitoringLines) && report.monitoringLines.length) lines.push('', 'İZLEME', ...report.monitoringLines);
  if (report.energyStatus) lines.push('', 'YÜKÜMLÜLÜK VE DESTEK DURUMU', report.energyStatus.title, ...report.energyStatus.points.map(point => `- ${point}`));
  lines.push('', 'SONRAKİ ADIMLAR');
  const steps = preparationSteps(report);
  if (steps.length) steps.forEach((step,index)=>lines.push(`${index+1}. ${step.title}: ${step.body}`));
  if (report.plan) {
    lines.push(`UYGULAMA PLANI — karar sınırı ${report.plan.limitMonths} ay geri ödeme (${report.plan.limitSource === 'owner' ? 'işletmenin beyanı' : 'Task 1 referansı'})`, 'Her eşik diğer girdiler sabitken hesaplandı; pompa elektriği ve bakım gideri sabit kabul edildi.');
    report.plan.steps.forEach((step, index) => lines.push(`${index + 1}. ${step.done ? '[tamam] ' : ''}${step.title}: ${step.body}`));
  } else if (!steps.length) lines.push(s.status === 'ineligible' ? 'Kondens hesabı bu koşulda uygun değildir; tesisteki diğer sistemler için uzman incelemesi planlayın.' : 'Teknik uygunluğu ve ölçümleri sahada doğrulatın. Tekliflerle maliyetleri güncelleyin. Uygulama sonrası aynı kapsamda tüketim ve üretim ölçerek etkiyi karşılaştırın.');
  const factors = s.before?.emissionFactors || b.emissionFactors;
  lines.push('', factors ? 'Emisyon katsayıları (kaynak ve varsayımlar):\n' + JSON.stringify(factors, null, 2)
    : 'Emisyon katsayısı seçilmedi; CO2 sonucu hesaplanmadı.', '',
    'SDG 7.3; destekleyici: SDG 13 ve SDG 9.4.',
    'Model ve tüm hesaplar tarayıcıda çalışır. Gemini yalnız kullanıcının gönderdiği belgeden alan önerisi çıkarmak için çağrılır; hesap, sıralama veya karar üretmez.');
  const source = report.provenance;
  if (source) {
    lines.push('', 'VERİ KAYNAĞI',
      `${source.method}${source.model ? ` (${source.model})` : ''}${source.sample ? ' · temsili örnek belge' : ''}`,
      `Kullanıcının onayladığı alanlar (${source.accepted.length}): ${source.accepted.map(item => `${item.label} = ${item.display}${item.grounded === true ? ' [alıntı metinde doğrulandı]' : item.grounded === false ? ' [alıntı doğrulanamadı]' : ''}`).join('; ')}`);
    if (source.rejected.length) lines.push(`Aktarılmayan öneriler: ${source.rejected.join(', ')}`);
  }
  return lines.join('\n');
}

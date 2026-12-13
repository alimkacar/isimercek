/**
 * IsıMercek "Uygulama sonrası izleme" (ISO 50006 / IPMVP Seçenek C) ekran modülü.
 * Saf hesap motorunu (monitoring.mjs) ve SVG grafiklerini (charts.mjs) DOM'a bağlar.
 * CSP uyumlu: satır içi script, onclick veya innerHTML kullanılmaz.
 */
import { parseMonthlyTable, fitBaseline, trackSavings } from './monitoring.mjs';
import { scatterChart, lineChart, formatTr } from './charts.mjs';

export const MONITORING_SAMPLE = Object.freeze({
  notice: 'Temsili veri; Turgutlu örnek tesisinin 2023 yıllık toplamlarıyla (815.000 Sm³, 9.200 ton) tutarlı uydurma aylık dağılımdır, gerçek ölçüm değildir.',
  baselineText: [
    '2023-01; 46.950; 420',
    '2023-02; 44.860; 400',
    '2023-03; 50.420; 450',
    '2023-04; 49.360; 480',
    '2023-05; 56.580; 560',
    '2023-06; 70.410; 800',
    '2023-07; 108.650; 1.450',
    '2023-08; 123.140; 1.650',
    '2023-09; 99.370; 1.300',
    '2023-10; 64.630; 700',
    '2023-11; 51.800; 520',
    '2023-12; 48.830; 470'
  ].join('\n'),
  reportingText: [
    '2024-01; 44.150; 430',
    '2024-02; 42.600; 410',
    '2024-03; 47.090; 470',
    '2024-04; 49.300; 500',
    '2024-05; 56.330; 590',
    '2024-06; 69.830; 820'
  ].join('\n')
});

const CARRIER_META = {
  gas: { unit: 'Sm³', label: 'Doğal gaz' },
  electricity: { unit: 'kWh', label: 'Elektrik' }
};

const BOUNDARY_NOTE = 'Bu sonuçlar ölçülmüş tasarruf değil, regresyona dayalı tahmindir.';
const MISSING_TARGET_NOTE = 'Senaryo adımında yıllık bir önlem hesaplandığında aylık hedef burada görünür.';
const DEBOUNCE_MS = 300;

const isNum = v => typeof v === 'number' && Number.isFinite(v);

const uiState = {
  carrier: 'gas',
  baselineText: '',
  reportingText: ''
};

let host = {
  root: null,
  getTarget: () => null,
  onChange: () => {}
};

let dom = null;
let debounceTimer = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clearPendingDebounce() {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}

function isSampleActive() {
  const b = uiState.baselineText.trim();
  const r = uiState.reportingText.trim();
  return b === MONITORING_SAMPLE.baselineText.trim() ||
    (r !== '' && r === MONITORING_SAMPLE.reportingText.trim());
}

function resolveTarget(carrier, fallbackUnit) {
  let raw = null;
  try {
    raw = typeof host.getTarget === 'function' ? host.getTarget(carrier) : null;
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object' || !isNum(raw.monthly) || raw.monthly < 0) {
    return null;
  }
  return {
    monthly: raw.monthly,
    unit: raw.unit === 'Sm³' || raw.unit === 'kWh' ? raw.unit : fallbackUnit,
    label: typeof raw.label === 'string' ? raw.label : ''
  };
}

function evaluateMonitoring() {
  const carrier = uiState.carrier === 'electricity' ? 'electricity' : 'gas';
  const meta = CARRIER_META[carrier];
  const unit = meta.unit;
  const target = resolveTarget(carrier, unit);

  const baselineParsed = parseMonthlyTable(uiState.baselineText);
  const reportingParsed = parseMonthlyTable(uiState.reportingText);
  const baselineFit = fitBaseline(baselineParsed.rows);

  let trackResult = null;
  if (baselineFit.status === 'fitted' && reportingParsed.rows.length > 0) {
    trackResult = trackSavings(baselineFit, reportingParsed.rows, {
      monthlyTarget: target ? target.monthly : null
    });
  }

  return {
    carrier,
    carrierLabel: meta.label,
    unit,
    target,
    sample: isSampleActive(),
    baselineParsed,
    reportingParsed,
    baselineFit,
    trackResult
  };
}

function buildModelSummary(fitted) {
  const share = isNum(fitted.baseLoadSharePct) && fitted.intercept >= 0 && fitted.baseLoadSharePct >= 0
    ? fitted.baseLoadSharePct
    : null;
  return {
    n: fitted.n,
    intercept: fitted.intercept,
    slope: fitted.slope,
    r2: isNum(fitted.r2) ? fitted.r2 : null,
    cvRmsePct: isNum(fitted.cvRmsePct) ? fitted.cvRmsePct : null,
    baseLoadSharePct: share,
    warnings: Array.isArray(fitted.warnings) ? fitted.warnings.map(w => ({ ...w })) : []
  };
}

function statCard(label, valueText, unitText, noteText, primary = false) {
  const card = el('div', `metric-card monitoring-stat${primary ? ' primary-metric' : ''}`);
  const val = el('span', 'metric-value', valueText);
  if (unitText) val.append(el('span', 'metric-unit', unitText));
  card.append(
    el('span', 'metric-label', label),
    val,
    el('span', 'metric-footnote', noteText)
  );
  return card;
}

function syncInputsFromState() {
  if (!dom) return;
  dom.gasRadio.checked = uiState.carrier === 'gas';
  dom.elecRadio.checked = uiState.carrier === 'electricity';
  dom.gasOption.classList.toggle('active', uiState.carrier === 'gas');
  dom.elecOption.classList.toggle('active', uiState.carrier === 'electricity');
  if (dom.baselineInput.value !== uiState.baselineText) {
    dom.baselineInput.value = uiState.baselineText;
  }
  if (dom.reportingInput.value !== uiState.reportingText) {
    dom.reportingInput.value = uiState.reportingText;
  }
}

function renderParseErrors(container, baselineErrors, reportingErrors) {
  container.replaceChildren();
  const total = baselineErrors.length + reportingErrors.length;
  if (total === 0) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.append(el('strong', '', `Tablo ayrıştırma hataları (${total})`));
  const list = el('ul');
  for (const err of baselineErrors) {
    list.append(el('li', '', `Temel dönem · Satır ${err.line}: ${err.message}`));
  }
  for (const err of reportingErrors) {
    list.append(el('li', '', `İzleme dönemi · Satır ${err.line}: ${err.message}`));
  }
  container.append(list);
}

function renderModelPanel(container, computed) {
  container.replaceChildren();
  const { baselineFit, unit } = computed;

  const heading = el('div', 'panel-heading');
  const titleWrap = el('div');
  titleWrap.append(
    el('h3', '', 'Temel dönem modeli'),
    el('p', '', 'En küçük kareler doğrusal regresyonu: beklenen tüketim = taban yük + ton başı tüketim × üretim.')
  );
  const statusTag = el(
    'span',
    `tag ${baselineFit.status === 'fitted' ? 'green' : 'amber'}`,
    baselineFit.status === 'fitted' ? 'Model kuruldu' : 'Veri bekleniyor'
  );
  heading.append(titleWrap, statusTag);
  container.append(heading);

  if (baselineFit.status !== 'fitted') {
    const blockedBox = el('div', 'notice subtle monitoring-blocked');
    blockedBox.append(el('strong', '', 'Temel model henüz kurulamadı.'));
    for (const reason of baselineFit.reasons || []) {
      blockedBox.append(el('p', '', reason.message));
    }
    container.append(blockedBox);
    return;
  }

  const m = buildModelSummary(baselineFit);
  const interceptDigits = Math.abs(m.intercept) < 100 ? 1 : 0;
  const sign = m.slope >= 0 ? '+' : '−';
  const formulaBar = el('p', 'monitoring-formula');
  formulaBar.textContent = `Denklem: Beklenen tüketim (${unit}) = ${formatTr(m.intercept, interceptDigits)} ${sign} ${formatTr(Math.abs(m.slope), 2)} × üretim (ton) · ${BOUNDARY_NOTE}`;
  container.append(formulaBar);

  if (m.warnings.length > 0) {
    const warnBox = el('div', 'notice monitoring-warnings');
    warnBox.append(el('strong', '', 'Model uyarıları'));
    const ul = el('ul');
    for (const w of m.warnings) {
      ul.append(el('li', '', w.message));
    }
    warnBox.append(ul);
    container.append(warnBox);
  }

  const grid = el('div', 'monitoring-model-grid');
  grid.append(
    statCard(
      'Aylık taban yük',
      formatTr(m.intercept, interceptDigits),
      `${unit}/ay`,
      'Üretimden bağımsız sabit bileşen'
    ),
    statCard(
      'Ton başı tüketim',
      formatTr(m.slope, 2),
      `${unit}/ton`,
      'Üretimle değişen eğim katsayısı'
    ),
    statCard(
      'Açıklayıcılık (R²)',
      m.r2 === null ? '—' : formatTr(m.r2, 3),
      '',
      'Pratik eşik ≥ 0,75 (ASHRAE G14 kuralı değil; CV(RMSE) ile birlikte okuyun)'
    ),
    statCard(
      'CV(RMSE) %',
      m.cvRmsePct === null ? '—' : formatTr(m.cvRmsePct, 1),
      m.cvRmsePct === null ? '' : '%',
      'ASHRAE G14 aylık sınır: ≤ %15'
    ),
    statCard(
      'Taban yük payı %',
      m.baseLoadSharePct === null ? '—' : formatTr(m.baseLoadSharePct, 1),
      m.baseLoadSharePct === null ? '' : '%',
      m.baseLoadSharePct === null
        ? 'negatif taban yük; model fiziksel değil'
        : 'Temel dönem toplam tüketimindeki payı'
    ),
    statCard(
      'Temel dönem (n)',
      formatTr(m.n, 0),
      'ay',
      baselineFit.productionRange
        ? `Üretim aralığı: ${formatTr(baselineFit.productionRange.min, 0)}–${formatTr(baselineFit.productionRange.max, 0)} ton`
        : 'Modeldeki tam veri ayı sayısı'
    )
  );
  container.append(grid);
}

function renderCharts(chartsContainer, computed) {
  chartsContainer.replaceChildren();
  const { baselineFit, baselineParsed, reportingParsed, trackResult, unit, target } = computed;

  // Grafik 1: Üretim - Tüketim saçılım ve regresyon doğrusu
  const scatterPanel = el('section', 'panel monitoring-chart-panel');
  const scatterHead = el('div', 'panel-heading');
  const scatterCopy = el('div');
  scatterCopy.append(
    el('h3', '', 'Üretim – tüketim ilişkisi'),
    el('p', '', 'Temel dönem ayları, regresyon doğrusu ve izleme dönemi gözlemleri.')
  );
  scatterHead.append(scatterCopy);
  scatterPanel.append(scatterHead);

  const basePts = baselineFit.status === 'fitted'
    ? (baselineFit.residuals || []).map(r => ({ x: r.productionTon, y: r.actual, label: r.month }))
    : baselineParsed.rows
      .filter(r => isNum(r.productionTon) && isNum(r.energy))
      .map(r => ({ x: r.productionTon, y: r.energy, label: r.month }));

  const reportPts = reportingParsed.rows
    .filter(r => isNum(r.productionTon) && isNum(r.energy))
    .map(r => ({ x: r.productionTon, y: r.energy, label: r.month }));

  const regLine = baselineFit.status === 'fitted'
    ? { intercept: baselineFit.intercept, slope: baselineFit.slope }
    : null;

  const scatterSvg = scatterChart({
    points: basePts,
    line: regLine,
    highlight: reportPts,
    xLabel: 'Üretim (ton)',
    yLabel: `Tüketim (${unit})`,
    title: 'Üretim ve enerji tüketimi regresyon grafiği',
    desc: 'Temel dönem aylık tüketim-üretim noktaları, regresyon doğrusu ve izleme ayları.'
  });
  const scatterWrap = el('div', 'monitoring-chart-box');
  scatterWrap.append(scatterSvg);
  scatterPanel.append(
    scatterWrap,
    el('p', 'field-help monitoring-chart-note', `Doğrunun altındaki izleme noktaları aynı üretimde beklenenden düşük tüketimi gösterir. ${BOUNDARY_NOTE}`)
  );

  // Grafik 2: CUSUM kümülatif tasarruf + kümülatif hedef (kesikli)
  const cusumPanel = el('section', 'panel monitoring-chart-panel');
  const cusumHead = el('div', 'panel-heading');
  const cusumCopy = el('div');
  cusumCopy.append(
    el('h3', '', 'Kümülatif tasarruf (CUSUM)'),
    el('p', '', 'İzleme aylarında biriken tahmini tasarruf eğilimi ve varsa kümülatif hedef.')
  );
  cusumHead.append(cusumCopy);
  cusumPanel.append(cusumHead);

  const evaluatedRows = trackResult && trackResult.status === 'tracked'
    ? trackResult.rows.filter(r => r.skipped === undefined && isNum(r.cusum))
    : [];

  const cusumSeries = [];
  if (evaluatedRows.length > 0) {
    cusumSeries.push({
      label: `CUSUM (${unit})`,
      values: evaluatedRows.map((r, idx) => ({ x: idx, y: r.cusum })),
      dashed: false
    });
    if (target && evaluatedRows.some(r => isNum(r.cumulativeTarget))) {
      cusumSeries.push({
        label: `Kümülatif hedef (${unit})`,
        values: evaluatedRows.map((r, idx) => ({ x: idx, y: r.cumulativeTarget })),
        dashed: true
      });
    }
  }

  const cusumSvg = lineChart({
    series: cusumSeries,
    xLabels: evaluatedRows.map(r => r.month),
    yLabel: `Kümülatif (${unit})`,
    title: 'Aylara göre kümülatif tasarruf (CUSUM) grafiği',
    desc: 'İzleme dönemindeki kümülatif tahmini tasarruf (CUSUM) ve varsa kesikli kümülatif hedef çizgisi.'
  });
  const cusumWrap = el('div', 'monitoring-chart-box');
  cusumWrap.append(cusumSvg);
  cusumPanel.append(
    cusumWrap,
    el(
      'p',
      'field-help monitoring-chart-note',
      `CUSUM: pozitif değer = beklenenden az tüketim, yani tasarruf; negatif değer = beklenenden fazla tüketim. ${BOUNDARY_NOTE}`
    )
  );

  chartsContainer.append(scatterPanel, cusumPanel);
}

function renderSummary(container, computed) {
  container.replaceChildren();
  const { baselineFit, trackResult, target, unit } = computed;

  const heading = el('div', 'panel-heading');
  const copy = el('div');
  copy.append(
    el('h3', '', 'İzleme dönemi özeti'),
    el('p', '', BOUNDARY_NOTE)
  );
  heading.append(copy);
  if (computed.sample) {
    heading.append(el('span', 'tag amber', 'Temsili'));
  }
  container.append(heading);

  if (!target) {
    container.append(el('div', 'notice subtle monitoring-target-note', MISSING_TARGET_NOTE));
  } else if (target.label) {
    container.append(el(
      'p',
      'monitoring-target-active',
      `Aktif hedef (${formatTr(target.monthly, 0)} ${target.unit}/ay): ${target.label}`
    ));
  }

  if (trackResult && trackResult.status === 'blocked') {
    const errBox = el('div', 'notice error monitoring-track-blocked');
    errBox.append(el('strong', '', 'İzleme hesabı engellendi.'));
    for (const reason of trackResult.reasons || []) {
      errBox.append(el('p', '', reason.message));
    }
    container.append(errBox);
    return;
  }

  const summary = trackResult && trackResult.status === 'tracked' ? trackResult.summary : null;

  if (summary && summary.alert) {
    const alertBox = el('div', 'notice error monitoring-alert');
    alertBox.setAttribute('role', 'alert');
    alertBox.append(
      el('strong', '', 'Performans uyarısı'),
      el('p', '', summary.alert.message)
    );
    container.append(alertBox);
  }

  const hasSavings = summary !== null && isNum(summary.totalSavings);
  const savingsNote = !baselineFit || baselineFit.status !== 'fitted'
    ? 'Önce temel dönem modeli kurulmalı'
    : hasSavings
      ? `${summary.evaluatedMonths} değerlendirilen ay${isNum(summary.totalSavingsPct) ? ` · beklenenin %${formatTr(summary.totalSavingsPct, 1)} kadarı` : ''} · ölçülmüş tasarruf değil, regresyona dayalı tahmindir`
      : 'Değerlendirilen izleme ayı yok · hesaplanmadı';

  const hasTotalTarget = summary !== null && isNum(summary.totalTarget);
  const targetValText = hasTotalTarget
    ? formatTr(summary.totalTarget, 0)
    : target
      ? formatTr(target.monthly, 0)
      : '—';
  const targetUnitText = hasTotalTarget
    ? unit
    : target
      ? `${target.unit}/ay`
      : '';
  const targetNote = hasTotalTarget
    ? `${summary.evaluatedMonths} ay × ${formatTr(target.monthly, 0)} ${target.unit}/ay`
    : target
      ? 'İzleme ayları girildiğinde dönem hedefi toplanır'
      : 'Yıllık önlem hedefi tanımlı değil';

  const hasAchieved = summary !== null && isNum(summary.achievedPct);
  const achievedNote = hasAchieved
    ? 'Tahmini toplam tasarruf / dönem hedefi'
    : !target
      ? 'Hedef olmadığından hesaplanmadı'
      : 'Değerlendirilen izleme verisi bekleniyor';

  const grid = el('div', 'monitoring-summary-grid');
  grid.append(
    statCard(
      'Toplam tasarruf (tahmin)',
      hasSavings ? formatTr(summary.totalSavings, 0) : '—',
      hasSavings ? unit : '',
      savingsNote,
      true
    ),
    statCard(
      hasTotalTarget ? 'Dönem hedefi' : 'Aylık hedef',
      targetValText,
      targetUnitText,
      targetNote
    ),
    statCard(
      'Hedef gerçekleşme %',
      hasAchieved ? formatTr(summary.achievedPct, 1) : '—',
      hasAchieved ? '%' : '',
      achievedNote
    )
  );
  container.append(grid);
}

function renderTablePanel(container, computed) {
  container.replaceChildren();
  const { baselineFit, trackResult, unit } = computed;

  const heading = el('div', 'panel-heading');
  const copy = el('div');
  copy.append(
    el('h3', '', 'Aylık izleme tablosu'),
    el('p', '', 'Gerçek tüketim ile aynı üretimde temel modelden beklenen tüketimin karşılaştırması. “—” eksik bilgidir, 0 sayılmaz.')
  );
  heading.append(copy);
  container.append(heading);

  if (baselineFit.status !== 'fitted') {
    container.append(el('p', 'muted', 'Temel model kurulduğunda ve izleme ayları girildiğinde aylık tablo burada görünür.'));
    return;
  }

  if (!trackResult) {
    container.append(el('p', 'muted', 'İzleme dönemi satırları girildiğinde aylık karşılaştırma tablosu burada görünür.'));
    return;
  }

  if (trackResult.status === 'blocked') {
    container.append(el('p', 'muted', 'Çakışma veya girdi engeli giderildiğinde tablo üretilir.'));
    return;
  }

  const wrap = el('div', 'monitoring-table-wrap');
  const table = el('table', 'monitoring-table');
  const thead = el('thead');
  const headRow = el('tr');
  const headers = [
    'Ay',
    'Üretim (ton)',
    `Gerçek (${unit})`,
    `Beklenen (${unit})`,
    `Tasarruf (${unit})`,
    '%',
    `CUSUM (${unit})`,
    `Hedef (${unit})`
  ];
  headers.forEach(text => headRow.append(el('th', '', text)));
  thead.append(headRow);
  table.append(thead);

  const tbody = el('tbody');
  for (const row of trackResult.rows) {
    const isSkipped = Boolean(row.skipped);
    const hasWarn = Array.isArray(row.warnings) && row.warnings.length > 0;
    const tr = el('tr', isSkipped ? 'is-skipped' : hasWarn ? 'has-warning' : '');

    const monthCell = el('td', 'col-month');
    monthCell.append(el('span', 'month-code', row.month));
    if (isSkipped) {
      monthCell.append(el('span', 'tag neutral', 'Atlandı'));
    } else if (hasWarn) {
      monthCell.append(el('span', 'tag amber', 'Aralık dışı'));
    }

    const savingsClass = isNum(row.savings)
      ? (row.savings > 0 ? 'is-positive' : row.savings < 0 ? 'is-negative' : '')
      : '';
    const cusumClass = isNum(row.cusum)
      ? (row.cusum > 0 ? 'is-positive' : row.cusum < 0 ? 'is-negative' : '')
      : '';

    tr.append(
      monthCell,
      el('td', '', isNum(row.productionTon) ? formatTr(row.productionTon, 1) : '—'),
      el('td', '', isNum(row.actual) ? formatTr(row.actual, 0) : '—'),
      el('td', '', isNum(row.expected) ? formatTr(row.expected, 0) : '—'),
      el('td', savingsClass, isNum(row.savings) ? formatTr(row.savings, 0) : '—'),
      el('td', savingsClass, isNum(row.savingsPct) ? `%${formatTr(row.savingsPct, 1)}` : '—'),
      el('td', cusumClass, isNum(row.cusum) ? formatTr(row.cusum, 0) : '—'),
      el('td', '', isNum(row.target) ? formatTr(row.target, 0) : '—')
    );
    tbody.append(tr);

    if (isSkipped) {
      const noteRow = el('tr', 'monitoring-row-note is-skipped-note');
      const td = el('td', '', row.skipped);
      td.colSpan = 8;
      noteRow.append(td);
      tbody.append(noteRow);
    }

    if (hasWarn) {
      for (const w of row.warnings) {
        const warnRow = el('tr', 'monitoring-row-note is-warning-note');
        const td = el('td', '', w.message);
        td.colSpan = 8;
        warnRow.append(td);
        tbody.append(warnRow);
      }
    }
  }

  table.append(tbody);
  wrap.append(table);
  container.append(
    wrap,
    el('p', 'field-help monitoring-table-footnote', `${BOUNDARY_NOTE} Beklenen tüketim yalnızca üretime bağlı doğrusal modelden hesaplanır.`)
  );
}

function renderDom() {
  if (!dom) return;
  const computed = evaluateMonitoring();

  dom.sampleBadge.hidden = !computed.sample;
  dom.sampleNotice.hidden = !computed.sample;
  dom.baselineUnitHint.textContent = `${computed.carrierLabel} (${computed.unit}); üretim (ton)`;
  dom.reportingUnitHint.textContent = `${computed.carrierLabel} (${computed.unit}); üretim (ton)`;

  renderParseErrors(dom.errorsBox, computed.baselineParsed.errors, computed.reportingParsed.errors);
  renderModelPanel(dom.modelPanel, computed);
  renderCharts(dom.chartsGrid, computed);
  renderSummary(dom.summaryPanel, computed);
  renderTablePanel(dom.tablePanel, computed);
}

function scheduleInputUpdate() {
  clearPendingDebounce();
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    renderDom();
    host.onChange();
  }, DEBOUNCE_MS);
}

export function mountMonitoring(root, { getTarget, onChange } = {}) {
  clearPendingDebounce();
  if (!root) return;
  root.classList.add('monitoring');
  host = {
    root,
    getTarget: typeof getTarget === 'function' ? getTarget : () => null,
    onChange: typeof onChange === 'function' ? onChange : () => {}
  };

  const header = el('div', 'section-heading monitoring-header');
  const headerCopy = el('div');
  headerCopy.append(
    el('h2', '', 'Uygulama sonrası izleme'),
    el(
      'p',
      'muted',
      'Önlem öncesi 12 ayın tüketimini üretimle ilişkilendirir, sonraki aylarda aynı üretimde beklenen tüketimle karşılaştırır (ISO 50006 / IPMVP Seçenek C yaklaşımı).'
    )
  );
  const badgeWrap = el('div', 'monitoring-badges');
  const sampleBadge = el('span', 'tag amber', 'Temsili');
  sampleBadge.hidden = true;
  const methodBadge = el('span', 'tag neutral', 'Regresyon tahmini');
  badgeWrap.append(sampleBadge, methodBadge);
  header.append(headerCopy, badgeWrap);

  const sampleNotice = el('div', 'notice subtle monitoring-sample-notice');
  sampleNotice.hidden = true;
  sampleNotice.append(
    el('span', 'tag amber', 'Temsili'),
    el('span', '', ` ${MONITORING_SAMPLE.notice}`)
  );

  const inputPanel = el('section', 'panel monitoring-input-panel');

  const toolbar = el('div', 'monitoring-toolbar');
  const carrierGroup = el('div', 'monitoring-carrier-group');
  carrierGroup.setAttribute('role', 'radiogroup');
  carrierGroup.setAttribute('aria-label', 'Enerji türü seçimi');

  const gasOption = el('label', 'monitoring-carrier-option');
  const gasRadio = el('input');
  gasRadio.type = 'radio';
  gasRadio.name = 'monitoring-carrier';
  gasRadio.value = 'gas';
  gasOption.append(gasRadio, el('span', '', 'Doğal gaz (Sm³)'));

  const elecOption = el('label', 'monitoring-carrier-option');
  const elecRadio = el('input');
  elecRadio.type = 'radio';
  elecRadio.name = 'monitoring-carrier';
  elecRadio.value = 'electricity';
  elecOption.append(elecRadio, el('span', '', 'Elektrik (kWh)'));

  carrierGroup.append(gasOption, elecOption);

  const actions = el('div', 'button-row monitoring-actions');
  const loadSampleBtn = el('button', 'button secondary', 'Temsili örneği yükle');
  loadSampleBtn.type = 'button';
  const clearBtn = el('button', 'button secondary', 'Temizle');
  clearBtn.type = 'button';
  actions.append(loadSampleBtn, clearBtn);

  toolbar.append(carrierGroup, actions);

  const inputsGrid = el('div', 'monitoring-inputs');

  const baselineField = el('label', 'field');
  const baselineTitleRow = el('span', 'monitoring-field-title');
  const baselineUnitHint = el('small', 'monitoring-unit-hint');
  baselineTitleRow.append(el('span', '', 'Önlem öncesi aylar (temel dönem)'), baselineUnitHint);
  const baselineInput = el('textarea', 'monitoring-textarea');
  baselineInput.rows = 12;
  baselineInput.spellcheck = false;
  baselineInput.placeholder = '2023-01; 46.950; 420\n2023-02; 44.860; 400\n…';
  baselineField.append(baselineTitleRow, baselineInput);

  const reportingField = el('label', 'field');
  const reportingTitleRow = el('span', 'monitoring-field-title');
  const reportingUnitHint = el('small', 'monitoring-unit-hint');
  reportingTitleRow.append(el('span', '', 'Önlem sonrası aylar (izleme dönemi)'), reportingUnitHint);
  const reportingInput = el('textarea', 'monitoring-textarea');
  reportingInput.rows = 12;
  reportingInput.spellcheck = false;
  reportingInput.placeholder = '2024-01; 44.150; 430\n2024-02; 42.600; 410\n…';
  reportingField.append(reportingTitleRow, reportingInput);

  inputsGrid.append(baselineField, reportingField);

  const formatHint = el(
    'p',
    'field-help',
    'Her satıra: ay; tüketim; üretim (ton) — ör. 2023-01; 46.950; 420 veya Ocak 2023 46950 420'
  );

  inputPanel.append(toolbar, inputsGrid, formatHint);

  const resultsLive = el('div', 'monitoring-results');
  resultsLive.setAttribute('aria-live', 'polite');

  const errorsBox = el('div', 'notice error monitoring-errors');
  errorsBox.hidden = true;

  const modelPanel = el('section', 'panel monitoring-model-panel');
  const summaryPanel = el('section', 'panel monitoring-summary-panel');
  const chartsGrid = el('div', 'monitoring-charts');
  const tablePanel = el('section', 'panel monitoring-table-panel');

  resultsLive.append(errorsBox, modelPanel, summaryPanel, chartsGrid, tablePanel);

  dom = {
    sampleBadge,
    sampleNotice,
    gasOption,
    elecOption,
    gasRadio,
    elecRadio,
    baselineInput,
    reportingInput,
    baselineUnitHint,
    reportingUnitHint,
    errorsBox,
    modelPanel,
    summaryPanel,
    chartsGrid,
    tablePanel
  };

  const onCarrierChange = nextCarrier => {
    clearPendingDebounce();
    uiState.carrier = nextCarrier === 'electricity' ? 'electricity' : 'gas';
    syncInputsFromState();
    renderDom();
    host.onChange();
  };

  gasRadio.addEventListener('change', () => {
    if (gasRadio.checked) onCarrierChange('gas');
  });
  elecRadio.addEventListener('change', () => {
    if (elecRadio.checked) onCarrierChange('electricity');
  });

  baselineInput.addEventListener('input', () => {
    uiState.baselineText = baselineInput.value;
    scheduleInputUpdate();
  });
  reportingInput.addEventListener('input', () => {
    uiState.reportingText = reportingInput.value;
    scheduleInputUpdate();
  });

  loadSampleBtn.addEventListener('click', () => {
    clearPendingDebounce();
    uiState.carrier = 'gas';
    uiState.baselineText = MONITORING_SAMPLE.baselineText;
    uiState.reportingText = MONITORING_SAMPLE.reportingText;
    syncInputsFromState();
    renderDom();
    host.onChange();
  });

  clearBtn.addEventListener('click', () => {
    clearPendingDebounce();
    uiState.baselineText = '';
    uiState.reportingText = '';
    syncInputsFromState();
    renderDom();
    host.onChange();
  });

  root.replaceChildren(header, sampleNotice, inputPanel, resultsLive);
  syncInputsFromState();
  renderDom();
}

export function refreshMonitoring() {
  renderDom();
}

export function getMonitoringState() {
  return {
    carrier: uiState.carrier === 'electricity' ? 'electricity' : 'gas',
    baselineText: uiState.baselineText,
    reportingText: uiState.reportingText
  };
}

export function setMonitoringState(state) {
  clearPendingDebounce();
  const safe = state && typeof state === 'object' && !Array.isArray(state) ? state : {};
  uiState.carrier = safe.carrier === 'electricity' ? 'electricity' : 'gas';
  uiState.baselineText = typeof safe.baselineText === 'string' ? safe.baselineText : '';
  uiState.reportingText = typeof safe.reportingText === 'string' ? safe.reportingText : '';
  syncInputsFromState();
  renderDom();
}

export function monitoringReport() {
  const computed = evaluateMonitoring();
  if (computed.baselineFit.status !== 'fitted') return null;

  const model = buildModelSummary(computed.baselineFit);
  let tracking = null;
  if (computed.trackResult && computed.trackResult.status === 'tracked') {
    const s = computed.trackResult.summary;
    tracking = {
      summary: {
        ...s,
        alert: s.alert
          ? { ...s.alert, months: Array.isArray(s.alert.months) ? [...s.alert.months] : [] }
          : null
      },
      rows: computed.trackResult.rows.map(r => ({
        ...r,
        warnings: Array.isArray(r.warnings) ? r.warnings.map(w => ({ ...w })) : []
      }))
    };
  }

  return {
    carrier: computed.carrier,
    unit: computed.unit,
    model,
    tracking,
    target: computed.target ? { ...computed.target } : null
  };
}

export function monitoringReportLines() {
  const computed = evaluateMonitoring();
  if (computed.baselineFit.status !== 'fitted') return [];

  const { carrierLabel, unit, target, sample, trackResult } = computed;
  const m = buildModelSummary(computed.baselineFit);
  const interceptDigits = Math.abs(m.intercept) < 100 ? 1 : 0;

  const lines = [
    'UYGULAMA SONRASI İZLEME (ISO 50006 / IPMVP SEÇENEK C)',
    `Sınır: ${BOUNDARY_NOTE}`
  ];

  if (sample) {
    lines.push(`Veri durumu: Temsili — ${MONITORING_SAMPLE.notice}`);
  }

  lines.push(
    `Enerji türü: ${carrierLabel} (${unit})`,
    `Temel dönem ay sayısı (n): ${m.n}`,
    `Aylık taban yük: ${formatTr(m.intercept, interceptDigits)} ${unit}/ay`,
    `Ton başı tüketim: ${formatTr(m.slope, 2)} ${unit}/ton`,
    `R²: ${m.r2 === null ? '—' : formatTr(m.r2, 3)}`,
    `CV(RMSE): ${m.cvRmsePct === null ? '—' : `%${formatTr(m.cvRmsePct, 1)}`}`,
    `Taban yük payı: ${m.baseLoadSharePct === null ? '— (negatif taban yük; model fiziksel değil)' : `%${formatTr(m.baseLoadSharePct, 1)}`}`
  );

  for (const w of m.warnings) {
    lines.push(`Model uyarısı: ${w.message}`);
  }

  if (target) {
    lines.push(`Aylık hedef: ${formatTr(target.monthly, 0)} ${target.unit}/ay${target.label ? ` (${target.label})` : ''}`);
  } else {
    lines.push('Aylık hedef: Belirtilmedi (yıllık önlem hedefi yok)');
  }

  if (trackResult && trackResult.status === 'tracked') {
    const s = trackResult.summary;
    lines.push(
      `Değerlendirilen izleme ayı: ${s.evaluatedMonths}${s.skippedMonths > 0 ? ` (atlanan: ${s.skippedMonths})` : ''}`,
      `Toplam tasarruf (tahmin): ${isNum(s.totalSavings) ? `${formatTr(s.totalSavings, 0)} ${unit}${isNum(s.totalSavingsPct) ? ` (%${formatTr(s.totalSavingsPct, 1)})` : ''}` : '—'}`
    );
    if (isNum(s.totalTarget)) {
      lines.push(
        `Dönem hedefi: ${formatTr(s.totalTarget, 0)} ${unit} · Gerçekleşme: ${isNum(s.achievedPct) ? `%${formatTr(s.achievedPct, 1)}` : '—'}`
      );
    }
    if (s.alert) {
      lines.push(`Performans uyarısı: ${s.alert.message}`);
    }
    for (const row of trackResult.rows) {
      if (row.skipped) {
        lines.push(`${row.month}: Atlandı — ${row.skipped}`);
      } else {
        const pctText = isNum(row.savingsPct) ? `%${formatTr(row.savingsPct, 1)}` : '—';
        const targetText = isNum(row.target) ? ` | hedef ${formatTr(row.target, 0)} ${unit}` : '';
        lines.push(
          `${row.month}: üretim ${formatTr(row.productionTon, 1)} ton | gerçek ${formatTr(row.actual, 0)} ${unit} | beklenen ${formatTr(row.expected, 0)} ${unit} | tasarruf ${formatTr(row.savings, 0)} ${unit} (${pctText}) | CUSUM ${formatTr(row.cusum, 0)} ${unit}${targetText}`
        );
        for (const w of row.warnings || []) {
          lines.push(`  Satır uyarısı: ${w.message}`);
        }
      }
    }
  } else if (trackResult && trackResult.status === 'blocked') {
    for (const reason of trackResult.reasons || []) {
      lines.push(`İzleme engeli: ${reason.message}`);
    }
  } else {
    lines.push('İzleme dönemi verisi girilmedi.');
  }

  return lines;
}

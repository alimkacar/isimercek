/**
 * IsıMercek hafif SVG grafik yardımcıları (vanilla ES modülü, bağımlılık yok).
 * Tüm SVG düğümleri document.createElementNS ile üretilir; innerHTML kullanılmaz.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const isNum = v => typeof v === 'number' && Number.isFinite(v);

let chartUid = 0;

/**
 * Sayıyı tr-TR yerel biçiminde yazar; bilinmeyen/geçersiz değer için '—' döner.
 * Asla null/NaN değeri 0'a çevirmez.
 */
export function formatTr(n, digits = 0) {
  if (!isNum(n)) return '—';
  const maxDigits = Math.min(20, Math.max(0, Math.trunc(isNum(digits) ? digits : 0)));
  const clean = Object.is(n, -0) ? 0 : n;
  const formatted = clean.toLocaleString('tr-TR', { maximumFractionDigits: maxDigits });
  return /^-0([.,]0+)?$/.test(formatted) ? formatted.slice(1) : formatted;
}

/**
 * Doğrusal ölçek: domain [d0, d1] aralığını range [r0, r1] aralığına eşler.
 * Sıfır genişlikli domain durumunda range orta noktasını döner.
 */
export function scaleLinear(domain, range) {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  const scale = x => (span === 0 ? (r0 + r1) / 2 : r0 + ((x - d0) / span) * (r1 - r0));
  scale.invert = y => (r1 === r0 ? (d0 + d1) / 2 : d0 + ((y - r0) / (r1 - r0)) * span);
  return scale;
}

/**
 * 1-2-5×10^k adımlı, [min, max] aralığını kapsayan düzgün eksen taksimatı üretir.
 */
export function niceTicks(min, max, count = 5) {
  if (!isNum(min) || !isNum(max)) return [];
  const origLo = Math.min(min, max);
  const origHi = Math.max(min, max);
  let lo = origLo;
  let hi = origHi;
  if (lo === hi) {
    if (lo === 0) return [0, 1];
    const pad = Math.abs(lo) * 0.1;
    lo -= pad;
    hi += pad;
  }

  const target = Math.max(2, isNum(count) ? Math.round(count) : 5);
  const rawStep = (hi - lo) / (target - 1);
  const power = Math.floor(Math.log10(rawStep));
  const fraction = rawStep / (10 ** power);

  let mult;
  let exp = power;
  if (fraction < 1.5) mult = 1;
  else if (fraction < 3) mult = 2;
  else if (fraction < 7) mult = 5;
  else {
    mult = 1;
    exp = power + 1;
  }

  const step = exp >= 0 ? mult * (10 ** exp) : mult / (10 ** (-exp));
  const decimals = Math.max(0, -exp);
  const roundTick = v => {
    const rounded = decimals > 0 ? Number(v.toFixed(Math.min(20, decimals))) : v;
    return Object.is(rounded, -0) ? 0 : rounded;
  };

  const eps = 1e-10;
  let iMin = Math.floor(lo / step + eps);
  let iMax = Math.ceil(hi / step - eps);
  while (roundTick(iMin * step) > origLo) iMin -= 1;
  while (roundTick(iMax * step) < origHi) iMax += 1;

  const ticks = [];
  for (let i = iMin; i <= iMax; i += 1) {
    ticks.push(roundTick(i * step));
  }
  return ticks;
}

function tickPrecision(ticks) {
  if (!Array.isArray(ticks) || ticks.length < 2) return 0;
  const step = Math.abs(ticks[1] - ticks[0]);
  if (step === 0 || step >= 1) return 0;
  return Math.min(6, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
}

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) node.setAttribute(key, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function createBaseSvg({ width, height, className, title, desc }) {
  chartUid += 1;
  const titleId = `chart-title-${chartUid}`;
  const descId = `chart-desc-${chartUid}`;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-labelledby': `${titleId} ${descId}`,
    class: `chart-svg ${className}`
  });
  svg.append(
    svgEl('title', { id: titleId }, title || 'Grafik'),
    svgEl('desc', { id: descId }, desc || title || 'Veri grafiği')
  );
  return svg;
}

function emptyChartSvg({ className, title, desc }) {
  const width = 600;
  const height = 220;
  const svg = createBaseSvg({ width, height, className: `${className} chart-empty`, title, desc });
  svg.append(
    svgEl('rect', {
      x: 1,
      y: 1,
      width: width - 2,
      height: height - 2,
      rx: 12,
      fill: 'var(--canvas)',
      stroke: 'var(--line)',
      class: 'chart-empty-bg'
    }),
    svgEl('text', {
      x: width / 2,
      y: height / 2 + 4,
      'text-anchor': 'middle',
      fill: 'var(--muted)',
      'font-size': 14,
      class: 'chart-empty-text'
    }, 'Grafik için veri yok')
  );
  return svg;
}

function resolveRegressionPoints(line, xRange) {
  if (!line) return null;
  if (Array.isArray(line)) {
    const pts = line.filter(p => p && isNum(p.x) && isNum(p.y));
    return pts.length >= 2 ? pts : null;
  }
  if (typeof line === 'object') {
    if (isNum(line.x1) && isNum(line.y1) && isNum(line.x2) && isNum(line.y2)) {
      return [{ x: line.x1, y: line.y1 }, { x: line.x2, y: line.y2 }];
    }
    if (isNum(line.intercept) && isNum(line.slope) && xRange) {
      const [x1, x2] = xRange;
      return [
        { x: x1, y: line.intercept + line.slope * x1 },
        { x: x2, y: line.intercept + line.slope * x2 }
      ];
    }
  }
  return null;
}

/**
 * Saçılım + regresyon doğrusu grafiği.
 * points: temel dönem [{x, y, label?}], line: {intercept, slope} veya [{x, y}, ...],
 * highlight: izleme dönemi [{x, y, label?}].
 */
export function scatterChart({
  points = [],
  line = null,
  highlight = [],
  xLabel = '',
  yLabel = '',
  title = 'Saçılım grafiği',
  desc = ''
} = {}) {
  const validPoints = (Array.isArray(points) ? points : []).filter(p => p && isNum(p.x) && isNum(p.y));
  const validHighlight = (Array.isArray(highlight) ? highlight : []).filter(p => p && isNum(p.x) && isNum(p.y));
  const explicitLine = resolveRegressionPoints(line, null);

  const combinedForX = [...validPoints, ...validHighlight, ...(explicitLine || [])];
  if (combinedForX.length === 0) {
    return emptyChartSvg({ className: 'chart-scatter', title, desc });
  }

  const rawXMin = Math.min(...combinedForX.map(p => p.x));
  const rawXMax = Math.max(...combinedForX.map(p => p.x));
  const xTicks = niceTicks(rawXMin, rawXMax, 5);
  const xDomain = [xTicks[0], xTicks[xTicks.length - 1]];

  const lineSpan = rawXMin === rawXMax ? xDomain : [rawXMin, rawXMax];
  const linePts = explicitLine || resolveRegressionPoints(line, lineSpan);

  const combinedForY = [...validPoints, ...validHighlight, ...(linePts || [])];
  const rawYMin = Math.min(...combinedForY.map(p => p.y));
  const rawYMax = Math.max(...combinedForY.map(p => p.y));
  const yTicks = niceTicks(rawYMin, rawYMax, 5);
  const yDomain = [yTicks[0], yTicks[yTicks.length - 1]];

  const width = 600;
  const height = 340;
  const margin = { top: 38, right: 24, bottom: 54, left: 78 };
  const plotLeft = margin.left;
  const plotRight = width - margin.right;
  const plotTop = margin.top;
  const plotBottom = height - margin.bottom;

  const sx = scaleLinear(xDomain, [plotLeft, plotRight]);
  const sy = scaleLinear(yDomain, [plotBottom, plotTop]);
  const xDigits = tickPrecision(xTicks);
  const yDigits = tickPrecision(yTicks);

  const svg = createBaseSvg({ width, height, className: 'chart-scatter', title, desc });

  const gridGroup = svgEl('g', { class: 'chart-grid-group' });
  for (const yVal of yTicks) {
    const py = sy(yVal);
    gridGroup.append(
      svgEl('line', {
        x1: plotLeft,
        y1: py,
        x2: plotRight,
        y2: py,
        stroke: 'var(--line)',
        'stroke-width': 1,
        class: 'chart-grid'
      }),
      svgEl('text', {
        x: plotLeft - 10,
        y: py + 4,
        'text-anchor': 'end',
        fill: 'var(--muted)',
        'font-size': 11.5,
        class: 'chart-tick-label'
      }, formatTr(yVal, yDigits))
    );
  }

  for (const xVal of xTicks) {
    const px = sx(xVal);
    gridGroup.append(
      svgEl('line', {
        x1: px,
        y1: plotBottom,
        x2: px,
        y2: plotBottom + 5,
        stroke: 'var(--muted)',
        'stroke-width': 1,
        class: 'chart-tick'
      }),
      svgEl('text', {
        x: px,
        y: plotBottom + 20,
        'text-anchor': 'middle',
        fill: 'var(--muted)',
        'font-size': 11.5,
        class: 'chart-tick-label'
      }, formatTr(xVal, xDigits))
    );
  }

  gridGroup.append(
    svgEl('line', {
      x1: plotLeft,
      y1: plotBottom,
      x2: plotRight,
      y2: plotBottom,
      stroke: 'var(--line)',
      'stroke-width': 1.2,
      class: 'chart-axis'
    })
  );
  svg.append(gridGroup);

  if (xLabel) {
    svg.append(svgEl('text', {
      x: (plotLeft + plotRight) / 2,
      y: height - 10,
      'text-anchor': 'middle',
      fill: 'var(--muted)',
      'font-size': 12,
      class: 'chart-axis-label'
    }, xLabel));
  }
  if (yLabel) {
    const cy = (plotTop + plotBottom) / 2;
    svg.append(svgEl('text', {
      x: 16,
      y: cy,
      transform: `rotate(-90 16 ${cy})`,
      'text-anchor': 'middle',
      fill: 'var(--muted)',
      'font-size': 12,
      class: 'chart-axis-label'
    }, yLabel));
  }

  if (linePts && linePts.length >= 2) {
    const pointsAttr = linePts.map(p => `${sx(p.x).toFixed(2)},${sy(p.y).toFixed(2)}`).join(' ');
    svg.append(svgEl('polyline', {
      points: pointsAttr,
      fill: 'none',
      stroke: 'var(--green)',
      'stroke-width': 2,
      'stroke-opacity': 0.8,
      class: 'chart-regression-line'
    }));
  }

  const baseGroup = svgEl('g', { class: 'chart-points-baseline' });
  for (const pt of validPoints) {
    const circle = svgEl('circle', {
      cx: sx(pt.x).toFixed(2),
      cy: sy(pt.y).toFixed(2),
      r: 4.5,
      fill: 'var(--green)',
      stroke: 'var(--white)',
      'stroke-width': 1.5,
      class: 'chart-point chart-point-baseline'
    });
    const tip = `${pt.label ? `${pt.label}: ` : ''}${formatTr(pt.x, 1)} · ${formatTr(pt.y, 0)}`;
    circle.append(svgEl('title', {}, tip));
    baseGroup.append(circle);
  }
  svg.append(baseGroup);

  const highlightGroup = svgEl('g', { class: 'chart-points-highlight' });
  for (const pt of validHighlight) {
    const circle = svgEl('circle', {
      cx: sx(pt.x).toFixed(2),
      cy: sy(pt.y).toFixed(2),
      r: 5.5,
      fill: 'var(--coral)',
      stroke: 'var(--white)',
      'stroke-width': 1.6,
      class: 'chart-point chart-point-highlight'
    });
    const tip = `${pt.label ? `${pt.label} (izleme): ` : ''}${formatTr(pt.x, 1)} · ${formatTr(pt.y, 0)}`;
    circle.append(svgEl('title', {}, tip));
    highlightGroup.append(circle);
  }
  svg.append(highlightGroup);

  const legend = svgEl('g', { class: 'chart-legend' });
  let lx = plotLeft;
  const ly = 16;
  if (validPoints.length > 0) {
    legend.append(
      svgEl('circle', { cx: lx + 5, cy: ly - 4, r: 4, fill: 'var(--green)' }),
      svgEl('text', { x: lx + 14, y: ly, fill: 'var(--ink)', 'font-size': 11.5, class: 'chart-legend-label' }, 'Temel dönem')
    );
    lx += 102;
  }
  if (linePts && linePts.length >= 2) {
    legend.append(
      svgEl('line', { x1: lx, y1: ly - 4, x2: lx + 16, y2: ly - 4, stroke: 'var(--green)', 'stroke-width': 2 }),
      svgEl('text', { x: lx + 21, y: ly, fill: 'var(--ink)', 'font-size': 11.5, class: 'chart-legend-label' }, 'Regresyon doğrusu')
    );
    lx += 135;
  }
  if (validHighlight.length > 0) {
    legend.append(
      svgEl('circle', { cx: lx + 5, cy: ly - 4, r: 4.5, fill: 'var(--coral)' }),
      svgEl('text', { x: lx + 14, y: ly, fill: 'var(--ink)', 'font-size': 11.5, class: 'chart-legend-label' }, 'İzleme dönemi')
    );
  }
  svg.append(legend);

  return svg;
}

/**
 * Çok serili çizgi grafiği (CUSUM ve kümülatif hedef gibi zaman serileri için).
 * series: [{ label, values: [{ x, y }], dashed }], xLabels: string[].
 */
export function lineChart({
  series = [],
  xLabels = [],
  yLabel = '',
  title = 'Çizgi grafiği',
  desc = ''
} = {}) {
  const labels = Array.isArray(xLabels) ? xLabels.map(l => String(l)) : [];
  const palette = ['var(--green)', 'var(--coral)', 'var(--ink)', 'var(--muted)'];

  const normalizedSeries = (Array.isArray(series) ? series : [])
    .filter(s => s && Array.isArray(s.values))
    .map((s, sIdx) => {
      const pts = [];
      s.values.forEach((pt, idx) => {
        if (!pt || !isNum(pt.y)) return;
        let numX;
        if (isNum(pt.x)) numX = pt.x;
        else if (typeof pt.x === 'string' && labels.includes(pt.x)) numX = labels.indexOf(pt.x);
        else numX = idx;
        pts.push({ x: numX, y: pt.y, rawX: pt.x });
      });
      return {
        label: String(s.label || `Seri ${sIdx + 1}`),
        dashed: Boolean(s.dashed),
        color: palette[sIdx % palette.length],
        values: pts
      };
    })
    .filter(s => s.values.length > 0);

  if (normalizedSeries.length === 0) {
    return emptyChartSvg({ className: 'chart-line', title, desc });
  }

  const allPts = normalizedSeries.flatMap(s => s.values);
  const minX = Math.min(...allPts.map(p => p.x));
  const maxX = Math.max(...allPts.map(p => p.x));
  const minY = Math.min(0, ...allPts.map(p => p.y));
  const maxY = Math.max(0, ...allPts.map(p => p.y));

  const yTicks = niceTicks(minY, maxY, 5);
  const yDomain = [yTicks[0], yTicks[yTicks.length - 1]];
  const yDigits = tickPrecision(yTicks);

  let xDomain;
  let xTickEntries = [];
  if (labels.length > 0) {
    const offset = minX === 1 && maxX === labels.length ? 1 : 0;
    const domMin = Math.min(offset, minX);
    const domMax = Math.max(offset + labels.length - 1, maxX);
    xDomain = [domMin, domMax];
    const stride = Math.max(1, Math.ceil(labels.length / 8));
    labels.forEach((lbl, idx) => {
      if (idx % stride === 0 || idx === labels.length - 1) {
        xTickEntries.push({ x: idx + offset, text: lbl });
      }
    });
  } else {
    const xTicks = niceTicks(minX, maxX, 5);
    xDomain = [xTicks[0], xTicks[xTicks.length - 1]];
    const xDigits = tickPrecision(xTicks);
    xTickEntries = xTicks.map(v => ({ x: v, text: formatTr(v, xDigits) }));
  }

  const width = 600;
  const height = 340;
  const margin = { top: 38, right: 26, bottom: 48, left: 78 };
  const plotLeft = margin.left;
  const plotRight = width - margin.right;
  const plotTop = margin.top;
  const plotBottom = height - margin.bottom;

  const sx = scaleLinear(xDomain, [plotLeft, plotRight]);
  const sy = scaleLinear(yDomain, [plotBottom, plotTop]);

  const svg = createBaseSvg({ width, height, className: 'chart-line', title, desc });

  const gridGroup = svgEl('g', { class: 'chart-grid-group' });
  for (const yVal of yTicks) {
    const py = sy(yVal);
    const isZero = yVal === 0;
    gridGroup.append(
      svgEl('line', {
        x1: plotLeft,
        y1: py,
        x2: plotRight,
        y2: py,
        stroke: isZero ? 'var(--muted)' : 'var(--line)',
        'stroke-width': isZero ? 1.3 : 1,
        'stroke-opacity': isZero ? 0.65 : 1,
        class: isZero ? 'chart-zero-line' : 'chart-grid'
      }),
      svgEl('text', {
        x: plotLeft - 10,
        y: py + 4,
        'text-anchor': 'end',
        fill: 'var(--muted)',
        'font-size': 11.5,
        class: 'chart-tick-label'
      }, formatTr(yVal, yDigits))
    );
  }

  for (const entry of xTickEntries) {
    const px = sx(entry.x);
    gridGroup.append(
      svgEl('line', {
        x1: px,
        y1: plotBottom,
        x2: px,
        y2: plotBottom + 5,
        stroke: 'var(--muted)',
        'stroke-width': 1,
        class: 'chart-tick'
      }),
      svgEl('text', {
        x: px,
        y: plotBottom + 20,
        'text-anchor': 'middle',
        fill: 'var(--muted)',
        'font-size': 11.5,
        class: 'chart-tick-label'
      }, entry.text)
    );
  }

  gridGroup.append(
    svgEl('line', {
      x1: plotLeft,
      y1: plotBottom,
      x2: plotRight,
      y2: plotBottom,
      stroke: 'var(--line)',
      'stroke-width': 1.2,
      class: 'chart-axis'
    })
  );
  svg.append(gridGroup);

  if (yLabel) {
    const cy = (plotTop + plotBottom) / 2;
    svg.append(svgEl('text', {
      x: 16,
      y: cy,
      transform: `rotate(-90 16 ${cy})`,
      'text-anchor': 'middle',
      fill: 'var(--muted)',
      'font-size': 12,
      class: 'chart-axis-label'
    }, yLabel));
  }

  normalizedSeries.forEach((s, idx) => {
    const seriesGroup = svgEl('g', { class: `chart-series chart-series-${idx}` });
    if (s.values.length >= 2) {
      const pointsAttr = s.values.map(p => `${sx(p.x).toFixed(2)},${sy(p.y).toFixed(2)}`).join(' ');
      seriesGroup.append(svgEl('polyline', {
        points: pointsAttr,
        fill: 'none',
        stroke: s.color,
        'stroke-width': s.dashed ? 2 : 2.5,
        'stroke-dasharray': s.dashed ? '6 4' : null,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        class: s.dashed ? 'chart-series-line chart-line-dashed' : 'chart-series-line'
      }));
    }
    s.values.forEach((pt, pIdx) => {
      const circle = svgEl('circle', {
        cx: sx(pt.x).toFixed(2),
        cy: sy(pt.y).toFixed(2),
        r: s.dashed ? 3.8 : 4.5,
        fill: s.color,
        stroke: 'var(--white)',
        'stroke-width': 1.4,
        class: 'chart-point'
      });
      const xText = labels[pt.x] ?? labels[pIdx] ?? formatTr(pt.x, 0);
      circle.append(svgEl('title', {}, `${xText} · ${s.label}: ${formatTr(pt.y, 0)}`));
      seriesGroup.append(circle);
    });
    svg.append(seriesGroup);
  });

  const legend = svgEl('g', { class: 'chart-legend' });
  let lx = plotLeft;
  const ly = 16;
  normalizedSeries.forEach(s => {
    legend.append(
      svgEl('line', {
        x1: lx,
        y1: ly - 4,
        x2: lx + 18,
        y2: ly - 4,
        stroke: s.color,
        'stroke-width': 2.2,
        'stroke-dasharray': s.dashed ? '5 3' : null
      }),
      svgEl('text', {
        x: lx + 23,
        y: ly,
        fill: 'var(--ink)',
        'font-size': 11.5,
        class: 'chart-legend-label'
      }, s.label)
    );
    lx += Math.min(250, 38 + s.label.length * 6.4);
  });
  svg.append(legend);

  return svg;
}

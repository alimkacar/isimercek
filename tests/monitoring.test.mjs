import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMonthlyTable, fitBaseline, trackSavings, targetFromResults, targetFromCondensate } from '../public/monitoring.mjs';

const near = (actual, expected, tol = 1e-6) => assert.ok(Math.abs(actual - expected) <= tol, `${actual} ≠ ${expected}`);
const mk = (months, tons, f) => months.map((month, i) => ({ month, productionTon: tons[i], energy: f(tons[i], i) }));
const M2023 = Array.from({ length: 12 }, (_, i) => `2023-${String(i + 1).padStart(2, '0')}`);
const TONS = [100, 120, 90, 150, 170, 200, 210, 190, 160, 140, 110, 130];
const perfect = () => mk(M2023, TONS, t => 20000 + 80 * t);
const deepFreeze = o => { Object.values(o).forEach(v => typeof v === 'object' && v && deepFreeze(v)); return Object.freeze(o); };

test('parse: all month formats and separators', () => {
  const text = ['Ay;Enerji;Ton', '2023-01;1.350.000;120,5', '02.2023\t900.000\t95', '03/2023 | 800000 | 90',
    'Nisan 2023  700.000  80', 'MAYIS 2023;650.000;70', '', 'haziran 2023 600000 65'].join('\n');
  const { rows, errors } = parseMonthlyTable(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map(r => r.month), ['2023-01', '2023-02', '2023-03', '2023-04', '2023-05', '2023-06']);
  assert.equal(rows[0].energy, 1350000);
  assert.equal(rows[0].productionTon, 120.5);
  assert.equal(rows[5].energy, 600000);
  assert.equal(rows[5].productionTon, 65);
});

test('parse: all 12 Turkish month names with and without Turkish characters', () => {
  const names = [['Ocak', 'OCAK'], ['Şubat', 'Subat'], ['Mart', 'mart'], ['Nisan', 'NİSAN'], ['Mayıs', 'mayis'], ['Haziran', 'HAZİRAN'],
    ['Temmuz', 'temmuz'], ['Ağustos', 'Agustos'], ['Eylül', 'eylul'], ['Ekim', 'EKİM'], ['Kasım', 'Kasim'], ['Aralık', 'Aralik']];
  names.forEach(([a, b], i) => {
    const mm = String(i + 1).padStart(2, '0');
    for (const n of [a, b, a.toLocaleUpperCase('tr-TR')]) {
      const { rows, errors } = parseMonthlyTable(`${n} 2022;100;10`);
      assert.deepEqual(errors, [], n);
      assert.equal(rows[0].month, `2022-${mm}`, n);
    }
  });
});

test('parse: blank production stays null, blank energy stays null, header skipped', () => {
  const { rows, errors } = parseMonthlyTable('Ay;Enerji;Üretim\n2023-01;1.000;\n2023-02;;50\n2023-03;500');
  assert.deepEqual(errors, []);
  assert.deepEqual(rows, [{ month: '2023-01', energy: 1000, productionTon: null }, { month: '2023-02', energy: null, productionTon: 50 },
    { month: '2023-03', energy: 500, productionTon: null }]);
});

test('parse: errors carry line numbers; duplicates, bad months and bad numbers are rejected', () => {
  const text = '2023-01;100;10\n2023-13;100;10\n2023-01;200;20\nOcak 2023;100;10\n2023-02;abc;10\n2023-03;-5;10\n2023-04;1;2;3\n2023-05';
  const { rows, errors } = parseMonthlyTable(text);
  assert.deepEqual(rows.map(r => r.month), ['2023-01']);
  assert.deepEqual(errors.map(e => e.line), [2, 3, 4, 5, 6, 7, 8]);
  assert.match(errors[1].message, /birden fazla/);
  assert.ok(errors.every(e => typeof e.message === 'string' && e.message.length > 5));
});

test('parse: empty or non-string input gives no rows and no errors', () => {
  assert.deepEqual(parseMonthlyTable(''), { rows: [], errors: [] });
  assert.deepEqual(parseMonthlyTable(null), { rows: [], errors: [] });
});

test('fit: perfect line recovers intercept 20000, slope 80, r2 1, cvRmse 0', () => {
  const m = fitBaseline(perfect());
  assert.equal(m.status, 'fitted');
  assert.equal(m.n, 12);
  near(m.intercept, 20000, 1e-6);
  near(m.slope, 80, 1e-8);
  near(m.r2, 1, 1e-12);
  near(m.cvRmsePct, 0, 1e-6);
  assert.deepEqual(m.warnings, []);
  const sumE = perfect().reduce((s, r) => s + r.energy, 0);
  near(m.baseLoadSharePct, 100 * 20000 * 12 / sumE, 1e-9);
  assert.equal(m.residuals.length, 12);
  near(m.residuals[0].predicted, 28000, 1e-6);
  near(m.residuals[0].residual, 0, 1e-6);
  assert.deepEqual(m.productionRange, { min: 90, max: 210 });
});

test('fit: noisy data matches hand-computed OLS', () => {
  // x=10..60, y=[210,290,390,510,590,710]: sxx=1750, sxy=17600 -> b=10.0571428..., a=450-35b=98
  // ssTot=177600, ssRes=177600-17600^2/1750=594.2857 -> r2=0.996654, RMSE=sqrt(594.2857/4)=12.1888, CV=2.7087%
  const rows = [210, 290, 390, 510, 590, 710].map((energy, i) => ({ month: `2023-0${i + 1}`, productionTon: 10 * (i + 1), energy }));
  const m = fitBaseline(rows);
  assert.equal(m.status, 'fitted');
  near(m.slope, 17600 / 1750, 1e-9);
  near(m.intercept, 98, 1e-9);
  near(m.r2, 1 - (177600 - 17600 ** 2 / 1750) / 177600, 1e-9);
  near(m.r2, 0.996654, 1e-6);
  near(m.cvRmsePct, 2.7087, 1e-3);
  near(m.baseLoadSharePct, 100 * 98 * 6 / 2700, 1e-9);
  near(m.residuals[0].predicted, 98 + 100.571428571, 1e-6);
  assert.deepEqual(m.warnings.map(w => w.code), ['short_baseline']);
});

test('fit: blocked with fewer than 6 complete rows (incomplete rows do not count)', () => {
  const rows = mk(M2023.slice(0, 8), TONS.slice(0, 8), t => 20000 + 80 * t);
  rows[0].energy = null; rows[1].productionTon = null; rows[2].energy = NaN;
  const m = fitBaseline(rows);
  assert.equal(m.status, 'blocked');
  assert.equal(m.reasons[0].code, 'insufficient_data');
  assert.equal(fitBaseline([]).status, 'blocked');
  assert.equal(fitBaseline(undefined).status, 'blocked');
});

test('fit: blocked when production never varies', () => {
  const m = fitBaseline(mk(M2023, TONS.map(() => 100), (t, i) => 20000 + i * 10));
  assert.equal(m.status, 'blocked');
  assert.equal(m.reasons[0].code, 'no_production_variance');
});

test('fit: weak_fit and cvrmse_high on scattered data', () => {
  const m = fitBaseline(mk(M2023.slice(0, 6), [10, 20, 30, 40, 50, 60], (t, i) => [300, 100, 500, 150, 450, 200][i]));
  const codes = m.warnings.map(w => w.code);
  assert.ok(codes.includes('weak_fit'));
  assert.ok(codes.includes('cvrmse_high'));
  assert.ok(m.r2 < 0.75 && m.cvRmsePct > 15);
});

test('fit: nonpositive_slope and negative_base_load warnings', () => {
  const falling = fitBaseline(mk(M2023, TONS, t => 50000 - 20 * t));
  assert.ok(falling.warnings.some(w => w.code === 'nonpositive_slope'));
  const neg = fitBaseline(mk(M2023, TONS, t => -5000 + 100 * t));
  assert.ok(neg.intercept < 0);
  assert.ok(neg.warnings.some(w => w.code === 'negative_base_load'));
});

test('fit: short_baseline under 12 months and gaps for non-consecutive months', () => {
  const short = fitBaseline(mk(M2023.slice(0, 9), TONS.slice(0, 9), t => 20000 + 80 * t));
  assert.deepEqual(short.warnings.map(w => w.code), ['short_baseline']);
  const idx = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11];
  const gapped = fitBaseline(mk(idx.map(i => M2023[i]), idx.map(i => TONS[i]), t => 20000 + 80 * t));
  assert.deepEqual(gapped.warnings.map(w => w.code), ['short_baseline', 'gaps']);
});

test('fit: unsorted input is handled without mutation', () => {
  const rows = deepFreeze(perfect().reverse());
  const m = fitBaseline(rows);
  assert.equal(m.status, 'fitted');
  assert.equal(m.residuals[0].month, '2023-01');
  near(m.slope, 80, 1e-8);
});

test('track: expected, savings, CUSUM and target arithmetic', () => {
  const model = fitBaseline(perfect());
  const rep = [{ month: '2024-01', productionTon: 100, energy: 27000 }, // expected 28000 -> 1000
    { month: '2024-02', productionTon: 150, energy: 31000 },            // expected 32000 -> 1000
    { month: '2024-03', productionTon: 200, energy: 35000 }];            // expected 36000 -> 1000
  const t = trackSavings(model, rep, { monthlyTarget: 800 });
  assert.equal(t.status, 'tracked');
  near(t.rows[0].expected, 28000, 1e-6);
  near(t.rows[0].savings, 1000, 1e-6);
  near(t.rows[0].savingsPct, 100 * 1000 / 28000, 1e-6);
  near(t.rows[2].cusum, 3000, 1e-6);
  assert.equal(t.rows[1].target, 800);
  assert.equal(t.rows[2].cumulativeTarget, 2400);
  near(t.summary.totalSavings, 3000, 1e-6);
  assert.equal(t.summary.totalTarget, 2400);
  near(t.summary.achievedPct, 125, 1e-6);
  assert.equal(t.summary.alert, null);
});

test('track: no target gives null target fields and no alert', () => {
  const model = fitBaseline(perfect());
  const t = trackSavings(model, [{ month: '2024-01', productionTon: 100, energy: 28000 }]);
  assert.equal(t.rows[0].target, null);
  assert.equal(t.rows[0].cumulativeTarget, null);
  assert.equal(t.summary.totalTarget, null);
  assert.equal(t.summary.achievedPct, null);
  assert.equal(t.summary.alert, null);
  assert.equal(t.summary.totalSavings, 0 + t.summary.totalSavings); // evaluated -> real number
  near(t.summary.totalSavings, 0, 1e-6);
});

test('track: rows with missing values are skipped with a reason and not counted', () => {
  const model = fitBaseline(perfect());
  const t = trackSavings(model, [{ month: '2024-01', productionTon: 100, energy: 27000 }, { month: '2024-02', productionTon: 150, energy: null },
    { month: '2024-03', productionTon: null, energy: 30000 }], { monthlyTarget: 500 });
  assert.equal(t.summary.evaluatedMonths, 1);
  assert.equal(t.summary.skippedMonths, 2);
  assert.equal(t.rows[1].savings, null);
  assert.equal(t.rows[1].expected, null);
  assert.match(t.rows[1].skipped, /eksik/);
  assert.equal(t.summary.totalTarget, 500);
  near(t.summary.totalSavings, 1000, 1e-6);
  const none = trackSavings(model, [{ month: '2024-01', productionTon: null, energy: null }]);
  assert.equal(none.summary.totalSavings, null);
});

test('track: alert fires when last three consecutive months are below half the target', () => {
  const model = fitBaseline(perfect());
  const rep = [{ month: '2024-01', productionTon: 100, energy: 20000 }, // savings 8000 (fine)
    { month: '2024-02', productionTon: 100, energy: 27800 },           // 200
    { month: '2024-03', productionTon: 100, energy: 27700 },           // 300
    { month: '2024-04', productionTon: 100, energy: 27600 }];          // 400  (< 500 = 0.5*1000)
  const t = trackSavings(model, rep, { monthlyTarget: 1000 });
  assert.equal(t.summary.alert.code, 'below_half_target');
  assert.deepEqual(t.summary.alert.months, ['2024-02', '2024-03', '2024-04']);
  assert.match(t.summary.alert.message, /debi/);
  assert.match(t.summary.alert.message, /flash/);
});

test('track: no alert when one of the last three is at/above half, only two months, or months not consecutive', () => {
  const model = fitBaseline(perfect());
  const row = (month, savings) => ({ month, productionTon: 100, energy: 28000 - savings });
  const opts = { monthlyTarget: 1000 };
  assert.equal(trackSavings(model, [row('2024-01', 100), row('2024-02', 200), row('2024-03', 500)], opts).summary.alert, null); // 500 not < 500
  assert.equal(trackSavings(model, [row('2024-01', 100), row('2024-02', 200)], opts).summary.alert, null);
  assert.equal(trackSavings(model, [row('2024-01', 100), row('2024-02', 100), row('2024-04', 100)], opts).summary.alert, null);
  assert.equal(trackSavings(model, [row('2024-01', 100), row('2024-02', 100), row('2024-03', 100)], { monthlyTarget: null }).summary.alert, null);
});

test('track: reporting months overlapping the baseline are rejected', () => {
  const model = fitBaseline(perfect());
  const t = trackSavings(model, [{ month: '2023-12', productionTon: 100, energy: 20000 }, { month: '2024-01', productionTon: 100, energy: 20000 }]);
  assert.equal(t.status, 'blocked');
  assert.equal(t.reasons[0].code, 'baseline_overlap');
  assert.deepEqual(t.reasons[0].months, ['2023-12']);
});

test('track: blocked for unfitted model, invalid target and duplicate months', () => {
  assert.equal(trackSavings({ status: 'blocked' }, []).status, 'blocked');
  assert.equal(trackSavings(null, []).reasons[0].code, 'invalid_model');
  const model = fitBaseline(perfect());
  assert.equal(trackSavings(model, [], { monthlyTarget: -1 }).reasons[0].code, 'invalid_target');
  const d = trackSavings(model, [{ month: '2024-01', productionTon: 1, energy: 1 }, { month: '2024-01', productionTon: 1, energy: 1 }]);
  assert.equal(d.reasons[0].code, 'duplicate_month');
});

test('track: production outside baseline range ±10% gets an extrapolation warning', () => {
  const model = fitBaseline(perfect()); // range 90..210 -> allowed 81..231
  const t = trackSavings(model, [{ month: '2024-01', productionTon: 232, energy: 40000 }, { month: '2024-02', productionTon: 80, energy: 26000 },
    { month: '2024-03', productionTon: 81, energy: 26000 }, { month: '2024-04', productionTon: 231, energy: 40000 }]);
  assert.equal(t.rows[0].warnings[0].code, 'extrapolation');
  assert.equal(t.rows[1].warnings[0].code, 'extrapolation');
  assert.deepEqual(t.rows[2].warnings, []);
  assert.deepEqual(t.rows[3].warnings, []);
});

test('track and fit do not mutate their inputs', () => {
  const rows = deepFreeze(perfect());
  const model = deepFreeze(fitBaseline(rows));
  const rep = deepFreeze([{ month: '2024-02', productionTon: 100, energy: 27000 }, { month: '2024-01', productionTon: 100, energy: 27000 }]);
  const t = trackSavings(model, rep, { monthlyTarget: 100 });
  assert.equal(t.status, 'tracked');
  assert.deepEqual(t.rows.map(r => r.month), ['2024-01', '2024-02']);
});

test('targets: sums calculated annual gasSavingsSm3, ignores others', () => {
  const a = { status: 'calculated', period: { kind: 'year' }, gasSavingsSm3: 120000 };
  const b = { status: 'calculated', period: { kind: 'year' }, gasSavingsSm3: 24000 };
  const monthly = { status: 'calculated', period: { kind: 'month' }, gasSavingsSm3: 9999 };
  const blockedR = { status: 'blocked', reasons: [] };
  const t = targetFromResults([a, b, monthly, blockedR, null]);
  assert.equal(t.monthlyGasSm3, 12000);
  assert.equal(t.annualGasSm3, 144000);
  assert.equal(t.count, 2);
  assert.equal(typeof t.label, 'string');
  assert.equal(targetFromResults([monthly, blockedR]), null);
  assert.equal(targetFromResults([]), null);
  assert.equal(targetFromResults(undefined), null);
});

test('targetFromCondensate wraps a scenario result and returns null otherwise', () => {
  const t = targetFromCondensate({ status: 'calculated', period: { kind: 'year' }, gasSavingsSm3: 60000 });
  assert.equal(t.monthlyGasSm3, 5000);
  assert.match(t.label, /Kondens/);
  assert.equal(targetFromCondensate({ status: 'blocked' }), null);
  assert.equal(targetFromCondensate(null), null);
});

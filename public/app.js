import { calculateBaseline, calculateCondensate } from './core.mjs';
import { turgutlu, menemen, demoEmissionFactors, turgutluMeasures } from './fixtures.mjs';
import { rankOpportunities } from './ranker.mjs';
import { parseNumber, buildReportText } from './helpers.mjs';
import { preparationSteps, scenarioRoute } from './guidance.mjs';
import { SAMPLE_DOCUMENT, planActions, provenanceRecord } from './extraction.mjs';
import { energyStatus, condensatePlan, familyGuidance } from './plan.mjs';
import { MEASURES, calculateCompressedAirLeak, calculateSteamTrapLoss, calculatePipeInsulation } from './measures.mjs';
import { runSensitivity, breakEvenPct, CONDENSATE_PARAMS } from './sensitivity.mjs';
import { buildPortfolio, toCsv } from './portfolio.mjs';
import { targetFromResults } from './monitoring.mjs';
import { mountMonitoring, refreshMonitoring, getMonitoringState, setMonitoringState, monitoringReport, monitoringReportLines } from './monitoring-ui.mjs';
import { saveWorkspace, loadWorkspace, clearWorkspace, parseWorkspace, serializeWorkspace, MAX_WORKSPACE_BYTES } from './storage.mjs';

const $ = id => document.getElementById(id);
const state = { model: null, report: null, dirty: true, demo: true, view: 'analiz', guided: false, provenance: null, measureTab: 'condensate', ready: false, restorePending: false };
const extraction = { result: null, file: null, busy: false, sample: false };
const numericFields = {
  electricity: 'Elektrik tüketimi', gas: 'Doğal gaz tüketimi', lhv: 'Gaz alt ısıl değeri', production: 'Üretim miktarı', hours: 'Çalışma süresi', employees: 'Çalışan sayısı',
  flow: 'Ek sıvı kondens debisi', 'scenario-hours': 'Senaryo çalışma süresi', 'return-temp': 'Kondens dönüş sıcaklığı', 'makeup-temp': 'Taze su sıcaklığı', efficiency: 'Kazan verimi', 'aux-electricity': 'Ek elektrik tüketimi', 'gas-price': 'Gaz fiyatı', 'electricity-price': 'Elektrik fiyatı', 'operating-cost': 'İşletme maliyeti', investment: 'Yatırım tutarı', 'max-payback': 'Kabul edilen geri ödeme'
};
const fieldTranslations = { electricityKWh: 'Elektrik tüketimi', gasSm3: 'Doğal gaz tüketimi', productionTon: 'Üretim miktarı', gasLhvKWhPerSm3: 'Gaz alt ısıl değeri', annualHours: 'Çalışma süresi', employees: 'Çalışan sayısı', period: 'Tesis dönemi', 'scenario.period': 'Senaryo dönemi', operatingHours: 'Senaryo çalışma süresi', additionalLiquidFlowKgPerHour: 'Ek sıvı kondens debisi', returnTemperatureC: 'Kondens dönüş sıcaklığı', makeupTemperatureC: 'Taze su sıcaklığı', boilerEfficiencyLhv: 'Kazan verimi', additionalElectricityKWh: 'Ek elektrik', additionalOperatingCostTl: 'İşletme maliyeti', gasPriceTlPerSm3: 'Gaz fiyatı', electricityPriceTlPerKWh: 'Elektrik fiyatı', investmentTl: 'Yatırım tutarı', 'baseline.gasSm3': 'Tesis doğal gaz tüketimi', 'baseline.gasLhvKWhPerSm3': 'Gaz alt ısıl değeri' };
const families = [
  {family:'compressed_air', name:'Basınçlı hava ve inert gaz kaçakları', equipment:'compressedAir', next:'Kaçak kontrolü için sistem varlığını ve üretim dışı tüketimi inceleyin.'},
  {family:'steam_traps', name:'Buhar kapanı ve kaçak kontrolü', equipment:'steam', next:'Kapanların çalışmasını ve buhar kaçaklarını sahada inceleyin.'},
  {family:'steam_insulation', name:'Buhar ve kondens hattı yalıtımı', equipment:'steam', next:'Yalıtım durumunu, hat uzunluğunu ve yüzey sıcaklıklarını ölçün.'},
  {family:'condensate', name:'Kondens geri kazanımı', equipment:'steam', next:'Ek geri döndürülebilir sıvı debisini ve sıcaklık farkını ölçün.'},
  {family:'cooling', name:'Soğutma sistemleri', equipment:'cooling', next:'Soğutma sıcaklığını, kapı açılma süresini ve cihaz yükünü inceleyin.'}
];
const number = (value, digits = 0) => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('tr-TR', {maximumFractionDigits: digits}) : '—';
const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const setValue = (id, value) => { $(id).value = typeof value === 'number' ? value.toLocaleString('tr-TR', {maximumFractionDigits: 10, useGrouping: true}) : value ?? ''; };
const numeric = id => parseNumber($(id).value, numericFields[id]);
const bool = value => value === 'present' ? true : value === 'absent' ? false : null;
const equipmentValue = value => value === true ? 'present' : value === false ? 'absent' : 'unknown';

function navigate(view) {
  state.view = view;
  const copy = {analiz:['Tesis analizi', 'Enerji fırsatlarını görün.', 'Tesisinizin enerjisini anlayın. İyileştirmeye nereden başlayacağınızı keşfedin.'], senaryo:['Önlem senaryoları', 'Hangi önlem ne kazandırır?', 'Kondens, basınçlı hava, buhar kapanı ve yalıtım senaryolarını aynı dönem için yan yana inceleyin. Hepsi senaryodur, ölçülmüş değildir.'], rapor:['Analiz raporu', 'Kararınızın dayanağı burada.', 'Sonucu, kullandığınız veriler ve varsayımlarla birlikte paylaşın.'], izleme:['Uygulama sonrası izleme', 'Tasarrufu ölçerek doğrulayın.', 'Aylık tüketimi ve üretimi girin; taban çizgisine göre gerçekleşen tasarrufu ve sapmayı görün.']};
  document.querySelectorAll('.view').forEach(section => section.hidden = section.id !== `view-${view}`);
  document.querySelectorAll('.nav-item').forEach(button => { const active = button.dataset.view === view; button.classList.toggle('active', active); if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
  $('current-view-label').textContent = copy[view][0]; $('page-title').textContent = copy[view][1]; $('page-description').textContent = copy[view][2];
  renderTour();
  if (view === 'izleme') refreshMon();
}

function markDirty() {
  const wasDirty = state.dirty;
  state.dirty = true;
  state.guided = false; renderTour();
  document.body.classList.add('report-dirty');
  if (!$('stale-report-warning')) {
    const warning = element('p','stale-report-warning notice error','GÜNCEL DEĞİL — Girdiler değişti. Bu rapor önceki hesaba aittir. Analizi güncellemeden çıktı kullanmayın.');
    warning.id = 'stale-report-warning';
    $('report-content').prepend(warning);
  }
  $('status').classList.add('dirty');
  $('status').textContent = 'Girdiler değişti. Görünen sonuçlar önceki hesaba aittir; rapor için analizi güncelleyin.';
  for (const id of staleIds()) $(id).classList.add('stale-output');
  setExportsLocked(true);
  $('error-box').hidden = true;
  if (!wasDirty) refreshMon();
}

const staleIds = () => ['analysis-results', 'scenario-results', 'report-content', 'preparation-plan', 'scenario-guidance', 'portfolio-panel', ...MEASURES.map(measure => `measure-results-${measure.id}`)];
function setExportsLocked(locked) {
  for (const id of ['download-json', 'download-text', 'print-report']) $(id).disabled = locked;
  const hasRows = !locked && (state.report?.portfolio?.count ?? 0) > 0;
  for (const id of ['download-csv', 'portfolio-csv']) $(id).disabled = !hasRows;
}

function buildPeriod() {
  const kind = $('period-kind').value, start = $('period-start').value, end = $('period-end').value;
  return {kind,start,end,label:kind === 'year' ? `${start.slice(0,4)} yılı` : kind === 'month' ? `${start.slice(0,7)} ayı` : `${start} – ${end}`};
}

function getProfile() {
  const period = buildPeriod();
  const profile = {name: $('facility-name').value.trim() || 'İsimsiz tesis',period,electricityKWh:numeric('electricity'),gasSm3:numeric('gas'),gasLhvKWhPerSm3:numeric('lhv'),productionTon:numeric('production'),annualHours:numeric('hours'),employees:numeric('employees'),naics:$('naics').value.trim(),equipment:{steam:$('steam').value,cooling:$('cooling').value,compressedAir:$('compressed-air').value},annualPeriodConfirmed:$('annual-confirmation').checked};
  for (const [key,label] of [['annualHours','Çalışma süresi'],['employees','Çalışan sayısı']]) if (profile[key] !== null && profile[key] < 0) throw new Error(`${label}: negatif olamaz.`);
  if (profile.employees !== null && !Number.isInteger(profile.employees)) throw new Error('Çalışan sayısı: tam sayı girin.');
  return profile;
}

function getScenario(profile) {
  const efficiency = numeric('efficiency');
  return {period:{...profile.period},steamPresent:bool(profile.equipment.steam),reuseSuitable:bool($('reuse-suitable').value),flowBasis:$('flow-confirmation').checked ? 'additional-liquid-at-receiver' : null,additionalLiquidFlowKgPerHour:numeric('flow'),operatingHours:numeric('scenario-hours'),returnTemperatureC:numeric('return-temp'),makeupTemperatureC:numeric('makeup-temp'),boilerEfficiencyLhv:efficiency === null ? null : efficiency/100,additionalElectricityKWh:numeric('aux-electricity'),additionalOperatingCostTl:numeric('operating-cost'),gasPriceTlPerSm3:numeric('gas-price'),electricityPriceTlPerKWh:numeric('electricity-price'),investmentTl:numeric('investment')};
}

function explainIssue(issue) {
  if (issue.code === 'missing_input') return `${fieldTranslations[issue.field] || issue.field} gerekli.`;
  if (issue.field === 'boilerEfficiencyLhv') return 'Kazan verimi: %0’dan büyük ve en fazla %100 olan bir değer girin.';
  const label = fieldTranslations[issue.field];
  const message = String(issue.message).replace(', en fazla Infinity', '');
  return label ? `${label}: ${message}` : message;
}

function calculate() {
  try {
    const profile = getProfile(), factors = $('demo-factors').checked ? structuredClone(demoEmissionFactors) : null;
    const baseline = calculateBaseline(profile, factors);
    let ranking = {status:'abstained',recommendations:[],needsConfirmation:[],excluded:[],warnings:[],reasons:[{code:'model_unavailable',message:'Model dosyası yüklenemedi; sıralama üretilmedi. Fizik hesapları bağımsız çalışır.'}]};
    if (state.model) {
      try { ranking = rankOpportunities(state.model, {...profile,gasPresent:profile.gasSm3 === null ? null : profile.gasSm3 > 0}, profile.equipment); }
      catch(error) { ranking.reasons = [{code:'model_invalid',message:`Model çalıştırılamadı: ${error.message} Fizik hesabı bağımsız olarak devam etti.`}]; }
    }
    let scenarioInput = null, scenario;
    try { scenarioInput = getScenario(profile); scenario = calculateCondensate(profile, scenarioInput, factors); }
    catch(error) { scenario = {status:'blocked',reasons:(error.errors || [{message:error.message}]).map(issue=>({code:'invalid_scenario_input',message:explainIssue(issue)}))}; }
    const maxPaybackMonths = numeric('max-payback');
    if (maxPaybackMonths !== null && (maxPaybackMonths <= 0 || maxPaybackMonths > 120)) throw new Error('Kabul edilen geri ödeme: 0’dan büyük ve en fazla 120 ay olmalı.');
    state.report = {generatedAt:new Date().toISOString(),profile,baseline,ranking,scenario,scenarioInput,maxPaybackMonths,demo:state.demo,modelVersion:state.model?.metadata?.version || null,provenance:state.sample === 'extracted' ? state.provenance : null};
    state.report.energyStatus = energyStatus(state.report);
    state.report.plan = condensatePlan(state.report, { maxPaybackMonths });
    state.report.measures = calculateMeasures(profile, factors);
    if (scenario.status === 'calculated') {
      state.report.condensateSensitivity = runSensitivity(calculateCondensate, profile, scenarioInput, factors, CONDENSATE_PARAMS, { deltaPct: 20 });
      state.report.condensateBreakEven = condensateBreakEven(profile, scenarioInput, factors, scenario, state.report.plan);
    }
    state.report.portfolio = buildPortfolio([{ id: 'condensate', title: 'Kondens geri kazanımı', result: scenario.status === 'calculated' ? scenario : { ...scenario, reasons: (scenario.reasons || []).map(issue => ({ ...issue, message: explainIssue(issue) })) } }, ...MEASURES.map(measure => ({ id: measure.id, title: measure.title, result: state.report.measures[measure.id].result }))], { baseline });
    syncMonitoring(state.report);
    state.dirty = false;
    document.body.classList.remove('report-dirty');
    renderProfileSummary(profile); renderBaseline(baseline); renderEnergyStatus(state.report); renderRanking(ranking, profile); renderScenario(scenario); renderPlan(state.report); renderCondensateSensitivity(state.report); renderMeasures(state.report); renderPortfolio(state.report.portfolio); renderPreparation(state.report); renderReport(state.report); renderTour();
    $('status').classList.remove('dirty');
    $('status').textContent = `Son güncelleme ${new Date().toLocaleTimeString('tr-TR', {hour:'2-digit',minute:'2-digit'})}${ranking.status === 'abstained' ? ' · Model sıralaması üretilmedi' : ''}${scenario.status === 'calculated' ? '' : ' · Kondens hesabı hazır değil'}${Object.values(state.report.measures).some(entry => entry.result.status === 'calculated') ? ' · Önlem hesapları güncellendi' : ''}`;
    $('error-box').hidden = true;
    for (const id of staleIds()) $(id).classList.remove('stale-output');
    setExportsLocked(false);
    refreshMon();
  } catch (error) {
    markDirty();
    const box = $('error-box'); box.replaceChildren(element('strong', '', 'Hesabı güncellemek için girdileri kontrol edin.'));
    const list = element('ul');
    const messages = error.errors ? error.errors.map(explainIssue) : [error.message];
    messages.forEach(message => list.append(element('li','',message))); box.append(list); box.hidden = false;
    $('status').textContent = 'Hesap güncellenemedi. Önceki sonuçlar geçerli girdi olarak kullanılamaz.';
  }
}

function goTo(view) {
  navigate(view);
  $('page-title').setAttribute('tabindex', '-1');
  $('page-title').focus({preventScroll:true});
  $('main').scrollIntoView({block:'start'});
}

function revealField(id, view) {
  navigate(view);
  const input = $(id);
  for (let node = input.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
  input.focus({preventScroll:true}); input.scrollIntoView({block:'center'});
}

function stepList(steps, interactive = true) {
  const list = element('ol', 'preparation-list');
  for (const step of steps) {
    const item = element('li'), copy = element('div');
    copy.append(element('h3','',step.title), element('p','',step.body)); item.append(copy);
    if (interactive) { const button = element('button','text-button','İlgili alana git →'); button.type='button'; button.setAttribute('aria-label',`${step.title} — ilgili alana git`); button.addEventListener('click',()=>revealField(step.target,step.view)); item.append(button); }
    list.append(item);
  }
  return list;
}

function renderPreparation(report) {
  const steps = preparationSteps(report), route = scenarioRoute(report);
  const root = $('preparation-plan'); root.replaceChildren(); root.hidden = steps.length === 0;
  if (steps.length) {
    root.append(element('p','eyebrow','SIRADAKİ ADIM'),element('h2','','Şimdi ne yapmalıyım?'),element('p','guide-copy','Son güncellenen girdilere göre aşağıdan başlayın. Bilmediğiniz değeri tahmin etmek yerine boş bırakın; bilgi geldikçe analizi güncelleyin.'), stepList(steps.slice(0,3)));
    if (steps.length > 3) { const rest=element('details','input-help'); rest.append(element('summary','',`Sonraki ${steps.length-3} hazırlık adımını göster`),stepList(steps.slice(3))); root.append(rest); }
  }
  const scenarioGuide = $('scenario-guidance'); scenarioGuide.replaceChildren(element('p','eyebrow','BU ADIMIN AMACI'),element('h2','',route.title),element('p','guide-copy',route.body));
  if (steps.length) { const details=element('details','input-help'); details.open=report.scenario.status !== 'calculated'; details.append(element('summary','',`Bilgi ve ölçüm rehberi · ${steps.length} adım`),stepList(steps)); scenarioGuide.append(details); }
  const copy=element('div'); copy.append(element('h3','',route.title),element('p','',route.body));
  const button=element('button','button primary',route.action+' →');button.type='button';button.addEventListener('click',()=>goTo(route.view));
  $('scenario-route').replaceChildren(copy,button);
}

function renderTour() {
  const root=$('tour'); root.hidden=!state.guided; $('start-card').hidden=state.guided || state.sample !== 'turgutlu';
  if(!state.guided)return;
  const index=['analiz','senaryo','rapor'].indexOf(state.view);
  if(index<0){root.hidden=true;return;}
  const titles=['Önce tesisin hikâyesi.','Aynı sıcak su, daha az yakıt.','Bir sonuç ve doğrulanacaklar listesi.'];
  const descriptions=[
    'Turgutlu’daki temsili konserve tesisi buhar kullanıyor. Önce bir yılın tüketim ve üretimini bir araya getiriyoruz. Aşağıdaki not hazırlanmış bir örnektir; uygulama bir belgeyi okuyup çıkarmadı.',
    'Kondens, buharın yeniden suya dönüşmüş hâli. Bu örnekte tank girişine saatte 1.000 kg ek suyun 80 °C’de geri dönebildiğini, taze suyun 20 °C olduğunu ve sistemin yılda 4.000 saat çalıştığını varsayıyoruz.',
    'Rapordaki %3,3, örnek girdilerle hesaplanan toplam enerji azaltım potansiyelidir. Gerçek tasarruf iddiası değildir. Sahada uygunluk ve ölçümler doğrulanmadan yatırım kararı verilmez.'
  ];
  const top=element('div','tour-top'), exit=element('button','text-button','Rehberi kapat');exit.type='button';exit.addEventListener('click',()=>{state.guided=false;renderTour();});
  top.append(element('p','eyebrow',`AÇIKLAMALI ÖRNEK · ${index+1} / 3`),exit);
  root.replaceChildren(top,element('h2','',titles[index]),element('p','guide-copy',descriptions[index]));
  if(index===0){
    const source=element('details','input-help example-note');source.open=true;source.append(element('summary','','Örnek kaynak notu · temsili veri'));
    source.append(makeTable([['2023 elektrik toplamı','1.350.000 kWh · fatura toplamı yerine kullanılan örnek'],['2023 doğal gaz toplamı','815.000 Sm³ · fatura toplamı yerine kullanılan örnek'],['2023 üretim toplamı','9.200 ton · üretim kaydı yerine kullanılan örnek'],['Buhar sistemi','Var · örnek tesis kabulü']]));
    source.append(element('p','guide-copy','Bu girdilerle yıllık enerji 9.165,9 MWh, ton başına enerji 996,3 kWh bulunur. Gaz için 9,59 kWh/Sm³ alt ısıl değer varsayılmıştır.'));
    root.append(source);
  } else if(index===1){
    root.append(element('p','tour-takeaway','Okuyacağınız sonuç: yaklaşık 302,1 MWh/yıl net enerji azalması. Ek pompa elektriği hesaptan düşülür. Örnek fiyatlarla net tasarruf yaklaşık 554.562 TL/yıldır.'));
    const help=element('details','input-help');help.append(element('summary','','Debi veya uygunluğu bilmiyorsam?'),element('p','','“Bir örnekle dene → Ölçümler eksikse?” seçeneğini açın. Uygulama sayı uydurmak yerine hangi bilginin kimden veya nereden alınacağını gösterir.'));root.append(help);
  } else {
    root.append(element('p','tour-takeaway','Paylaşılacak üç şey: kullanılan girdiler, bunlara bağlı hesaplanan potansiyel ve saha doğrulaması için sonraki adımlar. PDF / Yazdır ile raporu alabilirsiniz.'));
  }
  const actions=element('div','tour-actions');
  if(index===0){const inspect=element('button','button secondary','Formdaki karşılığını gör');inspect.type='button';inspect.addEventListener('click',()=>revealField('electricity','analiz'));actions.append(inspect);}
  if(index>0){const back=element('button','button secondary','← Önceki adım');back.type='button';back.addEventListener('click',()=>goTo(['analiz','senaryo','rapor'][index-1]));actions.append(back);}
  const next=element('button','button primary',index===0?'2. Kondens örneğine geç →':index===1?'3. Raporu yorumla →':'Ölçümler eksikse ne olur? →');next.type='button';next.addEventListener('click',()=>{if(index<2)goTo(['senaryo','rapor'][index]);else{loadSample('eksik');goTo('analiz');}});actions.append(next);root.append(actions);
}

function metric(label, value, unit, note, primary = false, digits = 0) {
  const card = element('div',`metric-card${primary ? ' primary-metric' : ''}`);
  const valueNode = element('span','metric-value',number(value,digits));
  if (unit) valueNode.append(element('span','metric-unit',unit));
  card.append(element('span','metric-label',label),valueNode,element('span','metric-footnote',value === null ? 'Eksik girdi · hesaplanmadı' : note));
  return card;
}

function renderProfileSummary(profile) {
  $('profile-summary-name').textContent = profile.name === 'İsimsiz tesis' ? 'Tesisinizi tanımlayın' : profile.name;
  $('profile-summary-meta').textContent = [profile.period.label,profile.electricityKWh === null ? 'Elektrik bilgisi bekleniyor' : `${number(profile.electricityKWh/1000,1)} MWh elektrik`,profile.gasSm3 === null ? 'Gaz bilgisi bekleniyor' : `${number(profile.gasSm3)} Sm³ gaz`].join(' · ');
}

function renderBaseline(baseline) {
  $('baseline-period').textContent = baseline.period.label;
  const cards = [metric('Toplam enerji kullanımı',baseline.totalFinalEnergyKWh === null ? null : baseline.totalFinalEnergyKWh/1000,'MWh','Elektrik ve doğal gazın enerji karşılığı',true,1),metric('Bir ton üretim için',baseline.energyIntensityKWhPerTon,'kWh','Üretim başına enerji kullanımı',false,1)];
  $('baseline-metrics').replaceChildren(...cards);
}

function renderRanking(ranking, profile) {
  const messageBox = $('ranking-messages'); messageBox.replaceChildren();
  const alerts = $('ranking-alerts'); alerts.replaceChildren();
  for (const issue of ranking.reasons) alerts.append(element('p','ranking-message',explainIssue(issue)));
  for (const issue of ranking.warnings.filter(item=>item.code !== 'baseline_not_beaten')) messageBox.append(element('p','ranking-message',explainIssue(issue)));
  const entries = new Map();
  for (const [key,type] of [['recommendations','eligible'],['needsConfirmation','unknown'],['excluded','excluded']]) for (const entry of ranking[key]) entries.set(entry.family,{...entry,type});
  const all = families.map(family => entries.get(family.family) ? {...family,...entries.get(family.family)} : {...family,type:profile.equipment[family.equipment] === 'absent' ? 'excluded' : profile.equipment[family.equipment] === 'present' ? 'unranked' : 'unknown'});
  all.sort((a,b)=>(a.rank ?? 100)-(b.rank ?? 100));
  const nodes = all.map(entry => {
    const node = element('div',`opportunity ${entry.type}`), body = element('div','opportunity-body'), head = element('div','opportunity-head');
    const label = {eligible:'İnceleme adayı',unknown:'Ekipman teyidi',excluded:'Sistem yok',unranked:'Sıralama yok'}[entry.type];
    head.append(element('h3','',entry.name),element('span',`tag ${entry.type === 'eligible' ? 'green' : entry.type === 'unknown' ? 'amber' : 'neutral'}`,label));
    body.append(head,element('p','',entry.type === 'excluded' ? 'Sistem bulunmadığı için bu tesisin kapsamı dışında.' : (state.report ? familyGuidance(entry.family, state.report, state.report.plan) : '') || entry.next));
    if (entry.type !== 'excluded' && tabIds.includes(entry.family)) { const go = element('button','button secondary opportunity-action','Hesapla →'); go.type = 'button'; go.setAttribute('aria-label',`${entry.name} — Senaryo adımında hesapla`); go.addEventListener('click',()=>openMeasure(entry.family)); body.append(go); }
    if (typeof entry.score === 'number') { const score = element('span','opportunity-score',`Benzerlik ${number(entry.score,3)}`); score.title = 'Geçmiş ITAC kayıtlarındaki benzerlik skoru (0–1); uygunluk veya tasarruf olasılığı değildir.'; body.append(score); }
    node.append(element('span','opportunity-number',entry.rank ? String(entry.rank).padStart(2,'0') : '—'),body); return node;
  });
  $('opportunities').replaceChildren(...nodes);
}

function renderEnergyStatus(report) {
  const root = $('energy-status'), status = report.energyStatus; root.replaceChildren();
  if (!status) { root.hidden = true; return; }
  root.hidden = false; root.className = `energy-status ${status.status}`;
  const list = element('ul'); status.points.forEach(point => list.append(element('li', '', point)));
  root.append(element('p', 'eyebrow', 'YÜKÜMLÜLÜK VE DESTEK'), element('h3', '', status.title), list);
}

function planList(plan) {
  const list = element('ol', 'plan-steps');
  for (const step of plan.steps) { const item = element('li', step.done ? 'done' : ''), copy = element('div'); copy.append(element('h4', '', step.title), element('p', '', step.body)); item.append(copy); list.append(item); }
  return list;
}

function renderPlan(report) {
  const root = $('action-plan'), plan = report.plan; root.replaceChildren();
  if (!plan) { root.hidden = true; return; }
  root.hidden = false;
  const t = plan.thresholds;
  const kpi = (value, label) => { const box = element('div', 'plan-kpi'); box.append(element('strong', '', value), element('span', '', label)); return box; };
  const kpis = element('div', 'plan-kpis');
  kpis.append(kpi(t.minFlowKgH === null ? '—' : `≥ ${number(Math.ceil(t.minFlowKgH / 5) * 5)} kg/saat`, 'Ölçülmesi gereken ek debi'),
    kpi(t.minReturnTempC === null ? '—' : `≥ ${number(t.minReturnTempC, 1)} °C`, 'Dönüş sıcaklığı alt sınırı'),
    kpi(t.maxInvestmentTl === null ? '—' : `≤ ${number(t.maxInvestmentTl)} TL`, 'Teklif tavanı'),
    kpi(`≈ ${number(plan.waterM3)} m³`, 'Yıllık su tasarrufu'));
  const toMonitoring = element('button', 'button secondary plan-monitor', 'İzlemeye geç →'); toMonitoring.type = 'button'; toMonitoring.addEventListener('click', () => goTo('izleme'));
  const planSteps = planList(plan); planSteps.lastElementChild?.querySelector('div')?.append(toMonitoring);
  root.append(element('p', 'eyebrow', 'BU TESİS İÇİN UYGULAMA PLANI'),
    element('h3', '', `Karar sınırı: ${number(plan.limitMonths)} ay geri ödeme${plan.limitSource === 'owner' ? ' (işletmenin beyanı)' : ' (Task 1 referansı)'}`),
    element('p', 'muted', 'Her eşik, diğer girdiler bu tesisteki değerinde kalırken aynı hesap motoruyla tersinden çözüldü; pompa elektriği ve bakım gideri sabit kabul edildi. Birden fazla değer eşiğe yaklaşırsa senaryoyu ölçülen değerlerle yeniden hesaplayın.'), kpis, planSteps);
}

function makeTable(rows, className = 'report-table', header = null) {
  const table = element('table',className);
  if (header) {const thead=element('thead'),tr=element('tr'); header.forEach(text=>tr.append(element('th','',text)));thead.append(tr);table.append(thead);}
  const tbody = element('tbody'); for (const row of rows) {const tr=element('tr');row.forEach(text=>tr.append(element('td','',text)));tbody.append(tr);} table.append(tbody); return table;
}

function renderScenario(scenario) {
  $('scenario-badge').textContent=scenario.status === 'calculated' ? 'Hesaplanan potansiyel' : scenario.status === 'ineligible' ? 'Bu koşulda uygun değil' : 'Bilgi bekleniyor';
  $('scenario-badge').className=`tag ${scenario.status === 'calculated' ? 'green' : 'amber'}`;
  const status = $('scenario-status'),metrics = $('scenario-metrics'),comparison=$('comparison'); status.replaceChildren(); metrics.replaceChildren(); comparison.replaceChildren();
  if (scenario.status !== 'calculated') {
    const notice=element('div','notice subtle'),content=element('div'); content.append(element('strong','',scenario.status === 'ineligible' ? 'Bu tesis için kondens senaryosu uygun değil.' : 'Hesap için saha bilgileri gerekli.'));
    for(const issue of scenario.reasons) content.append(element('p','',explainIssue(issue)));notice.append(content);status.append(notice);comparison.append(element('p','muted',scenario.status === 'ineligible' ? 'Bu koşulda karşılaştırma üretilmez.' : 'Gerekli girdiler doğrulandığında karşılaştırma burada görünür.'));return;
  }
  status.append(element('p','muted',`Senaryo, ölçülmüş değil: bu bir tahmindir; gerçekleşmiş tasarruf değildir.${state.demo ? ' Temsili veri.' : ''}`));
  metrics.append(metric('Net enerji azalması',scenario.netEnergySavingsKWh === null ? null : scenario.netEnergySavingsKWh/1000,'MWh',`%${number(scenario.finalEnergyReductionPercent,2)} · ek elektrik dahil`,true,1),metric('Net dönem tasarrufu',scenario.netSavingsTl,'TL','Ek elektrik ve işletme maliyeti düşüldü'),metric('Gaz tasarrufu',scenario.gasSavingsSm3,'Sm³','Aynı dönem için'),metric('Basit geri ödeme',scenario.simplePaybackMonths,'ay',scenario.paybackUnavailableReason || 'Finansman ve iskonto dahil değil',false,1));
  if (scenario.emissionsReductionTco2 !== null) metrics.append(metric('Demo emisyon azalması',scenario.emissionsReductionTco2,'tCO₂','Doğrulanmamış örnek katsayılarla',false,2));
  if (scenario.simplePaybackMonths === null && scenario.paybackUnavailableReason) status.append(element('p','ranking-message',scenario.paybackUnavailableReason));
  const rows = [['Nihai enerji (MWh)',number(scenario.before.totalFinalEnergyKWh === null ? null : scenario.before.totalFinalEnergyKWh/1000,1),number(scenario.after.totalFinalEnergyKWh === null ? null : scenario.after.totalFinalEnergyKWh/1000,1)],['Enerji yoğunluğu (kWh/ton)',number(scenario.before.energyIntensityKWhPerTon,1),number(scenario.after.energyIntensityKWhPerTon,1)],['Doğal gaz (Sm³)',number(scenario.before.gasSm3),number(scenario.after.gasSm3)]];
  if (scenario.before.emissions.totalTco2 !== null) rows.push(['Demo emisyon (tCO₂)',number(scenario.before.emissions.totalTco2,2),number(scenario.after.emissions.totalTco2,2)]);
  comparison.append(makeTable(rows,'comparison-table',['Gösterge','Mevcut','Senaryo']));
}

function renderReport(report) {
  const root=$('report-content'),p=report.profile,b=report.baseline,s=report.scenario;
  root.replaceChildren(element('p','eyebrow','ISIMERCEK / ENERJİ ÖN İNCELEME'),element('h2','',p.name),element('p','report-meta',`${p.period.label} · ${p.period.start} — ${p.period.end} · ${new Date(report.generatedAt).toLocaleString('tr-TR')}`));
  root.append(element('p','report-note',report.demo ? 'TEMSİLİ DEMO — Gerçek tesis ölçümü veya doğrulanmış saha tasarrufu değildir. Düzenlenen örnek veriler de demo olarak değerlendirilir.' : 'Kullanıcı girdileriyle oluşturulmuştur. Saha doğrulaması yapılmamıştır.'));
  const summary=element('section','report-summary');summary.append(element('h3','','Bu rapor ne söylüyor?'));
  summary.append(element('p','',s.status === 'calculated' ? (s.netEnergySavingsKWh !== null ? `Girilen koşullarda kondens geri kazanımı, dönem boyunca ${number(s.netEnergySavingsKWh/1000,1)} MWh net enerji azalması sağlayabilir. ${s.finalEnergyReductionPercent === null ? 'Toplam tüketimdeki payı için başlangıç verileri tamamlanmalı.' : `Bu, başlangıçtaki toplam enerjinin %${number(s.finalEnergyReductionPercent,2)} kadarıdır.`}` : 'Isı geri kazanımı hesaplandı. Ek elektrik tüketimi eksik olduğu için net enerji sonucu henüz tamamlanmadı.') : scenarioRoute(report).body));
  summary.append(element('p','report-note','Önlem sıralaması deneysel modelden, sayısal etki ayrı mühendislik hesabından gelir. Bu sonuç bir yatırım onayı değildir.'));root.append(summary);
  root.append(element('h3','','Mevcut durum'),makeTable([['Dönem elektrik tüketimi',`${number(p.electricityKWh)} kWh`],['Dönem doğal gaz tüketimi',`${number(p.gasSm3)} Sm³`],['Gaz alt ısıl değeri',`${number(p.gasLhvKWhPerSm3,3)} kWh/Sm³`],['Üretim miktarı',`${number(p.productionTon)} ton`],['Toplam nihai enerji',`${number(b.totalFinalEnergyKWh)} kWh`],['Enerji yoğunluğu',`${number(b.energyIntensityKWhPerTon,2)} kWh/ton`],['NAICS sektör kodu',p.naics || 'Bilinmiyor']]));
  if(report.energyStatus){const list=element('ul','report-list');report.energyStatus.points.forEach(point=>list.append(element('li','',point)));root.append(element('h3','','Yükümlülük ve destek durumu'),element('p','report-note',report.energyStatus.title),list);}
  root.append(element('h3','','Kondens senaryosunun hesaplanan etkisi'));
  if(s.status === 'calculated') root.append(makeTable([['Net enerji azalması',`${number(s.netEnergySavingsKWh)} kWh · %${number(s.finalEnergyReductionPercent,2)}`],['Net dönem maliyet azalması',`${number(s.netSavingsTl,2)} TL`],['Basit geri ödeme',s.simplePaybackMonths === null ? s.paybackUnavailableReason : `${number(s.simplePaybackMonths,2)} ay`],['Demo emisyon azalması',s.emissionsReductionTco2 === null ? 'Katsayı seçilmedi; hesaplanmadı' : `${number(s.emissionsReductionTco2,2)} tCO₂ — yalnız demo varsayımı`]]));
  else for(const issue of s.reasons) root.append(element('p','report-note',explainIssue(issue)));
  if(s.status === 'calculated') {
    const input=report.scenarioInput;
    root.append(element('h3','','Hangi koşullarla hesaplandı?'),makeTable([
      ['Ek sıvı kondens debisi',`${number(input.additionalLiquidFlowKgPerHour)} kg/saat · tank girişinde, kayıplar sonrası`],
      ['Dönüş suyu / taze su sıcaklığı',`${number(input.returnTemperatureC,1)} °C / ${number(input.makeupTemperatureC,1)} °C`],
      ['Dönem çalışma süresi / kazan verimi',`${number(input.operatingHours)} saat / %${number(input.boilerEfficiencyLhv*100,1)} (alt ısıl değer)`],
      ['Ek elektrik / ek işletme gideri',`${number(input.additionalElectricityKWh)} kWh / ${number(input.additionalOperatingCostTl)} TL`],
      ['Gaz / elektrik birim fiyatı',`${number(input.gasPriceTlPerSm3,2)} TL/Sm³ / ${number(input.electricityPriceTlPerKWh,2)} TL/kWh`],
      ['Yatırım tutarı',`${number(input.investmentTl)} TL`]
    ]),element('p','report-note','Buhar varlığı, geri kullanım uygunluğu ve debi koşulu girdilerde onaylıdır; uygulama bunları sahada doğrulamaz. “—” eksik bilgidir, sıfır değildir.'));
  }
  renderReportExtras(root,report);
  root.append(element('h3','','Veriler nereden geliyor?'));
  if(report.provenance){const src=report.provenance,verified=src.accepted.filter(item=>item.grounded===true).length;root.append(element('p','report-note',`${src.accepted.length} alan ${src.sample ? 'temsili örnek belgeden ' : 'kullanıcının belgesinden '}Gemini${src.model ? ` (${src.model})` : ''} ile okundu ve kullanıcı onayıyla forma aktarıldı. ${verified} alanın alıntısı kaynak metinde birebir doğrulandı. Aylık toplam ve birim dönüşümünü IsıMercek yaptı; Gemini hesap yapmadı.`),makeTable(src.accepted.map(item=>[item.label,`${item.display}${item.derivation ? ' · '+item.derivation : ''}`])));if(src.rejected.length)root.append(element('p','report-note',`Aktarılmayan öneriler: ${src.rejected.join(', ')}.`));root.append(element('p','report-note','Saha ölçümü yapılmadı; belge değerleri bağımsız olarak doğrulanmadı.'));}
  else root.append(element('p','report-note',report.demo ? 'Hazır örnekteki tüketim, üretim, ölçüm, fiyat ve katsayılar temsili kabullerdir. Otomatik belge okuma veya saha ölçümü yapılmadı.' : 'Tesis ve senaryo değerleri kullanıcı tarafından elle girildi. Kaynak belge okunmadı; değerler bağımsız olarak doğrulanmadı.'));
  root.append(element('h3','','Bundan sonra ne yapılmalı?'));
  const steps=preparationSteps(report);
  if(steps.length)root.append(stepList(steps,false));
  if(report.plan)root.append(element('p','report-note',`Karar sınırı: ${number(report.plan.limitMonths)} ay geri ödeme${report.plan.limitSource === 'owner' ? ' (işletmenin beyanı)' : ' (Task 1 referansı)'}. Her eşik, diğer girdiler sabitken bu tesisin değerlerinden hesaplandı.`),planList(report.plan));
  else if(!steps.length)root.append(element('p','report-note',s.status === 'ineligible' ? 'Kondens yerine tesiste mevcut diğer sistemler için bir uzmanla inceleme planlayın. Bu rapordan kondens tasarrufu sonucu çıkarılamaz.' : 'Bir enerji uzmanıyla geri kullanım uygunluğunu, ek debiyi, sıcaklıkları ve çalışma süresini sahada doğrulayın. Maliyetleri tekliflerle güncelleyin. Uygulama sonrasında aynı kapsamda tüketim ve üretim ölçerek etkiyi karşılaştırın.'));
  root.append(element('p','report-note','Model sınırı: deneysel sıralama basit sektör karşılaştırmasını geçmedi. Türkiye’de saha doğrulaması yoktur; sıralama teknik uygunluk veya tasarruf olasılığı değildir.'));
  const audit=element('details','input-help report-audit');audit.append(element('summary','','Ayrıntılı hesap ve model kaydı'),element('p','report-note','Girdiler, katsayılar ve model sınırları. “Bilinmiyor” sıfır anlamına gelmez. Veri dosyası (JSON) ayrıca indirilebilir.'),element('div','report-pre',buildReportText(report)));root.append(audit);
}

/* ---------- Önlem sekmeleri (MEASURES üst verisinden) ---------- */
const isNum = value => typeof value === 'number' && Number.isFinite(value);
const measureCalc = { compressed_air: calculateCompressedAirLeak, steam_traps: calculateSteamTrapLoss, steam_insulation: calculatePipeInsulation };
const measureIntro = {
  compressed_air: 'Üretim yokken kompresörün yükte ve boşta kalma sürelerinden kaçak payı ve kaçağın elektrik karşılığı hesaplanır.',
  steam_traps: 'Açık arızalı buhar kapanlarından kaçan canlı buharın yakıt karşılığı hesaplanır.',
  steam_insulation: 'Yalıtımsız buhar hattından çevreye giden ısı ve yalıtımla geri kazanılacak yakıt hesaplanır.'
};
const presenceSelect = { systemPresent: 'compressed-air', steamPresent: 'steam' };
const presenceEquipment = { systemPresent: 'compressedAir', steamPresent: 'steam' };
const presenceName = { systemPresent: 'Basınçlı hava veya inert gaz sistemi', steamPresent: 'Buhar sistemi' };
const presenceText = { present: 'Var', absent: 'Yok', unknown: 'Bilinmiyor' };
const tabIds = ['condensate', ...MEASURES.map(measure => measure.id)];
const mid = (measure, key) => `m-${measure.id}-${key}`;
const unitText = unit => unit.startsWith('oran') ? '' : ` ${unit}`;
const fieldText = (field, value) => isNum(value) ? `${number(value, 4)}${unitText(field.unit)}` : 'Bilinmiyor (boş bırakıldı)';
const scrollWrap = (node, label) => { const wrap = element('div', 'table-scroll'); wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', label); wrap.append(node); return wrap; };

function buildMeasureUi() {
  const tabs = $('measure-tabs'), panels = $('measure-panels');
  for (const measure of MEASURES) {
    const tab = element('button', 'measure-tab', measure.title); tab.type = 'button'; tab.id = `tab-${measure.id}`; tab.dataset.measure = measure.id;
    tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', 'false'); tab.setAttribute('aria-controls', `panel-${measure.id}`); tab.tabIndex = -1; tabs.append(tab);
    const panel = element('div', 'measure-panel'); panel.id = `panel-${measure.id}`; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tab.id); panel.hidden = true;
    const heading = element('div', 'section-heading'), copy = element('div'), title = element('h2', '', measure.title); title.id = `measure-heading-${measure.id}`;
    copy.append(title, element('p', 'muted', measureIntro[measure.id] || '')); heading.append(copy, element('span', 'tag green', 'Senaryo, ölçülmüş değil'));
    const gate = element('div', 'measure-gate'); gate.id = `measure-gate-${measure.id}`;
    const results = element('div', 'measure-results'); results.id = `measure-results-${measure.id}`; results.setAttribute('aria-live', 'polite');
    const editor = element('details', 'scenario-editor panel measure-editor'); editor.id = `measure-editor-${measure.id}`; editor.open = true;
    const summary = element('summary'), summaryCopy = element('div'), hint = element('span', 'edit-hint'); hint.append('Girdileri aç ', element('span', '', '＋')); hint.lastChild.setAttribute('aria-hidden', 'true');
    summaryCopy.append(element('h3', '', 'Girdileri düzenle'), element('p', '', 'Dönem ve sistem varlığı tesis profilinden alınır')); summary.append(summaryCopy, hint);
    const form = element('form', 'measure-form'); form.id = `measure-form-${measure.id}`; form.noValidate = true;
    const intro = element('div', 'form-intro'); intro.append(element('h3', '', 'Sahadaki değerleri girin.'), element('p', '', 'Bilmediğiniz değeri tahmin etmek yerine boş bırakın; boş alan sıfır sayılmaz. Ondalık için virgül kullanın: 0,1.'));
    const grid = element('div', 'field-grid columns-2');
    for (const field of measure.fields) {
      const label = element('label', 'field'), inputId = mid(measure, field.key), helpId = `${inputId}-help`;
      label.append(`${field.label}${field.unit.length > 8 ? ` (${field.unit})` : ''}`);
      const input = element('input'); input.id = inputId; input.setAttribute('inputmode', 'decimal'); input.placeholder = 'Bilinmiyor'; input.setAttribute('aria-describedby', helpId);
      if (field.unit.length > 8) label.append(input); else { const wrap = element('span', 'input-wrap'); wrap.append(input, element('span', '', field.unit)); label.append(wrap); }
      label.append(element('span', 'field-help', `${field.hint}${field.optional ? ' İsteğe bağlı; boşsa parasal sonuç hesaplanmaz.' : ''}`)); label.lastChild.id = helpId; grid.append(label);
    }
    const actions = element('div', 'form-actions'), run = element('button', 'button primary', 'Hesapla'); run.type = 'submit'; actions.append(run);
    form.append(intro, grid, actions); editor.append(summary, form);
    panel.append(heading, gate, results, editor); panels.append(panel);
  }
}

function selectMeasureTab(id, focus = false) {
  if (!tabIds.includes(id)) id = 'condensate';
  state.measureTab = id;
  for (const key of tabIds) {
    const on = key === id, tab = $(`tab-${key}`);
    tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1; $(`panel-${key}`).hidden = !on;
  }
  if (focus) $(`tab-${id}`).focus();
}

function openMeasure(id) { selectMeasureTab(id); goTo('senaryo'); scheduleAutosave(); }

function onTabKeydown(event) {
  const tab = event.target.closest?.('[role=tab]'); if (!tab) return;
  const index = tabIds.indexOf(tab.dataset.measure);
  const next = event.key === 'ArrowRight' ? (index + 1) % tabIds.length : event.key === 'ArrowLeft' ? (index - 1 + tabIds.length) % tabIds.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabIds.length - 1 : null;
  if (next === null) return;
  event.preventDefault(); selectMeasureTab(tabIds[next], true); scheduleAutosave();
}

function renderMeasureGates() {
  const period = buildPeriod();
  for (const measure of MEASURES) {
    const select = $(presenceSelect[measure.presenceKey]), value = select.value, name = presenceName[measure.presenceKey], box = $(`measure-gate-${measure.id}`);
    box.replaceChildren(element('p', 'gate-line', `Dönem: ${period.label || '—'} · ${name}: ${presenceText[value] || 'Bilinmiyor'} (tesis profilinden)`));
    if (value === 'unknown') {
      const notice = element('div', 'notice gate-notice'), copy = element('div');
      copy.append(element('strong', '', `${name} için bilgi yok.`), element('p', '', 'Hesap, sistemin varlığı doğrulanmadan yapılmaz. Bakım sorumlusuna sorun; varsa aşağıdaki düğmeyle profilde işaretleyin. Uygulama bunu sizin yerinize varsaymaz.'));
      const button = element('button', 'button secondary', 'Tesis profilinde \'Var\' olarak işaretle'); button.type = 'button';
      button.addEventListener('click', () => { select.value = 'present'; markDirty(); renderMeasureGates(); scheduleAutosave(); $('status').textContent = `${name} profilde “Var” olarak işaretlendi. Sonucu görmek için Hesapla düğmesine basın.`; });
      notice.append(copy, button); box.append(notice);
    } else if (value === 'absent') box.append(element('p', 'notice subtle', `${name} bu tesiste yok; bu önlem için hesap yapılmaz.`));
  }
}

function measureIssue(measure, issue) {
  const key = issue.field, label = key ? (measure.fields.find(field => field.key === key)?.label ?? fieldTranslations[key] ?? (key === 'period' ? 'Dönem' : null)) : null;
  if (issue.code === 'missing_input') return `${label ?? key} gerekli.`;
  return label ? `${label}: ${issue.message}` : issue.message;
}

function getMeasureInput(measure, profile) {
  const input = { period: { ...profile.period }, [measure.presenceKey]: bool(profile.equipment[presenceEquipment[measure.presenceKey]]) };
  for (const field of measure.fields) input[field.key] = parseNumber($(mid(measure, field.key)).value, field.label);
  return input;
}

const measureTouched = measure => measure.fields.some(field => $(mid(measure, field.key)).value.trim() !== '');

function sensitivityParams(measure, input) {
  return measure.fields.filter(field => field.unit !== 'adet' && isNum(input[field.key]) && input[field.key] !== 0)
    .map(field => ({ key: field.key, label: `${field.label} (${field.unit})`, ...(field.unit === '0–1' || field.unit.startsWith('oran') ? { fraction: true } : {}) }));
}

function calculateMeasures(profile, factors) {
  const out = {};
  for (const measure of MEASURES) {
    const touched = measureTouched(measure);
    let input = null, result;
    try { input = getMeasureInput(measure, profile); result = measureCalc[measure.id](profile, input, factors); }
    catch (error) { result = { status: 'blocked', reasons: (error.errors || [{ message: error.message }]).map(issue => ({ code: 'invalid_input', field: issue.field, message: measureIssue(measure, issue) })) }; }
    if (!touched && result.status === 'blocked' && !result.reasons?.some(issue => issue.code === 'eligibility_unknown')) result = { status: 'blocked', reasons: [{ code: 'not_entered', message: 'Girdi girilmedi.' }] };
    else if (result.status !== 'calculated' && result.reasons) result = { ...result, reasons: result.reasons.map(issue => ({ ...issue, message: issue.code === 'invalid_input' ? issue.message : measureIssue(measure, issue) })) };
    const sensitivity = result.status === 'calculated' ? runSensitivity(measureCalc[measure.id], profile, input, factors, sensitivityParams(measure, input), { deltaPct: 20 }) : null;
    out[measure.id] = { input, touched, result, sensitivity };
  }
  return out;
}

function condensateBreakEven(profile, input, factors, scenario, plan) {
  if (!plan || !isNum(scenario.simplePaybackMonths)) return [];
  const within = scenario.simplePaybackMonths <= plan.limitMonths, texts = [];
  for (const [key, label] of [['investmentTl', 'Yatırım tutarı'], ['gasPriceTlPerSm3', 'Gaz fiyatı']]) {
    if (!isNum(input[key])) continue;
    const pct = breakEvenPct(calculateCondensate, profile, input, factors, key, plan.limitMonths);
    texts.push(pct === null ? `${label}: −%90 ile +%300 aralığında geri ödeme ${number(plan.limitMonths)} ay sınırını kesmiyor.`
      : `${label} %${number(Math.abs(pct), 1)} ${pct >= 0 ? 'artarsa' : 'düşerse'} geri ödeme ${number(plan.limitMonths)} ay sınırını ${within ? 'aşar' : 'sağlar'}.`);
  }
  return texts;
}

function measureDetailRows(measure, r) {
  const d = r.details || {};
  if (measure.id === 'compressed_air') return [['Kaçak oranı', `%${number(d.leakFraction * 100, 1)} (hedef %${number(d.targetLeakFraction * 100, 1)})`], ['Kaçağın artımlı gücü', `${number(d.leakPowerKw, 1)} kW`], ['Dönem kaçak enerjisi', `${number(d.leakEnergyKWh)} kWh`], ...(d.belowTarget ? [['Not', 'Kaçak oranı hedefin altında; tasarruf 0 hesaplanır.']] : [])];
  if (measure.id === 'steam_traps') return [['Tam açık kapan başına buhar kaybı', `${number(d.kgPerHourPerTrap, 1)} kg/saat`], ['Kapan başına etkin kayıp (açıklık oranıyla)', `${number(d.kgPerHourPerTrap * d.openFraction, 1)} kg/saat`], ['Mutlak basınç', `${number(d.pressureBarAbs, 2)} bar`], ['Dönem toplam buhar kaybı', `${number(d.steamLossKg)} kg`], ['Kaybolan ısı', `${number(d.lostHeatKWh)} kWh`]];
  return [['Çıplak hat ısı kaybı', `${number(d.wattsPerMeter)} W/m`], ['Taşınım / ışınım katsayısı', `${number(d.hConvection, 1)} / ${number(d.hRadiation, 1)} W/(m²·K)`], ['Dönem çıplak hat kaybı', `${number(d.bareLossKWh)} kWh`], ['Yalıtımla geri kazanılan ısı', `${number(d.recoveredHeatKWh)} kWh`]];
}

function summaryCell(summary, field, digits) {
  const cell = element('td', '', summary.status === 'calculated' ? number(summary[field], digits) : 'hesaplanamadı');
  if (summary.status !== 'calculated') cell.title = summary.error || summary.reasons?.[0]?.message || 'Bu değerde hesap yapılamadı.';
  return cell;
}

function sensitivityBlock(sens, title = null) {
  const box = element('div', 'sensitivity-block');
  box.append(element('h3', '', title || `Duyarlılık: her girdi ±%${sens?.deltaPct ?? 20}`));
  if (!sens || sens.status !== 'calculated') { box.append(element('p', 'muted', `Duyarlılık hesaplanamadı${sens?.reasons?.[0]?.message ? `: ${sens.reasons[0].message}` : '.'}`)); return box; }
  const delta = sens.deltaPct;
  box.append(element('p', 'muted', `Her satırda yalnız o girdi %${delta} azaltıldı veya artırıldı; diğer girdiler sabit. Senaryo, ölçülmüş değil. Net tasarrufu en çok oynatan girdi vurgulanır; sonuca orantılı etki eden girdiler aynı değeri verir ve birlikte vurgulanır.`));
  const table = element('table', 'sensitivity-table'), thead = element('thead'), head = element('tr');
  for (const text of ['Girdi', 'Taban değer', `−%${delta} net TL`, `+%${delta} net TL`, `−%${delta} geri ödeme (ay)`, `+%${delta} geri ödeme (ay)`]) head.append(element('th', '', text));
  thead.append(head); table.append(thead);
  const tbody = element('tbody'); let clamped = false;
  const topSwing = sens.rows.find(row => row.key === sens.mostInfluential)?.swingTl, isTop = row => isNum(topSwing) && topSwing > 0 && isNum(row.swingTl) && row.swingTl >= topSwing * (1 - 1e-9);
  for (const row of sens.rows) {
    const tr = element('tr', isTop(row) ? 'most-influential' : ''), first = element('td', '', row.label + (row.clamped ? ' *' : ''));
    if (row.clamped) clamped = true;
    if (isTop(row)) first.append(' ', element('span', 'tag amber', 'En etkili'));
    tr.append(first, element('td', '', number(row.baseValue, 3)), summaryCell(row.low, 'netSavingsTl', 0), summaryCell(row.high, 'netSavingsTl', 0), summaryCell(row.low, 'simplePaybackMonths', 1), summaryCell(row.high, 'simplePaybackMonths', 1));
    tbody.append(tr);
  }
  table.append(tbody); box.append(scrollWrap(table, 'Duyarlılık tablosu'));
  box.append(element('p', 'field-help', `Taban: net ${number(sens.base.netSavingsTl)} TL${isNum(sens.base.simplePaybackMonths) ? `, geri ödeme ${number(sens.base.simplePaybackMonths, 1)} ay` : ''}. “—” tanımsız geri ödeme demektir.${clamped ? ' * Değer fiziksel sınıra (en çok 1) kıstırıldı.' : ''}`));
  return box;
}

function renderCondensateSensitivity(report) {
  const root = $('condensate-sensitivity'); root.replaceChildren();
  if (!report.condensateSensitivity) { root.hidden = true; return; }
  root.hidden = false;
  root.append(sensitivityBlock(report.condensateSensitivity));
  if (report.condensateBreakEven?.length) { const list = element('ul', 'report-list break-even'); report.condensateBreakEven.forEach(text => list.append(element('li', '', text))); root.append(element('h4', '', `Geri ödeme ${number(report.plan.limitMonths)} ay sınırına göre eşikler`), list); }
}

function formulaDetails(result) {
  const details = element('details', 'formula-panel'), summary = element('summary', '', 'Hesabın dayanağı ve sınırları '), plus = element('span', '', '＋'); plus.setAttribute('aria-hidden', 'true'); summary.append(plus);
  details.append(summary, element('p', '', `Formül: ${result.model?.formula || ''}`), element('p', '', `Kapsam: ${result.model?.scope || ''}`), element('p', '', `Kaynak: ${result.model?.source || ''}`), element('p', '', 'Sonuç bir senaryodur; ölçülmüş veya gerçekleşmiş tasarruf değildir.'));
  return details;
}

function renderMeasure(measure, entry) {
  const root = $(`measure-results-${measure.id}`), r = entry.result; root.replaceChildren();
  if (r.status !== 'calculated') {
    const notice = element('div', 'notice subtle'), content = element('div');
    if (!entry.touched) content.append(element('strong', '', 'Henüz girdi girilmedi.'), element('p', '', 'Aşağıdaki girdileri doldurup Hesapla düğmesine basın. Bilmediğiniz değeri boş bırakın.'));
    else { content.append(element('strong', '', r.status === 'ineligible' ? 'Bu tesis için bu önlem hesaplanmaz.' : 'Hesap için bilgi gerekli.')); for (const reason of r.reasons || []) content.append(element('p', '', reason.message)); }
    notice.append(content); root.append(notice); return;
  }
  const tags = element('div', 'result-tags'); tags.append(element('span', 'tag green', 'Senaryo, ölçülmüş değil')); if (state.demo) tags.append(element('span', 'tag amber', 'Temsili veri'));
  const electric = r.energyCarrier === 'electricity', carrierName = electric ? 'elektrik' : 'doğal gaz';
  const metrics = element('div', 'metric-grid measure-metrics');
  metrics.append(metric('Nihai enerji tasarrufu', r.finalEnergySavingsKWh / 1000, 'MWh', `Senaryo · ${carrierName} tüketiminde azalma`, true, 1),
    electric ? metric('Elektrik tasarrufu', r.electricitySavingsKWh, 'kWh', 'Aynı dönem için') : metric('Gaz tasarrufu', r.gasSavingsSm3, 'Sm³', 'Aynı dönem için'),
    metric('Net dönem tasarrufu', r.netSavingsTl, 'TL', 'Birim fiyat × tasarruf'),
    metric('Basit geri ödeme', r.simplePaybackMonths, 'ay', r.paybackUnavailableReason || 'Finansman ve iskonto dahil değil', false, 1));
  if (r.emissionsReductionTco2 !== null) metrics.append(metric('Demo emisyon azalması', r.emissionsReductionTco2, 'tCO₂', 'Doğrulanmamış örnek katsayılarla', false, 2));
  metrics.append(metric('Dönem tüketimine oranı', r.percentOfBaseline, '%', `Aynı dönemdeki ${carrierName} tüketimine göre`, false, 2));
  const details = element('section', 'panel comparison-panel measure-details'), heading = element('div', 'panel-heading'); heading.append(element('h3', '', 'Önemli ayrıntılar'), element('p', '', 'Hesabın ara değerleri'));
  details.append(heading, makeTable(measureDetailRows(measure, r), 'comparison-table detail-table'));
  const missingMoney = r.missingMoneyInputs?.length ? element('p', 'ranking-message', `Parasal sonuç eksik: ${r.missingMoneyInputs.map(key => measure.fields.find(field => field.key === key)?.label || key).join(', ')} girilmedi.`) : null;
  root.append(tags, metrics, ...(missingMoney ? [missingMoney] : []), details, sensitivityBlock(entry.sensitivity), formulaDetails(r));
}

function renderMeasures(report) {
  renderMeasureGates();
  for (const measure of MEASURES) renderMeasure(measure, report.measures[measure.id]);
}

/* ---------- Önlem özeti ---------- */
function portfolioBlock(portfolio) {
  const box = element('div', 'portfolio-block');
  if (!portfolio.rows.length) box.append(element('p', 'muted', 'Hesaplanan önlem yok. Önlem sekmelerinde girdileri tamamlayıp analizi güncelleyin.'));
  else {
    const table = element('table', 'portfolio-table'), thead = element('thead'), head = element('tr');
    for (const text of ['Önlem', 'Enerji (MWh)', 'Elektrik (kWh)', 'Gaz (Sm³)', 'Net (TL)', 'Yatırım (TL)', 'Geri ödeme (ay)', 'Emisyon (tCO₂)']) head.append(element('th', '', text));
    thead.append(head); table.append(thead);
    const cells = row => [number(row.finalEnergyKWh === null ? null : row.finalEnergyKWh / 1000, 1), number(row.electricityKWh), number(row.gasSm3), number(row.netSavingsTl), number(row.investmentTl), number(row.paybackMonths, 1), number(row.tco2, 2)];
    const tbody = element('tbody');
    for (const row of portfolio.rows) { const tr = element('tr'); tr.append(element('th', '', row.title)); tr.lastChild.scope = 'row'; cells(row).forEach(text => tr.append(element('td', '', text))); tbody.append(tr); }
    const foot = element('tfoot'), total = element('tr'); total.append(element('th', '', 'Toplam (üst sınır)')); cells({ ...portfolio.totals }).forEach(text => total.append(element('td', '', text))); foot.append(total);
    table.append(tbody, foot); box.append(scrollWrap(table, 'Önlem özeti tablosu'));
    box.append(element('p', 'field-help', '“—” bilinmiyor demektir; sıfır değildir. Bir sütunda bilinmeyen satır varsa o sütunun toplamı hesaplanmaz. Satırlar geri ödemeye göre sıralıdır. Kondens satırında negatif elektrik, ek pompa tüketimini gösterir.'));
    const t = portfolio.totals;
    box.append(element('p', 'portfolio-payback', isNum(t.paybackMonths) ? `Birleşik basit geri ödeme: ${number(t.paybackMonths, 1)} ay (toplam yatırım ÷ toplam net yıllık tasarruf; üst sınır).` : 'Birleşik geri ödeme hesaplanamadı: tüm önlemlerde yatırım ve pozitif net tasarruf gerekli.'));
    const share = portfolio.shareOfBaseline;
    if (share) { const parts = [['Gaz', share.gasPct], ['Elektrik', share.electricityPct], ['Toplam nihai enerji', share.finalEnergyPct], ['Emisyon', share.tco2Pct]].filter(([, value]) => isNum(value)).map(([label, value]) => `${label} %${number(value, 1)}`); box.append(element('p', 'field-help', `Toplamın dönem tüketimine oranı (üst sınır): ${parts.length ? parts.join(' · ') : 'hesaplanamadı'}.`)); }
  }
  const warnings = element('ul', 'report-list portfolio-warnings'); for (const warning of portfolio.warnings) warnings.append(element('li', warning.code, warning.message)); box.append(warnings);
  if (portfolio.skipped.length) { const skipped = element('div', 'portfolio-skipped'); skipped.append(element('h4', '', 'Toplama dahil edilmeyenler')); const list = element('ul', 'report-list'); for (const item of portfolio.skipped) list.append(element('li', '', `${item.title}: ${item.reason}`)); skipped.append(list); box.append(skipped); }
  return box;
}

function renderPortfolio(portfolio) { $('portfolio-body').replaceChildren(portfolioBlock(portfolio)); }

/* ---------- İzleme ---------- */
function monitoringTarget(carrier) {
  if (state.dirty || !state.report) return null;
  const results = [state.report.scenario, ...MEASURES.map(measure => state.report.measures?.[measure.id]?.result)].filter(result => result?.status === 'calculated');
  if (carrier === 'gas') { const target = targetFromResults(results); return target ? { monthly: target.monthlyGasSm3, unit: 'Sm³', label: target.label } : null; }
  if (carrier === 'electricity') {
    const annual = results.filter(result => result.period?.kind === 'year'), gains = annual.filter(result => isNum(result.electricitySavingsKWh));
    if (!gains.length) return null;
    let total = gains.reduce((sum, result) => sum + result.electricitySavingsKWh, 0);
    const condensate = annual.find(result => result === state.report.scenario && isNum(result.additionalElectricityKWh));
    if (condensate) total -= condensate.additionalElectricityKWh;
    return total > 0 ? { monthly: total / 12, unit: 'kWh', label: `${gains.length} önlem: yıllık ${number(total)} kWh ÷ 12 = ayda ${number(total / 12)} kWh` } : null;
  }
  return null;
}

function refreshMon() { try { refreshMonitoring(); } catch (error) { console.error('İzleme yenilenemedi', error); } }
function monitoringStateSafe() { try { return getMonitoringState() ?? null; } catch { return null; } }
function monitoringReportSafe() { try { return monitoringReport() ?? null; } catch { return null; } }
function monitoringLinesSafe() { try { const lines = monitoringReportLines(); return Array.isArray(lines) ? lines.map(String) : typeof lines === 'string' ? lines.split('\n') : []; } catch { return []; } }
function syncMonitoring(report) { report.monitoring = monitoringReportSafe(); report.monitoringLines = monitoringLinesSafe(); }

/* ---------- Kalıcılık (yalnız bu tarayıcı) ---------- */
const storage = (() => { try { return window.localStorage; } catch { return null; } })();
let saveTimer = null;
const stamp = value => { const date = new Date(value); if (!Number.isFinite(date.getTime())) return 'tarih bilinmiyor'; const pad = n => String(n).padStart(2, '0'); return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`; };
const setWorkspaceStatus = message => { $('workspace-status').textContent = message; };

function collectWorkspace() {
  const fields = {}, selects = {}, checkboxes = {};
  for (const form of document.querySelectorAll('#profile-form, #scenario-form, .measure-form')) for (const node of form.querySelectorAll('input[id], select[id]')) {
    if (node.tagName === 'SELECT') selects[node.id] = node.value; else if (node.type === 'checkbox') checkboxes[node.id] = node.checked; else fields[node.id] = node.value;
  }
  return { fields, selects, checkboxes, activeMeasureTab: state.measureTab, demo: state.demo, monitoring: monitoringStateSafe() };
}

function autosaveNow() {
  const result = saveWorkspace(storage, collectWorkspace());
  setWorkspaceStatus(result.ok ? `Tarayıcıya kaydedildi (${stamp(Date.now())}).` : result.reason === 'too_large' ? 'Otomatik kayıt yapılamadı: çalışma verisi çok büyük.' : 'Otomatik kayıt yapılamadı: tarayıcı depolaması kullanılamıyor.');
}

function scheduleAutosave() {
  if (!state.ready || state.restorePending) return;
  clearTimeout(saveTimer); saveTimer = setTimeout(autosaveNow, 500);
}

function resetForms() {
  for (const node of document.querySelectorAll('#profile-form input[id], #profile-form select[id], #scenario-form input[id], #scenario-form select[id], .measure-form input[id], .measure-form select[id]')) {
    if (node.tagName === 'SELECT') { const fallback = [...node.options].find(option => option.defaultSelected) || node.options[0]; node.value = fallback ? fallback.value : ''; }
    else if (node.type === 'checkbox') node.checked = false; else node.value = '';
  }
}

function applyWorkspace(ws) {
  resetForms();
  const inForm = node => node && node.closest('#profile-form, #scenario-form, .measure-form');
  for (const [id, value] of Object.entries(ws.fields)) { const node = $(id); if (inForm(node) && node.tagName === 'INPUT' && node.type !== 'checkbox') node.value = value === null ? '' : String(value); }
  for (const [id, value] of Object.entries(ws.selects)) { const node = $(id); if (inForm(node) && node.tagName === 'SELECT' && [...node.options].some(option => option.value === value)) node.value = value; }
  for (const [id, value] of Object.entries(ws.checkboxes)) { const node = $(id); if (inForm(node) && node.type === 'checkbox') node.checked = value; }
  state.sample = 'restored'; state.provenance = null; state.demo = ws.demo !== false;
  $('demo-notice').hidden = !state.demo; $('data-badge').textContent = state.demo ? 'DEMO VERİ' : 'KULLANICI GİRDİSİ'; $('data-badge').className = `tag ${state.demo ? 'amber' : 'neutral'}`;
  for (const name of ['turgutlu', 'menemen', 'eksik', 'blank']) $(`load-${name}`).classList.remove('active');
  selectMeasureTab(ws.activeMeasureTab || 'condensate');
  try { setMonitoringState(ws.monitoring ?? null); } catch (error) { console.error('İzleme verisi geri yüklenemedi', error); }
  navigate('analiz'); markDirty(); calculate();
}

function showRestoreBanner(ws) {
  state.restorePending = true;
  const banner = $('restore-banner'); banner.hidden = false;
  const finish = message => { state.restorePending = false; banner.hidden = true; banner.replaceChildren(); setWorkspaceStatus(message); };
  const text = element('p', 'restore-text', `Son çalışmanız (${stamp(ws.savedAt)}) bulundu — `), actions = element('div', 'button-row');
  const restore = element('button', 'button primary', 'Geri yükle'), remove = element('button', 'button secondary', 'Sil'), close = element('button', 'text-button', 'Kapat');
  for (const button of [restore, remove, close]) button.type = 'button';
  close.setAttribute('aria-label', 'Kayıtlı çalışma bildirimini kapat');
  restore.addEventListener('click', () => { finish('Kayıtlı çalışma geri yüklendi; analiz güncellendi.'); applyWorkspace(ws); });
  remove.addEventListener('click', () => { clearWorkspace(storage); finish('Kayıtlı çalışma silindi.'); });
  close.addEventListener('click', () => finish('Kayıt silinmedi; ilk değişiklikte yenisiyle değiştirilir.'));
  actions.append(restore, remove, close);
  banner.replaceChildren(text, actions, element('p', 'field-help', 'Veriler yalnız bu tarayıcıda saklanır. Kapatırsanız, ilk değişiklikte kayıt yenisiyle değiştirilir.'));
}

function downloadBlob(data, type, name) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = element('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadWorkspace() {
  const text = serializeWorkspace(collectWorkspace());
  if (text === null) { setWorkspaceStatus('Çalışma dosyası oluşturulamadı: veri çok büyük.'); return; }
  downloadBlob(text, 'application/json;charset=utf-8', `isimercek-calisma-${new Date().toISOString().slice(0, 10)}.json`);
  setWorkspaceStatus('Çalışma dosyası indirildi. Belge metni ve yüklenen dosyalar dahil değildir.');
}

async function uploadWorkspace(event) {
  const file = event.target.files?.[0]; event.target.value = '';
  if (!file) return;
  if (file.size > MAX_WORKSPACE_BYTES) { setWorkspaceStatus('Çalışma dosyası en fazla 200 KB olabilir.'); return; }
  let ws = null;
  try { ws = parseWorkspace(await file.text()); } catch { ws = null; }
  if (!ws) { setWorkspaceStatus('Geçerli bir IsıMercek çalışma dosyası değil (sürüm 1 gerekli). Mevcut girdiler değişmedi.'); return; }
  state.restorePending = false; $('restore-banner').hidden = true;
  applyWorkspace(ws); setWorkspaceStatus(`Çalışma dosyası yüklendi (${stamp(ws.savedAt)}); analiz güncellendi.`); scheduleAutosave();
}

/* ---------- Rapor görünümü: önlemler, özet, izleme ---------- */
function renderReportExtras(root, report) {
  if (report.condensateSensitivity) { root.append(sensitivityBlock(report.condensateSensitivity, `Kondens duyarlılığı (±%${report.condensateSensitivity.deltaPct}) — senaryo, ölçülmüş değil`)); if (report.condensateBreakEven?.length) { const list = element('ul', 'report-list'); report.condensateBreakEven.forEach(text => list.append(element('li', '', text))); root.append(list); } }
  for (const measure of MEASURES) {
    const entry = report.measures?.[measure.id]; if (!entry?.touched) continue;
    const r = entry.result;
    root.append(element('h3', '', `${measure.title} — senaryo, ölçülmüş değil`));
    if (r.status !== 'calculated') { for (const reason of r.reasons || []) root.append(element('p', 'report-note', reason.message)); continue; }
    const electric = r.energyCarrier === 'electricity';
    if (report.demo) root.append(element('p', 'report-note', 'Temsili girdiler: gerçek ölçüm değildir.'));
    root.append(makeTable(measure.fields.map(field => [field.label, fieldText(field, entry.input?.[field.key])])),
      makeTable([['Nihai enerji tasarrufu', `${number(r.finalEnergySavingsKWh)} kWh`], electric ? ['Elektrik tasarrufu', `${number(r.electricitySavingsKWh)} kWh`] : ['Doğal gaz tasarrufu', `${number(r.gasSavingsSm3)} Sm³`], ['Net dönem tasarrufu', r.netSavingsTl === null ? 'Birim fiyat girilmedi; hesaplanmadı' : `${number(r.netSavingsTl, 2)} TL`], ['Basit geri ödeme', r.simplePaybackMonths === null ? r.paybackUnavailableReason : `${number(r.simplePaybackMonths, 2)} ay`], ['Demo emisyon azalması', r.emissionsReductionTco2 === null ? 'Katsayı seçilmedi; hesaplanmadı' : `${number(r.emissionsReductionTco2, 2)} tCO₂`], ['Aynı enerji türündeki dönem tüketimine oranı', r.percentOfBaseline === null ? '—' : `%${number(r.percentOfBaseline, 2)}`], ...measureDetailRows(measure, r)]),
      element('p', 'report-note', `Hesap: ${r.model?.formula || ''} Kapsam: ${r.model?.scope || ''} Kaynak: ${r.model?.source || ''}`));
    if (entry.sensitivity) root.append(sensitivityBlock(entry.sensitivity));
  }
  if (report.portfolio) root.append(element('h3', '', 'Önlem özeti — senaryo, ölçülmüş değil'), portfolioBlock(report.portfolio));
  root.append(element('h3', '', 'İzleme'));
  const lines = report.monitoringLines || [];
  if (lines.length) { const list = element('ul', 'report-list'); lines.forEach(line => list.append(element('li', '', line))); root.append(list); }
  else root.append(element('p', 'report-note', 'Henüz izleme verisi girilmedi. Uygulamadan sonraki aylık tüketim ve üretim İzleme adımında girilir; tasarruf yalnız ölçümle doğrulanır.'));
}

function loadSample(sample) {
  state.sample=sample; state.provenance=null;
  const fixture = sample === 'turgutlu' || sample === 'eksik' ? structuredClone(turgutlu) : sample === 'menemen' ? menemen : null;
  if(sample === 'eksik'){fixture.name='Turgutlu · ölçümleri eksik temsili tesis';for(const field of ['reuseSuitable','flowBasis','additionalLiquidFlowKgPerHour','returnTemperatureC','makeupTemperatureC','additionalElectricityKWh'])fixture.condensate[field]=null;}
  const annualDemo=sample === 'turgutlu' || sample === 'eksik';
  state.demo = fixture !== null;
  const completedYear = new Date().getFullYear() - 1;
  const period = sample === 'turgutlu' ? {kind:'year',start:'2023-01-01',end:'2023-12-31'} : fixture?.baseline.period || {kind:'year',start:`${completedYear}-01-01`,end:`${completedYear}-12-31`};
  const baseline=fixture?.baseline || {},scenario=fixture?.condensate || {},equipment=fixture?.equipment || {};
  setValue('facility-name',fixture?.name || '');setValue('period-kind',period.kind);setValue('period-start',period.start);setValue('period-end',period.end);
  for(const [id,key] of [['electricity','electricityKWh'],['gas','gasSm3'],['lhv','gasLhvKWhPerSm3'],['production','productionTon']])setValue(id,baseline[key]);
  setValue('hours',annualDemo ? 4000 : null);setValue('employees',null);setValue('naics',fixture ? '3114' : '');
  for(const [id,key] of [['steam','steam'],['cooling','cooling'],['compressed-air','compressedAir']])setValue(id,equipmentValue(equipment[key]));
  $('annual-confirmation').checked=annualDemo;$('demo-factors').checked=annualDemo;
  setValue('reuse-suitable',equipmentValue(scenario.reuseSuitable));$('flow-confirmation').checked=Boolean(scenario.flowBasis);
  for(const [id,key] of [['flow','additionalLiquidFlowKgPerHour'],['scenario-hours','operatingHours'],['return-temp','returnTemperatureC'],['makeup-temp','makeupTemperatureC'],['aux-electricity','additionalElectricityKWh'],['operating-cost','additionalOperatingCostTl'],['gas-price','gasPriceTlPerSm3'],['electricity-price','electricityPriceTlPerKWh'],['investment','investmentTl']])setValue(id,scenario[key]);
  setValue('efficiency',scenario.boilerEfficiencyLhv === undefined ? null : scenario.boilerEfficiencyLhv*100);
  setValue('max-payback',null);
  const measureFixture=sample === 'turgutlu' ? turgutluMeasures : {};
  for(const measure of MEASURES){const values=measureFixture[measure.id] || {};for(const field of measure.fields)setValue(mid(measure,field.key),values[field.key] ?? null);$(`measure-editor-${measure.id}`).open=!measureFixture[measure.id];}
  selectMeasureTab('condensate');
  setMonitoringState(null); // Tesis değişince önceki tesisin izleme verisi taşınmaz.
  $('demo-notice').hidden=!state.demo;$('data-badge').textContent=state.demo ? 'DEMO VERİ' : 'KULLANICI GİRDİSİ';$('data-badge').className=`tag ${state.demo ? 'amber' : 'neutral'}`;
  for(const name of ['turgutlu','menemen','eksik','blank'])$(`load-${name}`).classList.toggle('active',name === sample);
  $('sample-menu').open = false;
  $('profile-editor').open = false;
  $('scenario-editor').open = false;
  navigate('analiz');
  markDirty(); calculate();
}

function setExtractStatus(message, tone = '') {
  const node = $('extract-status'); node.textContent = message || ''; node.className = `extract-status${tone ? ' ' + tone : ''}`;
}

function clearExtraction() {
  extraction.result = null; $('extract-results').hidden = true; $('extract-results').replaceChildren();
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

async function runExtraction() {
  if (extraction.busy) return;
  const text = $('extract-text').value.trim();
  if (!text && !extraction.file) { setExtractStatus('Önce bir metin yapıştırın, temsili belgeyi yükleyin veya dosya ekleyin.', 'error'); return; }
  extraction.busy = true; clearExtraction();
  const button = $('extract-run'); button.disabled = true; button.textContent = 'Gemini belgeyi okuyor…';
  setExtractStatus('Belge Gemini’ye gönderildi. Değerler, birimler ve kaynak alıntıları çıkarılıyor…');
  try {
    const body = { text: text || null };
    if (extraction.file) body.file = { mimeType: extraction.file.type, name: extraction.file.name, data: await readFileAsBase64(extraction.file) };
    const response = await fetch('./api/extract', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    let data;
    try { data = await response.json(); }
    catch { data = { ok: false, error: response.status === 404 || response.status === 405 ? 'Bu yayında Gemini adımı yok. Alanları elle girebilir veya hazır örnekleri kullanabilirsiniz.' : `Sunucu yanıtı okunamadı (${response.status}).` }; }
    if (!response.ok || !data.ok) throw new Error(data.error || `İstek başarısız (${response.status}).`);
    extraction.result = data; extraction.sample = text === SAMPLE_DOCUMENT.trim() && !extraction.file;
    renderExtraction(data);
  } catch (error) {
    setExtractStatus(`${error.message} Hesaplar ve hazır örnekler bu durumdan etkilenmez.`, 'error');
  } finally {
    extraction.busy = false; button.disabled = false; button.textContent = 'Gemini ile alanları çıkar';
  }
}

function groundBadge(field) {
  if (field.kind === 'confirmation') return element('span', 'tag amber', 'Onay sizde');
  if (field.kind === 'suggestion') return element('span', 'tag amber', 'Öneri · doğrulayın');
  if (field.grounded === true) return element('span', 'tag green', '✓ Metinde bulundu');
  if (field.grounded === false) return element('span', 'tag amber', '⚠ Bulunamadı');
  return element('span', 'tag neutral', 'Belgeyle karşılaştırın');
}

function renderExtraction(data) {
  const root = $('extract-results'); root.replaceChildren(); root.hidden = false;
  const fields = data.fields || [];
  const verified = fields.filter(field => field.grounded === true).length;
  const confirmations = fields.filter(field => field.kind === 'confirmation' || field.kind === 'suggestion').length;
  setExtractStatus(`Gemini${data.model ? ` (${data.model})` : ''} ${fields.length} alan önerdi · ${verified} alanın alıntısı metinde doğrulandı · ${confirmations} onay sizde.`, 'ok');
  if (!fields.length) { root.append(element('p', 'muted', 'Belgede forma aktarılabilecek bir değer bulunamadı. Alanları elle girebilirsiniz.')); }
  else {
    const table = element('table', 'extract-table'), thead = element('thead'), head = element('tr');
    for (const title of ['Aktar', 'Alan', 'Önerilen değer', 'Kaynak alıntısı', 'Kontrol']) head.append(element('th', '', title));
    thead.append(head); table.append(thead);
    const tbody = element('tbody');
    for (const field of fields) {
      const row = element('tr', `extract-row ${field.kind}`), pick = element('td', 'extract-pick'), box = element('input');
      box.type = 'checkbox'; box.checked = Boolean(field.preselect); box.dataset.fieldId = field.id; box.setAttribute('aria-label', `${field.label} alanını forma aktar`);
      pick.append(box);
      const label = element('td', 'extract-label', field.label);
      const value = element('td', 'extract-value'); value.append(element('strong', '', field.display));
      if (field.derivation) value.append(element('small', '', field.derivation));
      const quote = element('td', 'extract-quote'); quote.append(field.quote ? element('q', '', field.quote) : element('span', 'muted', 'Belgeden değil; sizin onayınız'));
      if (field.warning) quote.append(element('small', '', field.warning));
      const check = element('td', 'extract-check'); check.append(groundBadge(field));
      row.append(pick, label, value, quote, check); tbody.append(row);
    }
    table.append(tbody);
    const wrap = element('div', 'extract-table-wrap'); wrap.append(table); root.append(wrap);
  }
  if (data.questions?.length) {
    const box = element('div', 'extract-notes'); box.append(element('h3', '', 'Gemini’nin eksik bilgi soruları'));
    const list = element('ul'); data.questions.forEach(question => list.append(element('li', '', question))); box.append(list); root.append(box);
  }
  const notes = [...(data.warnings || [])];
  if (notes.length || data.ignored?.length) {
    const box = element('details', 'input-help extract-ignored'); box.open = notes.length > 0;
    box.append(element('summary', '', `Uyarılar ve kullanılmayan satırlar (${notes.length + (data.ignored?.length || 0)})`));
    const list = element('ul'); notes.forEach(note => list.append(element('li', '', note)));
    (data.ignored || []).forEach(item => list.append(element('li', '', `${item.quote || item.statedValue || item.field} — ${item.reason}`)));
    box.append(list); root.append(box);
  }
  if (fields.length) {
    const bar = element('div', 'extract-apply');
    const factors = element('label', 'check-field'), factorBox = element('input'), copy = element('span', '', 'CO₂ için Task 1 emisyon katsayılarını kullan');
    factorBox.type = 'checkbox'; factorBox.id = 'extract-factors'; copy.append(element('small', '', 'Elektrik 0,474 tCO₂/MWh (ETKB 2022) · doğal gaz 56,1 tCO₂/TJ (IPCC 2006). Resmî raporlama için ayrıca doğrulanmalıdır.'));
    factors.append(factorBox, copy);
    const apply = element('button', 'button primary', 'Seçilen alanları forma aktar →'); apply.type = 'button'; apply.addEventListener('click', applyExtraction);
    bar.append(factors, apply); root.append(bar);
    root.append(element('p', 'field-help', 'İşaretli olmayan hiçbir öneri forma yazılmaz. Onay satırları mühendislik kararıdır; belgeyi okuyarak siz işaretleyin.'));
  }
}

function applyExtraction() {
  if (!extraction.result) return;
  const ids = [...document.querySelectorAll('#extract-results input[data-field-id]:checked')].map(input => input.dataset.fieldId);
  if (!ids.length) { setExtractStatus('Aktarmak için en az bir alan seçin.', 'error'); return; }
  const useFactors = $('extract-factors')?.checked === true;
  const resetFixture = ['turgutlu', 'eksik', 'menemen'].includes(state.sample);
  if (resetFixture) loadSample('blank');
  for (const action of planActions(extraction.result.fields, ids)) {
    if (action.type === 'checkbox') $(action.target).checked = action.value;
    else setValue(action.target, action.value);
  }
  if (useFactors) $('demo-factors').checked = true;
  state.sample = 'extracted'; state.demo = extraction.sample;
  state.provenance = provenanceRecord(extraction.result, ids, extraction.sample);
  for (const name of ['turgutlu', 'menemen', 'eksik', 'blank']) $(`load-${name}`).classList.toggle('active', false);
  $('demo-notice').hidden = !state.demo;
  $('data-badge').textContent = extraction.sample ? 'TEMSİLİ BELGE' : 'BELGEDEN · ONAYLI'; $('data-badge').className = `tag ${extraction.sample ? 'amber' : 'neutral'}`;
  markDirty(); calculate();
  setExtractStatus(`${ids.length} alan forma aktarıldı${resetFixture ? ' (hazır örnek temizlendi)' : ''}. Analiz güncellendi; sonuçlar ve kalan adımlar aşağıda.`, 'ok');
  $('analysis-results').scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function download(kind) {
  if(state.dirty || !state.report)return;
  syncMonitoring(state.report);
  const day=state.report.profile.period.start;
  if(kind === 'csv'){ if(!state.report.portfolio?.count)return; downloadBlob(toCsv(state.report.portfolio),'text/csv;charset=utf-8',`isimercek-onlem-ozeti-${day}.csv`); return; }
  let data;
  if(kind === 'json'){ const { monitoringLines, ...exported } = state.report; data=JSON.stringify(exported,null,2); }
  else data=buildReportText(state.report);
  downloadBlob(data,kind === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8',`isimercek-rapor-${day}.${kind === 'json' ? 'json' : 'txt'}`);
}

function onMonitoringChange() {
  if(!state.dirty && state.report){syncMonitoring(state.report);renderReport(state.report);}
  scheduleAutosave();
}

buildMeasureUi();
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>goTo(button.dataset.view)));
document.querySelector('.brand').addEventListener('click',event=>{event.preventDefault();navigate('analiz');});
for(const form of [$('profile-form'),$('scenario-form'),...document.querySelectorAll('.measure-form')]){form.addEventListener('input',markDirty);form.addEventListener('change',markDirty);form.addEventListener('submit',event=>{event.preventDefault();calculate();});}
$('calculate').addEventListener('click',calculate);
$('profile-form').addEventListener('change',renderMeasureGates);
$('measure-tabs').addEventListener('click',event=>{const tab=event.target.closest('[role=tab]');if(tab){selectMeasureTab(tab.dataset.measure);scheduleAutosave();}});
$('measure-tabs').addEventListener('keydown',onTabKeydown);
for(const type of ['input','change'])document.addEventListener(type,event=>{if(event.target.closest?.('#profile-form, #scenario-form, .measure-form'))scheduleAutosave();});
$('workspace-download').addEventListener('click',downloadWorkspace);
$('workspace-upload').addEventListener('change',uploadWorkspace);
$('workspace-clear').addEventListener('click',()=>{clearWorkspace(storage);setWorkspaceStatus('Tarayıcıdaki kayıt silindi. Sonraki değişiklikte yeniden kaydedilir.');});
for(const name of ['turgutlu','menemen','eksik','blank'])$(`load-${name}`).addEventListener('click',()=>loadSample(name));
$('start-tour').addEventListener('click',()=>{loadSample('turgutlu');state.guided=true;goTo('analiz');});
$('start-own').addEventListener('click',()=>{loadSample('blank');goTo('analiz');});
$('start-extract').addEventListener('click',()=>{loadSample('blank');$('extract-text').value=SAMPLE_DOCUMENT;clearExtraction();$('extract-panel').scrollIntoView({block:'start'});$('extract-run').focus({preventScroll:true});setExtractStatus('Temsili enerji dosyası yüklendi. “Gemini ile alanları çıkar” düğmesine basın.');});
$('extract-sample').addEventListener('click',()=>{$('extract-text').value=SAMPLE_DOCUMENT;clearExtraction();setExtractStatus('Temsili enerji dosyası yüklendi. Gerçek bir işletmeye ait değildir.');});
$('extract-run').addEventListener('click',runExtraction);
$('extract-file').addEventListener('change',event=>{const file=event.target.files?.[0]||null;if(file&&file.size>3*1024*1024){event.target.value='';extraction.file=null;$('extract-file-name').textContent='';setExtractStatus('Dosya en fazla 3 MB olabilir.','error');return;}extraction.file=file;$('extract-file-name').textContent=file?file.name:'';clearExtraction();});
$('download-csv').addEventListener('click',()=>download('csv'));$('portfolio-csv').addEventListener('click',()=>download('csv'));
$('download-json').addEventListener('click',()=>download('json'));$('download-text').addEventListener('click',()=>download('text'));
$('print-report').addEventListener('click',()=>{if(!state.dirty && state.report){navigate('rapor');window.print();}});
mountMonitoring($('monitoring-root'),{getTarget:monitoringTarget,onChange:onMonitoringChange});
loadSample('turgutlu');
$('calculate').disabled=true;$('status').textContent='Yerel model yükleniyor…';
try {
  const response=await fetch('./model.json'); if(!response.ok)throw new Error('Model dosyası yüklenemedi.');state.model=await response.json();$('calculate').disabled=false;calculate();
} catch(error) {$('calculate').disabled=false;calculate();$('status').textContent='Model yüklenemedi; fizik hesapları kullanılabilir. Sıralama için yerel model dosyasını kontrol edin.';}
{
  const saved=loadWorkspace(storage);
  if(saved)showRestoreBanner(saved);
  state.ready=true;
}

/**
 * Çalışma alanı kalıcılığı: saf fonksiyonlar, depolama dışarıdan verilir (localStorage benzeri
 * getItem / setItem / removeItem). Belge metni veya yüklenen dosya burada saklanmaz; yalnız form girdileri.
 */
export const WORKSPACE_KEY = 'isimercek:workspace:v1';
export const WORKSPACE_VERSION = 1;
export const MAX_WORKSPACE_BYTES = 200 * 1024;
const MAX_TEXT = 600;

const isPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const byteLength = text => typeof TextEncoder === 'function' ? new TextEncoder().encode(text).length : text.length;

function pick(source, accept) {
  const out = {};
  if (!isPlain(source)) return out;
  for (const [key, value] of Object.entries(source)) {
    if (key.length > 80 || key === '__proto__') continue;
    if (accept(value)) out[key] = value;
  }
  return out;
}

const MAX_MONITORING_TEXT = 20000;
/** İzleme durumu yalnız bilinen alanlarla ve sınırlı uzunlukta kabul edilir; aksi halde null. */
function normalizeMonitoring(value) {
  if (!isPlain(value)) return null;
  const text = item => typeof item === 'string' && item.length <= MAX_MONITORING_TEXT ? item : '';
  return { carrier: value.carrier === 'electricity' ? 'electricity' : 'gas', baselineText: text(value.baselineText), reportingText: text(value.reportingText) };
}

/** Ham veriyi sürümlü, doğrulanmış çalışma nesnesine çevirir; geçersizse null. */
export function normalizeWorkspace(raw) {
  if (!isPlain(raw) || raw.version !== WORKSPACE_VERSION) return null;
  const fields = pick(raw.fields, value => value === null || typeof value === 'number' && Number.isFinite(value) || typeof value === 'string' && value.length <= MAX_TEXT);
  const selects = pick(raw.selects, value => typeof value === 'string' && value.length <= 80);
  const checkboxes = pick(raw.checkboxes, value => typeof value === 'boolean');
  const savedAt = typeof raw.savedAt === 'string' && Number.isFinite(Date.parse(raw.savedAt)) ? raw.savedAt : null;
  return {
    version: WORKSPACE_VERSION, savedAt, fields, selects, checkboxes,
    activeMeasureTab: typeof raw.activeMeasureTab === 'string' && raw.activeMeasureTab.length <= 40 ? raw.activeMeasureTab : null,
    demo: typeof raw.demo === 'boolean' ? raw.demo : null,
    monitoring: normalizeMonitoring(raw.monitoring)
  };
}

/** Metin (JSON) → çalışma nesnesi; boyut, JSON ve sürüm denetimi. Geçersizse null. */
export function parseWorkspace(text) {
  if (typeof text !== 'string' || !text || byteLength(text) > MAX_WORKSPACE_BYTES) return null;
  try { return normalizeWorkspace(JSON.parse(text)); } catch { return null; }
}

/** Kaydedilecek veriden sürümlü JSON metni üretir; çok büyükse null. */
export function serializeWorkspace(data, now = new Date()) {
  const payload = {
    version: WORKSPACE_VERSION, savedAt: now.toISOString(),
    fields: data?.fields ?? {}, selects: data?.selects ?? {}, checkboxes: data?.checkboxes ?? {},
    activeMeasureTab: data?.activeMeasureTab ?? null, demo: typeof data?.demo === 'boolean' ? data.demo : null,
    monitoring: data?.monitoring ?? null
  };
  let text;
  try { text = JSON.stringify(payload); } catch { return null; }
  return byteLength(text) > MAX_WORKSPACE_BYTES ? null : text;
}

/** { ok, reason } döner; depolama yok, dolu veya veri çok büyükse ok=false. */
export function saveWorkspace(storage, data) {
  if (!storage) return { ok: false, reason: 'unavailable' };
  const text = serializeWorkspace(data);
  if (text === null) return { ok: false, reason: 'too_large' };
  try { storage.setItem(WORKSPACE_KEY, text); return { ok: true, reason: null }; }
  catch { return { ok: false, reason: 'unavailable' }; }
}

/** Kayıtlı çalışmayı döndürür; yoksa, bozuksa veya sürüm uyuşmuyorsa null. */
export function loadWorkspace(storage) {
  if (!storage) return null;
  try { return parseWorkspace(storage.getItem(WORKSPACE_KEY)); } catch { return null; }
}

export function clearWorkspace(storage) {
  if (!storage) return false;
  try { storage.removeItem(WORKSPACE_KEY); return true; } catch { return false; }
}

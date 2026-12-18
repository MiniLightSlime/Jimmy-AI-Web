// Settings storage owns defaults, validation, migrations, and safe persistence.
// UI rendering and runtime application stay in main.js and feature controllers.
export const DIAGNOSTICS_STORAGE_KEY = "jimmyRuntimeDiagnosticsEnabled";
export const PERFORMANCE_STORAGE_KEY = "jimmyPerformanceSettings";
export const GENERATION_STORAGE_KEY = "jimmyGenerationSettingsByModel";
export const CODING_SETTINGS_STORAGE_KEY = "jimmyCodingSettings";
const GPU_DEFAULT_MIGRATION_KEY = "jimmyGpuDefaultMigrationV043";
export const DEFAULT_GENERATION_SETTINGS = Object.freeze({ temperature: 0.7, topK: 40, topP: 0.9, repeatPenalty: 1.05 });

export function clampInteger(value, minimum, maximum, fallback) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}
export function clampNumber(value, minimum, maximum, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}
function readStoredJson(key) {
  try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
}
export function readDiagnosticsPreference() {
  try { return localStorage.getItem(DIAGNOSTICS_STORAGE_KEY) === "true"; } catch { return false; }
}
export function saveDiagnosticsPreference(enabled) {
  try { localStorage.setItem(DIAGNOSTICS_STORAGE_KEY, String(Boolean(enabled))); } catch {
    // Diagnostics remain available for this page session.
  }
}
export function readPerformanceSettings() {
  const defaults = { mode: "balanced", useGPU: false, memoryOverrideEnabled: false, memoryOverrideGB: 32, contextTarget: 4096, batchTarget: 128 };
  const saved = readStoredJson(PERFORMANCE_STORAGE_KEY);
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return defaults;
  return {
    mode: ["conservative", "balanced", "performance"].includes(saved.mode) ? saved.mode : defaults.mode,
    useGPU: typeof saved.useGPU === "boolean" ? saved.useGPU : defaults.useGPU,
    memoryOverrideEnabled: saved.memoryOverrideEnabled === true,
    memoryOverrideGB: clampInteger(saved.memoryOverrideGB, 1, 256, defaults.memoryOverrideGB),
    contextTarget: [1024, 2048, 4096].includes(Number(saved.contextTarget)) ? Number(saved.contextTarget) : defaults.contextTarget,
    batchTarget: [64, 128, 256].includes(Number(saved.batchTarget)) ? Number(saved.batchTarget) : defaults.batchTarget
  };
}
export function migrateGpuPreferenceToCpuDefault(settings) {
  try {
    if (localStorage.getItem(GPU_DEFAULT_MIGRATION_KEY) === "complete") return settings;
    settings.useGPU = false;
    localStorage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify(settings));
    localStorage.setItem(GPU_DEFAULT_MIGRATION_KEY, "complete");
  } catch {
    settings.useGPU = false;
  }
  return settings;
}
export function savePerformanceSettings(settings) {
  try { localStorage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify({ ...settings,
    contextTarget: [1024, 2048, 4096].includes(Number(settings?.contextTarget)) ? Number(settings.contextTarget) : 4096,
    batchTarget: [64, 128, 256].includes(Number(settings?.batchTarget)) ? Number(settings.batchTarget) : 128
  })); } catch {
    // Settings still work for this page session if local storage is unavailable.
  }
}
export function readGenerationSettingsByModel() {
  const saved = readStoredJson(GENERATION_STORAGE_KEY);
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}
export function saveGenerationSettingsByModel(settingsByModel) {
  try { localStorage.setItem(GENERATION_STORAGE_KEY, JSON.stringify(settingsByModel)); } catch {
    // Generation settings remain active for this page session.
  }
}
export function readCodingSettings() {
  const defaults = { temperature: 0.3, autoContinue: true, fullReview: false, profile: "balanced" };
  const saved = readStoredJson(CODING_SETTINGS_STORAGE_KEY);
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return defaults;
  return {
    temperature: clampNumber(saved.temperature, 0, 1, defaults.temperature),
    autoContinue: typeof saved.autoContinue === "boolean" ? saved.autoContinue : defaults.autoContinue,
    fullReview: typeof saved.fullReview === "boolean" ? saved.fullReview : defaults.fullReview,
    profile: ["quick", "balanced", "thorough"].includes(saved.profile) ? saved.profile : defaults.profile
  };
}
export function saveCodingSettings(settings) {
  try { localStorage.setItem(CODING_SETTINGS_STORAGE_KEY, JSON.stringify({ ...settings, profile: ["quick", "balanced", "thorough"].includes(settings?.profile) ? settings.profile : "balanced" })); } catch {
    // Coding settings remain active for this page session.
  }
}

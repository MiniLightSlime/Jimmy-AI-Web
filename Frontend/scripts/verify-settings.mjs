import assert from "node:assert/strict";
import {
  clampInteger,
  clampNumber,
  migrateGpuPreferenceToCpuDefault,
  readCodingSettings,
  readDiagnosticsPreference,
  readGenerationSettingsByModel,
  readPerformanceSettings,
  saveCodingSettings,
  saveDiagnosticsPreference,
  saveGenerationSettingsByModel,
  savePerformanceSettings
} from "../src/settings-storage.js";
import {
  applyCrystalTheme,
  readCrystalTheme,
  saveCrystalTheme
} from "../src/theme.js";

const values = new Map();
globalThis.localStorage = {
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { values.set(key, String(value)); }
};

assert.equal(clampInteger("12", 1, 10, 5), 10);
assert.equal(clampInteger("invalid", 1, 10, 5), 5);
assert.equal(clampNumber("0.75", 0, 1, 0.3), 0.75);
assert.equal(clampNumber("invalid", 0, 1, 0.3), 0.3);

assert.deepEqual(readPerformanceSettings(), {
  mode: "balanced", useGPU: false, memoryOverrideEnabled: false, memoryOverrideGB: 32, contextTarget: 4096, batchTarget: 128
});
values.set("jimmyPerformanceSettings", JSON.stringify({
  mode: "unknown", useGPU: true, memoryOverrideEnabled: true, memoryOverrideGB: 512, contextTarget: 8192
}));
const performance = readPerformanceSettings();
assert.deepEqual(performance, {
  mode: "balanced", useGPU: true, memoryOverrideEnabled: true, memoryOverrideGB: 256, contextTarget: 4096, batchTarget: 128
});
migrateGpuPreferenceToCpuDefault(performance);
assert.equal(performance.useGPU, false);
assert.equal(JSON.parse(values.get("jimmyPerformanceSettings")).useGPU, false);
values.set("jimmyPerformanceSettings", JSON.stringify({ mode: "balanced", contextTarget: 4096 }));
assert.equal(readPerformanceSettings().contextTarget, 4096,
  "The context target should persist across sessions.");
values.set("jimmyPerformanceSettings", JSON.stringify({ contextTarget: 2048, batchTarget: 256 }));
assert.deepEqual(readPerformanceSettings(), {
  mode: "balanced", useGPU: false, memoryOverrideEnabled: false, memoryOverrideGB: 32, contextTarget: 2048, batchTarget: 256
}, "Context and batch targets should be restored from local settings.");

values.set("jimmyGenerationSettingsByModel", JSON.stringify({ modelA: { temperature: 0.4 } }));
assert.deepEqual(readGenerationSettingsByModel(), { modelA: { temperature: 0.4 } });
saveGenerationSettingsByModel({ modelB: { topK: 20 } });
assert.deepEqual(JSON.parse(values.get("jimmyGenerationSettingsByModel")), { modelB: { topK: 20 } });

assert.deepEqual(readCodingSettings(), { temperature: 0.3, autoContinue: true, fullReview: false, profile: "balanced" });
values.set("jimmyCodingSettings", JSON.stringify({
  temperature: 3, autoContinue: false
}));
assert.deepEqual(readCodingSettings(), { temperature: 1, autoContinue: false, fullReview: false, profile: "balanced" },
  "Coding settings should contain only supported preferences.");
values.set("jimmyCodingSettings", JSON.stringify({ temperature: 0.2, autoContinue: false }));
assert.deepEqual(readCodingSettings(), { temperature: 0.2, autoContinue: false, fullReview: false, profile: "balanced" });
values.set("jimmyCodingSettings", JSON.stringify({ temperature: 0.2, autoContinue: true, fullReview: true, profile: "balanced" }));
assert.deepEqual(readCodingSettings(), { temperature: 0.2, autoContinue: true, fullReview: true, profile: "balanced" });
values.set("jimmyCodingSettings", JSON.stringify({ temperature: 0.2, autoContinue: true, fullReview: true }));
assert.deepEqual(readCodingSettings(), { temperature: 0.2, autoContinue: true, fullReview: true, profile: "balanced" });
values.set("jimmyCodingSettings", JSON.stringify({ profile: "thorough" }));
assert.equal(readCodingSettings().profile, "thorough");
values.set("jimmyCodingSettings", JSON.stringify({ profile: "unknown" }));
assert.equal(readCodingSettings().profile, "balanced", "Unknown workflow profiles should safely fall back to Balanced.");
saveCodingSettings({ temperature: 0.2, autoContinue: true, fullReview: false });
assert.deepEqual(JSON.parse(values.get("jimmyCodingSettings")), {
  temperature: 0.2, autoContinue: true, fullReview: false, profile: "balanced"
});

assert.equal(readDiagnosticsPreference(), false);
saveDiagnosticsPreference(true);
assert.equal(readDiagnosticsPreference(), true);
savePerformanceSettings({ mode: "performance" });
assert.deepEqual(JSON.parse(values.get("jimmyPerformanceSettings")), { mode: "performance", contextTarget: 4096, batchTarget: 128 });

assert.equal(readCrystalTheme(), "amethyst");
assert.equal(saveCrystalTheme("sapphire"), "sapphire");
assert.equal(readCrystalTheme(), "sapphire");
assert.equal(saveCrystalTheme("not-a-theme"), "amethyst");
assert.equal(readCrystalTheme(), "amethyst");

const styleValues = new Map();
globalThis.document = {
  documentElement: {
    dataset: {},
    style: { setProperty(key, value) { styleValues.set(key, value); } }
  }
};
applyCrystalTheme("sapphire");
assert.equal(document.documentElement.dataset.crystal, "sapphire");
assert.equal(styleValues.get("--crystal"), "#5f9af0");
assert.equal(styleValues.get("--crystal-gradient-start"), "#3a6eae");

console.log("Settings and theme verification passed.");

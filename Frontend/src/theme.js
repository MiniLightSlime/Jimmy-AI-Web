// Crystal theme definitions and persistence are kept separate from UI orchestration.
export const CRYSTAL_THEMES = Object.freeze({
  quartz: { name: "quartz", accent: "#aebbd0", bright: "#e8eef8", deep: "#3c4b62", rgb: "174, 187, 208", gradientStart: "#71829c" },
  amethyst: { name: "amethyst", accent: "#a987e8", bright: "#e4d5ff", deep: "#4b3675", rgb: "169, 135, 232", gradientStart: "#7655ad" },
  sapphire: { name: "sapphire", accent: "#5f9af0", bright: "#c5dcff", deep: "#244c84", rgb: "95, 154, 240", gradientStart: "#3a6eae" },
  topaz: { name: "topaz", accent: "#e4ae55", bright: "#ffe0a0", deep: "#70501f", rgb: "228, 174, 85", gradientStart: "#996722" },
  emerald: { name: "emerald", accent: "#56c58b", bright: "#b7f0cd", deep: "#235b42", rgb: "86, 197, 139", gradientStart: "#347c59" },
  ruby: { name: "ruby", accent: "#e96a7e", bright: "#ffc1cb", deep: "#733143", rgb: "233, 106, 126", gradientStart: "#a14156" }
});
const CRYSTAL_THEME_STORAGE_KEY = "jimmyCrystalTheme";
export function readCrystalTheme() {
  try {
    const saved = localStorage.getItem(CRYSTAL_THEME_STORAGE_KEY);
    return Object.hasOwn(CRYSTAL_THEMES, saved) ? saved : "amethyst";
  } catch {
    return "amethyst";
  }
}
export function saveCrystalTheme(themeName) {
  const selectedTheme = Object.hasOwn(CRYSTAL_THEMES, themeName) ? themeName : "amethyst";
  try { localStorage.setItem(CRYSTAL_THEME_STORAGE_KEY, selectedTheme); } catch {
    // The selected theme remains active for this page session.
  }
  return selectedTheme;
}
export function applyCrystalTheme(themeName) {
  const theme = CRYSTAL_THEMES[themeName] || CRYSTAL_THEMES.amethyst;
  const root = document.documentElement;
  root.dataset.crystal = theme.name;
  root.style.setProperty("--crystal", theme.accent);
  root.style.setProperty("--crystal-bright", theme.bright);
  root.style.setProperty("--crystal-deep", theme.deep);
  root.style.setProperty("--crystal-rgb", theme.rgb);
  root.style.setProperty("--crystal-gradient-start", theme.gradientStart);
}

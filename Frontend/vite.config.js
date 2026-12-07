import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version: packageVersion } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const version = process.env.JIMMY_APP_VERSION || packageVersion;

if (!/^\d+\.\d+\.\d+(?:\.patch[1-9]\d*)?$/.test(version)) {
  throw new Error("JIMMY_APP_VERSION must be a semantic app version with an optional .patchN suffix.");
}

export default defineConfig({
  plugins: [{
    name: "jimmy-app-version",
    transformIndexHtml(html) {
      return html.replaceAll("%APP_VERSION%", version);
    }
  }],
  base: "./",
  publicDir: "public",
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
});

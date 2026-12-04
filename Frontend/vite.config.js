import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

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

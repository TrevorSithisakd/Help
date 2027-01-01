import { defineConfig } from "vite";

/** One plain script, which scripts/android.mjs puts in the phone app. */
export default defineConfig({
  define: { "process.env.NODE_ENV": '"production"' },
  build: { target: "es2022", outDir: "dist-background", lib: { entry: "src/background.ts", formats: ["iife"], name: "background", fileName: () => "background.js" } },
});

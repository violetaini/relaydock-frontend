import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const apiContract = 4;

export default defineConfig({
  plugins: [
    react(),
    {
      name: "relaydock-release-metadata",
      apply: "build",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "relaydock-release.json",
          source: JSON.stringify({ schema: 1, release_id: `v${version}`, api_contract: apiContract }, null, 2) + "\n",
        });
      },
    },
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:12889",
    },
  },
  test: {
    pool: "vmThreads",
    environment: "jsdom",
    setupFiles: "./src/test-setup.ts",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});

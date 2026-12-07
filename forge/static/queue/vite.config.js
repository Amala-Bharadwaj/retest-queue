import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const devBridge = fileURLToPath(new URL("./src/dev-bridge.js", import.meta.url));

export default defineConfig(({ command, mode }) => {
  const demo = mode === "demo";
  return {
    plugins: [react(), tailwindcss()],
    base: "./",
    build: demo ? { outDir: "../../../docs", emptyOutDir: false } : { outDir: "build" },
    resolve: command === "serve" || demo ? { alias: { "@forge/bridge": devBridge } } : {},
  };
});

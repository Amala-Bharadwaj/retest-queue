import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: "./",
  build: { outDir: "build" },
  resolve: command === "serve" ? { alias: { "@forge/bridge": "/src/dev-bridge.js" } } : {},
}));

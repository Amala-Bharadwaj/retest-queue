import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  resolve: { dedupe: ["react", "react-dom"] },
  build: {
    outDir: "../docs",
    emptyOutDir: true,
    rollupOptions: { input: "deck.html" },
  },
});

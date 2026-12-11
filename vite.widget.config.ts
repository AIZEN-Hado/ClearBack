import { defineConfig } from "vite";

// Builds the embeddable widget as one self-contained script: dist/widget.js
export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: false,
    lib: { entry: "src/widget/embed.ts", name: "ClearbackWidget", formats: ["iife"], fileName: () => "widget.js" },
  },
});

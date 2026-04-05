import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  },
  server: {
    host: host || false,
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/target/**"]
    }
  },
  clearScreen: false,
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: ["es2022", "chrome115", "safari15"],
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("pptxgenjs") || id.includes("/src/ppt/")) {
            return "pptx";
          }

          if (id.includes("/src/drawio/")) {
            return "drawio";
          }

          if (id.includes("simple-mind-map") || id.includes("/src/mindmap/")) {
            return "mindmap";
          }

          if (
            id.includes("/src/stores/ai.ts") ||
            id.includes("/src/services/aiService") ||
            id.includes("/src/ai-utils.js")
          ) {
            return "ai";
          }

          return undefined;
        }
      }
    }
  }
});

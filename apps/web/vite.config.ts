import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

const apiTarget = process.env.VITE_API_PROXY_TARGET ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    // Rudra-specific default so we don't collide with other local Vite apps on 5173.
    port: Number(process.env.WEB_PORT ?? 5177),
    proxy: {
      // Dev proxy so the SPA can call the gateway on a single origin (Level 15 §6).
      "/api": { target: apiTarget, changeOrigin: true },
    },
  },
});
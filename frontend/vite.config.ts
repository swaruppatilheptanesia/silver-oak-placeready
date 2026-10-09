import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// PlaceReady web console (TPO / Admin / Faculty). Shares the portal's backend.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiBaseUrl = env.VITE_API_BASE_URL || "http://localhost:3000/api";
  let backendTarget = "http://localhost:3000";
  try {
    backendTarget = new URL(apiBaseUrl).origin;
  } catch {
    backendTarget = "http://localhost:3000";
  }

  return {
    server: {
      host: "::",
      port: 5174,
      proxy: {
        "/api": { target: backendTarget, changeOrigin: true },
        "/uploads": { target: backendTarget, changeOrigin: true },
      },
    },
    plugins: [react()],
    resolve: {
      alias: { "@": path.resolve(__dirname, "./src") },
    },
  };
});

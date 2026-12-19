import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  // VITE_API_URL comes from .env.development (localhost) or .env.production (Render)
  const env = loadEnv(mode, process.cwd(), "");
  const apiUrl = env.VITE_API_URL || "https://ssinternsbacknedv2.onrender.com";

  return {
    plugins: [react()],

    // Dev proxy for any relative /api request → same backend as VITE_API_URL
    server: {
      proxy: {
        "/api": {
          target: apiUrl,
          changeOrigin: true,
          secure: false,
        },
      },
    },

    // Important for fixing MIME errors on production hosting
    build: {
      outDir: "dist",
      assetsDir: "assets",
    },

    // Important when deploying to cPanel / Render static hosting
    resolve: {
      alias: {
        "@": "/src",
      },
    },
  };
});

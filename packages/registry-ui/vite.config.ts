import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
  },
  server: {
    // used only for `vite` dev; the built app is served by the Express server.
    proxy: {
      "/api": "http://localhost:4000",
    },
  },
});

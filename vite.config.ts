import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  // `pnpm dev:web` neben dem laufenden Server: Spielverbindung durchreichen.
  server: { host: true, proxy: { "/ws": { target: "ws://localhost:3000", ws: true } } },
});

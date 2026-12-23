import { defineConfig } from "vitest/config";

// Eigene Datei, damit die Tests nicht die Vite-Einstellungen der Oberfläche (root: web) erben.
// Die Tests laufen mit erfundenen Regeldaten: die echten gehören nicht ins Repo.
export default defineConfig({ test: { include: ["src/**/*.test.ts"], setupFiles: ["src/regeln/testregelwerk.ts"] } });

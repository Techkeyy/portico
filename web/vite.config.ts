import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Tests run as if the contract were deployed at the Circle messenger's id (any valid C address).
  test: { include: ["test/**/*.test.ts"], env: { VITE_PORTICO: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP" } },
} as never);

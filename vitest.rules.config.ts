import { defineConfig } from "vitest/config";

// Firestore security-rule tests. They need the emulators running: use `npm run test:rules`.
export default defineConfig({
  test: { include: ["src/**/*.emulator.ts"], testTimeout: 20000 },
});

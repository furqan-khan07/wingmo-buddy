/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// `npm run preview` serves the build with the same security headers as Firebase Hosting,
// so the Content-Security-Policy gets tested before it ships.
const hosting = JSON.parse(readFileSync(new URL("./firebase.json", import.meta.url), "utf8")).hosting;
const prodHeaders: Record<string, string> = Object.fromEntries(
  hosting.headers.find((h: { source: string }) => h.source === "**").headers.map((h: { key: string; value: string }) => [h.key, h.value]),
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  preview: { headers: prodHeaders },
  test: {
    include: ["src/**/*.test.ts"],
  },
});

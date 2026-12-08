import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The GitHub Pages workflow sets GITHUB_PAGES=true so built asset URLs are
// prefixed with the repo name; everywhere else (local dev, vite preview,
// `pnpm build` bundle-size checks) the app is served from "/".
const base = process.env.GITHUB_PAGES === "true" ? "/soroclear/" : "/";

export default defineConfig({
  plugins: [react()],
  base,
});

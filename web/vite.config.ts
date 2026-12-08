import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { execSync } from "child_process";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** "v0.10-3-gc2b485b" -> "v0.10+3 (c2b485b)"; CI passes VITE_APP_VERSION, local builds ask git. */
function appVersion() {
  let d = process.env.VITE_APP_VERSION;
  if (!d) { try { d = execSync("git describe --tags --long --always", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { d = "dev"; } }
  const m = /^(.*)-(\d+)-g([0-9a-f]+)$/.exec(d);
  if (!m) return d;
  return m[2] === "0" ? `${m[1]} (${m[3]})` : `${m[1]}+${m[2]} (${m[3]})`;
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});

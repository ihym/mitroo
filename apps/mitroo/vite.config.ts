import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins, type Plugin } from "vite-plus";
import { viteSingleFile } from "vite-plugin-singlefile";

const LICENCES = "THIRD-PARTY-LICENSES.md";

/** Adds the packages whose CSS is inlined; Vite lists only bundled scripts. */
function cssLicences(): Plugin {
  const files = {
    tailwindcss: "LICENSE",
    "tw-animate-css": "LICENSE",
    shadcn: "LICENSE.md",
  };
  return {
    name: "mitroo:css-licences",
    apply: "build",
    async writeBundle({ dir }) {
      for (const [name, file] of Object.entries(files)) {
        const folder = join(import.meta.dirname, "node_modules", name);
        const text = await readFile(join(folder, file), "utf8");
        await appendFile(join(dir!, LICENCES), `\n## ${name}\n\n${text}`);
      }
    },
  };
}

// Builds the widget into dist/widget.html. Hosts render it in a sandboxed
// iframe that may load nothing else, so every script and style is inlined.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: lazyPlugins(() => [
    tailwindcss(),
    viteReact(),
    viteSingleFile(),
    cssLicences(),
  ]),
  build: {
    outDir: "dist",
    // The widget carries React and others inside it, and their licences ask
    // for their notices to travel along.
    license: { fileName: LICENCES },
    rolldownOptions: { input: "widget.html" },
  },
});

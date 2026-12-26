import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";
import { viteSingleFile } from "vite-plugin-singlefile";

// Builds the widget into dist/widget.html. Hosts render it in a sandboxed
// iframe that may load nothing else, so every script and style is inlined.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: lazyPlugins(() => [tailwindcss(), viteReact(), viteSingleFile()]),
  build: {
    outDir: "dist",
    rolldownOptions: { input: "widget.html" },
  },
});

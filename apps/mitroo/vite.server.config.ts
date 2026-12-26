import { defineConfig } from "vite-plus";

// Builds the server into dist/server/mitroo.js, the package's `mitroo`
// command. Workspace packages such as @mitroo/sources are bundled in; npm
// dependencies stay external and install with the package.
export default defineConfig({
  build: {
    ssr: "src/server/main.ts",
    outDir: "dist/server",
    target: "node22",
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        entryFileNames: "mitroo.js",
        banner: "#!/usr/bin/env node",
      },
    },
  },
});

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { defineConfig, type Plugin } from "vite-plus";
import { createAadeClient } from "../../packages/sources/src/aade";

const OUTPUT = ".vercel/output";

// Builds the hosted mitroo (src/server/hosted.ts) in the layout Vercel
// deploys as it is: https://vercel.com/docs/build-output-api. Everything is
// bundled in, and the widget, built before it, is copied beside it.
export default defineConfig({
  plugins: [vercelOutput()],
  ssr: { noExternal: true },
  build: {
    ssr: "src/server/hosted.ts",
    outDir: `${OUTPUT}/functions/mcp.func`,
    target: "node24",
    emptyOutDir: true,
    rolldownOptions: { output: { entryFileNames: "index.mjs" } },
  },
});

function vercelOutput(): Plugin {
  return {
    name: "mitroo:vercel-output",
    async generateBundle() {
      const emit = (fileName: string, source: string) =>
        this.emitFile({ type: "asset", fileName, source });
      emit("widget.html", await readFile("dist/widget.html", "utf8"));
      // ΑΑΔΕ answers HTTP 403 to Vercel (checked 31 December 2026), and
      // publishes about once a year, so the build brings the list. It fails
      // without one: run it from a computer ΑΑΔΕ answers.
      const list = await createAadeClient().getDebtorList();
      emit(
        "debtors.json",
        JSON.stringify({ ...list, debtors: [...list.debtors] }),
      );
      emit("package.json", JSON.stringify({ type: "module" }));
      emit(
        ".vc-config.json",
        JSON.stringify({
          runtime: "nodejs24.x",
          handler: "index.mjs",
          launcherType: "Nodejs",
          supportsResponseStreaming: true,
          // Searches wait up to 40 seconds for a register.
          maxDuration: 120,
          // Frankfurt, near the registers and the database.
          regions: ["fra1"],
        }),
      );
    },
    async closeBundle() {
      await mkdir(OUTPUT, { recursive: true });
      await writeFile(
        `${OUTPUT}/config.json`,
        JSON.stringify({
          version: 3,
          routes: [
            {
              src: "/",
              status: 307,
              headers: {
                location: "https://github.com/potmlabs/mitroo#readme",
              },
            },
          ],
        }),
      );
    },
  };
}

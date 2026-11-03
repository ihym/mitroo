import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col justify-center gap-2 p-6">
      <h1 className="text-2xl font-semibold">mitroo</h1>
      <p className="text-muted-foreground">
        Greek company data from public registers: GEMI, KIMDIS and Diavgeia.
      </p>
    </main>
  );
}

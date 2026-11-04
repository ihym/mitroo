// Serves the fake GEMI over HTTP for previews without a key:
//
//   pnpm fake-gemi                     on http://127.0.0.1:4010
//   GEMI_API_KEY=fake GEMI_BASE_URL=http://127.0.0.1:4010/api/opendata/v1 pnpm start

import { createServer } from "node:http";
import { fakeGemi } from "../src/server/fake-gemi";

const port = Number(process.env.PORT ?? 4010);

createServer(async (req, res) => {
  const response = await fakeGemi(`http://127.0.0.1:${port}${req.url}`, {
    headers: req.headers as Record<string, string>,
  });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
}).listen(port, "127.0.0.1", () => {
  console.error(`Fake GEMI on http://127.0.0.1:${port}/api/opendata/v1`);
});

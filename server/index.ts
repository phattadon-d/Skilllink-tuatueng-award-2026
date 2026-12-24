import "dotenv/config";
import express from "express";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createAwardsApp } from "./app.ts";

const { values } = parseArgs({
  options: { dev: { type: "boolean" }, hostname: { type: "string" }, port: { type: "string" } },
});
const host = values.hostname ?? "127.0.0.1";
const port = Number(values.port ?? process.env.PORT ?? "3000");
const app = createAwardsApp();

if (values.dev) {
  const { createServer } = await import("vite");
  const vite = await createServer({ server: { middlewareMode: true } });
  app.use(vite.middlewares);
} else {
  const dist = fileURLToPath(new URL("../dist/", import.meta.url));
  app.use(express.static(dist, { index: false }));
  app.get(["/", "/scores", "/admin"], (_req, res) => {
    res.sendFile("index.html", { root: dist });
  });
}

const server = app.listen(port, host, () => {
  console.log(`Awards app listening at http://${host}:${port}`);
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close(() => process.exit(0)));
}

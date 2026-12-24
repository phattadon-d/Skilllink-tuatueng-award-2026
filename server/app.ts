import express from "express";
import { awardsRouter } from "./controller.ts";
import { managementRouter } from "./management.ts";
import { safeErrors } from "./http.ts";

export function createAwardsApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set({
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "X-Robots-Tag": "noindex, nofollow",
    });
    next();
  });

  const api = express.Router();
  api.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (req.method !== "GET" && req.method !== "HEAD" &&
        (req.get("x-awards-request") !== "1" || req.get("sec-fetch-site") === "cross-site")) {
      res.status(403).json({ code: "REQUEST_DENIED" });
      return;
    }
    next();
  });
  api.use("/admin/photo", express.raw({ type: "application/octet-stream", limit: "4mb" }));
  api.use(express.json());
  api.use(awardsRouter);
  api.use("/admin", managementRouter);
  api.use((_req, res) => { res.status(404).json({ code: "REQUEST_FAILED" }); });
  api.use(safeErrors);
  app.use("/api", api);
  return app;
}

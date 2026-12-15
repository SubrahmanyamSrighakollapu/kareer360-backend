import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { ZodError } from "zod";
import { BRAND, VERSIONS } from "./domain.js";
import authRoutes from "./routes/auth.routes.js";
import assessmentsRoutes from "./routes/assessments.routes.js";
import memberRoutes from "./routes/member.routes.js";
import counsellorRoutes from "./routes/counsellor.routes.js";
import partnerRoutes from "./routes/partner.routes.js";
import adminRoutes from "./routes/admin.routes.js";

export function createApp() {
  const app = express();
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: process.env.FRONTEND_URL || "http://localhost:3000",
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      brand: BRAND.name,
      tagline: BRAND.tagline,
      storage: "persistent-dev-store",
      versions: VERSIONS,
    });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api", assessmentsRoutes);
  app.use("/api/member", memberRoutes);
  app.use("/api/counsellor", counsellorRoutes);
  app.use("/api/partner", partnerRoutes);
  app.use("/api/admin", adminRoutes);

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err instanceof ZodError) {
        return res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Please check the submitted information",
            details: err.flatten(),
          },
        });
      }
      console.error(err);
      res.status(500).json({
        error: {
          code: "INTERNAL_ERROR",
          message: "Something went wrong. Your saved progress is safe.",
        },
      });
    },
  );

  return app;
}

const isDirectRun =
  process.argv[1]?.endsWith("server.ts") || process.argv[1]?.endsWith("server.js");

if (isDirectRun) {
  const port = Number(process.env.PORT || 4000);
  const app = createApp();
  const server = app.listen(port, "127.0.0.1", () => {
    console.log(`Disha360 API listening on 127.0.0.1:${port}`);
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

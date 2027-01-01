import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { serverConfig } from "./config";
import { setupScheduler } from "./services/scheduler";
import { initializeNotifications } from "./services/notification";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  const server = registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = serverConfig.isDevelopment
      ? err.message || "Internal Server Error"
      : "Internal Server Error"; // Don't expose error details in production

    res.status(status).json({ message });

    if (serverConfig.isDevelopment) {
      console.error(err);
    }
  });

  // Setup Vite in development and serve static files in production
  if (serverConfig.isDevelopment) {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // Use the port from config
  server.listen(serverConfig.port, process.env.HOST || (serverConfig.isDevelopment ? "127.0.0.1" : "0.0.0.0"), async () => {
    log(
      `Server running in ${serverConfig.isDevelopment ? "development" : "production"} mode`,
    );
    log(`Listening on port ${serverConfig.port}`);

    // Initialize the notification system
    await initializeNotifications();

    // Initialize the scheduler for automated tasks
    setupScheduler();
  });
})().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});

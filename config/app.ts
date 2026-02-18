import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { errorHandler, notFound } from "../middleware/errorHandler";
import { routes } from "../routes";
import { createController } from "express-extract-routes";
import { setupSwagger } from "./swagger";
import { apiLimiter, authLimiter, passwordResetLimiter } from "../middleware/rateLimiter";

export const createApp = (): express.Application => {
  const app = express();
  app.set("trust proxy", 1);

  // Manual CORS headers - no CORS package
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.header('Access-Control-Allow-Credentials', 'true');

    // Handle preflight
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  // Middleware
  app.use(helmet());
  app.use(morgan("dev"));
  app.use(express.json({ limit: '10mb' })); // Prevent DoS via large payloads
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Apply general rate limiter to all API routes
  app.use('/api/', apiLimiter);

  // Ensure DB is connected for every request
  // This is crucial for serverless environments (Vercel)
  const { dbConnection } = require("../middleware/dbConnection");
  app.use(dbConnection);

  //Routes
  routes.forEach((route) => {
    console.log(`Mounting route: ${route.method.toUpperCase()} /api${route.path}`);

    // Apply stricter rate limiting to auth endpoints
    const middlewares = [];
    if (route.path.includes('/auth/login') || route.path.includes('/auth/register')) {
      middlewares.push(authLimiter);
    } else if (route.path.includes('/auth/forgot-password') || route.path.includes('/auth/reset-password')) {
      middlewares.push(passwordResetLimiter);
    }

    app[route.method](`/api${route.path}`, ...middlewares, createController(route));
  });

  // Swagger setup
  setupSwagger(app);

  // Error handler
  app.use(notFound);
  app.use(errorHandler);

  // Add explicit root handler for health check
  app.get("/", (_req, res) => {
    res.json({
      status: "success",
      message: "OJT Monitoring System API is running",
      timestamp: new Date().toISOString()
    });
  });

  return app;
};

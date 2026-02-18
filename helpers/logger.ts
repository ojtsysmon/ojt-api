import winston from "winston";

// Purpose: This file is used to create a logger that logs errors and other information to a file and the console.
const isProduction = process.env.NODE_ENV === "production";

export const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    isProduction ? winston.format.json() : winston.format.simple()
  ),
  transports: [
    new winston.transports.Console()
  ],
});

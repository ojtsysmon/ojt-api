import "dotenv/config";
import * as dns from "dns";

// Force use of Google Public DNS to resolve MongoDB Atlas connection issues
try {
  dns.setServers(['8.8.8.8', '8.8.4.4']);
} catch (e) {
  console.error("Failed to set DNS servers:", e);
}

import { createApp } from "./config/app";
import { connectDatabase } from "./config/database";
import { config } from "./config/constants";

import "reflect-metadata";

// Purpose: Start the server

const startServer = async () => {
  try {
    await connectDatabase();

    // Create Express app
    const app = createApp();

    const port = process.env.PORT || config.PORT;

    app.listen(port, () => {
      console.log(`Server is running on port ${port}`);
    });
  } catch (error) {
    console.log("Failed to start server:", error);
    process.exit(1);
  }
};

// Export app for Vercel (serverless)
export default createApp();

// Only listen if run directly (not imported as a module for Vercel)
if (require.main === module) {
  startServer();
}

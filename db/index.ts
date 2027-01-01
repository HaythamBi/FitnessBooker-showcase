import "dotenv/config";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "@db/schema";

// Validate database URL
if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

let db: NeonDatabase<typeof schema>;

// Initialize database connection with proper error handling
try {
  // Configure database connection
  const dbConfig = {
    connection: process.env.DATABASE_URL,
    schema,
    ws: ws,
  };

  // Create database instance
  db = drizzle(dbConfig);

  // Log successful connection
  console.log("Database connection initialized successfully");
} catch (error) {
  console.error("Failed to initialize database connection:", error);
  throw error;
}

// Export the database instance
export { db };

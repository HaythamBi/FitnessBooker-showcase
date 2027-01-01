import dotenv from "dotenv";

// Load environment variables from .env file
dotenv.config();

const isDevelopment = process.env.NODE_ENV !== "production";
const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) {
  throw new Error("SESSION_SECRET must contain at least 32 characters");
}

export const serverConfig = {
  port: parseInt(process.env.PORT || "5000", 10),
  isDevelopment,
  database: {
    url: process.env.DATABASE_URL,
  },
  session: {
    secret: secret,
    secure: !isDevelopment,
  },
  studio: {
    maxSessionsPerWeek: parseInt(process.env.MAX_SESSIONS_PER_WEEK || "3", 10),
    machinesCount: parseInt(process.env.MACHINES_COUNT || "2", 10),
  },
  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID,
    authToken: process.env.TWILIO_AUTH_TOKEN,
    phoneNumber: process.env.TWILIO_PHONE_NUMBER,
  },
};

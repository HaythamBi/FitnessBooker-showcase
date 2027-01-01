import passport from "passport";
import { type Express } from "express";
import session from "express-session";
import createMemoryStore from "memorystore";
import { users } from "@db/schema";
import { db } from "@db";
import { eq } from "drizzle-orm";
import { smsService } from "./services/sms";
import { serverConfig } from "./config";

// Keep authentication secrets out of JSON responses.
export function publicUser<T extends { verificationCode?: unknown; verificationExpiry?: unknown; sessionToken?: unknown; sessionExpiry?: unknown }>(user: T) {
  const { verificationCode, verificationExpiry, sessionToken, sessionExpiry, ...safeUser } = user;
  return safeUser;
}


// extend express user object with our schema
declare global {
  namespace Express {
    interface User {
      id: number;
      name: string;
      phone: string;
      gender: "male" | "female" | "other";
      city: string;
      isAdmin: boolean;
      sessionCount: number;
      sessionsRemaining: number;
      isVerified: boolean;
      verificationCode: string | null;
      verificationExpiry: Date | null;
      lastLoginAt: Date | null;
      lastActiveAt: Date | null;
      sessionToken: string | null;
      sessionExpiry: Date | null;
      whatsappNotifications: boolean;
      notes: string | null;
      loyaltyPoints: number;
      fitnessGoals: string | null;
      preferredWorkoutTime: string | null;
      height: number | null;
      weight: number | null;
      targetWeight: number | null;
      segment: "regular" | "occasional" | "inactive" | "new" | null;
      avatarUrl?: string | null;
      createdAt: Date;
      updatedAt: Date;
    }
  }
}

export function setupAuth(app: Express) {
  const MemoryStore = createMemoryStore(session);
  const sessionSettings: session.SessionOptions = {
    secret: serverConfig.session.secret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    },
    store: new MemoryStore({
      checkPeriod: 86400000, // prune expired entries every 24h
    }),
  };

  if (app.get("env") === "production") {
    app.set("trust proxy", 1);
    sessionSettings.cookie!.secure = true;
  }

  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser(async (id: number, done) => {
    try {
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      done(null, user);
    } catch (err) {
      done(err);
    }
  });

  app.post("/api/login", async (req, res) => {
    try {

      const { phone } = req.body;

      // Validate phone number format
      if (typeof phone !== "string" || !/^\d{10}$/.test(phone)) {

        return res.status(400).send("Phone number must be exactly 10 digits");
      }

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.phone, phone))
        .limit(1);

      console.log("Found user:", user ? "yes" : "no");

      // If user not found, trigger registration flow
      if (!user) {
        console.log("User not found, triggering registration flow");
        return res.json({
          message: "User not found",
          shouldRegister: true,
        });
      }

      // Check if user has any sessions remaining
      if (!user.isAdmin && user.sessionsRemaining <= 0) {

        return res.status(403).json({
          message: "You have no sessions remaining. Please purchase more sessions to continue.",
          friendlyMessage: "You don't have any remaining sessions. Please contact the studio or purchase more sessions to log in.",
          noSessionsRemaining: true,
        });
      }

      // For regular users, generate and send verification code
      console.log("Generating verification code for regular user");
      const verificationCode = smsService.generateVerificationCode();
      const verificationExpiry = smsService.getVerificationExpiry();

      await db
        .update(users)
        .set({
          verificationCode,
          verificationExpiry,
          sessionToken: null,
          sessionExpiry: null,
        })
        .where(eq(users.id, user.id));

      // In development mode, bypass SMS sending
      if (process.env.NODE_ENV === "development" && process.env.ALLOW_INSECURE_DEV_OTP === "true") {
        console.log("Local development OTP generated");
        return res.json({
          message: "Verification code generated (Dev Mode)",
          shouldVerify: true,
          devCode: verificationCode, // Only sent in development mode
        });
      }

      // Add prefix for SMS service
      const formattedPhone = phone;
      const smsSent = await smsService.sendVerificationCode(
        formattedPhone,
        verificationCode,
      );

      if (!smsSent) {
        console.error("Failed to send SMS");
        return res.status(500).send("Failed to send verification code");
      }

      console.log("Verification code sent successfully");
      res.json({
        message: "Verification code sent",
        shouldVerify: true,
      });
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({
        message: error instanceof Error ? error.message : "Login failed",
        friendlyMessage: "Something went wrong. Please try again later."
      });
    }
  });

  app.post("/api/register", async (req, res) => {
    try {

      const { name, phone, gender, city } = req.body;

      // Validate required fields
      if (!name || !phone || !gender || !city) {
        console.log("Missing required fields");
        return res.status(400).json({
          message: "All fields are required",
          friendlyMessage: "Please fill in all required fields"
        });
      }

      // Validate phone number format
      if (typeof phone !== "string" || !/^\d{10}$/.test(phone)) {

        return res.status(400).send("Phone number must be exactly 10 digits");
      }

      // Check if phone already exists
      const [existingUser] = await db
        .select()
        .from(users)
        .where(eq(users.phone, phone))
        .limit(1);

      if (existingUser) {
        console.log("Phone number already exists");
        return res.status(400).json({
          message: "Phone number already registered",
          shouldLogin: true,
        });
      }

      // For regular users, create unverified user and send verification
      const verificationCode = smsService.generateVerificationCode();
      const verificationExpiry = smsService.getVerificationExpiry();

      const [newUser] = await db
        .insert(users)
        .values({
          name,
          phone,
          gender: gender as "male" | "female" | "other",
          city,
          verificationCode,
          verificationExpiry,
          isVerified: false,
          whatsappNotifications: true,
        })
        .returning();

      // In development mode, bypass SMS sending
      if (process.env.NODE_ENV === "development" && process.env.ALLOW_INSECURE_DEV_OTP === "true") {
        console.log("Local development OTP generated");
        return res.json({
          message: "User registered. Verification code generated (Dev Mode)",
          shouldVerify: true,
          devCode: verificationCode, // Only sent in development mode
        });
      }

      // Send verification code in production
      const formattedPhone = phone;
      const smsSent = await smsService.sendVerificationCode(
        formattedPhone,
        verificationCode,
      );

      if (!smsSent) {
        console.error("Failed to send SMS to new user");
        return res.status(207).json({
          message:
            "User created but verification SMS failed. Please try logging in again.",
          userId: newUser.id,
        });
      }

      console.log("New user registered successfully");
      res.json({
        message: "User registered successfully. Verification code sent.",
        shouldVerify: true,
      });
    } catch (error) {
      console.error("Registration error:", error);
      res.status(500).json({
        message: "Registration failed",
        friendlyMessage: "Something went wrong during registration. Please try again later."
      });
    }
  });

  const verificationAttempts = new Map<
    string,
    { count: number; timestamp: number }
  >();
  const MAX_ATTEMPTS = 5;
  const ATTEMPT_WINDOW = 15 * 60 * 1000; // 15 minutes

  app.post("/api/verify", async (req, res) => {
    try {

      const { phone, code } = req.body;

      if (typeof phone !== "string" || !/^\d{10}$/.test(phone) || typeof code !== "string" || !/^\d{6}$/.test(code)) {
        return res.status(400).send("Invalid phone or verification code");
      }

      // Check rate limiting
      const attempts = verificationAttempts.get(phone) || {
        count: 0,
        timestamp: Date.now(),
      };
      if (Date.now() - attempts.timestamp > ATTEMPT_WINDOW) {
        attempts.count = 0;
        attempts.timestamp = Date.now();
      }
      if (attempts.count >= MAX_ATTEMPTS) {
        return res
          .status(429)
          .send("Too many verification attempts. Please try again later.");
      }
      attempts.count++;
      verificationAttempts.set(phone, attempts);

      // Validate phone number format
      if (typeof phone !== "string" || !/^\d{10}$/.test(phone)) {

        return res.status(400).send("Phone number must be exactly 10 digits");
      }

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.phone, phone))
        .limit(1);

      if (!user) {
        console.log("User not found for verification");
        return res.status(400).json({
          message: "User not found",
          friendlyMessage: "We couldn't find an account with this phone number"
        });
      }

      if (!user.verificationCode || !user.verificationExpiry) {
        console.log("No verification code found");
        return res.status(400).json({
          message: "No verification code found",
          friendlyMessage: "Please request a new verification code"
        });
      }

      if (!smsService.isVerificationValid(user.verificationExpiry)) {
        console.log("Verification code expired");
        return res.status(400).json({
          message: "Verification code expired",
          friendlyMessage: "Your verification code has expired. Please request a new one"
        });
      }

      if (user.verificationCode !== code) {
        console.log("Invalid verification code");
        return res.status(400).json({
          message: "Invalid verification code",
          friendlyMessage: "The verification code you entered is incorrect. Please check and try again"
        });
      }

      // Generate session token
      const sessionToken = smsService.generateSessionToken();
      const sessionExpiry = smsService.getSessionExpiry();

      // Update user
      await db
        .update(users)
        .set({
          isVerified: true,
          verificationCode: null,
          verificationExpiry: null,
          sessionToken,
          sessionExpiry,
          lastLoginAt: new Date(),
          lastActiveAt: new Date(),
        })
        .where(eq(users.id, user.id));

      // Log the user in
      req.login(user, (err) => {
        if (err) {
          console.error("User verification login error:", err);
          return res.status(500).send("Error logging in after verification");
        }
        console.log("User verified successfully");
        return res.json({
          message: "Phone verified successfully",
          sessionToken,
        });
      });
    } catch (error) {
      console.error("Verification error:", error);
      res.status(500).json({
        message: "Verification failed",
        friendlyMessage: "Something went wrong during verification. Please try again later."
      });
    }
  });

  // Resend OTP endpoint
  const resendAttempts = new Map<string, { count: number; timestamp: number }>();
  const MAX_RESEND_ATTEMPTS = 3;
  const RESEND_WINDOW = 60 * 60 * 1000; // 1 hour

  app.post("/api/resend-otp", async (req, res) => {
    try {

      const { phone } = req.body;

      if (typeof phone !== "string" || !/^\d{10}$/.test(phone)) {
        console.log("Phone number required for resend");
        return res.status(400).json({
          message: "Phone number is required",
          friendlyMessage: "Please provide a valid phone number"
        });
      }

      // Check rate limiting for resend attempts
      const attempts = resendAttempts.get(phone) || {
        count: 0,
        timestamp: Date.now(),
      };
      
      if (Date.now() - attempts.timestamp > RESEND_WINDOW) {
        attempts.count = 0;
        attempts.timestamp = Date.now();
      }

      if (attempts.count >= MAX_RESEND_ATTEMPTS) {

        return res.status(429).json({
          message: "Too many resend attempts",
          friendlyMessage: "You've requested too many codes. Please wait an hour before trying again."
        });
      }

      // Find user
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.phone, phone))
        .limit(1);

      if (!user) {

        return res.status(404).json({
          message: "User not found",
          friendlyMessage: "We couldn't find an account with this phone number"
        });
      }

      // Note: returning users (isVerified=true) can also resend OTP during login flow
      // Only block if user has no pending verification code at all
      if (user.isVerified && !user.verificationCode && !user.verificationExpiry) {

        return res.status(400).json({
          message: "User already verified",
          friendlyMessage: "This phone number is already verified. Please try logging in again."
        });
      }

      // Generate new verification code
      const verificationCode = smsService.generateVerificationCode();
      const verificationExpiry = smsService.getVerificationExpiry();

      // Update user with new code
      await db
        .update(users)
        .set({
          verificationCode,
          verificationExpiry,
        })
        .where(eq(users.id, user.id));

      // Update resend attempts
      attempts.count++;
      attempts.timestamp = Date.now();
      resendAttempts.set(phone, attempts);

      // In development mode, bypass SMS sending
      if (process.env.NODE_ENV === "development" && process.env.ALLOW_INSECURE_DEV_OTP === "true") {
        console.log("Local development OTP generated");
        return res.json({
          message: "New verification code generated (Dev Mode)",
          friendlyMessage: "A new verification code has been generated",
          devCode: verificationCode,
          remainingAttempts: MAX_RESEND_ATTEMPTS - attempts.count
        });
      }

      // Send verification code in production
      const formattedPhone = phone;
      const smsSent = await smsService.sendVerificationCode(
        formattedPhone,
        verificationCode,
      );

      if (!smsSent) {

        return res.status(500).json({
          message: "Failed to send verification code",
          friendlyMessage: "We couldn't send the verification code. Please try again in a few minutes."
        });
      }

      res.json({
        message: "New verification code sent successfully",
        friendlyMessage: "A new verification code has been sent to your phone",
        remainingAttempts: MAX_RESEND_ATTEMPTS - attempts.count
      });

    } catch (error) {
      console.error("Resend OTP error:", error);
      res.status(500).json({
        message: "Resend failed",
        friendlyMessage: "Something went wrong. Please try again later."
      });
    }
  });

  app.post("/api/logout", (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(401).send("Not logged in");
    }

    const userId = req.user.id;

    // Clear session token
    db.update(users)
      .set({
        sessionToken: null,
        sessionExpiry: null,
      })
      .where(eq(users.id, userId))
      .then(() => {
        req.logout((err) => {
          if (err) {
            console.error("Logout error:", err);
            return res.status(500).send("Logout failed");
          }
          console.log("User logged out successfully");
          res.json({ message: "Logout successful" });
        });
      })
      .catch((error) => {
        console.error("Logout error:", error);
        res.status(500).send("Logout failed");
      });
  });

  app.get("/api/user", async (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(401).send("Not logged in");
    }

    const user = req.user as Express.User;
    if (user.sessionExpiry && new Date(user.sessionExpiry) < new Date()) {
      req.logout((err) => {
        if (err) console.error("Logout error:", err);
      });
      return res.status(401).send("Session expired");
    }

    // Update last active time
    db.update(users)
      .set({ lastActiveAt: new Date() })
      .where(eq(users.id, req.user.id))
      .then(() => {
        res.json(publicUser(user));
      })
      .catch((error) => {
        console.error("Error updating last active time:", error);
        // Still return user data even if updating last active time fails
        res.json(publicUser(user));
      });
  });
}

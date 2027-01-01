import type { Express } from "express";
import { createServer, type Server } from "http";
import { setupAuth, publicUser } from "./auth";
import { db } from "@db";
import {
  bookings,
  studioHours,
  users,
  studioConfig,
  blockedTimeSlots,
  timeSlotRequests,
  payments,
  notificationTemplates,
  notificationSettings,
  notificationHistory,
} from "@db/schema";
import { eq, and, or, gte, count, sql, desc, lt, between, asc, inArray } from "drizzle-orm";
import express from "express";
import { format } from "date-fns";
import { 
  updateStudioConfigSchema, 
  insertPaymentSchema,
  notificationTemplateSchema,
  notificationSettingSchema,
  timeSlotRequestSchema
} from "@db/schema";
import { smsService } from "./services/sms";
import { notificationService } from "./services/notification";
import { timeSlotService, clearStudioConfigCache } from "./services/timeslot";
import { z } from "zod";

// Define AuthUser type for request.user
import type { User } from "@db/schema";

// We need to make the User properties compatible with AuthUser
// in passport.js session serialization
type AuthUser = User & {
  // Express/Passport related session properties
  lastLoginAt?: Date | null;
  lastActiveAt?: Date | null;
};

// Add detailed logging middleware
const logRequest = (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);

  next();
};

export function registerRoutes(app: Express): Server {
  // Add logging middleware
  app.use(logRequest);

  // Setup authentication routes first
  setupAuth(app);

  // Initialize studio configuration if not exists
  app.get("/api/init", async (_req, res) => {
    try {
      // Check if studio config exists
      const config = await db.select().from(studioConfig).limit(1);

      if (config.length === 0) {
        console.log("Initializing studio configuration...");
        await db.insert(studioConfig).values({
          sessionLengthMinutes: 30,
          maxCapacityPerSlot: 2,
          bookingWindowDays: 7,
          maxWaitlistSize: 0,
        });
      }

      // Check if studio hours exist
      const hours = await db.select().from(studioHours);

      if (hours.length === 0) {
        console.log("Initializing studio hours...");
        const defaultHours = [
          { dayOfWeek: 0, openTime: "09:00", closeTime: "17:00" }, // Sunday
          { dayOfWeek: 1, openTime: "08:00", closeTime: "20:00" }, // Monday
          { dayOfWeek: 2, openTime: "08:00", closeTime: "20:00" }, // Tuesday
          { dayOfWeek: 3, openTime: "08:00", closeTime: "20:00" }, // Wednesday
          { dayOfWeek: 4, openTime: "08:00", closeTime: "20:00" }, // Thursday
          { dayOfWeek: 5, openTime: "08:00", closeTime: "20:00" }, // Friday
          { dayOfWeek: 6, openTime: "09:00", closeTime: "17:00" }, // Saturday
        ];

        for (const hour of defaultHours) {
          await db.insert(studioHours).values(hour);
        }
      }

      res.json({ message: "Initialization complete" });
    } catch (error) {
      console.error("Initialization error:", error);
      res.status(500).send("Failed to initialize studio configuration");
    }
  });

  // Studio Configuration Routes
  app.get("/api/studio-config", async (_req, res) => {
    try {
      const config = await db.select().from(studioConfig).limit(1);
      if (!config.length) {
        return res.status(404).send("Studio configuration not found");
      }
      res.json(config[0]);
    } catch (error) {
      console.error("Failed to fetch studio configuration:", error);
      res.status(500).send("Failed to fetch studio configuration");
    }
  });
  app.put("/api/admin/studio-config", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const { maxCapacityPerSlot, maxWaitlistSize } = req.body;
      console.log("Updating config with:", {
        maxCapacityPerSlot,
        maxWaitlistSize,
      });

      // Validate the request body using Zod schema
      const validatedData = updateStudioConfigSchema.safeParse({
        maxCapacityPerSlot,
        maxWaitlistSize,
        expansionTriggerPercentage: req.body.expansionTriggerPercentage,
        expansionHoursIncrement: req.body.expansionHoursIncrement,
      });

      if (!validatedData.success) {
        console.error("Validation error:", validatedData.error);
        return res.status(400).send(validatedData.error.message);
      }

      const updateFields: Record<string, any> = {
          maxCapacityPerSlot: validatedData.data.maxCapacityPerSlot,
          maxWaitlistSize: validatedData.data.maxWaitlistSize,
          expansionTriggerPercentage: validatedData.data.expansionTriggerPercentage,
          expansionHoursIncrement: validatedData.data.expansionHoursIncrement,
          updatedAt: new Date(),
      };
      if (validatedData.data.paymentLink !== undefined) {
        updateFields.paymentLink = validatedData.data.paymentLink;
      }

      const [updatedConfig] = await db
        .update(studioConfig)
        .set(updateFields)
        .returning();

      if (!updatedConfig) {
        return res.status(404).send("Studio configuration not found");
      }

      clearStudioConfigCache();
      console.log("Config updated successfully:", updatedConfig);
      res.json(updatedConfig);
    } catch (error) {
      console.error("Failed to update studio configuration:", error);
      res.status(500).send("Failed to update studio configuration");
    }
  });

  // Profile update endpoint
  app.put("/api/profile", async (req, res) => {
    if (!req.isAuthenticated())
      return res.status(401).send("Not authenticated");

    try {
      const userId = (req.user as AuthUser).id;
      const { name, phone, height, weight, targetWeight, preferredWorkoutTime, fitnessGoals } = req.body;

      const updateData: Record<string, any> = {
        updatedAt: new Date(),
      };

      if (name) updateData.name = name;
      if (phone && phone !== (req.user as AuthUser).phone) {
        return res.status(400).send("Changing the login phone requires verification");
      }
      if (height !== undefined) updateData.height = typeof height === 'string' ? parseInt(height) : height;
      if (weight !== undefined) updateData.weight = typeof weight === 'string' ? parseInt(weight) : weight;
      if (targetWeight !== undefined) updateData.targetWeight = typeof targetWeight === 'string' ? parseInt(targetWeight) : targetWeight;
      if (preferredWorkoutTime !== undefined) updateData.preferredWorkoutTime = preferredWorkoutTime;
      if (fitnessGoals !== undefined) {
        updateData.fitnessGoals = typeof fitnessGoals === 'string' ? fitnessGoals : JSON.stringify(fitnessGoals);
      }

      const [updatedUser] = await db
        .update(users)
        .set(updateData)
        .where(eq(users.id, userId))
        .returning();

      res.json(publicUser(updatedUser));
    } catch (error) {
      console.error("Profile update error:", error);
      res.status(500).send("Failed to update profile");
    }
  });

  // Booking routes
  app.post("/api/bookings", async (req, res) => {
    if (!req.isAuthenticated())
      return res.status(401).send("Not authenticated");

    const { date, timeSlot, status } = req.body;
    const userId = (req.user as AuthUser).id;

    try {
      // Check if slot is blocked
      const [blockedSlot] = await db
        .select()
        .from(blockedTimeSlots)
        .where(
          and(
            eq(blockedTimeSlots.date, new Date(date)),
            eq(blockedTimeSlots.timeSlot, timeSlot),
          ),
        );

      if (blockedSlot) {
        return res.status(400).send("This time slot is blocked");
      }

      // Get studio configuration
      const [config] = await db.select().from(studioConfig).limit(1);

      // Check current bookings and waitlist for this slot
      const [{ activeBookings }] = await db
        .select({
          activeBookings: count(),
        })
        .from(bookings)
        .where(
          and(
            eq(bookings.date, new Date(date)),
            eq(bookings.timeSlot, timeSlot),
            eq(bookings.status, "active"),
          ),
        );

      const [{ waitlistCount }] = await db
        .select({
          waitlistCount: count(),
        })
        .from(bookings)
        .where(
          and(
            eq(bookings.date, new Date(date)),
            eq(bookings.timeSlot, timeSlot),
            eq(bookings.status, "waitlist"),
          ),
        );

      // Validate booking status
      if (status === "active" && activeBookings >= config.maxCapacityPerSlot) {
        return res.status(400).send("Time slot is fully booked");
      }

      if (status === "waitlist" && waitlistCount >= config.maxWaitlistSize) {
        return res.status(400).send("Waitlist is full");
      }

      // For active bookings, check if user has sessions remaining
      if (status === "active") {
        const [currentUser] = await db
          .select()
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        
        if (!currentUser || currentUser.sessionsRemaining <= 0) {
          return res.status(400).send("You don't have any remaining sessions. Please purchase more sessions before booking.");
        }
      }

      // Create booking
      const [booking] = await db
        .insert(bookings)
        .values({
          userId,
          date: new Date(date),
          timeSlot,
          status,
          waitlistPosition: status === "waitlist" ? waitlistCount + 1 : null,
        })
        .returning();

      // For active bookings, deduct from sessionsRemaining
      if (status === "active") {
        const [currentUser] = await db
          .select()
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        
        if (currentUser) {
          await db
            .update(users)
            .set({ 
              sessionsRemaining: Math.max(0, currentUser.sessionsRemaining - 1),
              updatedAt: new Date()
            })
            .where(eq(users.id, userId));
        }
      }

      res.json(booking);
    } catch (error) {
      console.error("Booking error:", error);
      res.status(500).send("Failed to create booking");
    }
  });

  // Weekly schedule endpoint using Smart Time Slot Management Algorithm
  app.get("/api/bookings/weekly", async (req, res) => {
    try {
      console.log("Fetching weekly schedule with Smart Time Slot Management...");
      const startTime = Date.now();
      
      // Determine if the user is an admin (admins should see all time slots)
      const isAdmin = req.isAuthenticated() && (req.user as AuthUser)?.isAdmin === true;
      
      const now = new Date();
      
      // Prepare date range for batch query
      const startDate = now;
      const endDate = new Date(now);
      endDate.setDate(now.getDate() + 6); // 7 days total
      
      console.log(
        "Generating schedule for date range:",
        startDate.toISOString().split('T')[0],
        "to",
        endDate.toISOString().split('T')[0],
        "Admin view:", isAdmin
      );
      
      // Get schedule with our Smart Time Slot Management Algorithm
      let weekSchedule;
      
      if (isAdmin) {
        // Admins see all time slots without hiding
        weekSchedule = await timeSlotService.getFullSchedule(startDate, endDate);
      } else {
        // Regular users see smart-filtered time slots
        weekSchedule = await timeSlotService.getSchedule(startDate, endDate);
      }
      
      const duration = Date.now() - startTime;
      console.log(
        `Weekly schedule generated in ${duration}ms, ${weekSchedule.length} days with slots`,
      );
      
      res.json(weekSchedule);
    } catch (error) {
      console.error("Weekly schedule error:", error);
      res.status(500).send("Failed to fetch weekly schedule");
    }
  });

  // Admin schedule management routes
  app.get("/api/admin/schedule/day", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const dateParam = req.query.date as string;
      const date = dateParam ? new Date(dateParam) : new Date();
      
      // Get the schedule for a single day with all time slots visible (admin view)
      const daySchedule = await timeSlotService.getFullSchedule(date, date);
      
      res.json(daySchedule[0] || { date: format(date, 'yyyy-MM-dd'), slots: [] });
    } catch (error) {
      console.error("Error fetching day schedule:", error);
      res.status(500).send("Failed to fetch day schedule");
    }
  });

  app.get("/api/admin/schedule/full", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const startDateParam = req.query.startDate as string;
      const endDateParam = req.query.endDate as string;
      
      const startDate = startDateParam ? new Date(startDateParam) : new Date();
      const endDate = endDateParam ? new Date(endDateParam) : new Date(startDate);
      
      if (endDate < startDate) {
        return res.status(400).send("End date must be after start date");
      }
      
      // Default to 7 days if the range is too large
      if ((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24) > 14) {
        endDate.setDate(startDate.getDate() + 14);
      }
      
      // Get full schedule for date range with all time slots visible (admin view)
      const fullSchedule = await timeSlotService.getFullSchedule(startDate, endDate);
      
      res.json(fullSchedule);
    } catch (error) {
      console.error("Error fetching full schedule:", error);
      res.status(500).send("Failed to fetch full schedule");
    }
  });

  // Time slot requests endpoints
  app.get("/api/admin/time-slot-requests", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      // Get all pending time slot requests
      const requests = await timeSlotService.getPendingRequests();
      res.json(requests);
    } catch (error) {
      console.error("Error fetching time slot requests:", error);
      res.status(500).send("Failed to fetch time slot requests");
    }
  });

  app.get("/api/time-slot-requests", async (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(401).send("Not authenticated");
    }

    try {
      // Get time slot requests for the current user
      const userId = (req.user as AuthUser).id;
      const requests = await timeSlotService.getUserRequests(userId);
      res.json(requests);
    } catch (error) {
      console.error("Error fetching user time slot requests:", error);
      res.status(500).send("Failed to fetch time slot requests");
    }
  });

  app.post("/api/time-slot-requests", async (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(401).send("Not authenticated");
    }

    try {
      const { date, timeSlot, reason } = req.body;
      const userId = (req.user as AuthUser).id;

      // Validate the request data
      const validationResult = timeSlotRequestSchema.safeParse({
        userId,
        date,
        timeSlot,
        reason,
        status: "pending" // New requests are always pending
      });

      if (!validationResult.success) {
        return res.status(400).send(validationResult.error.message);
      }

      // Create the time slot request
      const request = await timeSlotService.createTimeSlotRequest(
        userId,
        new Date(date),
        timeSlot,
        reason
      );

      res.status(201).json(request);
    } catch (error) {
      console.error("Error creating time slot request:", error);
      res.status(500).send("Failed to create time slot request");
    }
  });

  app.put("/api/admin/time-slot-requests/:id/approve", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const requestId = parseInt(req.params.id);
      
      // Approve the request by updating its status
      const [updatedRequest] = await db
        .update(timeSlotRequests)
        .set({ 
          status: "approved",
          updatedAt: new Date()
        })
        .where(eq(timeSlotRequests.id, requestId))
        .returning();

      if (!updatedRequest) {
        return res.status(404).send("Time slot request not found");
      }

      // When a request is approved, we should unblock the time slot if it was blocked
      await db
        .delete(blockedTimeSlots)
        .where(
          and(
            eq(blockedTimeSlots.date, updatedRequest.date),
            eq(blockedTimeSlots.timeSlot, updatedRequest.timeSlot)
          )
        );

      res.json(updatedRequest);
    } catch (error) {
      console.error("Error approving time slot request:", error);
      res.status(500).send("Failed to approve time slot request");
    }
  });

  app.put("/api/admin/time-slot-requests/:id/reject", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const requestId = parseInt(req.params.id);
      
      // Reject the request by updating its status
      const [updatedRequest] = await db
        .update(timeSlotRequests)
        .set({ 
          status: "declined", // Changed from "rejected" to use valid enum value
          updatedAt: new Date()
        })
        .where(eq(timeSlotRequests.id, requestId))
        .returning();

      if (!updatedRequest) {
        return res.status(404).send("Time slot request not found");
      }

      res.json(updatedRequest);
    } catch (error) {
      console.error("Error rejecting time slot request:", error);
      res.status(500).send("Failed to reject time slot request");
    }
  });

  // Admin manual booking endpoint
  app.post("/api/admin/bookings/manual", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const { userId, date, timeSlot, status = "active" } = req.body;

      // Validate required fields
      if (!userId || !date || !timeSlot) {
        return res.status(400).json({ 
          message: "User ID, date, and time slot are required" 
        });
      }

      // Check if user exists
      const user = await db.query.users.findFirst({
        where: eq(users.id, userId),
      });

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // For active bookings, check if user has available sessions
      if (status === "active" && user.sessionsRemaining <= 0) {
        return res.status(400).json({ 
          message: "User has no remaining sessions. Add sessions or book as waitlist." 
        });
      }

      // Check if user already has a booking for this time slot
      const existingBooking = await db.query.bookings.findFirst({
        where: and(
          eq(bookings.userId, userId),
          eq(bookings.date, new Date(date)),
          eq(bookings.timeSlot, timeSlot),
          inArray(bookings.status, ["active", "waitlist"])
        ),
      });

      if (existingBooking) {
        return res.status(400).json({ 
          message: "User already has a booking for this time slot" 
        });
      }

      // Get current bookings for this time slot
      const currentBookings = await db.query.bookings.findMany({
        where: and(
          eq(bookings.date, new Date(date)),
          eq(bookings.timeSlot, timeSlot),
          eq(bookings.status, "active")
        ),
      });

      // Get studio configuration
      const config = await db.query.studioConfig.findFirst();
      const maxCapacity = config?.maxCapacityPerSlot || 2;

      // Determine booking status based on availability
      let finalStatus = status;
      if (status === "active" && currentBookings.length >= maxCapacity) {
        finalStatus = "waitlist";
      }

      // If trying to book as waitlist, check waitlist capacity
      if (finalStatus === "waitlist") {
        const waitlistBookings = await db.query.bookings.findMany({
          where: and(
            eq(bookings.date, new Date(date)),
            eq(bookings.timeSlot, timeSlot),
            eq(bookings.status, "waitlist")
          ),
          orderBy: asc(bookings.createdAt),
        });

        const maxWaitlistSize = config?.maxWaitlistSize || 10;
        if (waitlistBookings.length >= maxWaitlistSize) {
          return res.status(400).json({ 
            message: "Waitlist is full for this time slot" 
          });
        }
      }

      // Calculate waitlist position if needed
      let waitlistPosition = null;
      if (finalStatus === "waitlist") {
        const waitlistCount = await db
          .select({ count: sql<number>`count(*)` })
          .from(bookings)
          .where(
            and(
              eq(bookings.date, new Date(date)),
              eq(bookings.timeSlot, timeSlot),
              eq(bookings.status, "waitlist")
            )
          );
        waitlistPosition = (waitlistCount[0]?.count || 0) + 1;
      }

      // Create the booking
      const newBooking = await db
        .insert(bookings)
        .values({
          userId,
          date: new Date(date),
          timeSlot,
          status: finalStatus,
          waitlistPosition,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .returning();

      // For active bookings, deduct a session from the user
      if (finalStatus === "active") {
        await db
          .update(users)
          .set({
            sessionsRemaining: user.sessionsRemaining - 1,
            updatedAt: new Date(),
          })
          .where(eq(users.id, userId));
      }

      console.log(`Admin manually booked session for user ${userId}: ${date} ${timeSlot} (${finalStatus})`);

      res.json({ 
        booking: newBooking[0],
        message: finalStatus === "waitlist" 
          ? `User added to waitlist (position ${waitlistPosition})`
          : "Session booked successfully"
      });
    } catch (error) {
      console.error("Error creating manual booking:", error);
      res.status(500).json({ message: "Failed to create booking" });
    }
  });

  // Time slot blocking endpoints
  app.post("/api/admin/schedule/block", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const { date, timeSlot, reason } = req.body;
      
      if (!date || !timeSlot) {
        return res.status(400).send("Date and time slot are required");
      }

      const blockResult = await timeSlotService.blockTimeSlot(
        new Date(date),
        timeSlot,
        reason || "Blocked by admin"
      );

      if (blockResult) {
        res.status(201).json({ date, timeSlot, reason, blocked: true });
      } else {
        res.status(400).send("Failed to block time slot");
      }
    } catch (error) {
      console.error("Error blocking time slot:", error);
      res.status(500).send("Failed to block time slot");
    }
  });

  app.post("/api/admin/schedule/unblock", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const { date, timeSlot } = req.body;
      
      if (!date || !timeSlot) {
        return res.status(400).send("Date and time slot are required");
      }

      const unblockResult = await timeSlotService.unblockTimeSlot(
        new Date(date),
        timeSlot
      );

      if (unblockResult) {
        res.status(200).json({ date, timeSlot, unblocked: true });
      } else {
        res.status(400).send("Failed to unblock time slot or slot was not blocked");
      }
    } catch (error) {
      console.error("Error unblocking time slot:", error);
      res.status(500).send("Failed to unblock time slot");
    }
  });
  
  // Studio hours routes
  app.get("/api/studio-hours", async (_req, res) => {
    const hours = await db.select().from(studioHours);
    res.json(hours);
  });

  app.post("/api/studio-hours", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    const { dayOfWeek, openTime, closeTime } = req.body;

    try {
      // Check if hours for this day already exist
      const existingHours = await db
        .select()
        .from(studioHours)
        .where(eq(studioHours.dayOfWeek, dayOfWeek))
        .limit(1);

      let hours;

      if (existingHours.length > 0) {
        // Update existing record
        console.log(`Updating existing hours for day ${dayOfWeek}`);
        [hours] = await db
          .update(studioHours)
          .set({ openTime, closeTime, updatedAt: new Date() })
          .where(eq(studioHours.dayOfWeek, dayOfWeek))
          .returning();
      } else {
        // Create new record
        console.log(`Creating new hours for day ${dayOfWeek}`);
        [hours] = await db
          .insert(studioHours)
          .values({ dayOfWeek, openTime, closeTime })
          .returning();
      }

      // Invalidate any cached schedule
      console.log("Hours updated, new values:", hours);

      res.json(hours);
    } catch (error) {
      console.error("Failed to update studio hours:", error);
      res.status(500).send("Failed to update studio hours");
    }
  });

  app.get("/api/bookings", async (req, res) => {
    if (!req.isAuthenticated())
      return res.status(401).send("Not authenticated");

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const userBookings = await db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.userId, (req.user as AuthUser).id),
          sql`${bookings.status} IN ('active', 'waitlist')`,
          gte(bookings.date, today),
        ),
      )
      .orderBy(bookings.date, bookings.timeSlot);

    res.json(userBookings);
  });

  app.delete("/api/bookings/:id", async (req, res) => {
    if (!req.isAuthenticated())
      return res.status(401).send("Not authenticated");

    // First get the booking to check its current status
    const [existingBooking] = await db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.id, parseInt(req.params.id)),
          eq(bookings.userId, (req.user as AuthUser).id),
        ),
      )
      .limit(1);

    if (!existingBooking) {
      return res.status(404).send("Booking not found");
    }

    const [booking] = await db
      .update(bookings)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(eq(bookings.id, existingBooking.id))
      .returning();

    // Restore session if this was an active booking
    if (existingBooking.status === "active") {
      const [currentUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, (req.user as AuthUser).id))
        .limit(1);
      
      if (currentUser) {
        await db
          .update(users)
          .set({ 
            sessionsRemaining: currentUser.sessionsRemaining + 1,
            updatedAt: new Date()
          })
          .where(eq(users.id, currentUser.id));
      }
    }

    // Schedule a cancellation notification
    try {
      await notificationService.scheduleCancellationNotification(booking.id);
    } catch (error) {
      console.error("Failed to schedule cancellation notification:", error);
      // Continue with the response even if notification fails
    }

    // If this was a waitlisted booking, check if we need to promote someone from waitlist
    if (booking.status === "cancelled") {
      try {
        // Get the next person on the waitlist
        const [nextInWaitlist] = await db
          .select()
          .from(bookings)
          .where(
            and(
              eq(bookings.date, booking.date),
              eq(bookings.timeSlot, booking.timeSlot),
              eq(bookings.status, "waitlist")
            )
          )
          .orderBy(bookings.waitlistPosition)
          .limit(1);

        if (nextInWaitlist) {
          // Update their booking status
          const [updatedBooking] = await db
            .update(bookings)
            .set({
              status: "active",
              waitlistPosition: null,
              updatedAt: new Date()
            })
            .where(eq(bookings.id, nextInWaitlist.id))
            .returning();

          if (updatedBooking) {
            // Send waitlist confirmation notification
            await notificationService.scheduleWaitlistNotifications(updatedBooking.id);
          }
        }
      } catch (error) {
        console.error("Failed to process waitlist after cancellation:", error);
      }
    }

    res.json(booking);
  });

  // Admin routes
  app.get("/api/admin/users", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    const allUsers = await db
      .select()
      .from(users)
      .where(eq(users.isAdmin, false));

    res.json(allUsers.map(publicUser));
  });

  app.delete("/api/admin/users/:id", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    const [deletedUser] = await db
      .delete(users)
      .where(eq(users.id, parseInt(req.params.id)))
      .returning();

    if (!deletedUser) {
      return res.status(404).send("User not found");
    }

    res.json(publicUser(deletedUser));
  });

  // Admin Analytics Routes
  app.get("/api/admin/analytics/bookings", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      // Get total bookings count
      const [{ total }] = await db
        .select({ total: count() })
        .from(bookings)
        .where(eq(bookings.status, "active"));

      // Get bookings per time slot (replace machineNumber with timeSlot)
      const timeSlotStats = await db
        .select({
          timeSlot: bookings.timeSlot,
          count: count(),
        })
        .from(bookings)
        .where(eq(bookings.status, "active"))
        .groupBy(bookings.timeSlot);

      // Get bookings for last 7 days
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

      const dailyBookings = await db
        .select({
          date: sql<string>`DATE(${bookings.date})`,
          count: count(),
        })
        .from(bookings)
        .where(
          and(gte(bookings.date, sevenDaysAgo), eq(bookings.status, "active")),
        )
        .groupBy(sql`DATE(${bookings.date})`);

      // Get peak hours
      const peakHours = await db
        .select({
          hour: sql<number>`EXTRACT(HOUR FROM ${bookings.date})`,
          count: count(),
        })
        .from(bookings)
        .where(eq(bookings.status, "active"))
        .groupBy(sql`EXTRACT(HOUR FROM ${bookings.date})`)
        .orderBy(sql`count(*) DESC`)
        .limit(5);

      res.json({
        totalBookings: total,
        timeSlotUtilization: timeSlotStats, // Renamed to reflect time slots
        dailyBookings,
        peakHours,
      });
    } catch (error) {
      console.error("Analytics error:", error);
      res.status(500).send("Failed to fetch analytics data");
    }
  });

  app.get("/api/admin/analytics/users", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      // Get total active users
      const [{ totalUsers }] = await db
        .select({ totalUsers: count() })
        .from(users)
        .where(eq(users.isAdmin, false));

      // Get users by session count
      const userEngagement = await db
        .select({
          sessionCount: users.sessionCount,
          count: count(),
        })
        .from(users)
        .where(eq(users.isAdmin, false))
        .groupBy(users.sessionCount)
        .orderBy(users.sessionCount);

      res.json({
        totalUsers,
        userEngagement,
      });
    } catch (error) {
      console.error("User analytics error:", error);
      res.status(500).send("Failed to fetch user analytics data");
    }
  });

  // Payment Tracking API Endpoints
  app.post("/api/payments", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const {
        userId,
        amount,
        notes,
        paymentMethod,
        status,
        packageName,
        sessionsBought,
        expiryDate,
      } = req.body;

      // Validate the request body using Zod schema
      const validatedData = insertPaymentSchema.safeParse({
        userId,
        amount,
        paymentMethod,
        status,
        notes,
        packageName,
        sessionsBought,
        expiryDate,
      });

      if (!validatedData.success) {
        console.error("Payment validation error:", validatedData.error);
        return res.status(400).send(validatedData.error.message);
      }

      // Create payment record - convert amount to string to match DB schema
      const [payment] = await db
        .insert(payments)
        .values({
          userId: validatedData.data.userId,
          amount: validatedData.data.amount.toString(), // Convert number to string
          paymentMethod: validatedData.data.paymentMethod,
          status: validatedData.data.status || "completed", // Default status
          notes: validatedData.data.notes,
          packageName: validatedData.data.packageName,
          sessionsBought: validatedData.data.sessionsBought,
          expiryDate: validatedData.data.expiryDate
            ? new Date(validatedData.data.expiryDate)
            : undefined,
        })
        .returning();

      // If payment includes sessions, update the user's sessionsRemaining count
      if (payment.sessionsBought && payment.status === "completed") {
        // Get current user data
        const [user] = await db
          .select()
          .from(users)
          .where(eq(users.id, payment.userId))
          .limit(1);

        if (user) {
          // Update user's session count
          const [updatedUser] = await db
            .update(users)
            .set({
              sessionsRemaining:
                (user.sessionsRemaining || 0) + payment.sessionsBought,
            })
            .where(eq(users.id, payment.userId))
            .returning();

          console.log(
            `Added ${payment.sessionsBought} sessions to user ${payment.userId}`,
          );
          
          // Send balance update notification
          try {
            // Get the balance update template
            const [template] = await db
              .select()
              .from(notificationTemplates)
              .where(and(
                eq(notificationTemplates.type, "balance_update"),
                eq(notificationTemplates.active, true)
              ));
            
            if (template && updatedUser.whatsappNotifications) {
              // Create notification
              await db
                .insert(notificationHistory)
                .values({
                  userId: updatedUser.id,
                  templateId: template.id,
                  type: "balance_update",
                  status: "queued",
                  scheduledAt: new Date(),
                  messageContent: notificationService.formatTemplate(
                    template.body, 
                    {
                      user: updatedUser,
                      payment: {
                        amount: payment.amount.toString(),
                        sessionsBought: payment.sessionsBought || 0,
                        expiryDate: payment.expiryDate || undefined
                      }
                    }
                  )
                });
                
              console.log(`Scheduled balance update notification for user ${updatedUser.id}`);
            }
          } catch (error) {
            console.error("Failed to schedule balance update notification:", error);
            // Continue even if notification fails
          }
        }
      }

      res.json(payment);
    } catch (error) {
      console.error("Payment creation error:", error);
      res.status(500).send("Failed to create payment record");
    }
  });

  app.get("/api/payments", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const allPayments = await db
        .select({
          payment: payments,
          userName: users.name,
          userPhone: users.phone,
        })
        .from(payments)
        .leftJoin(users, eq(payments.userId, users.id))
        .orderBy(desc(payments.createdAt));

      res.json(allPayments);
    } catch (error) {
      console.error("Payments fetch error:", error);
      res.status(500).send("Failed to fetch payment records");
    }
  });

  app.get("/api/payments/:userId", async (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(401).send("Not authenticated");
    }

    // Regular users can only view their own payments
    // Admins can view any user's payments
    const requestedUserId = parseInt(req.params.userId);
    const currentUser = req.user as AuthUser;

    if (!currentUser.isAdmin && currentUser.id !== requestedUserId) {
      return res
        .status(403)
        .send("Not authorized to view this user's payments");
    }

    try {
      const userPayments = await db
        .select()
        .from(payments)
        .where(eq(payments.userId, requestedUserId))
        .orderBy(desc(payments.createdAt));

      res.json(userPayments);
    } catch (error) {
      console.error("User payments fetch error:", error);
      res.status(500).send("Failed to fetch user payment records");
    }
  });

  app.put("/api/payments/:id", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const paymentId = parseInt(req.params.id);
      const { status, notes, packageName, sessionsBought, expiryDate } =
        req.body;

      if (status && !["pending", "completed"].includes(status)) {
        return res.status(400).send("Invalid payment status");
      }

      const updateData: any = {
        updatedAt: new Date(),
      };

      // Only set fields that are provided
      if (status) updateData.status = status;
      if (notes !== undefined) updateData.notes = notes;
      if (packageName !== undefined) updateData.packageName = packageName;
      if (sessionsBought !== undefined)
        updateData.sessionsBought = sessionsBought;
      if (expiryDate !== undefined)
        updateData.expiryDate = new Date(expiryDate);

      // Get the payment before updating
      const [existingPayment] = await db
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .limit(1);

      if (!existingPayment) {
        return res.status(404).send("Payment record not found");
      }

      // Update the payment
      const [updatedPayment] = await db
        .update(payments)
        .set(updateData)
        .where(eq(payments.id, paymentId))
        .returning();

      // Check if the payment status changed to completed and has sessions
      if (
        status === "completed" &&
        existingPayment.status !== "completed" &&
        (updatedPayment.sessionsBought || existingPayment.sessionsBought)
      ) {
        const sessionCount =
          updatedPayment.sessionsBought || existingPayment.sessionsBought;
        if (sessionCount) {
          // Get current user data
          const [user] = await db
            .select()
            .from(users)
            .where(eq(users.id, updatedPayment.userId))
            .limit(1);

          if (user) {
            // Update user's session count
            const [updatedUser] = await db
              .update(users)
              .set({
                sessionsRemaining: (user.sessionsRemaining || 0) + sessionCount,
              })
              .where(eq(users.id, updatedPayment.userId))
              .returning();

            console.log(
              `Added ${sessionCount} sessions to user ${updatedPayment.userId} on payment status change`,
            );
            
            // Send balance update notification
            try {
              // Get the balance update template
              const [template] = await db
                .select()
                .from(notificationTemplates)
                .where(and(
                  eq(notificationTemplates.type, "balance_update"),
                  eq(notificationTemplates.active, true)
                ));
              
              if (template && updatedUser.whatsappNotifications) {
                // Create notification
                await db
                  .insert(notificationHistory)
                  .values({
                    userId: updatedUser.id,
                    templateId: template.id,
                    type: "balance_update",
                    status: "queued",
                    scheduledAt: new Date(),
                    messageContent: notificationService.formatTemplate(
                      template.body, 
                      {
                        user: updatedUser,
                        payment: {
                          amount: updatedPayment.amount.toString(),
                          sessionsBought: updatedPayment.sessionsBought || 0,
                          expiryDate: updatedPayment.expiryDate || undefined
                        }
                      }
                    )
                  });
                  
                console.log(`Scheduled balance update notification for user ${updatedUser.id}`);
              }
            } catch (error) {
              console.error("Failed to schedule balance update notification:", error);
              // Continue even if notification fails
            }
          }
        }
      }

      res.json(updatedPayment);
    } catch (error) {
      console.error("Payment update error:", error);
      res.status(500).send("Failed to update payment record");
    }
  });

  // Enhanced Customer Management API Endpoints
  app.get("/api/admin/customer/:userId", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const userId = parseInt(req.params.userId);

      // Get user profile
      const user = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user.length) {
        return res.status(404).send("User not found");
      }

      // Get user bookings
      const userBookings = await db
        .select()
        .from(bookings)
        .where(eq(bookings.userId, userId))
        .orderBy(desc(bookings.date), bookings.timeSlot);

      // Get user payments
      const userPayments = await db
        .select()
        .from(payments)
        .where(eq(payments.userId, userId))
        .orderBy(desc(payments.createdAt));

      res.json({
        profile: publicUser(user[0]),
        bookings: userBookings,
        payments: userPayments,
      });
    } catch (error) {
      console.error("Customer details error:", error);
      res.status(500).send("Failed to fetch customer details");
    }
  });

  // Admin endpoint to manually create a new customer
  app.post("/api/admin/customers", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      const { name, phone, gender, city, sessionCount, whatsappNotifications, notes } = req.body;

      // Check if user already exists
      const existingUser = await db
        .select()
        .from(users)
        .where(eq(users.phone, phone))
        .limit(1);

      if (existingUser.length > 0) {
        return res.status(400).json({ 
          message: "A user with this phone number already exists" 
        });
      }

      // Generate verification code and session token for OTP login
      const verificationCode = smsService.generateVerificationCode();
      const verificationExpiry = smsService.getVerificationExpiry();

      // Insert the new user with immediate verification
      const newUser = await db.insert(users).values({
        name,
        phone,
        gender,
        city,
        sessionCount: parseInt(sessionCount) || 0,
        sessionsRemaining: parseInt(sessionCount) || 0,
        isVerified: true, // Auto-verify admin-created users
        verificationCode,
        verificationExpiry,
        whatsappNotifications: whatsappNotifications === undefined ? true : whatsappNotifications,
        notes: notes || null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();

      // Optional: Send a welcome message to the user
      if (whatsappNotifications) {
        await smsService.sendWhatsAppMessage(
          phone,
          `Welcome to our fitness studio, ${name}! Your account has been created by our staff. You can now login using your phone number (${phone}) and OTP verification. Your current session balance is ${sessionCount}.`
        );
      }

      res.status(201).json({
        message: "Customer created successfully",
        user: publicUser(newUser[0])
      });
    } catch (error) {
      console.error("Error creating customer:", error);
      res.status(500).json({ message: "Failed to create customer" });
    }
  });

  app.get("/api/admin/customers", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      // Pagination parameters
      const page = parseInt((req.query.page as string) || "1");
      const limit = parseInt((req.query.limit as string) || "10");
      const offset = (page - 1) * limit;

      // Filter parameters
      const searchQuery = req.query.search as string;

      // Build base query with conditions
      let conditions = and(
        eq(users.isAdmin, false),
        searchQuery
          ? or(
              sql`${users.name} ILIKE ${"%" + searchQuery + "%"}`,
              sql`${users.phone} ILIKE ${"%" + searchQuery + "%"}`,
            )
          : undefined,
      );

      let query = db
        .select({
          id: users.id,
          name: users.name,
          phone: users.phone,
          gender: users.gender,
          city: users.city,
          sessionCount: users.sessionCount,
          sessionsRemaining: users.sessionsRemaining,
          createdAt: users.createdAt,
          lastActiveAt: users.lastActiveAt,
        })
        .from(users)
        .where(conditions);

      // Execute query with pagination
      const customers = await query
        .orderBy(desc(users.lastActiveAt))
        .limit(limit)
        .offset(offset);

      // Get total count for pagination
      const [{ count: totalCount }] = await db
        .select({ count: count() })
        .from(users)
        .where(eq(users.isAdmin, false));

      res.json({
        customers,
        pagination: {
          total: totalCount,
          page,
          limit,
          totalPages: Math.ceil(totalCount / limit),
        },
      });
    } catch (error) {
      console.error("Customer list error:", error);
      res.status(500).send("Failed to fetch customer list");
    }
  });

  // Analytics for payments
  app.get("/api/admin/analytics/payments", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      // Get date range parameters
      const startDate = req.query.startDate
        ? new Date(req.query.startDate as string)
        : new Date(new Date().setDate(new Date().getDate() - 30)); // Default to last 30 days

      const endDate = req.query.endDate
        ? new Date(req.query.endDate as string)
        : new Date();

      // Get total revenue (only from completed payments)
      const [{ totalRevenue }] = await db
        .select({
          totalRevenue: sql`SUM(${payments.amount})`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.status, "completed"),
            gte(payments.createdAt, startDate),
            lt(payments.createdAt, new Date(endDate.getTime() + 86400000)), // Include the end date
          ),
        );

      // Get payment method breakdown
      const paymentMethodBreakdown = await db
        .select({
          paymentMethod: payments.paymentMethod,
          count: count(),
          total: sql`SUM(${payments.amount})`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.status, "completed"),
            gte(payments.createdAt, startDate),
            lt(payments.createdAt, new Date(endDate.getTime() + 86400000)),
          ),
        )
        .groupBy(payments.paymentMethod);

      // Get daily revenue
      const dailyRevenue = await db
        .select({
          date: sql`DATE(${payments.createdAt})`,
          total: sql`SUM(${payments.amount})`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.status, "completed"),
            gte(payments.createdAt, startDate),
            lt(payments.createdAt, new Date(endDate.getTime() + 86400000)),
          ),
        )
        .groupBy(sql`DATE(${payments.createdAt})`)
        .orderBy(sql`DATE(${payments.createdAt})`);

      res.json({
        totalRevenue: totalRevenue || 0,
        paymentMethodBreakdown,
        dailyRevenue,
        dateRange: {
          startDate,
          endDate,
        },
      });
    } catch (error) {
      console.error("Payment analytics error:", error);
      res.status(500).send("Failed to fetch payment analytics");
    }
  });

  app.post("/api/admin/test-bookings", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    const { date, timeSlot, count } = req.body;

    try {
      // Get current config
      const [config] = await db.select().from(studioConfig).limit(1);

      // Create test bookings
      for (let i = 0; i < count; i++) {
        await db.insert(bookings).values({
          userId: (req.user as AuthUser).id,
          date: new Date(date),
          timeSlot,
          status: "active",
        });
      }

      res.json({ message: `Created ${count} test bookings` });
    } catch (error) {
      console.error("Test bookings error:", error);
      res.status(500).send("Failed to create test bookings");
    }
  });

  // End of day processing to mark bookings as completed and deduct from session count
  app.post("/api/admin/process-completed-sessions", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    try {
      // Use the shared service for session processing
      const { processCompletedSessions } = await import("./services/scheduler");
      const results = await processCompletedSessions();

      res.json({
        message: `Processed ${results.completed + results.errors} past bookings`,
        results,
      });
    } catch (error) {
      console.error("Session completion processing error:", error);
      res.status(500).send("Failed to process completed sessions");
    }
  });

  // Endpoint for admins to manually adjust customer session counts
  app.post("/api/admin/adjust-sessions", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }

    const { userId, sessionsAdjustment, notes } = req.body;

    if (!userId || typeof userId !== "number") {
      return res.status(400).json({ message: "Valid user ID is required" });
    }

    if (typeof sessionsAdjustment !== "number") {
      return res
        .status(400)
        .json({ message: "Session adjustment value must be a number" });
    }

    if (!notes || typeof notes !== "string" || notes.trim().length < 2) {
      return res
        .status(400)
        .json({ message: "A reason for the adjustment is required" });
    }

    try {
      // Get the current user data
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Calculate new sessionsRemaining value (never go below 0)
      const newSessionsRemaining = Math.max(
        0,
        (user.sessionsRemaining || 0) + sessionsAdjustment,
      );

      // Update the user's sessions
      await db
        .update(users)
        .set({
          sessionsRemaining: newSessionsRemaining,
          notes: user.notes
            ? `${user.notes}\n[${new Date().toISOString()}] Sessions adjusted by ${sessionsAdjustment} (${notes})`
            : `[${new Date().toISOString()}] Sessions adjusted by ${sessionsAdjustment} (${notes})`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));

      // Get the updated user data
      const [updatedUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      res.json({
        message: "Session count adjusted successfully",
        previousCount: user.sessionsRemaining,
        newCount: updatedUser.sessionsRemaining,
        adjustment: sessionsAdjustment,
      });
    } catch (error) {
      console.error("Session adjustment error:", error);
      res.status(500).json({ message: "Failed to adjust session count" });
    }
  });

  // -------------------- NOTIFICATION MANAGEMENT API ------------------------
  
  // Get all notification templates
  app.get("/api/admin/notifications/templates", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const templates = await db.select().from(notificationTemplates);
      res.json(templates);
    } catch (error) {
      console.error('Failed to get notification templates:', error);
      res.status(500).json({ message: "Failed to get notification templates" });
    }
  });
  
  // Create notification template
  app.post("/api/admin/notifications/templates", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const templateData = notificationTemplateSchema.parse(req.body);
      
      const [template] = await db
        .insert(notificationTemplates)
        .values(templateData)
        .returning();
      
      res.status(201).json(template);
    } catch (error) {
      console.error('Failed to create notification template:', error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid template data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to create notification template" });
    }
  });
  
  // Update notification template
  app.put("/api/admin/notifications/templates/:id", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const id = Number(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid template ID" });
      }
      
      const templateData = notificationTemplateSchema.parse(req.body);
      
      const [template] = await db
        .update(notificationTemplates)
        .set({
          ...templateData,
          updatedAt: new Date()
        })
        .where(eq(notificationTemplates.id, id))
        .returning();
      
      if (!template) {
        return res.status(404).json({ message: "Template not found" });
      }
      
      res.json(template);
    } catch (error) {
      console.error('Failed to update notification template:', error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid template data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to update notification template" });
    }
  });
  
  // Delete notification template
  app.delete("/api/admin/notifications/templates/:id", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const id = Number(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid template ID" });
      }
      
      await db
        .delete(notificationTemplates)
        .where(eq(notificationTemplates.id, id));
      
      res.json({ message: "Template deleted successfully" });
    } catch (error) {
      console.error('Failed to delete notification template:', error);
      res.status(500).json({ message: "Failed to delete notification template" });
    }
  });
  
  // Get all notification settings
  app.get("/api/admin/notifications/settings", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const settings = await db.select().from(notificationSettings);
      res.json(settings);
    } catch (error) {
      console.error('Failed to get notification settings:', error);
      res.status(500).json({ message: "Failed to get notification settings" });
    }
  });
  
  // Update notification settings
  app.put("/api/admin/notifications/settings/:id", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const id = Number(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid setting ID" });
      }
      
      const settingData = notificationSettingSchema.parse(req.body);
      
      const [setting] = await db
        .update(notificationSettings)
        .set({
          ...settingData,
          updatedAt: new Date()
        })
        .where(eq(notificationSettings.id, id))
        .returning();
      
      if (!setting) {
        return res.status(404).json({ message: "Setting not found" });
      }
      
      res.json(setting);
    } catch (error) {
      console.error('Failed to update notification setting:', error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid setting data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to update notification setting" });
    }
  });
  
  // Send a test notification
  app.post("/api/admin/notifications/test", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const { userId, templateId, message } = req.body;
      
      if (!userId || !templateId) {
        return res.status(400).json({ message: "User ID and template ID are required" });
      }
      
      // Get the user
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId));
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Get the template
      const [template] = await db
        .select()
        .from(notificationTemplates)
        .where(eq(notificationTemplates.id, templateId));
      
      if (!template) {
        return res.status(404).json({ message: "Template not found" });
      }
      
      // Create a notification record
      const now = new Date();
      const messageContent = message || template.body; // Use provided message or template
      
      const [notification] = await db
        .insert(notificationHistory)
        .values({
          userId,
          templateId,
          type: template.type,
          status: "queued",
          scheduledAt: now,
          messageContent
        })
        .returning();
      
      // Immediately process this notification
      const result = await smsService.sendWhatsAppMessage(
        user.phone,
        notification.messageContent
      );
      
      // Update notification record
      if (result.success) {
        await db
          .update(notificationHistory)
          .set({
            status: "sent",
            messageId: result.messageId,
            sentAt: new Date(),
            updatedAt: new Date()
          })
          .where(eq(notificationHistory.id, notification.id));
          
        res.json({ 
          success: true, 
          message: "Test notification sent successfully",
          details: {
            sentTo: user.phone,
            content: notification.messageContent,
            messageId: result.messageId
          }
        });
      } else {
        await db
          .update(notificationHistory)
          .set({
            status: "failed",
            statusMessage: result.error,
            updatedAt: new Date()
          })
          .where(eq(notificationHistory.id, notification.id));
          
        res.status(500).json({ 
          success: false, 
          message: "Failed to send test notification",
          error: result.error
        });
      }
    } catch (error) {
      console.error('Failed to send test notification:', error);
      res.status(500).json({ message: "Failed to send test notification" });
    }
  });
  
  // Get notification statistics
  app.get("/api/admin/notifications/stats", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const days = req.query.days ? Number(req.query.days) : 7;
      
      if (isNaN(days) || days < 1 || days > 90) {
        return res.status(400).json({ message: "Invalid days parameter. Must be between 1 and 90" });
      }
      
      const stats = await notificationService.getNotificationStats(days);
      
      if (!stats) {
        return res.status(500).json({ message: "Failed to get notification statistics" });
      }
      
      res.json(stats);
    } catch (error) {
      console.error('Failed to get notification statistics:', error);
      res.status(500).json({ message: "Failed to get notification statistics" });
    }
  });
  
  // Get notification history
  app.get("/api/admin/notifications/history", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const limit = req.query.limit ? Math.min(Number(req.query.limit), 100) : 50;
      const offset = req.query.offset ? Number(req.query.offset) : 0;
      const status = req.query.status as string;
      const type = req.query.type as string;
      
      // Use a more complex SQL query to join with users and templates
      let sqlQuery = `
        SELECT 
          nh.*,
          u.id as user_id,
          u.name as user_name,
          u.phone as user_phone,
          nt.id as template_id,
          nt.title as template_title,
          nt.type as template_type
        FROM notification_history nh
        INNER JOIN users u ON nh.user_id = u.id
        LEFT JOIN notification_templates nt ON nh.template_id = nt.id
        WHERE 1=1
      `;
      
      const sqlParams: any[] = [];
      
      // Apply filters
      if (status) {
        sqlQuery += ` AND nh.status = $${sqlParams.length + 1}`;
        sqlParams.push(status);
      }
      
      if (type) {
        sqlQuery += ` AND nh.type = $${sqlParams.length + 1}`;
        sqlParams.push(type);
      }
      
      // Add order, limit, offset
      sqlQuery += ` ORDER BY nh."createdAt" DESC LIMIT $${sqlParams.length + 1} OFFSET $${sqlParams.length + 2}`;
      sqlParams.push(limit, offset);
      
      // Construct the SQL query using template literals
      let dynamicQuery = sql`
        SELECT 
          nh.*,
          u.id as user_id,
          u.name as user_name,
          u.phone as user_phone,
          nt.id as template_id,
          nt.title as template_title,
          nt.type as template_type
        FROM notification_history nh
        INNER JOIN users u ON nh.user_id = u.id
        LEFT JOIN notification_templates nt ON nh.template_id = nt.id
        WHERE 1=1
      `;
      
      // Add conditions dynamically
      if (status) {
        dynamicQuery = sql`${dynamicQuery} AND nh.status = ${status}`;
      }
      
      if (type) {
        dynamicQuery = sql`${dynamicQuery} AND nh.type = ${type}`;
      }
      
      // Add order, limit and offset
      dynamicQuery = sql`${dynamicQuery} ORDER BY nh."createdAt" DESC LIMIT ${limit} OFFSET ${offset}`;
      
      // Execute the query
      const { rows: notificationsData } = await db.execute(dynamicQuery);
      
      // Transform the raw data into the expected structure
      const notifications = notificationsData.map(row => ({
        notification: {
          id: row.id,
          userId: row.user_id,
          bookingId: row.booking_id,
          templateId: row.template_id,
          type: row.type,
          status: row.status,
          scheduledAt: row.scheduledAt,
          sentAt: row.sentAt,
          messageId: row.messageId,
          errorDetails: row.errorDetails,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt
        },
        user: {
          id: row.user_id,
          name: row.user_name,
          phone: row.user_phone
        },
        template: row.template_id ? {
          id: row.template_id,
          title: row.template_title,
          type: row.template_type
        } : null
      }));
      
      // Get total count with a separate query using template literals
      let countQuery = sql`
        SELECT COUNT(*) as count FROM notification_history nh
        WHERE 1=1
      `;
      
      // Apply the same filters to count query
      if (status) {
        countQuery = sql`${countQuery} AND nh.status = ${status}`;
      }
      
      if (type) {
        countQuery = sql`${countQuery} AND nh.type = ${type}`;
      }
      
      const { rows: countResult } = await db.execute(countQuery);
      const count = countResult[0]?.count || 0;
      
      res.json({
        notifications,
        pagination: {
          total: Number(count),
          limit,
          offset,
          hasMore: offset + limit < Number(count)
        }
      });
    } catch (error) {
      console.error('Failed to get notification history:', error);
      res.status(500).json({ message: "Failed to get notification history" });
    }
  });
  
  // Send announcement to multiple users
  app.post("/api/admin/notifications/announce", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const { userIds, title, message } = req.body;
      
      if (!title || !message) {
        return res.status(400).json({ message: "Title and message are required" });
      }
      
      const results = await notificationService.sendAnnouncement({
        userIds: userIds || "all",
        title,
        message
      });
      
      res.json({
        success: true,
        scheduled: results.scheduled,
        errors: results.errors,
        message: `Announcement scheduled for ${results.scheduled} users`
      });
    } catch (error) {
      console.error('Failed to send announcement:', error);
      res.status(500).json({ message: "Failed to send announcement" });
    }
  });
  
  // Toggle WhatsApp notifications for a user
  app.post("/api/user/notifications/toggle", async (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const user = req.user as AuthUser;
      const { enabled } = req.body;
      
      if (typeof enabled !== 'boolean') {
        return res.status(400).json({ message: "Enabled parameter must be a boolean" });
      }
      
      // Update user preferences
      await db
        .update(users)
        .set({
          whatsappNotifications: enabled,
          updatedAt: new Date()
        })
        .where(eq(users.id, user.id));
      
      res.json({
        success: true,
        whatsappNotifications: enabled,
        message: `WhatsApp notifications ${enabled ? 'enabled' : 'disabled'}`
      });
    } catch (error) {
      console.error('Failed to toggle notifications:', error);
      res.status(500).json({ message: "Failed to update notification preferences" });
    }
  });

  // -------------------- TIME SLOT REQUEST API ------------------------
  
  // Create a time slot request
  app.post("/api/time-requests", async (req, res) => {
    if (!req.isAuthenticated())
      return res.status(401).send("Not authenticated");
    
    const userId = (req.user as AuthUser).id;
    
    try {
      // Validate request data
      const validatedData = timeSlotRequestSchema.safeParse(req.body);
      
      if (!validatedData.success) {
        return res.status(400).send(validatedData.error.message);
      }
      
      const { date, timeSlot, requestNote } = req.body;
      
      // Check if user already has a pending request for this slot
      const existingRequest = await db
        .select()
        .from(timeSlotRequests)
        .where(
          and(
            eq(timeSlotRequests.userId, userId),
            eq(timeSlotRequests.date, new Date(date)),
            eq(timeSlotRequests.timeSlot, timeSlot),
            eq(timeSlotRequests.status, "pending")
          )
        )
        .limit(1);
      
      if (existingRequest.length > 0) {
        return res.status(400).send("You already have a pending request for this time slot");
      }
      
      // Create the request
      const [request] = await db
        .insert(timeSlotRequests)
        .values({
          userId,
          date: new Date(date),
          timeSlot,
          requestNote: requestNote || null,
          status: "pending",
        })
        .returning();
      
      // Notify admin (this can be extended with actual notifications)
      console.log(`New time slot request from user ${userId} for ${date} at ${timeSlot}`);
      
      res.status(201).json(request);
    } catch (error) {
      console.error("Error creating time slot request:", error);
      res.status(500).send("Failed to create time slot request");
    }
  });
  
  // Get user's time slot requests
  app.get("/api/time-requests", async (req, res) => {
    if (!req.isAuthenticated())
      return res.status(401).send("Not authenticated");
    
    const userId = (req.user as AuthUser).id;
    
    try {
      const requests = await db
        .select()
        .from(timeSlotRequests)
        .where(eq(timeSlotRequests.userId, userId))
        .orderBy(desc(timeSlotRequests.createdAt));
      
      res.json(requests);
    } catch (error) {
      console.error("Error fetching time slot requests:", error);
      res.status(500).send("Failed to fetch time slot requests");
    }
  });
  
  // Admin endpoints for time slot requests
  app.get("/api/admin/time-requests", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin)
      return res.status(403).send("Not authorized");
    
    try {
      // Join with users to get requester details
      const requests = await db
        .select({
          request: timeSlotRequests,
          user: {
            id: users.id,
            name: users.name,
            phone: users.phone
          }
        })
        .from(timeSlotRequests)
        .innerJoin(users, eq(timeSlotRequests.userId, users.id))
        .orderBy(desc(timeSlotRequests.createdAt));
      
      res.json(requests);
    } catch (error) {
      console.error("Error fetching admin time slot requests:", error);
      res.status(500).send("Failed to fetch time slot requests");
    }
  });
  
  // Update time slot request status (admin only)
  app.put("/api/admin/time-requests/:id", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin)
      return res.status(403).send("Not authorized");
    
    const { id } = req.params;
    const { status, adminNote } = req.body;
    
    if (!status || !["approved", "declined"].includes(status)) {
      return res.status(400).send("Invalid status. Must be 'approved' or 'declined'");
    }
    
    try {
      // Get the request first to check if it exists and get user info
      const [existingRequest] = await db
        .select({
          request: timeSlotRequests,
          user: users
        })
        .from(timeSlotRequests)
        .innerJoin(users, eq(timeSlotRequests.userId, users.id))
        .where(eq(timeSlotRequests.id, parseInt(id)))
        .limit(1);
      
      if (!existingRequest) {
        return res.status(404).send("Time slot request not found");
      }
      
      // Update the request status
      const [updatedRequest] = await db
        .update(timeSlotRequests)
        .set({
          status,
          adminNote: adminNote || null,
          updatedAt: new Date()
        })
        .where(eq(timeSlotRequests.id, parseInt(id)))
        .returning();
      
      // If approved, create a booking automatically
      if (status === "approved") {
        const [booking] = await db
          .insert(bookings)
          .values({
            userId: existingRequest.request.userId,
            date: existingRequest.request.date,
            timeSlot: existingRequest.request.timeSlot,
            status: "active",
          })
          .returning();
        
        // Try to send a notification to the user
        try {
          // First fetch the template for time_request notifications
          // Using template literals for SQL safety
          const { rows: templates } = await db.execute(sql`
            SELECT * FROM notification_templates 
            WHERE type = ${"time_request"} AND active = true 
            LIMIT 1
          `);
          const template = templates[0];
            
          if (template) {
            await notificationService.createNotification({
              userId: existingRequest.request.userId,
              type: "time_request",
              templateId: Number(template.id),
              scheduledAt: new Date(),
              context: {
                user: existingRequest.user,
                booking: {
                  date: existingRequest.request.date,
                  timeSlot: existingRequest.request.timeSlot
                }
              }
            });
          } else {
            console.warn("No active template found for time_request notification type");
          }
        } catch (notificationError) {
          console.error("Failed to create notification:", notificationError);
          // Continue - notification failure shouldn't block the request approval
        }
        
        return res.json({ request: updatedRequest, booking });
      }
      
      // If declined, just send the updated request
      // Could also add notification for declined requests
      res.json({ request: updatedRequest });
    } catch (error) {
      console.error("Error updating time slot request:", error);
      res.status(500).send("Failed to update time slot request");
    }
  });

  // -------------------- TIME SLOT MANAGEMENT API ------------------------
  
  // Admin endpoint to block a time slot
  app.post("/api/admin/timeslots/block", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const { date, timeSlot, reason } = req.body;
      
      if (!date || !timeSlot) {
        return res.status(400).send("Date and time slot are required");
      }
      
      // Use the timeSlotService to block the slot
      const success = await timeSlotService.blockTimeSlot(
        new Date(date), 
        timeSlot, 
        reason || "Administrative block"
      );
      
      if (success) {
        res.json({ message: "Time slot blocked successfully" });
      } else {
        res.status(400).json({ message: "Failed to block time slot, it may already be blocked" });
      }
    } catch (error) {
      console.error("Error blocking time slot:", error);
      res.status(500).send("Failed to block time slot");
    }
  });
  
  // Admin endpoint to unblock a time slot
  app.delete("/api/admin/timeslots/block", async (req, res) => {
    if (!req.isAuthenticated() || !(req.user as AuthUser).isAdmin) {
      return res.status(403).send("Not authorized");
    }
    
    try {
      const { date, timeSlot } = req.body;
      
      if (!date || !timeSlot) {
        return res.status(400).send("Date and time slot are required");
      }
      
      // Use the timeSlotService to unblock the slot
      const success = await timeSlotService.unblockTimeSlot(
        new Date(date), 
        timeSlot
      );
      
      if (success) {
        res.json({ message: "Time slot unblocked successfully" });
      } else {
        res.status(404).json({ message: "Time slot block not found" });
      }
    } catch (error) {
      console.error("Error unblocking time slot:", error);
      res.status(500).send("Failed to unblock time slot");
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}

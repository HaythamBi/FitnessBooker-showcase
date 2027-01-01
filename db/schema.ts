import {
  pgTable,
  text,
  serial,
  integer,
  boolean,
  timestamp,
  time,
  numeric,
  jsonb,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { relations } from "drizzle-orm";
import { z } from "zod";

// Studio configuration schema
export const studioConfig = pgTable("studio_config", {
  id: serial("id").primaryKey(),
  sessionLengthMinutes: integer("session_length_minutes").notNull().default(30),
  maxCapacityPerSlot: integer("max_capacity_per_slot").notNull().default(2),
  bookingWindowDays: integer("booking_window_days").notNull().default(7),
  maxWaitlistSize: integer("max_waitlist_size").notNull().default(0),
  // Smart Expand Open Slot configuration
  expansionTriggerPercentage: integer("expansion_trigger_percentage").notNull().default(60),
  expansionHoursIncrement: integer("expansion_hours_increment").notNull().default(3),
  // Payment configuration
  paymentLink: text("payment_link").default(""),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// User schema with mobile-first authentication and enhanced customer management
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").unique().notNull(),
  gender: text("gender", { enum: ["male", "female", "other"] }).notNull(),
  city: text("city").notNull(),
  isAdmin: boolean("is_admin").default(false).notNull(),
  sessionCount: integer("session_count").default(0).notNull(),
  // New field for tracking remaining sessions
  sessionsRemaining: integer("sessions_remaining").default(0).notNull(),
  isVerified: boolean("is_verified").default(false).notNull(),
  verificationCode: text("verification_code"),
  verificationExpiry: timestamp("verification_expiry"),
  lastLoginAt: timestamp("last_login_at"),
  lastActiveAt: timestamp("last_active_at"),
  sessionToken: text("session_token"),
  sessionExpiry: timestamp("session_expiry"),
  whatsappNotifications: boolean("whatsapp_notifications")
    .default(true)
    .notNull(),
  // New fields for enhanced customer management
  notes: text("notes"),
  loyaltyPoints: integer("loyalty_points").default(0).notNull(),
  fitnessGoals: text("fitness_goals"),
  preferredWorkoutTime: text("preferred_workout_time"),
  height: integer("height"),
  weight: integer("weight"),
  targetWeight: integer("target_weight"),
  // Customer segmentation fields
  segment: text("segment", {
    enum: ["regular", "occasional", "inactive", "new"],
  }).default("new"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const bookings = pgTable("bookings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  date: timestamp("date").notNull(),
  timeSlot: text("time_slot").notNull(),
  status: text("status", {
    enum: ["active", "waitlist", "cancelled", "completed"],
  })
    .notNull()
    .default("active"),
  waitlistPosition: integer("waitlist_position"),
  notified: boolean("notified").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const studioHours = pgTable("studio_hours", {
  id: serial("id").primaryKey(),
  dayOfWeek: integer("day_of_week").notNull(),
  openTime: time("open_time").notNull(),
  closeTime: time("close_time").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Add blocked time slots table
export const blockedTimeSlots = pgTable("blocked_time_slots", {
  id: serial("id").primaryKey(),
  date: timestamp("date").notNull(),
  timeSlot: text("time_slot").notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Payment management table
export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  paymentMethod: text("payment_method", {
    enum: ["cash", "card", "transfer", "other"],
  })
    .notNull()
    .default("cash"),
  status: text("status", { enum: ["pending", "completed"] })
    .notNull()
    .default("completed"),
  paymentDate: timestamp("payment_date").defaultNow().notNull(),
  notes: text("notes"),
  packageName: text("package_name"),
  sessionsBought: integer("sessions_bought"),
  expiryDate: timestamp("expiry_date"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Relations
export const bookingsRelations = relations(bookings, ({ one }) => ({
  user: one(users, {
    fields: [bookings.userId],
    references: [users.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  user: one(users, {
    fields: [payments.userId],
    references: [users.id],
  }),
}));

// Time Slot Requests table for the "Request Time" feature
export const timeSlotRequests = pgTable("time_slot_requests", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  date: timestamp("date").notNull(),
  timeSlot: text("time_slot").notNull(),
  requestNote: text("request_note"),
  status: text("status", {
    enum: ["pending", "approved", "declined"]
  }).default("pending").notNull(),
  adminNote: text("admin_note"),
  notified: boolean("notified").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// Time slot request relations
export const timeSlotRequestsRelations = relations(timeSlotRequests, ({ one }) => ({
  user: one(users, {
    fields: [timeSlotRequests.userId],
    references: [users.id],
  }),
}));

// Notification Templates table
export const notificationTemplates = pgTable("notification_templates", {
  id: serial("id").primaryKey(),
  type: text("type", { 
    enum: ["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"] 
  }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(), // Supports variable placeholders like {{user.name}}
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// Notification Settings table
export const notificationSettings = pgTable("notification_settings", {
  id: serial("id").primaryKey(),
  type: text("type", { 
    enum: ["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"] 
  }).notNull(),
  hoursBeforeEvent: integer("hours_before_event"), // For session reminders
  enabled: boolean("enabled").default(true).notNull(),
  sendTimeStart: time("send_time_start").default("09:00:00").notNull(), // Don't send before this time
  sendTimeEnd: time("send_time_end").default("20:00:00").notNull(), // Don't send after this time
  batchSize: integer("batch_size").default(50).notNull(), // Number of messages to process in one batch
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// Notification History table
export const notificationHistory = pgTable("notification_history", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  bookingId: integer("booking_id")
    .references(() => bookings.id, { onDelete: "set null" }),
  templateId: integer("template_id")
    .references(() => notificationTemplates.id, { onDelete: "set null" }),
  type: text("type", { 
    enum: ["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"] 
  }).notNull(),
  status: text("status", { 
    enum: ["queued", "sent", "delivered", "failed", "error", "skipped"] 
  }).default("queued").notNull(),
  statusMessage: text("status_message"),
  scheduledAt: timestamp("scheduled_at").notNull(),
  sentAt: timestamp("sent_at"),
  messageId: text("message_id"), // External ID from Twilio
  messageContent: text("message_content").notNull(), // Actual text sent
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// Relations for notification history
export const notificationHistoryRelations = relations(notificationHistory, ({ one }) => ({
  user: one(users, {
    fields: [notificationHistory.userId],
    references: [users.id]
  }),
  booking: one(bookings, {
    fields: [notificationHistory.bookingId],
    references: [bookings.id]
  }),
  template: one(notificationTemplates, {
    fields: [notificationHistory.templateId],
    references: [notificationTemplates.id]
  })
}));

// Export types
export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Booking = typeof bookings.$inferSelect;
export type StudioHours = typeof studioHours.$inferSelect;
export type StudioConfig = typeof studioConfig.$inferSelect;
export type BlockedTimeSlot = typeof blockedTimeSlots.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type InsertPayment = typeof payments.$inferInsert;
export type NotificationTemplate = typeof notificationTemplates.$inferSelect;
export type NotificationSetting = typeof notificationSettings.$inferSelect;
export type NotificationHistoryRecord = typeof notificationHistory.$inferSelect;

// Zod schemas with validation
export const insertUserSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  phone: z.string().regex(/^\d{10}$/, "Phone number must be exactly 10 digits"),
  gender: z.enum(["male", "female", "other"]),
  city: z.string().min(2, "City must be at least 2 characters"),
});

export const selectUserSchema = createSelectSchema(users);

export const updateStudioConfigSchema = z.object({
  maxCapacityPerSlot: z.coerce.number().int().min(1).max(10),
  maxWaitlistSize: z.coerce.number().int().min(0).max(10),
  expansionTriggerPercentage: z.coerce.number().int().min(0).max(100).default(60),
  expansionHoursIncrement: z.coerce.number().int().min(1).max(12).default(3),
  paymentLink: z.union([z.literal(""), z.string().url("Invalid URL format").refine(value => value.startsWith("https://"), "Use HTTPS")]).optional(),
});

export const insertBookingSchema = z.object({
  timeSlot: z
    .string()
    .regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
  date: z.string().datetime(),
  status: z.enum(["active", "waitlist", "completed", "cancelled"]),
});

export const selectBookingSchema = createSelectSchema(bookings);

export const insertStudioHoursSchema = z.object({
  dayOfWeek: z.number().min(0).max(6),
  openTime: z
    .string()
    .regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
  closeTime: z
    .string()
    .regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
});

export const selectStudioHoursSchema = createSelectSchema(studioHours);

export const insertPaymentSchema = z.object({
  userId: z.number().int().positive(),
  amount: z.number().positive("Amount must be greater than 0"),
  paymentMethod: z.enum(["cash", "card", "transfer", "other"]),
  status: z.enum(["pending", "completed"]).default("completed"),
  notes: z.string().optional(),
  packageName: z.string().optional(),
  sessionsBought: z.number().int().nonnegative().optional(),
  expiryDate: z.string().datetime().optional(),
});

export const selectPaymentSchema = createSelectSchema(payments);

export const updateUserSchema = z.object({
  notes: z.string().optional(),
  segment: z.enum(["regular", "occasional", "inactive", "new"]).optional(),
  fitnessGoals: z.string().optional(),
  preferredWorkoutTime: z.string().optional(),
  height: z.number().int().positive().optional(),
  weight: z.number().int().positive().optional(),
  targetWeight: z.number().int().positive().optional(),
  loyaltyPoints: z.number().int().nonnegative().optional(),
  whatsappNotifications: z.boolean().optional(),
});

// Add TimeSlotRequest type and validation schema
export type TimeSlotRequest = typeof timeSlotRequests.$inferSelect;
export type InsertTimeSlotRequest = typeof timeSlotRequests.$inferInsert;

export const timeSlotRequestSchema = z.object({
  date: z.string().datetime(),
  timeSlot: z.string().regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
  requestNote: z.string().optional(),
});

export const selectTimeSlotRequestSchema = createSelectSchema(timeSlotRequests);

// Schemas for notification system
export const notificationTemplateSchema = z.object({
  type: z.enum(["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"]),
  title: z.string().min(2, "Title must be at least 2 characters"),
  body: z.string().min(10, "Message body must be at least 10 characters"),
  active: z.boolean().default(true),
});

export const selectNotificationTemplateSchema = createSelectSchema(notificationTemplates);

export const notificationSettingSchema = z.object({
  type: z.enum(["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"]),
  hoursBeforeEvent: z.number().int().min(1).max(72).optional(),
  enabled: z.boolean().default(true),
  sendTimeStart: z.string().regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
  sendTimeEnd: z.string().regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
  batchSize: z.number().int().min(1).max(100).default(50),
});

export const selectNotificationSettingSchema = createSelectSchema(notificationSettings);

export const createNotificationSchema = z.object({
  userId: z.number().int().positive(),
  bookingId: z.number().int().positive().optional(),
  type: z.enum(["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"]),
  scheduledAt: z.string().datetime().or(z.date()),
  messageContent: z.string().min(1),
});

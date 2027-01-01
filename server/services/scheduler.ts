import schedule from "node-schedule";
import { db } from "../../db";
import { bookings, users, notificationSettings } from "../../db/schema";
import { eq, and, inArray } from "drizzle-orm";
import { log } from "../vite";
import { notificationService } from "./notification";

/**
 * Check if a booking's date+timeSlot is in the past.
 * The timeSlot is stored as "HH:MM" (e.g. "09:00", "14:30").
 * The date is a timestamp representing the day of the booking.
 */
function isBookingInPast(bookingDate: Date, timeSlot: string): boolean {
  const now = new Date();

  const [hours, minutes] = timeSlot.split(":").map(Number);
  if (isNaN(hours) || isNaN(minutes)) {
    return bookingDate < now;
  }

  const bookingDateTime = new Date(bookingDate);
  bookingDateTime.setHours(hours, minutes + 30, 0, 0);

  return bookingDateTime < now;
}

/**
 * Process completed sessions - marks past active bookings as completed.
 * Sessions are already deducted from sessionsRemaining at booking time,
 * so this only updates the booking status.
 */
export async function processCompletedSessions(): Promise<{
  completed: number;
  errors: number;
}> {
  try {
    const allActiveBookings = await db
      .select()
      .from(bookings)
      .where(eq(bookings.status, "active"));

    if (allActiveBookings.length === 0) {
      return { completed: 0, errors: 0 };
    }

    const pastBookings = allActiveBookings.filter((b) =>
      isBookingInPast(b.date, b.timeSlot),
    );

    if (pastBookings.length === 0) {
      return { completed: 0, errors: 0 };
    }

    log(`Found ${pastBookings.length} past bookings to mark as completed`);

    const results = { completed: 0, errors: 0 };

    for (const booking of pastBookings) {
      try {
        await db
          .update(bookings)
          .set({
            status: "completed",
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, booking.id));

        results.completed++;
      } catch (error) {
        console.error(`Error processing booking ${booking.id}:`, error);
        results.errors++;
      }
    }

    log(
      `Session processing complete: ${results.completed} bookings marked as completed, ${results.errors} errors`,
    );
    return results;
  } catch (error) {
    console.error("Session completion processing error:", error);
    throw error;
  }
}

/**
 * Process the notification queue
 */
export async function processNotifications(): Promise<void> {
  try {
    const [settings] = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.type, "session_reminder"));

    const batchSize = settings?.batchSize || 50;

    const results =
      await notificationService.processNotificationQueue(batchSize);

    if (results.total > 0) {
      log(
        `Notification processing: ${results.sent} sent, ${results.failed} failed, ${results.skipped} skipped`,
      );
    }
  } catch (error) {
    console.error("Failed to process notifications:", error);
  }
}

/**
 * Schedule session reminders for upcoming bookings
 */
export async function scheduleSessionReminders(): Promise<void> {
  try {
    const results = await notificationService.scheduleSessionReminders();
    if (results.scheduled > 0) {
      log(`Scheduled ${results.scheduled} session reminders`);
    }
  } catch (error) {
    console.error("Failed to schedule session reminders:", error);
  }
}

/**
 * Setup the scheduler for automated tasks
 */
export function setupScheduler() {
  schedule.scheduleJob("*/30 * * * *", async () => {
    try {
      const results = await processCompletedSessions();
      if (results.completed > 0) {
        log(
          `Scheduled session processing: ${results.completed} bookings completed`,
        );
      }
    } catch (error) {
      console.error("Scheduled session processing failed:", error);
    }
  });

  schedule.scheduleJob("*/15 * * * *", async () => {
    log("Running scheduled notification processing...");
    await processNotifications();
  });

  schedule.scheduleJob("0 9,21 * * *", async () => {
    log("Running scheduled session reminder processing...");
    await scheduleSessionReminders();
  });

  log("Scheduler initialized with automated notification jobs");
}

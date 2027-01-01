import { Request, Response } from "express";
import { eq, and, lt } from "drizzle-orm";
import { db } from "../db";
import { users, bookings } from "../db/schema";

/**
 * Handler for processing completed sessions
 * This is an extracted version of the endpoint from routes.ts
 */
export async function processCompletedSessions(req: Request, res: Response) {
  if (!req.isAuthenticated() || !(req.user as any).isAdmin) {
    return res.status(403).send("Not authorized");
  }

  try {
    const now = new Date();

    // Get all active bookings from yesterday or earlier
    const pastBookings = await db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.status, "active"),
          lt(bookings.date, now), // All bookings from before today
        ),
      )
      .execute();

    if (pastBookings.length === 0) {
      return res.json({ message: "No past bookings to process" });
    }

    console.log(
      `Found ${pastBookings.length} past bookings to mark as completed`,
    );

    // Process each booking
    const results = {
      completed: 0,
      sessionsDeducted: 0,
      errors: 0,
    };

    for (const booking of pastBookings) {
      try {
        // Mark booking as completed
        await db
          .update(bookings)
          .set({
            status: "completed",
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, booking.id))
          .execute();

        results.completed++;

        // Get user's current session count
        const [user] = await db
          .select()
          .from(users)
          .where(eq(users.id, booking.userId))
          .limit(1)
          .execute();

        if (user) {
          // Deduct one session from user's remaining count (never go below 0)
          const newSessionsRemaining = Math.max(
            0,
            (user.sessionsRemaining || 0) - 1,
          );
          await db
            .update(users)
            .set({
              sessionsRemaining: newSessionsRemaining,
              sessionCount: user.sessionCount + 1, // Increment total session count
              updatedAt: new Date(),
            })
            .where(eq(users.id, user.id))
            .execute();

          results.sessionsDeducted++;
        }
      } catch (error) {
        console.error(`Error processing booking ${booking.id}:`, error);
        results.errors++;
      }
    }

    res.json({
      message: `Processed ${pastBookings.length} past bookings`,
      results,
    });
  } catch (error) {
    console.error("Session completion processing error:", error);
    res.status(500).send("Failed to process completed sessions");
  }
}

/**
 * Utility functions for session tracking
 * This simulates what happens in our application
 */

export interface User {
  id: number;
  name: string;
  sessionsRemaining: number;
  sessionCount: number;
}

export interface Booking {
  id: number;
  userId: number;
  status: "active" | "completed" | "cancelled" | "waitlist";
}

/**
 * Processes completed bookings and deducts from user's session count
 * This is a simplified version of the logic in our API endpoint
 */
export function processCompletedSessions(
  users: User[],
  bookings: Booking[],
): {
  users: User[];
  bookings: Booking[];
  results: { completed: number; sessionsDeducted: number };
} {
  const results = {
    completed: 0,
    sessionsDeducted: 0,
  };

  // Make deep copies to avoid modifying the originals
  const updatedUsers = users.map((user) => ({ ...user }));
  const updatedBookings = bookings.map((booking) => ({ ...booking }));

  // Process each active booking
  for (const booking of updatedBookings) {
    if (booking.status !== "active") {
      continue;
    }

    // Mark as completed
    booking.status = "completed";
    results.completed++;

    // Find the user
    const user = updatedUsers.find((u) => u.id === booking.userId);
    if (user) {
      // Deduct session (never go below 0)
      user.sessionsRemaining = Math.max(0, user.sessionsRemaining - 1);
      user.sessionCount++; // Increment total session count
      results.sessionsDeducted++;
    }
  }

  return {
    users: updatedUsers,
    bookings: updatedBookings,
    results,
  };
}

/**
 * Adds sessions to a user's account
 * This simulates adding sessions when a customer makes a payment
 */
export function addSessionsToUser(
  users: User[],
  userId: number,
  sessionCount: number,
): User[] {
  // Make deep copies to avoid modifying the originals
  const updatedUsers = users.map((user) => ({ ...user }));
  const user = updatedUsers.find((u) => u.id === userId);

  if (user) {
    user.sessionsRemaining += sessionCount;
  }

  return updatedUsers;
}

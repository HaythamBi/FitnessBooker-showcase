import { describe, expect, it } from "vitest";
import {
  User,
  Booking,
  processCompletedSessions,
  addSessionsToUser,
} from "./session-tracking-util";

describe("Session Tracking System", () => {
  // Specific test for the exact scenario requested: 10 sessions -> 10 bookings -> 0 sessions
  it("customer who bought 10 sessions, completes 10 sessions, should have exactly 0 remaining", () => {
    // Create a user with exactly 10 sessions
    const users: User[] = [
      {
        id: 1,
        name: "Test Customer",
        sessionsRemaining: 10,
        sessionCount: 0,
      },
    ];

    // Create exactly 10 active bookings
    const bookings: Booking[] = Array(10)
      .fill(null)
      .map((_, index) => ({
        id: index + 1,
        userId: 1,
        status: "active",
      }));

    // Process the bookings to mark them as completed and deduct sessions
    const result = processCompletedSessions(users, bookings);

    // Verify the results
    expect(result.results.completed).toBe(10);
    expect(result.results.sessionsDeducted).toBe(10);

    // The main assertion: user should have exactly 0 sessions remaining
    expect(result.users[0].sessionsRemaining).toBe(0);
    expect(result.users[0].sessionCount).toBe(10);
  });
  it("should reduce a user's session count to 0 after 10 completed sessions", () => {
    // Setup test data - a user with 10 sessions
    const users: User[] = [
      {
        id: 1,
        name: "John Doe",
        sessionsRemaining: 10,
        sessionCount: 0,
      },
    ];

    // Create 10 active bookings for this user
    const bookings: Booking[] = Array(10)
      .fill(null)
      .map((_, index) => ({
        id: index + 1,
        userId: 1,
        status: "active",
      }));

    // Process the bookings
    const result = processCompletedSessions(users, bookings);

    // Verify results
    expect(result.results.completed).toBe(10);
    expect(result.results.sessionsDeducted).toBe(10);

    // Check that the user now has 0 sessions remaining
    const updatedUser = result.users.find((u) => u.id === 1);
    expect(updatedUser).toBeDefined();
    expect(updatedUser?.sessionsRemaining).toBe(0);
    expect(updatedUser?.sessionCount).toBe(10);

    // Verify all bookings are now marked as completed
    expect(result.bookings.every((b) => b.status === "completed")).toBe(true);
  });

  it("should handle the full lifecycle of buying and using sessions", () => {
    // Start with a new user with 0 sessions
    let users: User[] = [
      {
        id: 1,
        name: "Jane Smith",
        sessionsRemaining: 0,
        sessionCount: 0,
      },
    ];

    // Step 1: User buys 10 sessions
    users = addSessionsToUser(users, 1, 10);
    expect(users[0].sessionsRemaining).toBe(10);

    // Step 2: User attends 4 sessions
    let bookings: Booking[] = Array(4)
      .fill(null)
      .map((_, index) => ({
        id: index + 1,
        userId: 1,
        status: "active",
      }));

    const result1 = processCompletedSessions(users, bookings);
    users = result1.users;

    // Verify 6 sessions remain
    expect(users[0].sessionsRemaining).toBe(6);
    expect(users[0].sessionCount).toBe(4);

    // Step 3: User buys 5 more sessions
    users = addSessionsToUser(users, 1, 5);
    expect(users[0].sessionsRemaining).toBe(11); // 6 remaining + 5 new

    // Step 4: User attends 10 more sessions (using up 10 of the remaining 11)
    bookings = Array(10)
      .fill(null)
      .map((_, index) => ({
        id: index + 100, // Different IDs from the previous bookings
        userId: 1,
        status: "active",
      }));

    const result2 = processCompletedSessions(users, bookings);
    users = result2.users;

    // User had 11 sessions and used 10, so should have 1 left
    expect(users[0].sessionsRemaining).toBe(1);
    expect(users[0].sessionCount).toBe(14); // 4 from before + 10 now
  });
});

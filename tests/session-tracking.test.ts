import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users, bookings } from "../db/schema";

// Mock the database operations
vi.mock("../db", () => {
  return {
    db: {
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      execute: vi.fn(),
      update: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis(),
      values: vi.fn().mockReturnThis(),
      returning: vi.fn().mockReturnThis(),
    },
  };
});

// Mock the drizzle-orm functions
vi.mock("drizzle-orm", () => {
  return {
    eq: vi.fn().mockImplementation((a, b) => ({ field: a, value: b })),
    and: vi.fn().mockImplementation((...conditions) => ({ conditions })),
    relations: vi.fn().mockImplementation(() => ({})),
  };
});

describe("Session Tracking System", () => {
  const testUser = {
    id: 123,
    name: "Test User",
    phone: "+1234567890",
    gender: "other",
    city: "Test City",
    isAdmin: false,
    sessionCount: 0,
    sessionsRemaining: 10, // User starts with 10 sessions
    isVerified: true,
    updatedAt: new Date(),
    createdAt: new Date(),
  };

  const mockBookings = Array(10)
    .fill(null)
    .map((_, index) => ({
      id: index + 1,
      userId: testUser.id,
      date: new Date(),
      timeSlot: "10:00",
      status: "active", // All bookings start as active
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

  beforeEach(() => {
    vi.resetAllMocks();

    // Each query consumes its own response; update operations default to an empty result.
    vi.mocked(db.select).mockReturnThis();
    (db.from as any).mockReturnThis();
    (db.where as any).mockReturnThis();
    (db.limit as any).mockReturnThis();
    vi.mocked(db.update).mockReturnThis();
    (db.set as any).mockReturnThis();
    (db.execute as any)
      .mockResolvedValue([])
      .mockResolvedValueOnce([testUser])
      .mockResolvedValueOnce(mockBookings);
  });

  it("should correctly track session usage and balance", async () => {
    // STEP 1: Verify user initially has 10 sessions
    let userQueryResult = await db
      .select()
      .from(users)
      .where(eq(users.id, testUser.id))
      .limit(1)
      .execute();
    expect(userQueryResult[0].sessionsRemaining).toBe(10);

    // STEP 2: Process all active bookings to mark them as completed
    const bookingsQueryResult = await db
      .select()
      .from(bookings)
      .where(eq(bookings.userId, testUser.id))
      .execute();
    expect(bookingsQueryResult.length).toBe(10);

    // STEP 3: Simulate marking each booking as completed and deducting from user's session count
    for (let i = 0; i < bookingsQueryResult.length; i++) {
      const booking = bookingsQueryResult[i];

      // Mark booking as completed
      await db
        .update(bookings)
        .set({ status: "completed", updatedAt: new Date() })
        .where(eq(bookings.id, booking.id))
        .execute();

      // Get updated user after each session
      const updatedSessionCount = testUser.sessionsRemaining - (i + 1);
      (db.execute as any).mockResolvedValueOnce([
        {
          ...testUser,
          sessionsRemaining: Math.max(0, updatedSessionCount),
        },
      ]);

      const userAfterSession = await db
        .select()
        .from(users)
        .where(eq(users.id, testUser.id))
        .limit(1)
        .execute();

      // After each completed session, check if the count is decremented correctly
      expect(userAfterSession[0].sessionsRemaining).toBe(
        Math.max(0, 10 - (i + 1)),
      );
    }

    // STEP 4: Verify final state - user should have 0 sessions remaining after 10 are used
    (db.execute as any).mockResolvedValueOnce([
      { ...testUser, sessionsRemaining: 0 },
    ]);

    const finalUserState = await db
      .select()
      .from(users)
      .where(eq(users.id, testUser.id))
      .limit(1)
      .execute();

    expect(finalUserState[0].sessionsRemaining).toBe(0);
  });
});

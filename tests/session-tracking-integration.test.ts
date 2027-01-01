import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { eq, and } from "drizzle-orm";
import { users, bookings, type User, type Booking } from "../db/schema";
import { db } from "../db";

// Mock express and database
vi.mock("express", () => {
  const mockExpress = {
    json: vi.fn(() => (req: any, res: any, next: any) => next()),
    Router: vi.fn(() => ({
      post: vi.fn(),
      get: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
    })),
  };
  return {
    default: vi.fn(() => mockExpress),
    json: mockExpress.json,
  };
});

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

vi.mock("drizzle-orm", () => {
  return {
    eq: vi.fn().mockImplementation((a, b) => ({ field: a, value: b })),
    and: vi.fn().mockImplementation((...conditions) => ({ conditions })),
    lt: vi
      .fn()
      .mockImplementation((a, b) => ({ field: a, value: b, operator: "<" })),
    relations: vi.fn().mockImplementation(() => ({})),
  };
});

describe("Process Completed Sessions Endpoint", () => {
  // Mock user with 10 sessions
  const mockUser: User = {
    id: 123,
    name: "Test User",
    phone: "+1234567890",
    gender: "male" as const,
    city: "Test City",
    isAdmin: true,
    sessionCount: 0,
    sessionsRemaining: 10, // User starts with 10 sessions
    isVerified: true,
    whatsappNotifications: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    segment: "regular" as const,
    loyaltyPoints: 0,
  };

  // Mock 10 active bookings
  const mockBookings: Booking[] = Array(10)
    .fill(null)
    .map((_, index) => ({
      id: index + 1,
      userId: mockUser.id,
      date: new Date("2025-04-09"), // Yesterday's date
      timeSlot: "10:00",
      status: "active" as const, // All bookings start as active
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

  // Mock request and response
  const mockReq = {
    isAuthenticated: vi.fn().mockReturnValue(true),
    user: { ...mockUser, isAdmin: true },
  };
  const mockRes = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
  };

  beforeEach(() => {
    vi.resetAllMocks();

    // Emulate the handler's read/write sequence without connecting to a database.
    (db.select as any).mockReturnThis();
    (db.from as any).mockReturnThis();
    (db.where as any).mockReturnThis();
    (db.limit as any).mockReturnThis();
    (db.update as any).mockReturnThis();
    (db.set as any).mockReturnThis();
    const execute = db.execute as any;
    execute.mockResolvedValue([]).mockResolvedValueOnce(mockBookings);
    for (let i = 0; i < mockBookings.length; i++) {
      execute
        .mockResolvedValueOnce([]) // mark booking complete
        .mockResolvedValueOnce([{ ...mockUser, sessionsRemaining: 10 - i, sessionCount: i }])
        .mockResolvedValueOnce([]); // update user balance
    }
    mockRes.status.mockReturnThis();
    mockRes.json.mockReturnThis();
    mockRes.send.mockReturnThis();

    // Mock authentication
    mockReq.isAuthenticated.mockReturnValue(true);
  });

  it("should process 10 bookings and reduce the user's session count to 0", async () => {
    // Import the routes function - we're only testing the handler logic
    const { processCompletedSessions } = await import(
      "./session-process-handler"
    );

    // Execute the handler
    await processCompletedSessions(mockReq as any, mockRes as any);

    // Check that select was called to find active bookings
    expect(db.select).toHaveBeenCalled();
    expect(db.from).toHaveBeenCalledWith(bookings);

    // Verify that each booking was updated to "completed"
    expect(db.update).toHaveBeenCalledTimes(20); // One booking and one user update per session
    expect(db.set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "completed",
      }),
    );

    // Verify that user's sessions were decremented
    expect(db.update).toHaveBeenCalledWith(users);
    expect(db.set).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionsRemaining: 0, // Should be 0 after processing 10 bookings
      }),
    );

    // Verify that the response was correct
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("Processed 10 past bookings"),
        results: expect.objectContaining({
          completed: 10,
          sessionsDeducted: 10,
        }),
      }),
    );
  });
});

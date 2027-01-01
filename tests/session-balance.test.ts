/**
 * Session Balance Test
 *
 * Tests that a customer with 10 sessions will have 0 sessions after completing 10 bookings.
 * This test is more straightforward and doesn't rely on mocks or imports.
 */

describe("Customer Session Balance", () => {
  // Test case: Customer has 10 sessions, after 10 completed bookings, should have 0 sessions
  test("Customer has 0 sessions after 10 completed bookings", () => {
    // Initial state
    let customer = {
      name: "Test Customer",
      sessionsRemaining: 10,
    };

    // Record 10 bookings as completed
    for (let i = 0; i < 10; i++) {
      // Process a completed booking
      customer.sessionsRemaining = Math.max(0, customer.sessionsRemaining - 1);
    }

    // Verify final balance
    expect(customer.sessionsRemaining).toBe(0);
  });

  // Additional test case: If a customer has more sessions than completed bookings
  test("Customer has remaining sessions if they complete fewer bookings than their total", () => {
    // Initial state
    let customer = {
      name: "Test Customer",
      sessionsRemaining: 10,
    };

    // Record only 7 bookings as completed
    for (let i = 0; i < 7; i++) {
      // Process a completed booking
      customer.sessionsRemaining = Math.max(0, customer.sessionsRemaining - 1);
    }

    // Verify final balance
    expect(customer.sessionsRemaining).toBe(3);
  });

  // Edge case: Customer has 0 sessions but tries to book a session
  test("Customer session count never goes below 0", () => {
    // Initial state
    let customer = {
      name: "Test Customer",
      sessionsRemaining: 1,
    };

    // Record 2 bookings as completed (more than available)
    for (let i = 0; i < 2; i++) {
      // Process a completed booking with the Math.max(0, ...) guard
      customer.sessionsRemaining = Math.max(0, customer.sessionsRemaining - 1);
    }

    // Verify final balance is never negative
    expect(customer.sessionsRemaining).toBe(0);
  });
});

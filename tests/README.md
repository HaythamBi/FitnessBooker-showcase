# Testing Suite for Fitness Studio Booking Application

This directory contains tests for various components of the booking application, with a focus on critical business logic.

## Smart Expand Open Slot Algorithm Tests

File: `smart-expand-timeslot.test.ts`

These tests validate the Smart Expand Open Slot algorithm that dynamically manages time slot visibility based on booking percentages.

### What It Tests

The test suite verifies that:

1. **Percentage Recalculation** - The algorithm properly recalculates booking percentages after adding each new time slot
2. **Expansion Stopping** - Expansion stops when the booking percentage drops below the configured threshold
3. **Multiple Scenarios** - Different initial booking percentages (60%, 100%) are handled correctly
4. **Algorithm Accuracy** - The math is correct for determining when to stop expansion

### Key Algorithm Requirements

The Smart Expand Open Slot algorithm must meet these requirements:

- Always show time slots with existing bookings
- Expand available slots when booking percentage reaches threshold (default: 60%)
- Add slots in chronological order from the configured studio hours
- Recalculate booking percentage after each slot addition
- Stop expansion immediately when percentage drops below threshold
- Add no more than the configured maximum expansion (default: 3 hours)

### Example Scenarios

The tests cover scenarios like:

1. Starting with 3/5 slots booked (60%), adding 1 slot drops to 3/6 (50%), so expansion stops
2. Starting with 4/4 slots booked (100%), adding slots stops at 4/7 (57.1%)
3. Real-world implementation with studio configuration parameters

## Session Tracking Tests

Files:
- `session-balance.test.ts`
- `session-system.test.ts`
- `session-tracking-integration.test.ts`

These tests validate that user session counts are properly managed through the booking lifecycle.

## Running the Tests

```
npx vitest tests/smart-expand-timeslot.test.ts
```

## Recent Improvements

- **April 2025**: Fixed critical issues with the Smart Expand Open Slot algorithm:
  - Fixed incorrect percentage calculation that could cause over-expansion
  - Added proper stopping mechanism when percentage drops below threshold
  - Ensured consistent slot sorting for predictable expansion
  - Added detailed logging for easier troubleshooting
  - Added comprehensive test coverage to prevent regressions
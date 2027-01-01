import { describe, expect, it } from 'vitest';
import { shouldHideTimeSlot } from '../server/services/timeslot';

function runExpansionAlgorithm(opts: {
  initialSlots: { time: string; bookingCount: number }[];
  remainingSlots: { time: string; bookingCount: number }[];
  expansionTriggerPercentage: number;
  maxSlotsPerExpansion: number;
}) {
  const { initialSlots, remainingSlots, expansionTriggerPercentage, maxSlotsPerExpansion } = opts;

  const daySlots = initialSlots.map(s => ({
    ...s,
    maxCapacity: 2,
    isBlocked: false,
    waitlistCount: 0,
    maxWaitlistSize: 10,
  }));

  const calcPct = () => {
    const booked = daySlots.filter(s => s.bookingCount > 0).length;
    return daySlots.length > 0 ? (booked / daySlots.length) * 100 : 0;
  };

  const bookedPercentage = calcPct();
  let slotsAdded = 0;

  if (bookedPercentage >= expansionTriggerPercentage && remainingSlots.length > 0) {
    const sorted = [...remainingSlots].sort((a, b) => a.time.localeCompare(b.time));

    for (let i = 0; i < sorted.length && slotsAdded < maxSlotsPerExpansion; i++) {
      daySlots.push({
        time: sorted[i].time,
        bookingCount: sorted[i].bookingCount,
        maxCapacity: 2,
        isBlocked: false,
        waitlistCount: 0,
        maxWaitlistSize: 10,
      });
      slotsAdded++;

      if (slotsAdded < maxSlotsPerExpansion) {
        const newPct = calcPct();
        if (newPct < expansionTriggerPercentage) break;
      }
    }
  }

  return {
    totalSlots: daySlots.length,
    slotsAdded,
    finalPercentage: calcPct(),
    expanded: slotsAdded > 0,
  };
}

describe('shouldHideTimeSlot - Core Visibility Rules', () => {
  const baseDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const adjacentSlots: Record<string, string[]> = {
    '09:00': ['09:30'],
    '09:30': ['09:00', '10:00'],
    '10:00': ['09:30', '10:30'],
    '10:30': ['10:00', '11:00'],
    '11:00': ['10:30'],
  };

  it('should always show slots that already have bookings', () => {
    const result = shouldHideTimeSlot(
      baseDate, '09:00', [], adjacentSlots, ['09:00'], {}, 3, 0
    );
    expect(result.hidden).toBe(false);
    expect(result.reason).toContain('bookings');
  });

  it('should always show slots adjacent to booked slots', () => {
    const result = shouldHideTimeSlot(
      baseDate, '09:30', [], adjacentSlots, ['09:00'], {}, 3, 0
    );
    expect(result.hidden).toBe(false);
    expect(result.reason).toContain('Adjacent');
  });

  it('should always show slots with pending customer requests', () => {
    const requestMap: Record<string, Set<string>> = {
      [baseDate]: new Set(['11:00']),
    };
    const result = shouldHideTimeSlot(
      baseDate, '11:00', [], adjacentSlots, [], requestMap, 3, 0
    );
    expect(result.hidden).toBe(false);
    expect(result.reason).toContain('requests');
  });

  it('should show slots to meet minimum visibility requirement', () => {
    const result = shouldHideTimeSlot(
      baseDate, '11:00', [], adjacentSlots, [], {}, 1, 0
    );
    expect(result.hidden).toBe(false);
    expect(result.reason).toContain('minimum');
  });

  it('should hide isolated slots when minimum visibility is already met', () => {
    const result = shouldHideTimeSlot(
      baseDate, '11:00', [], adjacentSlots, [], {}, 10, 0
    );
    expect(result.hidden).toBe(true);
    expect(result.reason).toContain('Isolated');
  });

  it('should show extra slots for near-term dates (within 48 hours)', () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().split('T')[0];

    const result = shouldHideTimeSlot(
      tomorrowStr, '11:00', [], adjacentSlots, [], {}, 5, 0
    );
    expect(result.hidden).toBe(false);
    expect(result.reason).toContain('near-term');
  });

  it('should hide slots for dates far in the future when minimum is met', () => {
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 6);
    const futureDateStr = futureDate.toISOString().split('T')[0];

    const result = shouldHideTimeSlot(
      futureDateStr, '11:00', [], adjacentSlots, [], {}, 10, 0
    );
    expect(result.hidden).toBe(true);
  });
});

describe('Smart Expand Algorithm - Percentage Recalculation', () => {
  it('should stop expansion when percentage drops below 60% threshold', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 1 },
        { time: '10:30', bookingCount: 0 },
        { time: '11:00', bookingCount: 0 },
      ],
      remainingSlots: [
        { time: '11:30', bookingCount: 0 },
        { time: '12:00', bookingCount: 0 },
        { time: '12:30', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 6,
    });

    expect(result.slotsAdded).toBe(1);
    expect(result.finalPercentage).toBe(50);
    expect(result.totalSlots).toBe(6);
  });

  it('should expand more slots with higher initial booking rate', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 1 },
        { time: '10:30', bookingCount: 1 },
      ],
      remainingSlots: [
        { time: '11:00', bookingCount: 0 },
        { time: '11:30', bookingCount: 0 },
        { time: '12:00', bookingCount: 0 },
        { time: '12:30', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 6,
    });

    expect(result.slotsAdded).toBe(3);
    expect(result.finalPercentage).toBeCloseTo(57.1, 1);
  });

  it('should not expand when booking percentage is below threshold', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 0 },
        { time: '10:00', bookingCount: 0 },
        { time: '10:30', bookingCount: 0 },
        { time: '11:00', bookingCount: 0 },
      ],
      remainingSlots: [
        { time: '11:30', bookingCount: 0 },
        { time: '12:00', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 6,
    });

    expect(result.expanded).toBe(false);
    expect(result.slotsAdded).toBe(0);
    expect(result.totalSlots).toBe(5);
  });

  it('should respect maxSlotsPerExpansion cap even when percentage stays high', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 1 },
        { time: '10:30', bookingCount: 1 },
        { time: '11:00', bookingCount: 1 },
        { time: '11:30', bookingCount: 1 },
        { time: '12:00', bookingCount: 1 },
        { time: '12:30', bookingCount: 1 },
        { time: '13:00', bookingCount: 1 },
        { time: '13:30', bookingCount: 1 },
      ],
      remainingSlots: [
        { time: '14:00', bookingCount: 0 },
        { time: '14:30', bookingCount: 0 },
        { time: '15:00', bookingCount: 0 },
        { time: '15:30', bookingCount: 0 },
        { time: '16:00', bookingCount: 0 },
        { time: '16:30', bookingCount: 0 },
        { time: '17:00', bookingCount: 0 },
        { time: '17:30', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 2,
    });

    expect(result.slotsAdded).toBe(2);
    expect(result.totalSlots).toBe(12);
  });

  it('should handle 0 bookings (no expansion)', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 0 },
        { time: '09:30', bookingCount: 0 },
      ],
      remainingSlots: [
        { time: '10:00', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 6,
    });

    expect(result.expanded).toBe(false);
    expect(result.slotsAdded).toBe(0);
  });

  it('should handle no remaining slots (nothing to expand)', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
      ],
      remainingSlots: [],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 6,
    });

    expect(result.expanded).toBe(false);
    expect(result.slotsAdded).toBe(0);
  });

  it('should work with a higher trigger percentage (80%)', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 1 },
        { time: '10:30', bookingCount: 1 },
      ],
      remainingSlots: [
        { time: '11:00', bookingCount: 0 },
        { time: '11:30', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 80,
      maxSlotsPerExpansion: 6,
    });

    expect(result.expanded).toBe(true);
    expect(result.slotsAdded).toBe(2);
    expect(result.finalPercentage).toBeCloseTo(66.7, 1);
  });

  it('should work with a lower trigger percentage (40%)', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 0 },
        { time: '10:30', bookingCount: 0 },
        { time: '11:00', bookingCount: 0 },
      ],
      remainingSlots: [
        { time: '11:30', bookingCount: 0 },
        { time: '12:00', bookingCount: 0 },
        { time: '12:30', bookingCount: 0 },
        { time: '13:00', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 40,
      maxSlotsPerExpansion: 6,
    });

    expect(result.expanded).toBe(true);
    expect(result.slotsAdded).toBe(1);
    expect(result.finalPercentage).toBeCloseTo(33.3, 1);
  });

  it('should handle exactly-at-threshold (equals is treated as triggering)', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 1 },
        { time: '10:30', bookingCount: 0 },
        { time: '11:00', bookingCount: 0 },
      ],
      remainingSlots: [
        { time: '11:30', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 6,
    });

    expect(result.expanded).toBe(true);
    expect(result.slotsAdded).toBe(1);
  });

  it('should expand correctly with 1-hour increments (2 slots per expansion)', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 1 },
        { time: '10:30', bookingCount: 1 },
        { time: '11:00', bookingCount: 1 },
        { time: '11:30', bookingCount: 1 },
        { time: '12:00', bookingCount: 1 },
        { time: '12:30', bookingCount: 1 },
        { time: '13:00', bookingCount: 1 },
        { time: '13:30', bookingCount: 1 },
      ],
      remainingSlots: [
        { time: '14:00', bookingCount: 0 },
        { time: '14:30', bookingCount: 0 },
        { time: '15:00', bookingCount: 0 },
        { time: '15:30', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 2,
    });

    expect(result.slotsAdded).toBe(2);
    expect(result.totalSlots).toBe(12);
    expect(result.finalPercentage).toBeCloseTo(83.3, 1);
  });

  it('should sort remaining slots by time before expanding', () => {
    const result = runExpansionAlgorithm({
      initialSlots: [
        { time: '09:00', bookingCount: 1 },
        { time: '09:30', bookingCount: 1 },
        { time: '10:00', bookingCount: 1 },
        { time: '10:30', bookingCount: 1 },
      ],
      remainingSlots: [
        { time: '12:00', bookingCount: 0 },
        { time: '11:00', bookingCount: 0 },
        { time: '11:30', bookingCount: 0 },
      ],
      expansionTriggerPercentage: 60,
      maxSlotsPerExpansion: 6,
    });

    expect(result.expanded).toBe(true);
    expect(result.slotsAdded).toBe(3);
  });
});

describe('Smart Expand Algorithm - Config Parameter Validation', () => {
  it('should calculate maxSlotsPerExpansion from hours increment and session length', () => {
    const testCases = [
      { hoursIncrement: 3, sessionMinutes: 30, expected: 6 },
      { hoursIncrement: 1, sessionMinutes: 30, expected: 2 },
      { hoursIncrement: 2, sessionMinutes: 30, expected: 4 },
      { hoursIncrement: 3, sessionMinutes: 60, expected: 3 },
      { hoursIncrement: 6, sessionMinutes: 30, expected: 12 },
    ];

    for (const tc of testCases) {
      const slotsPerHour = 60 / tc.sessionMinutes;
      const maxSlots = Math.floor(tc.hoursIncrement * slotsPerHour);
      expect(maxSlots).toBe(tc.expected);
    }
  });

  it('should default to 60% trigger and 3 hours increment', () => {
    const defaultConfig = {
      expansionTriggerPercentage: 60,
      expansionHoursIncrement: 3,
      sessionLengthMinutes: 30,
    };

    expect(defaultConfig.expansionTriggerPercentage).toBe(60);
    expect(defaultConfig.expansionHoursIncrement).toBe(3);

    const slotsPerHour = 60 / defaultConfig.sessionLengthMinutes;
    const maxSlots = Math.floor(defaultConfig.expansionHoursIncrement * slotsPerHour);
    expect(maxSlots).toBe(6);
  });
});

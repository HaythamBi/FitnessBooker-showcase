/**
 * Time Slot Management Service
 * 
 * This service implements the Smart Time Slot Management algorithm that:
 * 1. Controls which time slots are visible to customers
 * 2. Encourages contiguous bookings to optimize studio utilization
 * 3. Handles time slot requests and approvals
 */

import { db } from "../../db";
import { eq, and, or, gte, lte, sql, desc, asc } from "drizzle-orm";
import { bookings, blockedTimeSlots, timeSlotRequests, studioHours, studioConfig, users } from "../../db/schema";
import { format, addDays, isBefore, isAfter, parseISO, startOfDay } from "date-fns";

// Types for the algorithm

type TimeSlot = {
  time: string;
  bookingCount: number;
  maxCapacity: number;
  isBlocked: boolean;
  waitlistCount: number;
  maxWaitlistSize: number;
};

type DaySchedule = {
  date: string;
  slots: TimeSlot[];
};

// Cache for studio hours to avoid repeated DB queries
const studioHoursCache: Record<number, any> = {};
let studioConfigCache: any = null;
let lastCacheTimestamp = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache lifetime

/**
 * Clear the studio config cache (call after admin updates settings)
 */
export function clearStudioConfigCache() {
  studioConfigCache = null;
  Object.keys(studioHoursCache).forEach(key => delete studioHoursCache[Number(key)]);
  lastCacheTimestamp = 0;
}

/**
 * Get studio hours from cache or database
 */
async function getStudioHoursForDay(dayOfWeek: number): Promise<any> {
  const now = Date.now();
  
  // Clear cache if it's older than TTL
  if (now - lastCacheTimestamp > CACHE_TTL) {
    Object.keys(studioHoursCache).forEach(key => delete studioHoursCache[Number(key)]);
    studioConfigCache = null;
    lastCacheTimestamp = now;
  }
  
  // Return from cache if available
  if (studioHoursCache[dayOfWeek]) {
    return studioHoursCache[dayOfWeek];
  }
  
  // Get from database and cache the result
  const [studioHoursForDay] = await db
    .select()
    .from(studioHours)
    .where(eq(studioHours.dayOfWeek, dayOfWeek));
  
  if (studioHoursForDay) {
    studioHoursCache[dayOfWeek] = studioHoursForDay;
  }
  
  return studioHoursForDay;
}

/**
 * Get studio config from cache or database
 * Now with support for Smart Expand Open Slot configuration parameters
 */
async function getStudioConfig(): Promise<any> {
  const now = Date.now();
  
  // Clear cache if it's older than TTL
  if (now - lastCacheTimestamp > CACHE_TTL) {
    Object.keys(studioHoursCache).forEach(key => delete studioHoursCache[Number(key)]);
    studioConfigCache = null;
    lastCacheTimestamp = now;
  }
  
  // Return from cache if available
  if (studioConfigCache) {
    return studioConfigCache;
  }
  
  try {
    // Get from database and cache the result
    const [config] = await db
      .select()
      .from(studioConfig);
    
    if (config) {
      // The expansion parameters should always be set now due to our DB schema
      // but we'll add a safety check just in case
      if (config.expansionTriggerPercentage === undefined) {
        console.warn('expansionTriggerPercentage not found in database, using default 60%');
        config.expansionTriggerPercentage = 60;
      }
      
      if (config.expansionHoursIncrement === undefined) {
        console.warn('expansionHoursIncrement not found in database, using default 3 hours');
        config.expansionHoursIncrement = 3;
      }
      
      studioConfigCache = config;
    }
    
    return config;
  } catch (error) {
    console.error('Failed to initialize studio config:', error);
    
    // Return default configuration if DB query fails
    return {
      sessionLengthMinutes: 30,
      maxCapacityPerSlot: 2,
      bookingWindowDays: 7,
      maxWaitlistSize: 0,
      expansionTriggerPercentage: 60,
      expansionHoursIncrement: 3
    };
  }
}

/**
 * Generate time slots based on studio opening hours
 */
async function generateTimeSlotsForDate(date: Date): Promise<string[]> {
  // Get studio hours for the day of week
  // Sunday = 0, Monday = 1, etc.
  const dayOfWeek = date.getDay();
  
  try {
    const studioHoursForDay = await getStudioHoursForDay(dayOfWeek);
    
    if (!studioHoursForDay) {
      console.warn(`No studio hours defined for day of week ${dayOfWeek}`);
      return [];
    }
    
    const { openTime, closeTime } = studioHoursForDay;
    
    // Get studio config for session length
    const config = await getStudioConfig();
    
    if (!config) {
      console.error('No studio configuration found');
      return [];
    }
    
    const { sessionLengthMinutes } = config;
    
    // Parse open/close times and generate time slots
    const slots: string[] = [];
    
    // Parse hours and minutes from HH:MM format
    const [openHour, openMinute] = openTime.split(':').map(Number);
    const [closeHour, closeMinute] = closeTime.split(':').map(Number);
    
    // Convert to minutes for easier calculation
    let currentMinutes = openHour * 60 + openMinute;
    const endMinutes = closeHour * 60 + closeMinute;
    
    // Generate time slots until closing time
    while (currentMinutes + sessionLengthMinutes <= endMinutes) {
      const hour = Math.floor(currentMinutes / 60);
      const minute = currentMinutes % 60;
      
      slots.push(`${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`);
      
      currentMinutes += sessionLengthMinutes;
    }
    
    return slots;
  } catch (error) {
    console.error('Error generating time slots:', error);
    return [];
  }
}

/**
 * Batch fetch all time slot requests for a date range
 * Instead of querying individually for each slot
 */
async function getTimeSlotRequestsForDateRange(startDate: Date, endDate: Date): Promise<Record<string, Set<string>>> {
  try {
    const requests = await db
      .select()
      .from(timeSlotRequests)
      .where(
        and(
          gte(timeSlotRequests.date, startOfDay(startDate)),
          lte(timeSlotRequests.date, endDate),
          eq(timeSlotRequests.status, "pending")
        )
      );
    
    // Group by date and time slot for fast lookup
    const requestMap: Record<string, Set<string>> = {};
    
    for (const req of requests) {
      const dateStr = req.date.toISOString().split('T')[0];
      if (!requestMap[dateStr]) {
        requestMap[dateStr] = new Set();
      }
      requestMap[dateStr].add(req.timeSlot);
    }
    
    return requestMap;
  } catch (error) {
    console.error('Error fetching time slot requests:', error);
    return {};
  }
}

/**
 * Advanced algorithm that determines whether a time slot should be hidden
 * with enhanced dynamic expansion capabilities
 * 
 * The SmartExpand algorithm:
 * 1. Always shows slots that already have bookings
 * 2. Always shows slots adjacent to booked slots
 * 3. Dynamically expands visible slots based on:
 *    - Historical booking patterns
 *    - Time proximity (shows more slots for near-term dates)
 *    - Booking velocity (shows more slots during high-demand periods)
 *    - Customer requests
 * 4. Guarantees minimum slot visibility per day
 * 5. Prevents isolated slots to encourage contiguous bookings
 * 
 * LATEST IMPROVEMENTS (April 2025):
 * - Fixed critical issue where the algorithm wasn't properly recalculating booking percentages
 *   after adding each expansion slot
 * - Added intelligent stopping mechanism that halts expansion when the booking percentage
 *   drops below the configured threshold (default 60%)
 * - Improved slot sorting to ensure consistent expansion behavior
 * - Added detailed logging for easier debugging and monitoring
 * - Created comprehensive test suite to prevent regression issues
 */
export function shouldHideTimeSlot(
  dateStr: string,
  time: string, 
  allBookingsForDay: any[], 
  adjacentSlots: Record<string, string[]>,
  bookedSlots: string[],
  requestMap: Record<string, Set<string>>,
  visibleSlotCount: number,
  totalDemand: number = 0
): { hidden: boolean, reason?: string } {
  // Core visibility rules (always show these slots)
  
  // Rule 1: Always show slots that already have bookings
  if (bookedSlots.includes(time)) {
    return { hidden: false, reason: "Already has bookings" };
  }
  
  // Rule 2: Always show slots adjacent to booked slots
  for (const bookedSlot of bookedSlots) {
    if (adjacentSlots[bookedSlot]?.includes(time)) {
      return { hidden: false, reason: "Adjacent to booked slot" };
    }
  }
  
  // Rule 3: Always show slots with customer requests
  if (requestMap[dateStr]?.has(time)) {
    return { hidden: false, reason: "Has pending requests" };
  }

  // Dynamic expansion rules - determine if we should show more slots
  
  // Calculate date proximity factor (show more slots for dates closer to today)
  const today = new Date();
  const slotDate = new Date(dateStr);
  const daysDiff = Math.floor((slotDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const proximityFactor = Math.min(1, Math.max(0, 1 - (daysDiff / 7))); // 1.0 for today, decreasing to 0 for dates 7+ days away

  // Booking demand factor - more demand means more slots should be visible
  const demandFactor = Math.min(1.0, totalDemand / 10); // Normalize demand (0.0 to 1.0)
  
  // Minimum slots to show based on dynamic factors
  // Base: 3 slots, additional slots based on demand and proximity
  const minimumSlotsToShow = 3 + Math.floor(2 * proximityFactor) + Math.floor(3 * demandFactor);
  
  // Rule 4: Always show enough slots to meet minimum visibility requirement
  if (visibleSlotCount < minimumSlotsToShow) {
    return { 
      hidden: false, 
      reason: `Part of minimum ${minimumSlotsToShow} slots to show (proximity factor: ${proximityFactor.toFixed(2)}, demand factor: ${demandFactor.toFixed(2)})` 
    };
  }
  
  // Secondary proximity expansion - for very near-term dates, show even more slots
  if (daysDiff <= 2 && visibleSlotCount < 8) {
    return { 
      hidden: false, 
      reason: "Extra slot for near-term date (within 48 hours)" 
    };
  }
  
  // By default, hide isolated slots to encourage contiguous bookings
  return { 
    hidden: true, 
    reason: "Isolated slot - encouraging contiguous bookings" 
  };
}

/**
 * Get the schedule for a given date range
 * This implements the Smart Time Slot Management algorithm
 */
export async function getSchedule(
  startDate: Date, 
  endDate: Date,
  applySmartHiding: boolean = true
): Promise<DaySchedule[]> {
  const startTime = Date.now();
  console.log(`Starting schedule generation at ${startTime}ms`);
  
  try {
    // Get studio configuration for capacity info
    const config = await getStudioConfig();
    
    if (!config) {
      throw new Error('Studio configuration not found');
    }
    
    const { maxCapacityPerSlot, maxWaitlistSize } = config;
    
    // Get all bookings in the date range - this is a necessary DB query
    console.log(`Fetching bookings at ${Date.now() - startTime}ms`);
    const allBookings = await db
      .select()
      .from(bookings)
      .where(
        and(
          gte(bookings.date, startOfDay(startDate)),
          lte(bookings.date, endDate),
          or(
            eq(bookings.status, "active"),
            eq(bookings.status, "waitlist")
          )
        )
      );
    console.log(`Fetched ${allBookings.length} bookings in ${Date.now() - startTime}ms`);
    
    // Get all blocked time slots in the date range - this is a necessary DB query
    console.log(`Fetching blocked slots at ${Date.now() - startTime}ms`);
    const blockedSlots = await db
      .select()
      .from(blockedTimeSlots)
      .where(
        and(
          gte(blockedTimeSlots.date, startOfDay(startDate)),
          lte(blockedTimeSlots.date, endDate)
        )
      );
    console.log(`Fetched ${blockedSlots.length} blocked slots in ${Date.now() - startTime}ms`);
    
    // Batch fetch all time slot requests for the date range
    console.log(`Fetching time slot requests at ${Date.now() - startTime}ms`);
    const requestMap = await getTimeSlotRequestsForDateRange(startDate, endDate);
    console.log(`Fetched time slot requests in ${Date.now() - startTime}ms`);
    
    // Pre-process bookings and blocked slots by date for faster lookups
    const bookingsByDate: Record<string, any[]> = {};
    const blockedSlotsByDate: Record<string, any[]> = {};
    
    // Initialize the schedule with empty days
    const schedule: DaySchedule[] = [];
    let currentDate = new Date(startDate);
    
    // Pre-compute all the day strings we'll process
    const daysToProcess: { date: Date, dateStr: string }[] = [];
    while (isBefore(currentDate, endDate) || currentDate.toISOString().split('T')[0] === endDate.toISOString().split('T')[0]) {
      const dateStr = currentDate.toISOString().split('T')[0];
      daysToProcess.push({ date: new Date(currentDate), dateStr });
      currentDate = addDays(currentDate, 1);
    }
    
    // Group bookings by date for faster lookup
    allBookings.forEach(booking => {
      const dateStr = booking.date.toISOString().split('T')[0];
      if (!bookingsByDate[dateStr]) {
        bookingsByDate[dateStr] = [];
      }
      bookingsByDate[dateStr].push(booking);
    });
    
    // Group blocked slots by date for faster lookup
    blockedSlots.forEach(slot => {
      const dateStr = slot.date.toISOString().split('T')[0];
      if (!blockedSlotsByDate[dateStr]) {
        blockedSlotsByDate[dateStr] = [];
      }
      blockedSlotsByDate[dateStr].push(slot);
    });
    
    console.log(`Starting to process ${daysToProcess.length} days at ${Date.now() - startTime}ms`);
    
    // Now process each day
    // This array stores promises for parallel time slot generation
    const timeSlotPromises = daysToProcess.map(async ({ date, dateStr }) => {
      // Generate slots in parallel
      const timeSlots = await generateTimeSlotsForDate(date);
      return { date, dateStr, timeSlots };
    });
    
    // Wait for all time slot generation to complete
    const timeSlotResults = await Promise.all(timeSlotPromises);
    console.log(`Generated all time slots in ${Date.now() - startTime}ms`);
    
    // Process the days in the order we want them in the output
    for (const { date, dateStr, timeSlots } of timeSlotResults) {
      // Build adjacency map for the smart algorithm
      const adjacentSlots: Record<string, string[]> = {};
      for (let i = 0; i < timeSlots.length; i++) {
        adjacentSlots[timeSlots[i]] = [];
        
        // Add adjacent slots (previous and next)
        if (i > 0) adjacentSlots[timeSlots[i]].push(timeSlots[i-1]);
        if (i < timeSlots.length - 1) adjacentSlots[timeSlots[i]].push(timeSlots[i+1]);
      }
      
      // Get bookings and blocked slots for this date
      const dateBookings = bookingsByDate[dateStr] || [];
      const dateBlockedSlots = blockedSlotsByDate[dateStr] || [];
      
      // Group bookings by time slot for easier counting
      const bookingsBySlot: Record<string, any[]> = {};
      const waitlistBySlot: Record<string, any[]> = {};
      
      // Initialize for all potential slots
      timeSlots.forEach(time => {
        bookingsBySlot[time] = [];
        waitlistBySlot[time] = [];
      });
      
      // Populate the booking and waitlist maps
      dateBookings.forEach(booking => {
        if (booking.status === 'active') {
          if (!bookingsBySlot[booking.timeSlot]) {
            bookingsBySlot[booking.timeSlot] = [];
          }
          bookingsBySlot[booking.timeSlot].push(booking);
        } else if (booking.status === 'waitlist') {
          if (!waitlistBySlot[booking.timeSlot]) {
            waitlistBySlot[booking.timeSlot] = [];
          }
          waitlistBySlot[booking.timeSlot].push(booking);
        }
      });
      
      // Create a map of blocked slots
      const isSlotBlocked: Record<string, boolean> = {};
      dateBlockedSlots.forEach(blocked => {
        isSlotBlocked[blocked.timeSlot] = true;
      });
      
      // Keep track of booked slots for the smart algorithm
      const bookedSlots = Object.keys(bookingsBySlot).filter(
        slot => bookingsBySlot[slot]?.length > 0
      );
      
      // Create time slots with booking counts
      const daySlots: TimeSlot[] = [];
      
      // First, collect all slots that should definitely be visible
      // (booked slots, adjacent to booked slots, requested slots)
      const definitelyVisibleSlots: TimeSlot[] = [];
      const remainingSlots: { time: string, bookingCount: number, waitlistCount: number, isBlocked: boolean }[] = [];
      
      // First pass: collect definitely visible slots and remaining candidates
      for (const time of timeSlots) {
        const bookingCount = bookingsBySlot[time]?.length || 0;
        const waitlistCount = waitlistBySlot[time]?.length || 0;
        const isBlocked = !!isSlotBlocked[time];
        
        // No hiding for fully booked, blocked, or admin view slots
        if (!applySmartHiding || isBlocked || bookingCount >= maxCapacityPerSlot) {
          definitelyVisibleSlots.push({
            time,
            bookingCount,
            maxCapacity: maxCapacityPerSlot,
            isBlocked,
            waitlistCount,
            maxWaitlistSize
          });
          continue;
        }
        
        // Check for definite visibility criteria - booked, adjacent, or requested
        if (
          bookedSlots.includes(time) || // Has bookings
          bookedSlots.some(bookedSlot => adjacentSlots[bookedSlot]?.includes(time)) || // Adjacent to booking
          requestMap[dateStr]?.has(time) // Has request
        ) {
          definitelyVisibleSlots.push({
            time,
            bookingCount,
            maxCapacity: maxCapacityPerSlot,
            isBlocked,
            waitlistCount,
            maxWaitlistSize
          });
        } else {
          // This is a candidate for hiding
          remainingSlots.push({ time, bookingCount, waitlistCount, isBlocked });
        }
      }
      
      // Add all the definitely visible slots first
      daySlots.push(...definitelyVisibleSlots);
      
      // Calculate total demand metrics for the day to inform our expansion algorithm
      const totalBookings = dateBookings.length;
      const totalRequests = requestMap[dateStr] ? requestMap[dateStr].size : 0;
      
      // Total demand = active bookings + waitlist entries + pending requests
      const totalDemand = totalBookings + totalRequests;
      
      console.log(`Day ${dateStr} - Initial visible slots: ${daySlots.length}, Total demand: ${totalDemand}`);
      
      // Apply the new percentage-based SmartExpand algorithm to dynamically determine which additional slots to show
      if (applySmartHiding && remainingSlots.length > 0) {
        // Sort remaining slots to prioritize earlier times
        remainingSlots.sort((a, b) => a.time.localeCompare(b.time));
        
        // Get the expansionTriggerPercentage and expansionHoursIncrement from config
        // These are now guaranteed to exist due to our database schema and form updates
        const expansionTriggerPercentage = config.expansionTriggerPercentage;
        const expansionHoursIncrement = config.expansionHoursIncrement;
        const sessionLengthMinutes = config.sessionLengthMinutes;
        const slotsPerHour = 60 / sessionLengthMinutes;
        const maxSlotsPerExpansion = Math.floor(expansionHoursIncrement * slotsPerHour);
        
        // First run the core algorithm to add essential slots
        let slotsAddedInPhase = 0;
        let remainingSlotsForPhase = [...remainingSlots]; // Create a copy of remaining slots for processing
        
        // Phase 1: Add slots that should be visible based on core algorithm rules
        for (let i = 0; i < remainingSlotsForPhase.length; i++) {
          const { time, bookingCount, waitlistCount, isBlocked } = remainingSlotsForPhase[i];
          
          // Apply the core algorithm
          const smartDecision = shouldHideTimeSlot(
            dateStr,
            time,
            dateBookings,
            adjacentSlots,
            bookedSlots,
            requestMap,
            daySlots.length, // current visible slot count
            totalDemand     // total booking demand for this day
          );
          
          // If the slot should be visible based on the core rules
          if (!smartDecision.hidden) {
            daySlots.push({
              time,
              bookingCount,
              maxCapacity: maxCapacityPerSlot,
              isBlocked,
              waitlistCount,
              maxWaitlistSize
            });
            
            // Remove this slot from our remaining slots
            remainingSlotsForPhase.splice(i, 1);
            i--; // Adjust index after removal
            
            console.log(`Added slot ${time} to day ${dateStr}: ${smartDecision.reason}`);
            slotsAddedInPhase++;
          }
        }
        
        console.log(`Day ${dateStr} - Added ${slotsAddedInPhase} slots based on core algorithm`);
        
        // Calculate the percentage of currently visible slots that have bookings
        const visibleSlotsWithBookingsCount = daySlots.filter(slot => slot.bookingCount > 0).length;
        const totalVisibleSlots = daySlots.length;
        const bookedPercentage = totalVisibleSlots > 0 
          ? (visibleSlotsWithBookingsCount / totalVisibleSlots) * 100 
          : 0;
          
        console.log(`Day ${dateStr} - Booked percentage: ${bookedPercentage.toFixed(1)}% (trigger: ${expansionTriggerPercentage}%)`);
          
        // Phase 2: Smart Expand Open Slot Algorithm
        // This algorithm dynamically adds time slots based on booking percentage
        // It has been enhanced to properly recalculate booking percentages after each slot is added
        // and intelligently stops expansion when the percentage drops below threshold
        if (bookedPercentage >= expansionTriggerPercentage && remainingSlotsForPhase.length > 0) {
          console.log(`Expanding by up to ${maxSlotsPerExpansion} additional slots (${expansionHoursIncrement} hours) due to high booking percentage`);
          
          // Sort remaining slots (they might be in a different order after Phase 1)
          // This ensures consistent expansion behavior regardless of input order
          remainingSlotsForPhase.sort((a, b) => a.time.localeCompare(b.time));
          
          // Add expansion slots
          let expansionSlotsAdded = 0;
          for (let i = 0; i < remainingSlotsForPhase.length && expansionSlotsAdded < maxSlotsPerExpansion; i++) {
            const { time, bookingCount, waitlistCount, isBlocked } = remainingSlotsForPhase[i];
            
            // Add the slot to the visible list
            daySlots.push({
              time,
              bookingCount,
              maxCapacity: maxCapacityPerSlot,
              isBlocked,
              waitlistCount,
              maxWaitlistSize
            });
            
            console.log(`Added slot ${time} to day ${dateStr}: Added as part of expansion (${expansionSlotsAdded + 1}/${maxSlotsPerExpansion})`);
            expansionSlotsAdded++;
            
            // CRITICAL IMPROVEMENT: After adding each expansion slot, recalculate the booking percentage
            // This ensures we don't add too many empty slots which would dilute the booking percentage
            if (expansionSlotsAdded < maxSlotsPerExpansion) {
              const newVisibleSlotsWithBookingsCount = daySlots.filter(slot => slot.bookingCount > 0).length;
              const newTotalVisibleSlots = daySlots.length;
              const newBookedPercentage = newTotalVisibleSlots > 0 
                ? (newVisibleSlotsWithBookingsCount / newTotalVisibleSlots) * 100 
                : 0;
              
              // CRITICAL IMPROVEMENT: If adding slots has dropped the percentage below threshold, stop adding more
              // This prevents over-expansion which would harm the studio's schedule optimization
              if (newBookedPercentage < expansionTriggerPercentage) {
                console.log(`Day ${dateStr} - Stopped expansion because booking percentage dropped to ${newBookedPercentage.toFixed(1)}%`);
                break;
              }
            }
          }
          
          console.log(`Day ${dateStr} - Added ${expansionSlotsAdded} slots from expansion`);
        }
      }
      
      // Sort the final slots by time
      daySlots.sort((a, b) => a.time.localeCompare(b.time));
      
      // Add the day to the schedule
      schedule.push({
        date: dateStr,
        slots: daySlots
      });
    }
    
    console.log(`Schedule generation completed in ${Date.now() - startTime}ms`);
    return schedule;
  } catch (error) {
    console.error('Error getting schedule:', error);
    return [];
  }
}

/**
 * Time Slot Management Service
 */
class TimeSlotService {
  /**
   * Get the schedule for a given date range with smart time slot management
   */
  async getSchedule(startDate: Date, endDate: Date, applySmartHiding: boolean = true): Promise<DaySchedule[]> {
    return getSchedule(startDate, endDate, applySmartHiding);
  }
  
  /**
   * Get the schedule without applying any hiding algorithm
   * Useful for admin views where all time slots should be visible
   */
  async getFullSchedule(startDate: Date, endDate: Date): Promise<DaySchedule[]> {
    return getSchedule(startDate, endDate, false);
  }
  
  /**
   * Block a specific time slot
   */
  async blockTimeSlot(date: Date, timeSlot: string, reason: string): Promise<boolean> {
    try {
      // First check if the slot is already blocked to avoid duplicates
      const existingBlock = await db
        .select()
        .from(blockedTimeSlots)
        .where(
          and(
            eq(blockedTimeSlots.date, startOfDay(date)),
            eq(blockedTimeSlots.timeSlot, timeSlot)
          )
        )
        .limit(1);
      
      if (existingBlock.length > 0) {
        // Update the existing block with the new reason
        await db
          .update(blockedTimeSlots)
          .set({
            reason,
            updatedAt: new Date()
          })
          .where(
            and(
              eq(blockedTimeSlots.date, startOfDay(date)),
              eq(blockedTimeSlots.timeSlot, timeSlot)
            )
          );
      } else {
        // Create a new block
        await db
          .insert(blockedTimeSlots)
          .values({
            date: startOfDay(date),
            timeSlot,
            reason,
            createdAt: new Date(),
            updatedAt: new Date()
          });
      }
      
      return true;
    } catch (error) {
      console.error('Error blocking time slot:', error);
      return false;
    }
  }
  
  /**
   * Unblock a specific time slot
   */
  async unblockTimeSlot(date: Date, timeSlot: string): Promise<boolean> {
    try {
      await db
        .delete(blockedTimeSlots)
        .where(
          and(
            eq(blockedTimeSlots.date, startOfDay(date)),
            eq(blockedTimeSlots.timeSlot, timeSlot)
          )
        );
      
      return true;
    } catch (error) {
      console.error('Error unblocking time slot:', error);
      return false;
    }
  }
  
  /**
   * Create a time slot request
   */
  async createTimeSlotRequest(
    userId: number,
    date: Date,
    timeSlot: string,
    requestNote?: string
  ): Promise<any> {
    try {
      // Check if user already has a pending request for this slot
      const existingRequests = await db
        .select()
        .from(timeSlotRequests)
        .where(
          and(
            eq(timeSlotRequests.userId, userId),
            eq(timeSlotRequests.date, startOfDay(date)),
            eq(timeSlotRequests.timeSlot, timeSlot),
            eq(timeSlotRequests.status, "pending")
          )
        );
      
      if (existingRequests.length > 0) {
        throw new Error('You already have a pending request for this time slot');
      }
      
      // Create the request
      const [request] = await db
        .insert(timeSlotRequests)
        .values({
          userId,
          date: startOfDay(date),
          timeSlot,
          requestNote: requestNote || null,
          status: "pending",
        })
        .returning();
      
      return request;
    } catch (error) {
      console.error('Error creating time slot request:', error);
      throw error;
    }
  }
  
  /**
   * Get pending time slot requests with caching for better performance
   */
  private cachedRequests: any[] | null = null; 
  private lastRequestsFetch = 0;
  private readonly REQUEST_CACHE_TTL = 2 * 60 * 1000; // 2 minutes cache
  
  async getPendingRequests(): Promise<any[]> {
    try {
      const now = Date.now();
      
      // Use cache if available and not expired
      if (this.cachedRequests && now - this.lastRequestsFetch < this.REQUEST_CACHE_TTL) {
        return this.cachedRequests;
      }
      
      // Fetch fresh data
      const pendingRequests = await db
        .select({
          id: timeSlotRequests.id,
          userId: timeSlotRequests.userId,
          date: timeSlotRequests.date,
          timeSlot: timeSlotRequests.timeSlot,
          requestNote: timeSlotRequests.requestNote,
          status: timeSlotRequests.status,
          createdAt: timeSlotRequests.createdAt,
          userName: users.name,
          userPhone: users.phone
        })
        .from(timeSlotRequests)
        .leftJoin(users, eq(timeSlotRequests.userId, users.id))
        .where(eq(timeSlotRequests.status, "pending"))
        .orderBy(desc(timeSlotRequests.createdAt));
      
      // Update cache
      this.cachedRequests = pendingRequests;
      this.lastRequestsFetch = now;
      
      return pendingRequests;
    } catch (error) {
      console.error('Error getting pending requests:', error);
      return [];
    }
  }
  
  /**
   * Get pending time slot requests for a specific user with caching
   */
  private userRequestsCache: Record<number, { data: any[], timestamp: number }> = {};
  
  async getUserRequests(userId: number): Promise<any[]> {
    try {
      const now = Date.now();
      
      // Use cache if available and not expired
      if (
        this.userRequestsCache[userId] && 
        now - this.userRequestsCache[userId].timestamp < this.REQUEST_CACHE_TTL
      ) {
        return this.userRequestsCache[userId].data;
      }
      
      // Fetch fresh data
      const userRequests = await db
        .select()
        .from(timeSlotRequests)
        .where(eq(timeSlotRequests.userId, userId))
        .orderBy(desc(timeSlotRequests.createdAt));
      
      // Update cache
      this.userRequestsCache[userId] = {
        data: userRequests,
        timestamp: now
      };
      
      return userRequests;
    } catch (error) {
      console.error('Error getting user requests:', error);
      return [];
    }
  }
  
  /**
   * Clear all caches - call this when data changes that would invalidate the caches
   */
  clearCaches(): void {
    this.cachedRequests = null;
    this.lastRequestsFetch = 0;
    this.userRequestsCache = {};
    // Also clear the global caches
    Object.keys(studioHoursCache).forEach(key => delete studioHoursCache[Number(key)]);
    studioConfigCache = null;
    lastCacheTimestamp = 0;
  }
}

export const timeSlotService = new TimeSlotService();
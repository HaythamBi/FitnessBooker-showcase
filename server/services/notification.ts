import { format, addHours, isWithinInterval, parse } from "date-fns";
import { smsService, MessageResult, NotificationType } from "./sms";
import { db } from "../../db";
import { 
  bookings, 
  users, 
  notificationTemplates, 
  notificationSettings,
  notificationHistory
} from "../../db/schema";
import { eq, and, lt, gte, between, desc, sql } from "drizzle-orm";
import { log } from "../vite";

// Type for notification data context
export type TemplateContext = {
  user?: {
    name: string;
    phone: string;
    [key: string]: any;
  };
  booking?: {
    date: Date;
    timeSlot: string;
    [key: string]: any;
  };
  payment?: {
    amount: string;
    sessionsBought: number;
    expiryDate?: Date;
    [key: string]: any;
  };
  studioName?: string;
  [key: string]: any;
};

// Type for notification processing result
export type ProcessResult = {
  total: number;
  sent: number;
  failed: number;
  skipped: number;
};

// The main notification service class
class NotificationService {
  private studioName: string = "Fitness Studio"; // Default name, should be configurable

  constructor() {
    // Initialize the notification service
    log("Notification service initialized");
  }

  /**
   * Format a message template with dynamic variables
   */
  formatTemplate(template: string, context: TemplateContext): string {
    return template.replace(/{{([\w.]+)}}/g, (match, path) => {
      const keys = path.split('.');
      let value: any = context;
      
      // Navigate through the context object
      for (const key of keys) {
        if (value === undefined || value === null) {
          return match; // Keep original placeholder if path not found
        }
        value = value[key];
      }
      
      // Format dates if needed
      if (value instanceof Date) {
        return format(value, 'MMMM do, yyyy');
      }
      
      return value !== undefined ? String(value) : match;
    });
  }

  /**
   * Create a notification record and schedule it for delivery
   */
  async createNotification({
    userId,
    bookingId,
    type,
    templateId,
    scheduledAt,
    context
  }: {
    userId: number;
    bookingId?: number;
    type: NotificationType;
    templateId: number;
    scheduledAt: Date;
    context: TemplateContext;
  }): Promise<number | null> {
    try {
      // Get the template
      const [template] = await db
        .select()
        .from(notificationTemplates)
        .where(eq(notificationTemplates.id, templateId));
      
      if (!template) {
        log(`Notification template ${templateId} not found`);
        return null;
      }

      // Format the message content with the provided context
      const messageContent = this.formatTemplate(template.body, {
        ...context,
        studioName: this.studioName
      });

      // Create the notification record
      const [notification] = await db
        .insert(notificationHistory)
        .values({
          userId,
          bookingId: bookingId || null,
          templateId,
          type,
          status: "queued",
          scheduledAt,
          messageContent,
        })
        .returning();

      return notification.id;
    } catch (error) {
      console.error('Failed to create notification:', error);
      return null;
    }
  }
  
  /**
   * Schedule session reminders for the next day
   */
  async scheduleSessionReminders(): Promise<{
    scheduled: number;
    errors: number;
  }> {
    try {
      // Get notification settings for session reminders
      const [settings] = await db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.type, "session_reminder"));
      
      if (!settings || !settings.enabled) {
        log("Session reminders are disabled");
        return { scheduled: 0, errors: 0 };
      }

      const hoursBeforeEvent = settings.hoursBeforeEvent || 24; // Default to 24 hours
      
      // Get template for session reminders
      const [template] = await db
        .select()
        .from(notificationTemplates)
        .where(and(
          eq(notificationTemplates.type, "session_reminder"),
          eq(notificationTemplates.active, true)
        ));
      
      if (!template) {
        log("No active session reminder template found");
        return { scheduled: 0, errors: 0 };
      }
      
      // Calculate the target date range based on hours before setting
      const now = new Date();
      const targetStart = addHours(now, hoursBeforeEvent - 1); // Give a 1-hour window
      const targetEnd = addHours(now, hoursBeforeEvent + 1);
      
      // Find all active bookings in the target time range
      const upcomingBookings = await db
        .select({
          booking: bookings,
          user: users
        })
        .from(bookings)
        .innerJoin(users, eq(bookings.userId, users.id))
        .where(and(
          eq(bookings.status, "active"),
          eq(bookings.notified, false),
          between(bookings.date, targetStart, targetEnd)
        ));
      
      log(`Found ${upcomingBookings.length} upcoming bookings for reminder notifications`);
      
      const results = {
        scheduled: 0,
        errors: 0
      };
      
      // Process each booking
      for (const { booking, user } of upcomingBookings) {
        // Skip users who have opted out of WhatsApp notifications
        if (!user.whatsappNotifications) {
          continue;
        }
        
        try {
          // Schedule the notification
          await this.createNotification({
            userId: user.id,
            bookingId: booking.id,
            type: "session_reminder",
            templateId: template.id,
            scheduledAt: now,
            context: {
              user,
              booking: {
                ...booking,
                date: booking.date
              }
            }
          });
          
          // Mark booking as notified
          await db
            .update(bookings)
            .set({ notified: true })
            .where(eq(bookings.id, booking.id));
          
          results.scheduled++;
        } catch (error) {
          console.error(`Failed to schedule reminder for booking ${booking.id}:`, error);
          results.errors++;
        }
      }
      
      log(`Scheduled ${results.scheduled} session reminders (${results.errors} errors)`);
      return results;
    } catch (error) {
      console.error('Failed to schedule session reminders:', error);
      return { scheduled: 0, errors: 0 };
    }
  }
  
  /**
   * Schedule waitlist notifications when a user moves from waitlist to active
   */
  async scheduleWaitlistNotifications(bookingId: number): Promise<boolean> {
    try {
      // Get the booking
      const [booking] = await db
        .select({
          booking: bookings,
          user: users
        })
        .from(bookings)
        .innerJoin(users, eq(bookings.userId, users.id))
        .where(eq(bookings.id, bookingId));
      
      if (!booking || booking.booking.status !== 'active' || !booking.user.whatsappNotifications) {
        return false;
      }
      
      // Get template for waitlist notifications
      const [template] = await db
        .select()
        .from(notificationTemplates)
        .where(and(
          eq(notificationTemplates.type, "waitlist"),
          eq(notificationTemplates.active, true)
        ));
      
      if (!template) {
        return false;
      }
      
      // Create the notification
      await this.createNotification({
        userId: booking.user.id,
        bookingId,
        type: "waitlist",
        templateId: template.id,
        scheduledAt: new Date(),
        context: {
          user: booking.user,
          booking: {
            ...booking.booking,
            date: booking.booking.date
          }
        }
      });
      
      return true;
    } catch (error) {
      console.error('Failed to schedule waitlist notification:', error);
      return false;
    }
  }
  
  /**
   * Schedule cancellation notifications
   */
  async scheduleCancellationNotification(bookingId: number): Promise<boolean> {
    try {
      // Get the booking
      const [booking] = await db
        .select({
          booking: bookings,
          user: users
        })
        .from(bookings)
        .innerJoin(users, eq(bookings.userId, users.id))
        .where(eq(bookings.id, bookingId));
      
      if (!booking || booking.booking.status !== 'cancelled' || !booking.user.whatsappNotifications) {
        return false;
      }
      
      // Get template for cancellation notifications
      const [template] = await db
        .select()
        .from(notificationTemplates)
        .where(and(
          eq(notificationTemplates.type, "cancellation"),
          eq(notificationTemplates.active, true)
        ));
      
      if (!template) {
        return false;
      }
      
      // Create the notification
      await this.createNotification({
        userId: booking.user.id,
        bookingId,
        type: "cancellation",
        templateId: template.id,
        scheduledAt: new Date(),
        context: {
          user: booking.user,
          booking: {
            ...booking.booking,
            date: booking.booking.date
          }
        }
      });
      
      return true;
    } catch (error) {
      console.error('Failed to schedule cancellation notification:', error);
      return false;
    }
  }
  
  /**
   * Process the notification queue and send pending messages
   */
  async processNotificationQueue(batchSize: number = 50): Promise<ProcessResult> {
    try {
      // Get notification settings
      const [settings] = await db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.type, "session_reminder")); // Using session_reminder settings for all
      
      const sendTimeStart = settings?.sendTimeStart || "09:00:00";
      const sendTimeEnd = settings?.sendTimeEnd || "20:00:00";
      
      // Check if we're within the allowed sending window
      const now = new Date();
      const currentTime = format(now, "HH:mm:ss");
      
      if (currentTime < sendTimeStart || currentTime > sendTimeEnd) {
        log(`Outside notification sending window (${sendTimeStart}-${sendTimeEnd})`);
        return { total: 0, sent: 0, failed: 0, skipped: 0 };
      }
      
      // Get pending notifications
      const pendingNotifications = await db
        .select({
          notification: notificationHistory,
          user: users
        })
        .from(notificationHistory)
        .innerJoin(users, eq(notificationHistory.userId, users.id))
        .where(and(
          eq(notificationHistory.status, "queued"),
          lt(notificationHistory.scheduledAt, now)
        ))
        .orderBy(notificationHistory.scheduledAt)
        .limit(batchSize);
      
      if (pendingNotifications.length === 0) {
        return { total: 0, sent: 0, failed: 0, skipped: 0 };
      }
      
      log(`Processing ${pendingNotifications.length} pending notifications`);
      
      const results: ProcessResult = {
        total: pendingNotifications.length,
        sent: 0,
        failed: 0,
        skipped: 0
      };
      
      // Process each notification
      for (const { notification, user } of pendingNotifications) {
        try {
          // Skip if user has opted out
          if (!user.whatsappNotifications) {
            await db
              .update(notificationHistory)
              .set({
                status: "skipped",
                statusMessage: "User opted out of notifications",
                updatedAt: now
              })
              .where(eq(notificationHistory.id, notification.id));
            
            results.skipped++;
            continue;
          }
          
          // Send the message
          const result = await smsService.sendWhatsAppMessage(
            user.phone,
            notification.messageContent
          );
          
          if (result.success) {
            // Update notification status
            await db
              .update(notificationHistory)
              .set({
                status: "sent",
                messageId: result.messageId,
                sentAt: now,
                updatedAt: now
              })
              .where(eq(notificationHistory.id, notification.id));
            
            results.sent++;
          } else {
            // Update with error
            await db
              .update(notificationHistory)
              .set({
                status: "failed",
                statusMessage: result.error,
                updatedAt: now
              })
              .where(eq(notificationHistory.id, notification.id));
            
            results.failed++;
          }
        } catch (error) {
          console.error(`Error processing notification ${notification.id}:`, error);
          
          // Update with error
          await db
            .update(notificationHistory)
            .set({
              status: "error",
              statusMessage: error instanceof Error ? error.message : "Unknown error",
              updatedAt: now
            })
            .where(eq(notificationHistory.id, notification.id));
          
          results.failed++;
        }
      }
      
      log(`Processed notifications: sent=${results.sent}, failed=${results.failed}, skipped=${results.skipped}`);
      return results;
    } catch (error) {
      console.error('Failed to process notification queue:', error);
      return { total: 0, sent: 0, failed: 0, skipped: 0 };
    }
  }
  
  /**
   * Send an announcement to multiple users
   */
  async sendAnnouncement({
    userIds,
    title,
    message
  }: {
    userIds: number[] | "all";
    title: string;
    message: string;
  }): Promise<{
    scheduled: number;
    errors: number;
  }> {
    try {
      // Create or get announcement template
      let template = await db
        .select()
        .from(notificationTemplates)
        .where(and(
          eq(notificationTemplates.type, "announcement"),
          eq(notificationTemplates.title, title)
        ))
        .then(results => results[0]);
      
      if (!template) {
        // Create a new template
        template = await db
          .insert(notificationTemplates)
          .values({
            type: "announcement",
            title,
            body: message,
            active: true
          })
          .returning()
          .then(results => results[0]);
      }
      
      // Get users to send to
      let targetUsers;
      if (userIds === "all") {
        targetUsers = await db
          .select()
          .from(users)
          .where(eq(users.whatsappNotifications, true));
      } else {
        targetUsers = await db
          .select()
          .from(users)
          .where(and(
            sql`${users.id} = ANY(${userIds})`,
            eq(users.whatsappNotifications, true)
          ));
      }
      
      if (targetUsers.length === 0) {
        return { scheduled: 0, errors: 0 };
      }
      
      log(`Scheduling announcement "${title}" for ${targetUsers.length} users`);
      
      const now = new Date();
      const results = {
        scheduled: 0,
        errors: 0
      };
      
      // Schedule notifications for each user
      for (const user of targetUsers) {
        try {
          await this.createNotification({
            userId: user.id,
            type: "announcement",
            templateId: template.id,
            scheduledAt: now,
            context: { user }
          });
          
          results.scheduled++;
        } catch (error) {
          console.error(`Failed to schedule announcement for user ${user.id}:`, error);
          results.errors++;
        }
      }
      
      return results;
    } catch (error) {
      console.error('Failed to send announcement:', error);
      return { scheduled: 0, errors: 0 };
    }
  }
  
  /**
   * Get notification statistics
   */
  async getNotificationStats(days: number = 7): Promise<any> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      
      // Get counts by status
      const statusCounts = await db
        .select({
          status: notificationHistory.status,
          count: sql<number>`count(*)`,
        })
        .from(notificationHistory)
        .where(gte(notificationHistory.createdAt, startDate))
        .groupBy(notificationHistory.status);
      
      // Get counts by type
      const typeCounts = await db
        .select({
          type: notificationHistory.type,
          count: sql<number>`count(*)`,
        })
        .from(notificationHistory)
        .where(gte(notificationHistory.createdAt, startDate))
        .groupBy(notificationHistory.type);
      
      // Get daily counts
      const dailyCounts = await db
        .select({
          date: sql<string>`DATE(${notificationHistory.createdAt})`,
          count: sql<number>`count(*)`,
        })
        .from(notificationHistory)
        .where(gte(notificationHistory.createdAt, startDate))
        .groupBy(sql`DATE(${notificationHistory.createdAt})`)
        .orderBy(sql`DATE(${notificationHistory.createdAt})`);
      
      return {
        statusCounts,
        typeCounts,
        dailyCounts,
        periodStart: startDate,
        periodEnd: new Date()
      };
    } catch (error) {
      console.error('Failed to get notification stats:', error);
      return null;
    }
  }
}

/**
 * Initialize default notification templates and settings
 */
export async function initializeNotifications(): Promise<void> {
  try {
    // Check if notification templates exist
    const templates = await db.select().from(notificationTemplates);
    
    if (templates.length === 0) {
      console.log("Initializing default notification templates...");
      // Define templates with explicit types
      const defaultTemplates = [
        {
          type: "session_reminder" as const,
          title: "Session Reminder",
          body: "Hello {{user.name}}, you have a fitness session booked for {{booking.date}} at {{booking.timeSlot}}. We look forward to seeing you at {{studioName}}!",
          active: true
        },
        {
          type: "waitlist" as const,
          title: "Waitlist Confirmation",
          body: "Good news {{user.name}}! A spot has opened up for your session on {{booking.date}} at {{booking.timeSlot}}. Your booking is now confirmed. See you at {{studioName}}!",
          active: true
        },
        {
          type: "cancellation" as const,
          title: "Booking Cancellation",
          body: "Hello {{user.name}}, your session on {{booking.date}} at {{booking.timeSlot}} has been cancelled. If you have any questions, please contact us.",
          active: true
        },
        {
          type: "balance_update" as const,
          title: "Session Balance Update",
          body: "Hello {{user.name}}, your session balance has been updated. You now have {{user.sessionsRemaining}} sessions remaining. Thank you for choosing {{studioName}}!",
          active: true
        }
      ];
      
      // Insert each template individually
      for (const template of defaultTemplates) {
        await db.insert(notificationTemplates).values({
          type: template.type,
          title: template.title,
          body: template.body,
          active: template.active
        });
      }
      
      console.log("Default notification templates created");
    }
    
    // Check if notification settings exist
    const settings = await db.select().from(notificationSettings);
    
    if (settings.length === 0) {
      console.log("Initializing default notification settings...");
      const defaultSettings = [
        {
          type: "session_reminder" as const,
          hoursBefore: 24,
          enabled: true,
          sendTimeStart: "09:00:00",
          sendTimeEnd: "20:00:00",
          batchSize: 50
        },
        {
          type: "waitlist" as const,
          hoursBefore: 0,  // immediate
          enabled: true,
          sendTimeStart: "09:00:00",
          sendTimeEnd: "20:00:00",
          batchSize: 50
        },
        {
          type: "cancellation" as const,
          hoursBefore: 0,  // immediate
          enabled: true,
          sendTimeStart: "09:00:00",
          sendTimeEnd: "20:00:00",
          batchSize: 50
        },
        {
          type: "balance_update" as const,
          hoursBefore: 0,  // immediate
          enabled: true,
          sendTimeStart: "09:00:00",
          sendTimeEnd: "20:00:00",
          batchSize: 50
        }
      ];
      
      // Insert each setting individually
      for (const setting of defaultSettings) {
        await db.insert(notificationSettings).values({
          type: setting.type,
          hoursBeforeEvent: setting.hoursBefore || null,
          enabled: setting.enabled,
          sendTimeStart: setting.sendTimeStart,
          sendTimeEnd: setting.sendTimeEnd,
          batchSize: setting.batchSize
        });
      }
      
      console.log("Default notification settings created");
    }
    
    console.log("Notification system initialized successfully");
  } catch (error) {
    console.error("Failed to initialize notification system:", error);
  }
}

export const notificationService = new NotificationService();
import "dotenv/config";
import twilio from "twilio";
import crypto from "crypto";
import { addMinutes, isBefore, format } from "date-fns";

// Types for message handling
export type MessageResult = {
  success: boolean;
  messageId?: string;
  status?: string;
  error?: string;
};

export type NotificationType = "session_reminder" | "cancellation" | "waitlist" | "balance_update" | "announcement" | "time_request";

// Default configuration that can be overridden by environment variables
const DEFAULT_CONFIG = {
  accountSid: process.env.TWILIO_ACCOUNT_SID,
  authToken: process.env.TWILIO_AUTH_TOKEN,
  phoneNumber: process.env.TWILIO_PHONE_NUMBER,
  whatsappNumber: process.env.TWILIO_WHATSAPP_NUMBER,
};

class SMSService {
  private client: twilio.Twilio | null = null;
  private readonly config: typeof DEFAULT_CONFIG;

  constructor(config = DEFAULT_CONFIG) {
    this.config = config;

    if (this.config.accountSid && this.config.authToken) {
      this.client = twilio(this.config.accountSid, this.config.authToken);
      console.log("SMS service initialized with Twilio");
    } else {
      console.warn(
        "Twilio credentials not configured, running in development mode",
      );
    }
  }

  /**
   * Format a phone number to ensure it has the proper country code
   */
  formatPhoneNumber(phoneNumber: string): string {
    return phoneNumber.startsWith("+")
      ? phoneNumber
      : `+${process.env.PHONE_COUNTRY_CODE || "972"}${phoneNumber.replace(/^0/, "")}`; // Default to Israel country code
  }

  /**
   * Send an SMS verification code
   */
  async sendVerificationCode(phoneNumber: string, code: string): Promise<boolean> {
    try {
      const formattedPhone = this.formatPhoneNumber(phoneNumber);

      if (!this.client || !this.config.phoneNumber) {
        console.warn("SMS provider not configured");
        return false;
      }

      await this.client.messages.create({
        body: `Your FitnessBooker verification code is: ${code}. Valid for 10 minutes.`,
        to: formattedPhone,
        from: this.config.phoneNumber,
      });
      return true;
    } catch (error) {
      console.error("Failed to send SMS:", error);
      return false;
    }
  }

  /**
   * Send a WhatsApp message with templated content
   */
  async sendWhatsAppMessage(
    phoneNumber: string,
    messageContent: string,
  ): Promise<MessageResult> {
    try {
      const formattedPhone = this.formatPhoneNumber(phoneNumber);

      if (!this.client || !this.config.whatsappNumber) {
        return { success: false, error: "WhatsApp provider not configured" };
      }

      const message = await this.client.messages.create({
        body: messageContent,
        from: `whatsapp:${this.config.whatsappNumber}`,
        to: `whatsapp:${formattedPhone}`,
      });
      
      return {
        success: true,
        messageId: message.sid,
        status: message.status
      };
    } catch (error) {
      console.error("Failed to send WhatsApp message:", error);
      const errorMsg = error instanceof Error ? error.message : String(error);
      return {
        success: false,
        error: errorMsg
      };
    }
  }

  /**
   * Legacy method for session reminders - uses the new system internally
   */
  async sendWhatsAppReminder(
    phoneNumber: string,
    sessionDetails: {
      date: Date;
      timeSlot: string;
    },
  ): Promise<boolean> {
    const reminderText = `Reminder: You have a fitness session booked for ${format(sessionDetails.date, 'MMMM do, yyyy')} at ${sessionDetails.timeSlot}. See you there!`;
    
    const result = await this.sendWhatsAppMessage(
      phoneNumber,
      reminderText
    );
    
    return result.success;
  }

  // Authentication and token handling methods
  generateVerificationCode(): string {
    return crypto.randomInt(100000, 1000000).toString();
  }

  generateSessionToken(): string {
    return crypto.randomBytes(32).toString("hex");
  }

  getVerificationExpiry(): Date {
    return addMinutes(new Date(), 10); // 10 minutes expiry
  }

  getSessionExpiry(): Date {
    return addMinutes(new Date(), 60 * 24 * 7); // 7 days session
  }

  isVerificationValid(expiryDate: Date | null): boolean {
    if (!expiryDate) return false;
    return isBefore(new Date(), expiryDate);
  }
}

export const smsService = new SMSService();

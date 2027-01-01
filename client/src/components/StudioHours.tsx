import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormDescription,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import React from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { t } from "@/lib/i18n";

const DAYS = t.studioHours.days;

const HOURS = Array.from({ length: 24 }, (_, i) => {
  const hour = i.toString().padStart(2, "0");
  return `${hour}:00`;
});

type StudioHour = {
  id: number;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
};

type StudioConfig = {
  id: number;
  sessionLengthMinutes: number;
  maxCapacityPerSlot: number;
  maxWaitlistSize: number;
  bookingWindowDays: number;
  expansionTriggerPercentage: number;
  expansionHoursIncrement: number;
  paymentLink: string;
};

const configSchema = z.object({
  maxCapacityPerSlot: z.coerce.number().int().min(1).max(10),
  maxWaitlistSize: z.coerce.number().int().min(0).max(10),
  expansionTriggerPercentage: z.coerce.number().int().min(0).max(100).default(60),
  expansionHoursIncrement: z.coerce.number().int().min(1).max(12).default(3),
  paymentLink: z.union([z.literal(""), z.string().url().refine(value => value.startsWith("https://"), "HTTPS required")]).default(""),
});

const hoursSchema = z.object({
  dayOfWeek: z.string(),
  openTime: z.string().regex(/^([0-1][0-9]|2[0-3]):00$/, "פורמט שעה לא תקין"),
  closeTime: z
    .string()
    .regex(/^([0-1][0-9]|2[0-3]):00$/, "פורמט שעה לא תקין"),
});

type ConfigFormData = z.infer<typeof configSchema>;
type HoursFormData = z.infer<typeof hoursSchema>;

export default function StudioHours() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const configForm = useForm<ConfigFormData>({
    resolver: zodResolver(configSchema),
    defaultValues: {
      maxCapacityPerSlot: 1,
      maxWaitlistSize: 0,
      expansionTriggerPercentage: 60,
      expansionHoursIncrement: 3,
      paymentLink: "",
    },
  });

  const hoursForm = useForm<HoursFormData>({
    resolver: zodResolver(hoursSchema),
    defaultValues: {
      dayOfWeek: "1",
      openTime: "09:00",
      closeTime: "17:00",
    },
  });

  const { data: config, isLoading: isConfigLoading } = useQuery<StudioConfig>({
    queryKey: ["/api/studio-config"],
  });

  const { data: hours = [] } = useQuery<StudioHour[]>({
    queryKey: ["/api/studio-hours"],
  });

  React.useEffect(() => {
    if (config) {
      configForm.reset({
        maxCapacityPerSlot: config.maxCapacityPerSlot,
        maxWaitlistSize: config.maxWaitlistSize,
        expansionTriggerPercentage: config.expansionTriggerPercentage || 60,
        expansionHoursIncrement: config.expansionHoursIncrement || 3,
        paymentLink: config.paymentLink || "",
      });
    }
  }, [config, configForm]);

  const configMutation = useMutation({
    mutationFn: async (data: ConfigFormData) => {
      const response = await fetch("/api/admin/studio-config", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText);
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/studio-config"] });
      toast({
        title: t.common.success,
        description: t.studioHours.configUpdated,
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: error.message,
      });
    },
  });

  const hoursMutation = useMutation({
    mutationFn: async (data: HoursFormData) => {
      const response = await fetch("/api/studio-hours", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          dayOfWeek: parseInt(data.dayOfWeek),
          openTime: data.openTime,
          closeTime: data.closeTime,
        }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/studio-hours"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bookings/weekly"] });

      toast({
        title: t.common.success,
        description: t.studioHours.hoursUpdated,
      });
      hoursForm.reset();
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: error.message,
      });
    },
  });

  if (isConfigLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t.studioHours.studioConfig}</CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...configForm}>
            <form
              onSubmit={configForm.handleSubmit((data) =>
                configMutation.mutate(data),
              )}
              className="space-y-4"
            >
              <FormField
                control={configForm.control}
                name="maxCapacityPerSlot"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.studioHours.maxCapacity}</FormLabel>
                    <FormControl>
                      <Input type="number" min="1" max="10" {...field} dir="ltr" />
                    </FormControl>
                    <FormDescription>
                      {t.studioHours.maxCapacityDesc}
                    </FormDescription>
                  </FormItem>
                )}
              />

              <FormField
                control={configForm.control}
                name="maxWaitlistSize"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.studioHours.maxWaitlist}</FormLabel>
                    <FormControl>
                      <Input type="number" min="0" max="10" {...field} dir="ltr" />
                    </FormControl>
                    <FormDescription>
                      {t.studioHours.maxWaitlistDesc}
                    </FormDescription>
                  </FormItem>
                )}
              />

              <div className="pt-4 border-t mt-4">
                <h3 className="text-lg font-medium mb-4">{t.studioHours.smartExpansion}</h3>
                
                <FormField
                  control={configForm.control}
                  name="expansionTriggerPercentage"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t.studioHours.expansionTrigger}</FormLabel>
                      <FormControl>
                        <Input type="number" min="0" max="100" {...field} dir="ltr" />
                      </FormControl>
                      <FormDescription>
                        {t.studioHours.expansionTriggerDesc}
                      </FormDescription>
                    </FormItem>
                  )}
                />

                <FormField
                  control={configForm.control}
                  name="expansionHoursIncrement"
                  render={({ field }) => (
                    <FormItem className="mt-4">
                      <FormLabel>{t.studioHours.expansionHours}</FormLabel>
                      <FormControl>
                        <Input type="number" min="1" max="12" {...field} dir="ltr" />
                      </FormControl>
                      <FormDescription>
                        {t.studioHours.expansionHoursDesc}
                      </FormDescription>
                    </FormItem>
                  )}
                />
              </div>

              <div className="pt-4 border-t mt-4">
                <h3 className="text-lg font-medium mb-4">{t.studioHours.paymentConfig}</h3>
                
                <FormField
                  control={configForm.control}
                  name="paymentLink"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t.studioHours.paymentLink}</FormLabel>
                      <FormControl>
                        <Input type="url" placeholder="https://example.com/payment" {...field} dir="ltr" />
                      </FormControl>
                      <FormDescription>
                        {t.studioHours.paymentLinkDesc}
                      </FormDescription>
                    </FormItem>
                  )}
                />
              </div>

              <Button
                type="submit"
                disabled={configMutation.isPending}
                className="w-full mt-6"
              >
                {configMutation.isPending && (
                  <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                )}
                {t.studioHours.saveConfig}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.studioHours.studioHoursTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-6">
            <div className="space-y-4">
              {hours.map((hour) => (
                <div
                  key={hour.id}
                  className="flex justify-between items-center py-2 border-b"
                >
                  <span className="font-medium">{DAYS[hour.dayOfWeek]}</span>
                  <span className="text-muted-foreground" dir="ltr">
                    {hour.openTime} - {hour.closeTime}
                  </span>
                </div>
              ))}
            </div>

            <Form {...hoursForm}>
              <form
                onSubmit={hoursForm.handleSubmit((data) =>
                  hoursMutation.mutate(data),
                )}
                className="space-y-4"
              >
                <FormField
                  control={hoursForm.control}
                  name="dayOfWeek"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t.studioHours.day}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t.studioHours.selectDay} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {DAYS.map((day, index) => (
                            <SelectItem key={index} value={index.toString()}>
                              {day}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                <FormField
                  control={hoursForm.control}
                  name="openTime"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t.studioHours.openingTime}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t.studioHours.selectTime} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {HOURS.map((hour) => (
                            <SelectItem key={hour} value={hour}>
                              {hour}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                <FormField
                  control={hoursForm.control}
                  name="closeTime"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t.studioHours.closingTime}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t.studioHours.selectTime} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {HOURS.map((hour) => (
                            <SelectItem key={hour} value={hour}>
                              {hour}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                <Button
                  type="submit"
                  disabled={hoursMutation.isPending}
                  className="w-full"
                >
                  {hoursMutation.isPending && (
                    <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                  )}
                  {t.studioHours.updateHours}
                </Button>
              </form>
            </Form>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

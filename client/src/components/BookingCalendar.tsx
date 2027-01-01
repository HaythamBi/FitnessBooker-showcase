import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { format, isBefore, parseISO, startOfToday, addDays } from "date-fns";
import { he } from "date-fns/locale";
import {
  Loader2,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Users,
  UserPlus,
  LucideIcon
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SyncIndicator } from "@/components/ui/sync-indicator";
import { useIsMobile } from "@/hooks/use-mobile";
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { t } from "@/lib/i18n";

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

type ViewMode = "day" | "week";

interface BookingCalendarProps {
  quickView?: boolean;
}

export default function BookingCalendar({ quickView = false }: BookingCalendarProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedDay, setSelectedDay] = useState<DaySchedule | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(quickView ? "day" : "day");
  const [isWaitlist, setIsWaitlist] = useState(false);
  const [syncError, setSyncError] = useState<Error | null>(null);
  const isMobile = useIsMobile();
  
  const { data: user } = useQuery<{
    id: number;
    name: string;
    sessionsRemaining: number;
    [key: string]: any;
  }>({
    queryKey: ['/api/user'],
    retry: false,
    refetchOnWindowFocus: true,
  });
  
  const hasAvailableSessions = user?.sessionsRemaining ? user.sessionsRemaining > 0 : false;
  
  const { data: studioConfig } = useQuery<{
    maxCapacityPerSlot: number;
    maxWaitlistSize: number;
    expansionTriggerPercentage: number;
    expansionHoursIncrement: number;
    paymentLink: string;
    [key: string]: any;
  }>({
    queryKey: ["/api/studio-config"],
  });
  
  const [isRequestDialogOpen, setIsRequestDialogOpen] = useState(false);
  const [requestTimeSlot, setRequestTimeSlot] = useState<string | null>(null);
  const [requestDate, setRequestDate] = useState<string | null>(null);
  const [requestNote, setRequestNote] = useState("");

  const {
    data: weekSchedule = [],
    isLoading,
    isRefetching,
    error,
  } = useQuery<DaySchedule[]>({
    queryKey: ["/api/bookings/weekly"],
    queryFn: async () => {
      const response = await fetch("/api/bookings/weekly", {
        credentials: "include",
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    staleTime: 1000 * 30,
    refetchInterval: 1000 * 60,
    retry: 3,
  });
  
  useEffect(() => {
    if (weekSchedule && weekSchedule.length > 0) {
      setSyncError(null);
      if (selectedDay) {
        const updatedDay = weekSchedule.find((d: DaySchedule) => d.date === selectedDay.date);
        if (updatedDay) {
          setSelectedDay(updatedDay);
        }
      }
    }
  }, [weekSchedule]);
  
  useEffect(() => {
    if (error) {
      setSyncError(error as Error);
      toast({
        variant: "destructive",
        title: t.booking.syncError,
        description: t.booking.syncErrorMsg,
      });
    }
  }, [error, toast]);

  const bookingMutation = useMutation({
    mutationFn: async () => {
      if (!selectedDay || !selectedTime) throw new Error(t.booking.selectDateFirst);
      
      if (!hasAvailableSessions) {
        throw new Error(t.booking.noSessionsError);
      }

      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          date: selectedDay.date,
          timeSlot: selectedTime,
          status: isWaitlist ? "waitlist" : "active",
        }),
      });

      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.common.success,
        description: isWaitlist
          ? t.booking.joinedWaitlist
          : t.booking.bookedSuccessfully,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/bookings/weekly"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bookings"] });
      queryClient.invalidateQueries({ queryKey: ["user"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user"] });
      setSelectedDay(null);
      setSelectedTime(null);
      setIsWaitlist(false);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: error.message,
      });
    },
  });
  
  const timeSlotRequestMutation = useMutation({
    mutationFn: async () => {
      if (!requestDate || !requestTimeSlot) throw new Error(t.booking.selectDateFirst);

      const response = await fetch("/api/time-slot-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          date: requestDate,
          timeSlot: requestTimeSlot,
          note: requestNote
        }),
      });

      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.booking.requestSubmitted,
        description: t.booking.requestSubmittedMsg,
      });
      setIsRequestDialogOpen(false);
      setRequestTimeSlot(null);
      setRequestDate(null);
      setRequestNote("");
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: error.message,
      });
    },
  });

  const filteredSchedule = weekSchedule
    .map((day: DaySchedule) => {
      const dayDate = parseISO(day.date);
      const isToday =
        format(dayDate, "yyyy-MM-dd") === format(new Date(), "yyyy-MM-dd");
      const currentTime = new Date();

      return {
        ...day,
        slots: day.slots.filter((slot: TimeSlot) => {
          const slotDateTime = parseISO(`${day.date}T${slot.time}`);
          if (isToday) {
            return !isBefore(slotDateTime, currentTime);
          }
          return true;
        }),
      };
    })
    .filter((day: DaySchedule) => {
      const dayDate = parseISO(day.date);
      const isValid =
        !isBefore(dayDate, startOfToday()) &&
        !isBefore(addDays(startOfToday(), 7), dayDate);
      return isValid && day.slots.length > 0;
    });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="flex justify-center gap-2 mb-4">
          <div className="w-24 h-8 rounded bg-muted animate-pulse" />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="w-16 h-16 rounded bg-muted animate-pulse flex-shrink-0"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error && !isRefetching) {
    return (
      <Card>
        <CardContent className="p-6 text-center">
          <AlertTriangle className="h-12 w-12 mx-auto mb-4 text-destructive" />
          <p className="text-muted-foreground">
            {t.booking.errorLoadingSchedule}
          </p>
          <Button
            onClick={() =>
              queryClient.invalidateQueries({
                queryKey: ["/api/bookings/weekly"],
              })
            }
            variant="outline"
            className="mt-4"
          >
            {t.common.retry}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const getSlotStatus = (slot: TimeSlot) => {
    const availableSpots = slot.maxCapacity - slot.bookingCount;
    
    if (slot.isBlocked) {
      return { 
        status: "blocked", 
        label: t.booking.slotStatus.blocked,
        icon: AlertTriangle,
        color: "text-gray-500",
        bgColor: "bg-gray-100", 
        hoverBgColor: "hover:bg-gray-200",
        fillPercentage: 100 
      };
    }
    
    if (availableSpots > 0) {
      const fillPercentage = (slot.bookingCount / slot.maxCapacity) * 100;
      
      if (fillPercentage === 0) {
        return { 
          status: "empty", 
          label: t.booking.slotStatus.available, 
          icon: CheckCircle2,
          color: "text-green-600",
          bgColor: "bg-green-50", 
          hoverBgColor: "hover:bg-green-100",
          fillPercentage: 0 
        };
      } else if (fillPercentage < 50) {
        return { 
          status: "available", 
          label: t.booking.slotStatus.available, 
          icon: Users,
          color: "text-blue-600",
          bgColor: "bg-blue-50", 
          hoverBgColor: "hover:bg-blue-100",
          fillPercentage 
        };
      } else {
        return { 
          status: "filling", 
          label: t.booking.slotStatus.fillingUp,
          icon: Users,
          color: "text-amber-600",
          bgColor: "bg-amber-50", 
          hoverBgColor: "hover:bg-amber-100",
          fillPercentage 
        };
      }
    }
    
    if (slot.waitlistCount < slot.maxWaitlistSize) {
      return { 
        status: "waitlist", 
        label: t.booking.slotStatus.waitlist, 
        icon: UserPlus,
        color: "text-rose-600",
        bgColor: "bg-rose-50", 
        hoverBgColor: "hover:bg-rose-100",
        fillPercentage: 100,
        waitlistPercentage: (slot.waitlistCount / slot.maxWaitlistSize) * 100
      };
    }
    
    return { 
      status: "full", 
      label: t.booking.slotStatus.full, 
      icon: Clock,
      color: "text-red-700",
      bgColor: "bg-red-50", 
      hoverBgColor: "hover:bg-red-100",
      fillPercentage: 100 
    };
  };

  const getSlotStyle = (slot: TimeSlot, isSelected: boolean) => {
    const slotStatus = getSlotStatus(slot);
    const availableSpots = slot.maxCapacity - slot.bookingCount;
    const canJoinWaitlist = slotStatus.status === "waitlist";
    const isAvailable = slotStatus.status === "empty" || slotStatus.status === "available" || slotStatus.status === "filling";
    const isFullyBooked = slotStatus.status === "full" || slotStatus.status === "waitlist";
    
    return cn(
      "transition-all relative rounded-lg border hover:border-primary/50",
      "touch-manipulation active:scale-95",
      isSelected && "ring-2 ring-primary border-primary",
      slotStatus.bgColor, 
      slotStatus.hoverBgColor,
      !isAvailable && !canJoinWaitlist && "cursor-not-allowed",
      canJoinWaitlist && "text-rose-600",
      isMobile
        ? "p-2 flex justify-between items-center h-12 w-[98%] min-w-0 overflow-hidden"
        : "p-3 flex flex-col items-start h-[85px]",
    );
  };

  if (quickView) {
    return (
      <div className="relative w-full overflow-hidden">
        <Card className="shadow-sm">
          <CardContent className="p-3">
            {isLoading ? (
              <div className="flex items-center justify-center h-24">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            ) : filteredSchedule.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-24">
                <Calendar className="h-6 w-6 mb-2 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">{t.booking.noAvailableSlots}</p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">{t.booking.availableToday}</span>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="h-6 px-2 py-1 text-xs" 
                    onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/bookings/weekly"] })}
                  >
                    <span className="ml-1">{t.common.refresh}</span>
                    <Loader2 className={cn("h-3 w-3", isRefetching ? "animate-spin" : "")} />
                  </Button>
                </div>
                
                <ScrollArea className="w-full pb-1">
                  <div className="flex gap-2 pb-1">
                    {filteredSchedule.slice(0, 3).map((day: DaySchedule) => {
                      const dayDate = parseISO(day.date);
                      const isToday = format(dayDate, "yyyy-MM-dd") === format(new Date(), "yyyy-MM-dd");
                      const totalSpots = day.slots.reduce((sum, slot) => sum + (slot.isBlocked ? 0 : slot.maxCapacity), 0);
                      const availableSpots = day.slots.reduce((sum, slot) => {
                        if (slot.isBlocked) return sum;
                        return sum + Math.max(0, slot.maxCapacity - slot.bookingCount);
                      }, 0);
                      
                      return (
                        <div
                          key={day.date}
                          className={cn(
                            "flex-shrink-0 rounded-lg border p-2 min-w-[90px]",
                            isToday ? "bg-primary/5 border-primary/40" : "bg-gray-50"
                          )}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium">
                              {isToday ? t.common.today : format(dayDate, "EEEE", { locale: he })}
                            </span>
                            <span className="text-xs text-muted-foreground" dir="ltr">
                              {format(dayDate, "d/M")}
                            </span>
                          </div>
                          
                          <div className="flex items-center gap-1">
                            <div className={cn(
                              "w-2 h-2 rounded-full",
                              availableSpots > 0 ? "bg-primary" : "bg-muted"
                            )} />
                            <span className="text-xs">
                              {availableSpots} {t.booking.of} {totalSpots} {t.booking.spotsOpen}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <ScrollBar orientation="horizontal" />
                </ScrollArea>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const NoSessionsOverlay = () => {
    if (hasAvailableSessions) return null;
    
    const paymentLink = studioConfig?.paymentLink || "";
    
    return (
      <div className="absolute inset-0 bg-white/60 backdrop-blur-sm z-10 flex flex-col items-center justify-center p-4 text-center">
        <div className="bg-white p-6 rounded-lg shadow-md border border-pink/20 max-w-sm">
          <AlertTriangle className="h-12 w-12 text-amber-500 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">{t.booking.noAvailableSessions}</h3>
          <p className="text-gray-600 mb-4">
            {t.booking.noRemainingSessionsMsg}
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <Button 
              variant="default"
              className="bg-blue hover:bg-blue/90 text-white"
              disabled={!paymentLink.startsWith("https://")}
              onClick={() => {
                if (paymentLink.startsWith('https://')) window.open(paymentLink, '_blank', 'noopener,noreferrer');
              }}
            >
              <CreditCard className="ml-2 h-4 w-4" />
              {t.booking.buySessions}
            </Button>
            <Button 
              variant="outline"
              onClick={() => {
                toast({
                  title: t.booking.contactStudio,
                  description: t.booking.contactStudioMsg,
                });
              }}
            >
              {t.booking.contactStudio}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 relative w-full overflow-x-hidden">
      {!quickView && <NoSessionsOverlay />}
      <div className="absolute top-2 left-2 z-50">
        <SyncIndicator
          status={
            syncError
              ? "error"
              : isRefetching || bookingMutation.isPending
                ? "syncing"
                : "synced"
          }
        />
      </div>
      {(isRefetching || bookingMutation.isPending) && (
        <div className="absolute inset-0 bg-background/50 backdrop-blur-sm z-40 flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      )}

      <Card className={isMobile ? "max-w-[100%] mx-auto" : ""}>
        <CardContent className={isMobile ? "p-2" : "p-4"}>
          <ScrollArea className="w-full">
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size={isMobile ? "sm" : "icon"}
                className="shrink-0"
              >
                <ChevronRight
                  className={`${isMobile ? "h-3 w-3" : "h-4 w-4"}`}
                />
                {isMobile && <span className="mr-1 text-xs">{t.common.prev}</span>}
              </Button>
              <div className="flex gap-2">
                {filteredSchedule.length > 0 ? (
                  filteredSchedule.map((day: DaySchedule) => {
                    const dayDate = parseISO(day.date);
                    const isSelected = selectedDay?.date === day.date;
                    const availableSpots = day.slots.reduce((sum, slot) => {
                      if (slot.isBlocked) return sum;
                      return sum + Math.max(0, slot.maxCapacity - slot.bookingCount);
                    }, 0);
                    const totalSpots = day.slots.reduce((sum, slot) => sum + (slot.isBlocked ? 0 : slot.maxCapacity), 0);

                    return (
                      <button
                        key={day.date}
                        onClick={() => setSelectedDay(day)}
                        className={cn(
                          "flex flex-col items-center w-16 p-2 rounded-lg transition-all",
                          "hover:bg-accent hover:text-accent-foreground",
                          "touch-manipulation active:scale-95",
                          isSelected
                            ? "bg-primary/10 text-primary ring-1 ring-primary"
                            : "text-foreground",
                        )}
                      >
                        <span className="text-xs font-medium">
                          {format(dayDate, "EEE", { locale: he })}
                        </span>
                        <span className="text-lg font-bold">
                          {format(dayDate, "d")}
                        </span>
                        
                        <div className="flex gap-0.5 mt-1 justify-center">
                          {(() => {
                            const bookedSpots = totalSpots - availableSpots;
                            const bookedPct = totalSpots > 0 ? Math.round((bookedSpots / totalSpots) * 100) : 0;
                            const availablePct = 100 - bookedPct;
                            
                            return (
                              <div className="w-full h-1.5 rounded-full overflow-hidden flex">
                                {availableSpots > 0 && (
                                  <div className="bg-green-500 h-full" style={{width: `${availablePct}%`}}></div>
                                )}
                                {bookedSpots > 0 && (
                                  <div className="bg-amber-500 h-full" style={{width: `${bookedPct}%`}}></div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        
                        <span className="text-xs text-muted-foreground mt-1">
                          {availableSpots} {isMobile ? "" : t.booking.open}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="p-4 text-center w-full">
                    <p className="text-muted-foreground">
                      {t.booking.noAvailableTimeSlots}
                    </p>
                    <Button
                      onClick={() =>
                        queryClient.invalidateQueries({
                          queryKey: ["/api/bookings/weekly"],
                        })
                      }
                      variant="outline"
                      size="sm"
                      className="mt-2"
                    >
                      {t.common.refresh}
                    </Button>
                  </div>
                )}
              </div>
              <Button
                variant="ghost"
                size={isMobile ? "sm" : "icon"}
                className="shrink-0"
              >
                <ChevronLeft
                  className={`${isMobile ? "h-3 w-3" : "h-4 w-4"}`}
                />
                {isMobile && <span className="mr-1 text-xs">{t.common.next}</span>}
              </Button>
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        </CardContent>
      </Card>

      {selectedDay && (
        <div className="space-y-2">
          <div
            className={cn(
              "font-medium",
              isMobile ? "text-xs px-2" : "text-sm px-4",
            )}
          >
            {format(
              parseISO(selectedDay.date),
              isMobile ? "EEEE, d בMMMM" : "EEEE, d בMMMM yyyy",
              { locale: he }
            )}
          </div>
          <Card className={isMobile ? "w-full mx-auto" : ""}>
            <CardContent className={cn("p-4", isMobile && "p-1")}>
              <ScrollArea
                className={`${isMobile ? "h-[320px]" : "h-[400px]"} w-full`}
              >
                <div
                  className={
                    isMobile
                      ? "flex flex-col space-y-1 w-full pr-1"
                      : "grid grid-cols-3 gap-2"
                  }
                >
                  {selectedDay.slots.map((slot: TimeSlot) => {
                    const isSelected = selectedTime === slot.time;
                    const availableSpots = slot.maxCapacity - slot.bookingCount;
                    const canJoinWaitlist =
                      !slot.isBlocked &&
                      availableSpots === 0 &&
                      slot.waitlistCount < slot.maxWaitlistSize;

                    return (
                      <button
                        key={slot.time}
                        onClick={() => {
                          setSelectedTime(slot.time);
                          setIsWaitlist(
                            availableSpots === 0 && canJoinWaitlist,
                          );
                        }}
                        disabled={!availableSpots && !canJoinWaitlist}
                        className={getSlotStyle(slot, isSelected)}
                        aria-label={`${t.booking.bookSession} ${slot.time}`}
                      >
                        {(() => {
                          const slotStatus = getSlotStatus(slot);
                          const StatusIcon = slotStatus.icon;
                          const availableSpots = slot.maxCapacity - slot.bookingCount;
                          
                          if (isMobile) {
                            return (
                              <>
                                <div className="flex items-center gap-1">
                                  <StatusIcon className={`h-3.5 w-3.5 ${slotStatus.color}`} />
                                  <div className="font-medium text-sm truncate" dir="ltr">
                                    {slot.time}
                                  </div>
                                </div>
                                
                                <div className="text-left flex flex-col items-start">
                                  <span className={`text-xs ${slotStatus.color} font-medium`}>
                                    {slotStatus.label}
                                  </span>
                                  {slotStatus.status !== "blocked" && (
                                    <div className="w-12 h-1 mt-1">
                                      <Progress 
                                        value={slotStatus.fillPercentage} 
                                        className={`h-1 ${slotStatus.status === "waitlist" ? "bg-rose-200" : slotStatus.status === "full" ? "bg-red-200" : "bg-primary-200"}`}
                                        indicatorClassName={(slotStatus.status === "waitlist" ? "bg-rose-500" : slotStatus.status === "full" ? "bg-red-500" : "bg-primary") as string}
                                      />
                                    </div>
                                  )}
                                </div>
                              </>
                            );
                          } else {
                            return (
                              <>
                                <div className="flex items-center justify-between w-full">
                                  <span className="font-medium text-sm" dir="ltr">
                                    {slot.time}
                                  </span>
                                  <StatusIcon className={`h-4 w-4 ${slotStatus.color}`} />
                                </div>
                                
                                <span className={`text-xs ${slotStatus.color} font-medium mt-1`}>
                                  {slotStatus.label}
                                </span>
                                
                                {slotStatus.status !== "blocked" && (
                                  <>
                                    <span className="text-xs text-muted-foreground mt-1">
                                      {slotStatus.status === "empty" && t.booking.noBookingsYet}
                                      {slotStatus.status === "available" && `${slot.bookingCount}/${slot.maxCapacity} ${t.booking.booked}`}
                                      {slotStatus.status === "filling" && `${availableSpots} ${t.booking.spotsLeft}`}
                                      {slotStatus.status === "waitlist" && `${t.booking.slotStatus.waitlist}: ${slot.waitlistCount}/${slot.maxWaitlistSize}`}
                                      {slotStatus.status === "full" && t.booking.noSpotsAvailable}
                                    </span>
                                    
                                    <div className="w-full h-1.5 mt-1.5">
                                      <Progress 
                                        value={slotStatus.fillPercentage} 
                                        className={`h-1.5 ${slotStatus.status === "waitlist" ? "bg-rose-200" : slotStatus.status === "full" ? "bg-red-200" : "bg-primary-200"}`}
                                        indicatorClassName={(slotStatus.status === "waitlist" ? "bg-rose-500" : slotStatus.status === "full" ? "bg-red-500" : "bg-primary") as string}
                                      />
                                    </div>
                                  </>
                                )}
                              </>
                            );
                          }
                        })()}
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>

              {selectedTime && (
                <Button
                  onClick={() => bookingMutation.mutate()}
                  disabled={bookingMutation.isPending || !hasAvailableSessions}
                  title={!hasAvailableSessions ? t.booking.noSessionsError : ""}
                  className={cn(
                    "w-full transition-transform active:scale-95",
                    isMobile ? "mt-3 text-sm py-2" : "mt-4",
                  )}
                >
                  {bookingMutation.isPending ? (
                    <>
                      <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                      {isMobile ? t.booking.processing : t.booking.pleaseWait}
                    </>
                  ) : isWaitlist ? (
                    t.booking.joinWaitlist
                  ) : (
                    t.booking.bookSession
                  )}
                </Button>
              )}
              
              {selectedDay && selectedDay.slots.length > 0 && 
                selectedDay.slots.every(slot => 
                  slot.isBlocked || 
                  (slot.bookingCount >= slot.maxCapacity && 
                   slot.waitlistCount >= slot.maxWaitlistSize)
                ) && (
                <div className="mt-4 text-center">
                  <p className="text-sm text-muted-foreground mb-2">
                    {t.booking.allSlotsUnavailable}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRequestDate(selectedDay.date);
                      setIsRequestDialogOpen(true);
                    }}
                    className="text-sm"
                  >
                    {t.booking.requestTimeSlot}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
      
      <Dialog open={isRequestDialogOpen} onOpenChange={setIsRequestDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t.booking.requestDialogTitle}</DialogTitle>
            <DialogDescription>
              {t.booking.requestDialogDesc}
            </DialogDescription>
          </DialogHeader>
          
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="date" className="text-start">
                {t.booking.date}
              </Label>
              <div className="col-span-3">
                <div className="p-2 border rounded">
                  {requestDate ? format(parseISO(requestDate), "EEEE, d בMMMM yyyy", { locale: he }) : t.booking.selectDateFirst}
                </div>
              </div>
            </div>
            
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="time" className="text-start">
                {t.booking.preferredTime}
              </Label>
              <div className="col-span-3">
                <select 
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
                  value={requestTimeSlot || ""}
                  onChange={(e) => setRequestTimeSlot(e.target.value)}
                  dir="ltr"
                >
                  <option value="">{t.booking.selectTime}</option>
                  {["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"].map(time => (
                    <option key={time} value={time}>
                      {time}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="note" className="text-start">
                {t.booking.note}
              </Label>
              <Textarea 
                id="note"
                className="col-span-3" 
                placeholder={t.booking.addDetails}
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setIsRequestDialogOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button 
              onClick={() => timeSlotRequestMutation.mutate()}
              disabled={!requestDate || !requestTimeSlot || timeSlotRequestMutation.isPending}
            >
              {timeSlotRequestMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin ml-2" />
              ) : null}
              {t.booking.submitRequest}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

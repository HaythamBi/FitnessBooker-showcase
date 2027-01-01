import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { format, parseISO, isToday, isTomorrow } from "date-fns";
import { he } from "date-fns/locale";
import { Loader2, Calendar, X, Clock, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { t } from "@/lib/i18n";

type Booking = {
  id: number;
  date: string;
  timeSlot: string;
  status: "active" | "waitlist" | "cancelled";
  waitlistPosition: number | null;
};

interface SessionListProps {
  compact?: boolean;
  limit?: number;
}

export default function SessionList({ compact = false, limit }: SessionListProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();

  const { data: bookings = [], isLoading } = useQuery<Booking[]>({
    queryKey: ["/api/bookings"],
  });

  const cancelMutation = useMutation({
    mutationFn: async (bookingId: number) => {
      const response = await fetch(`/api/bookings/${bookingId}`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/bookings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bookings/weekly"] });
      queryClient.invalidateQueries({ queryKey: ["user"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user"] });
      toast({
        title: t.common.success,
        description: t.sessions.cancelledSuccessfully,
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

  if (isLoading) {
    return (
      <Card className={compact ? "shadow-sm" : ""}>
        <CardContent className={cn("flex justify-center", compact || isMobile ? "p-3" : "p-6")}>
          <Loader2 className={cn("animate-spin text-primary", compact ? "h-6 w-6" : "h-8 w-8")} />
        </CardContent>
      </Card>
    );
  }

  const activeBookings = bookings.filter(b => b.status === 'active' || b.status === 'waitlist');

  if (activeBookings.length === 0) {
    return (
      <Card className={compact ? "shadow-sm border-dashed" : ""}>
        <CardContent className={cn(
          "text-center", 
          compact ? "p-3" : (isMobile ? "p-4" : "p-6")
        )}>
          <Calendar className={cn(
            "mx-auto mb-2 text-muted-foreground", 
            compact ? "h-6 w-6" : (isMobile ? "h-8 w-8" : "h-12 w-12")
          )} />
          <p className={cn(
            "text-muted-foreground", 
            compact ? "text-xs" : (isMobile && "text-sm")
          )}>
            {t.sessions.noUpcomingSessions}
          </p>
        </CardContent>
      </Card>
    );
  }

  const sortedBookings = [...activeBookings].sort((a, b) => {
    const dateA = new Date(`${a.date}T${a.timeSlot}`);
    const dateB = new Date(`${b.date}T${b.timeSlot}`);
    return dateA.getTime() - dateB.getTime();
  });

  const limitedBookings = limit ? sortedBookings.slice(0, limit) : sortedBookings;

  const formatBookingTime = (date: string, timeSlot: string) => {
    try {
      const fullDateTime = `${date.split("T")[0]}T${timeSlot}:00`;
      return format(parseISO(fullDateTime), "HH:mm");
    } catch (error) {
      console.error("Error formatting time:", error);
      return timeSlot;
    }
  };

  const getSessionTimeframe = (dateStr: string) => {
    try {
      const date = parseISO(dateStr);
      if (isToday(date)) return t.common.today;
      if (isTomorrow(date)) return t.common.tomorrow;
      return null;
    } catch (error) {
      return null;
    }
  };

  return (
    <div className={compact ? "space-y-2" : "space-y-4"}>
      {limitedBookings.map((booking) => {
        const timeframe = getSessionTimeframe(booking.date);
        
        if (compact) {
          return (
            <Card
              key={booking.id}
              className={cn(
                "transition-colors touch-manipulation group hover:shadow-sm",
                booking.status === "waitlist" 
                  ? "border-yellow-200 bg-yellow-50/50" 
                  : timeframe === t.common.today
                    ? "border-primary/30 bg-primary/5"
                    : ""
              )}
            >
              <CardContent className="p-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={cn(
                    "w-7 h-7 rounded-full flex items-center justify-center",
                    booking.status === "waitlist" 
                      ? "bg-yellow-100" 
                      : timeframe === t.common.today
                        ? "bg-primary/10" 
                        : "bg-gray-100"
                  )}>
                    <Clock className="h-3.5 w-3.5 text-primary" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1">
                      <span className="font-medium text-sm" dir="ltr">
                        {formatBookingTime(booking.date, booking.timeSlot)}
                      </span>
                      {booking.status === "waitlist" && (
                        <Badge
                          variant="secondary"
                          className="bg-yellow-100 text-yellow-700 text-[10px] px-1 py-0 h-4"
                        >
                          #{booking.waitlistPosition}
                        </Badge>
                      )}
                      {timeframe && booking.status !== "waitlist" && (
                        <Badge
                          variant="secondary"
                          className="bg-primary/10 text-primary text-[10px] px-1 py-0 h-4"
                        >
                          {timeframe}
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {format(parseISO(booking.date), "EEEE, d בMMMM", { locale: he })}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => cancelMutation.mutate(booking.id)}
                  disabled={cancelMutation.isPending}
                  className="h-6 w-6 p-0 opacity-70 group-hover:opacity-100"
                >
                  {cancelMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <X className="h-3 w-3" />
                  )}
                </Button>
              </CardContent>
            </Card>
          );
        }
        
        return (
          <Card
            key={booking.id}
            className={cn(
              "transition-colors touch-manipulation",
              booking.status === "waitlist" 
                ? "border-yellow-200 bg-yellow-50/50" 
                : timeframe === t.common.today
                  ? "border-primary/30 bg-primary/5"
                  : ""
            )}
          >
            <CardHeader className={cn("pb-4", isMobile && "p-3")}>
              <div className="flex justify-between items-start">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className={cn(
                      "w-6 h-6 rounded-full flex items-center justify-center",
                      booking.status === "waitlist" 
                        ? "bg-yellow-100" 
                        : timeframe === t.common.today
                          ? "bg-primary/10" 
                          : "bg-gray-100"
                    )}>
                      <Clock className="h-3.5 w-3.5 text-primary" />
                    </div>
                    <CardTitle className="text-base" dir="ltr">
                      {formatBookingTime(booking.date, booking.timeSlot)}
                    </CardTitle>
                    {booking.status === "waitlist" && (
                      <Badge
                        variant="secondary"
                        className={cn(
                          "bg-yellow-100 text-yellow-700 hover:bg-yellow-200",
                          isMobile ? "text-xs px-1 py-0" : "mr-2"
                        )}
                      >
                        {isMobile ? `#${booking.waitlistPosition}` : `${t.booking.slotStatus.waitlist} #${booking.waitlistPosition}`}
                      </Badge>
                    )}
                    {timeframe && booking.status !== "waitlist" && (
                      <Badge
                        variant="secondary"
                        className={cn(
                          "bg-primary/10 text-primary",
                          isMobile ? "text-xs px-1 py-0" : "mr-2"
                        )}
                      >
                        {timeframe}
                      </Badge>
                    )}
                  </div>
                  <CardDescription className={isMobile ? "text-xs" : ""}>
                    {format(parseISO(booking.date), isMobile ? "EEEE, d בMMMM" : "EEEE, d בMMMM yyyy", { locale: he })}
                  </CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => cancelMutation.mutate(booking.id)}
                  disabled={cancelMutation.isPending}
                  className="h-8 w-8 p-0"
                >
                  {cancelMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <X className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </CardHeader>
          </Card>
        );
      })}
    </div>
  );
}

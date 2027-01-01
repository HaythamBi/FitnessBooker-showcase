import { useState, useEffect } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { useUser } from "@/hooks/use-user";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { format } from "date-fns";
import { he as heLocale } from "date-fns/locale";
import { t } from "@/lib/i18n";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";

// Import all the missing components and dependencies
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import WhatsAppManager from "@/components/WhatsAppManager";
import StudioHours from "@/components/StudioHours";
import {
  Activity,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  DollarSign,
  Edit,
  Loader2,
  LogOut,
  MoreHorizontal,
  Plus,
  Search,
  Users,
  User as UserIcon,
  Ban,
  Trash2,
  Eye,
  AlertTriangle,
} from "lucide-react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { subDays, isAfter, isBefore } from "date-fns";

// Type definitions for the component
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

type User = {
  id: number;
  name: string;
  phone: string;
  gender: "male" | "female" | "other";
  city: string;
  isAdmin: boolean;
  sessionCount: number;
  sessionsRemaining: number;
  isVerified: boolean;
  whatsappNotifications: boolean;
  createdAt: string;
  updatedAt: string;
};

type BookingAnalytics = {
  totalBookings: number;
  dailyBookings: Array<{ date: string; count: number }>;
  peakHours: Array<{ hour: string; count: number }>;
};

type UserAnalytics = {
  totalUsers: number;
  totalWaitlist: number;
  averageSessionsPerUser: number;
};

type PaymentAnalytics = {
  totalRevenue: string;
  dailyRevenue: Array<{ date: string; total: string }>;
  paymentMethodBreakdown: Array<{ paymentMethod: string; total: string; count: number }>;
};

// Manual Booking Panel Component
function ManualBookingPanel() {
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string>("");
  const [bookingStatus, setBookingStatus] = useState<"active" | "waitlist">("active");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Get all customers for the dropdown
  const { data: customers = [], isLoading: isLoadingCustomers } = useQuery<User[]>({
    queryKey: ["/api/admin/users"],
    queryFn: async () => {
      const response = await fetch("/api/admin/users");
      if (!response.ok) throw new Error("Failed to fetch customers");
      return response.json();
    },
  });

  // Get available time slots for the selected date
  const { data: daySchedule, isLoading: isLoadingSchedule } = useQuery<DaySchedule>({
    queryKey: ['/api/admin/schedule/day', format(selectedDate, 'yyyy-MM-dd')],
    queryFn: async () => {
      const response = await fetch(`/api/admin/schedule/day?date=${format(selectedDate, 'yyyy-MM-dd')}`);
      if (!response.ok) throw new Error('Failed to fetch day schedule');
      return response.json();
    },
    enabled: !!selectedDate,
  });

  // Manual booking mutation
  const manualBookingMutation = useMutation({
    mutationFn: async () => {
      if (!selectedUserId || !selectedTimeSlot) {
        throw new Error("Please select a customer and time slot");
      }

      const response = await fetch('/api/admin/bookings/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          date: format(selectedDate, 'yyyy-MM-dd'),
          timeSlot: selectedTimeSlot,
          status: bookingStatus,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to create booking');
      }

      return response.json();
    },
    onSuccess: (data) => {
      toast({
        title: t.common.success,
        description: data.message || t.booking.bookedSuccessfully,
      });
      
      // Reset form
      setSelectedUserId(null);
      setSelectedTimeSlot("");
      setBookingStatus("active");
      
      // Invalidate related queries
      queryClient.invalidateQueries({ queryKey: ['/api/admin/schedule/day'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/analytics/bookings'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
    },
    onError: (error: Error) => {
      toast({
        title: t.common.error,
        description: error.message,
        variant: "destructive",
      });
    }
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    manualBookingMutation.mutate();
  };

  const getSlotDisplay = (slot: TimeSlot) => {
    const available = slot.maxCapacity - slot.bookingCount;
    const waitlistAvailable = slot.maxWaitlistSize - slot.waitlistCount;
    
    return `${slot.time} (${available}/${slot.maxCapacity} available, ${waitlistAvailable} waitlist spots)${slot.isBlocked ? ' - BLOCKED' : ''}`;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t.admin.schedule.manualBookingTitle}</CardTitle>
        <CardDescription>
          {t.admin.schedule.manualBookingDesc}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="customer">{t.admin.schedule.customer}</Label>
              <Select 
                value={selectedUserId?.toString() || ""} 
                onValueChange={(value) => setSelectedUserId(value ? parseInt(value) : null)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t.admin.schedule.selectCustomer} />
                </SelectTrigger>
                <SelectContent>
                  {isLoadingCustomers ? (
                    <SelectItem value="loading" disabled>{t.admin.schedule.loadingCustomers}</SelectItem>
                  ) : (
                    customers.map((customer) => (
                      <SelectItem key={customer.id} value={customer.id.toString()}>
                        {customer.name} - {customer.phone} ({customer.sessionsRemaining} {t.admin.schedule.sessionsLeft})
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="date">{t.admin.schedule.dateLabel}</Label>
              <Input
                type="date"
                value={format(selectedDate, 'yyyy-MM-dd')}
                onChange={(e) => setSelectedDate(new Date(e.target.value))}
                min={format(new Date(), 'yyyy-MM-dd')}
                dir="ltr"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="timeSlot">{t.admin.schedule.timeSlot}</Label>
              <Select value={selectedTimeSlot} onValueChange={setSelectedTimeSlot}>
                <SelectTrigger>
                  <SelectValue placeholder={t.admin.schedule.selectTimeSlot} />
                </SelectTrigger>
                <SelectContent>
                  {isLoadingSchedule ? (
                    <SelectItem value="loading" disabled>{t.admin.schedule.loadingSlots}</SelectItem>
                  ) : daySchedule?.slots ? (
                    daySchedule.slots.map((slot) => (
                      <SelectItem 
                        key={slot.time} 
                        value={slot.time}
                        disabled={slot.isBlocked}
                      >
                        {getSlotDisplay(slot)}
                      </SelectItem>
                    ))
                  ) : (
                    <SelectItem value="none" disabled>{t.admin.schedule.noSlotsAvailable}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="status">{t.admin.schedule.bookingType}</Label>
              <Select value={bookingStatus} onValueChange={(value: "active" | "waitlist") => setBookingStatus(value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t.admin.schedule.activeBooking}</SelectItem>
                  <SelectItem value="waitlist">{t.admin.schedule.waitlistBooking}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex justify-start">
            <Button 
              type="submit" 
              disabled={!selectedUserId || !selectedTimeSlot || manualBookingMutation.isPending}
              className="min-w-[120px]"
            >
              {manualBookingMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin ml-2" />
                  {t.admin.schedule.booking}
                </>
              ) : (
                t.admin.schedule.bookSessionBtn
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// Add New Customer Form Component
function AddNewCustomerForm() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  // Define form validation schema
  const formSchema = z.object({
    name: z.string().min(2, { message: t.admin.customers.nameRequired }),
    phone: z.string().min(10, { message: t.admin.customers.phoneRequired }),
    gender: z.enum(["male", "female", "other"], {
      required_error: t.admin.customers.selectGenderError,
    }),
    city: z.string().min(2, { message: t.admin.customers.cityRequired }),
    sessionCount: z.number().min(0, { message: t.admin.customers.sessionCountMin }),
    whatsappNotifications: z.boolean().default(true),
    notes: z.string().optional(),
  });

  // Set up form
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      phone: "",
      gender: "male",
      city: "",
      sessionCount: 0,
      whatsappNotifications: true,
      notes: "",
    },
  });

  // Mutation for creating a new customer
  const createCustomerMutation = useMutation({
    mutationFn: async (data: z.infer<typeof formSchema>) => {
      const response = await fetch("/api/admin/customers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || "Failed to create customer");
      }
      
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.common.success,
        description: t.admin.customers.customerCreated,
      });
      form.reset();
      document.getElementById("closeAddCustomerDialog")?.click();
      queryClient.invalidateQueries({ queryKey: ["/api/admin/customers"] });
    },
    onError: (error: Error) => {
      toast({
        title: t.common.error,
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: z.infer<typeof formSchema>) => {
    createCustomerMutation.mutate(data);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-2">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.admin.customers.fullName}</FormLabel>
                <FormControl>
                  <Input placeholder={t.admin.customers.fullNamePlaceholder} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.admin.customers.phoneNumber}</FormLabel>
                <FormControl>
                  <Input placeholder={t.admin.customers.phonePlaceholder} dir="ltr" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="gender"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.admin.customers.gender}</FormLabel>
                <Select
                  onValueChange={field.onChange}
                  defaultValue={field.value}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder={t.admin.customers.selectGender} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="male">{t.admin.customers.male}</SelectItem>
                    <SelectItem value="female">{t.admin.customers.female}</SelectItem>
                    <SelectItem value="other">{t.admin.customers.other}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          
          <FormField
            control={form.control}
            name="city"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.admin.customers.cityLabel}</FormLabel>
                <FormControl>
                  <Input placeholder={t.admin.customers.cityPlaceholder} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="sessionCount"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.admin.customers.startingSessionCount}</FormLabel>
                <FormControl>
                  <Input 
                    type="number" 
                    min={0} 
                    {...field}
                    onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          
          <FormField
            control={form.control}
            name="whatsappNotifications"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                <div className="space-y-0.5">
                  <FormLabel>{t.admin.customers.whatsappNotifications}</FormLabel>
                  <FormDescription className="text-xs">
                    {t.admin.customers.enableNotifications}
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        </div>
        
        <FormField
          control={form.control}
          name="notes"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t.admin.customers.notesOptional}</FormLabel>
              <FormControl>
                <Textarea
                  placeholder={t.admin.customers.additionalInfo}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        
        <Button 
          type="submit" 
          className="w-full" 
          disabled={createCustomerMutation.isPending}
        >
          {createCustomerMutation.isPending ? (
            <>
              <Loader2 className="ml-2 h-4 w-4 animate-spin" />
              {t.admin.customers.creating}
            </>
          ) : (
            t.admin.customers.createCustomer
          )}
        </Button>
        {/* Hidden button to close the dialog from outside */}
        <Button
          id="closeAddCustomerDialog"
          type="button"
          className="hidden"
          onClick={() => document.querySelector('[role="dialog"]')?.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape' })
          )}
        />
      </form>
    </Form>
  );
}

// Additional types for the admin dashboard
type Payment = {
  id: number;
  userId: number;
  amount: string;
  paymentMethod: "cash" | "card" | "transfer" | "other";
  status: "pending" | "completed";
  paymentDate: string;
  notes?: string;
  packageName?: string;
  sessionsBought?: number;
  expiryDate?: string;
  createdAt: string;
  updatedAt: string;
};

type PaymentWithUser = {
  payment: Payment;
  userName: string;
  userPhone: string;
};

type CustomerDetails = {
  profile: User;
  bookings: Array<{
    id: number;
    userId: number;
    date: string;
    timeSlot: string;
    status: "active" | "waitlist" | "cancelled";
    waitlistPosition: number | null;
    createdAt: string;
    updatedAt: string;
  }>;
  payments: Payment[];
};

type PaginatedCustomers = {
  customers: Array<{
    id: number;
    name: string;
    phone: string;
    gender: string;
    city: string;
    sessionCount: number;
    createdAt: string;
    lastActiveAt: string | null;
  }>;
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
};

type TimeSlotRequest = {
  id: number;
  userId: number;
  userName: string;
  userPhone: string;
  date: string;
  timeSlot: string;
  note: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  updatedAt: string;
};

// Component to display and manage time slot requests
function TimeSlotRequestsPanel() {
  const [requests, setRequests] = useState<TimeSlotRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch time slot requests
  const { data: timeSlotRequests = [], isLoading: isLoadingRequests } = useQuery<TimeSlotRequest[]>({
    queryKey: ['/api/admin/time-slot-requests'],
    queryFn: async () => {
      const response = await fetch('/api/admin/time-slot-requests');
      if (!response.ok) {
        throw new Error('Failed to fetch time slot requests');
      }
      return response.json();
    },
  });

  // Handle approving a time slot request
  const approveRequestMutation = useMutation({
    mutationFn: async (requestId: number) => {
      const response = await fetch(`/api/admin/time-slot-requests/${requestId}/approve`, {
        method: 'PUT',
      });
      
      if (!response.ok) {
        throw new Error('Failed to approve time slot request');
      }
      
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.common.success,
        description: t.admin.schedule.requestApproved,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/time-slot-requests'] });
    },
    onError: (error: Error) => {
      toast({
        title: t.common.error,
        description: error.message,
        variant: "destructive",
      });
    }
  });

  const rejectRequestMutation = useMutation({
    mutationFn: async (requestId: number) => {
      const response = await fetch(`/api/admin/time-slot-requests/${requestId}/reject`, {
        method: 'PUT',
      });
      
      if (!response.ok) {
        throw new Error('Failed to reject time slot request');
      }
      
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.common.success,
        description: t.admin.schedule.requestRejected,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/time-slot-requests'] });
    },
    onError: (error: Error) => {
      toast({
        title: t.common.error,
        description: error.message,
        variant: "destructive",
      });
    }
  });

  const formatDate = (dateString: string) => {
    return format(new Date(dateString), 'd בMMM yyyy', { locale: heLocale });
  };

  if (isLoadingRequests) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="mr-2">{t.admin.schedule.loadingRequests}</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-medium">{t.admin.schedule.requestsTitle}</h3>
        <Badge variant="outline" className="font-normal">
          {timeSlotRequests.filter(r => r.status === "pending").length} {t.admin.schedule.pendingCount}
        </Badge>
      </div>

      {timeSlotRequests.length === 0 ? (
        <div className="rounded-md border p-6 text-center">
          <p className="text-muted-foreground">{t.admin.schedule.noRequestsFound}</p>
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.admin.schedule.customerCol}</TableHead>
                <TableHead>{t.admin.schedule.dateCol}</TableHead>
                <TableHead>{t.admin.schedule.timeCol}</TableHead>
                <TableHead>{t.admin.schedule.statusCol}</TableHead>
                <TableHead>{t.admin.schedule.noteCol}</TableHead>
                <TableHead className="text-left">{t.admin.schedule.actionsCol}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {timeSlotRequests.map((request) => (
                <TableRow key={request.id}>
                  <TableCell className="font-medium">
                    {request.userName}
                    <div className="text-sm text-muted-foreground">{request.userPhone}</div>
                  </TableCell>
                  <TableCell>{formatDate(request.date)}</TableCell>
                  <TableCell dir="ltr">{request.timeSlot}</TableCell>
                  <TableCell>
                    <Badge 
                      variant={
                        request.status === "pending" ? "outline" : 
                        request.status === "approved" ? "default" : 
                        "secondary"
                      }
                    >
                      {request.status === "pending" ? t.admin.payments.pending : request.status === "approved" ? t.admin.schedule.approved : t.admin.schedule.rejected}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[200px] truncate" title={request.note}>
                    {request.note || "—"}
                  </TableCell>
                  <TableCell className="text-left">
                    {request.status === "pending" && (
                      <div className="flex justify-start gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => approveRequestMutation.mutate(request.id)}
                          disabled={approveRequestMutation.isPending || rejectRequestMutation.isPending}
                        >
                          <CheckCircle2 className="h-4 w-4 ml-1" />
                          {t.admin.schedule.approveBtn}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => rejectRequestMutation.mutate(request.id)}
                          disabled={approveRequestMutation.isPending || rejectRequestMutation.isPending}
                        >
                          <Ban className="h-4 w-4 ml-1" />
                          {t.admin.schedule.rejectBtn}
                        </Button>
                      </div>
                    )}
                    {request.status !== "pending" && (
                      <span className="text-sm text-muted-foreground">
                        {request.status === "approved" ? t.admin.schedule.approvedOn : t.admin.schedule.rejectedOn}{formatDate(request.updatedAt)}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

// Component to manage blocking of time slots
function TimeSlotBlockingPanel() {
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string>("");
  const [blockReason, setBlockReason] = useState<string>("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Get available time slots for the selected date
  const { data: daySchedule, isLoading: isLoadingSchedule, error: scheduleError } = useQuery<DaySchedule>({
    queryKey: ['/api/admin/schedule/day', format(selectedDate, 'yyyy-MM-dd')],
    queryFn: async () => {
      const response = await fetch(`/api/admin/schedule/day?date=${format(selectedDate, 'yyyy-MM-dd')}`);
      if (!response.ok) {
        throw new Error('Failed to fetch day schedule');
      }
      return response.json();
    },
  });

  useEffect(() => {
    if (scheduleError) {
      toast({
        title: "Error",
        description: `Failed to load schedule: ${scheduleError.message}`,
        variant: "destructive",
      });
    }
  }, [scheduleError, toast]);

  // Mutation to block a time slot
  const blockTimeSlotMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/admin/timeslots/block', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          date: format(selectedDate, 'yyyy-MM-dd'),
          timeSlot: selectedTimeSlot,
          reason: blockReason,
        }),
      });
      
      if (!response.ok) {
        throw new Error('Failed to block time slot');
      }
      
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.common.success,
        description: t.admin.schedule.blockedSuccessfully,
      });
      setSelectedTimeSlot("");
      setBlockReason("");
      queryClient.invalidateQueries({ queryKey: ['/api/admin/schedule/day'] });
    },
    onError: (error: Error) => {
      toast({
        title: t.common.error,
        description: error.message,
        variant: "destructive",
      });
    }
  });

  const unblockTimeSlotMutation = useMutation({
    mutationFn: async (params: { date: string; timeSlot: string }) => {
      const response = await fetch('/api/admin/timeslots/block', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          date: params.date,
          timeSlot: params.timeSlot,
        }),
      });
      
      if (!response.ok) {
        throw new Error('Failed to unblock time slot');
      }
      
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.common.success,
        description: t.admin.schedule.unblockedSuccessfully,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/schedule/day'] });
    },
    onError: (error: Error) => {
      toast({
        title: t.common.error,
        description: error.message,
        variant: "destructive",
      });
    }
  });

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSelectedDate(new Date(e.target.value));
  };

  const handleTimeSlotChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedTimeSlot(e.target.value);
  };

  const handleBlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    blockTimeSlotMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t.admin.schedule.blockTitle}</CardTitle>
            <CardDescription>
              {t.admin.schedule.blockDesc}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleBlockSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="block-date">{t.admin.schedule.dateLabel}</Label>
                <Input
                  id="block-date"
                  type="date"
                  value={format(selectedDate, 'yyyy-MM-dd')}
                  onChange={handleDateChange}
                  min={format(new Date(), 'yyyy-MM-dd')}
                  dir="ltr"
                />
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="block-time">{t.admin.schedule.timeSlot}</Label>
                <Select value={selectedTimeSlot} onValueChange={setSelectedTimeSlot}>
                  <SelectTrigger>
                    <SelectValue placeholder={t.admin.schedule.selectTimeSlot} />
                  </SelectTrigger>
                  <SelectContent>
                    {isLoadingSchedule ? (
                      <SelectItem value="loading" disabled>{t.common.loading}</SelectItem>
                    ) : daySchedule?.slots ? (
                      daySchedule.slots.map((slot) => (
                        <SelectItem 
                          key={slot.time} 
                          value={slot.time}
                          disabled={slot.isBlocked}
                        >
                          {slot.time} {slot.isBlocked && t.admin.schedule.alreadyBlocked}
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value="no-slots" disabled>{t.admin.schedule.noTimeSlotsAvailable}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="block-reason">{t.admin.schedule.reasonLabel}</Label>
                <Textarea
                  id="block-reason"
                  placeholder={t.admin.schedule.reasonPlaceholder}
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  rows={3}
                />
              </div>
              
              <Button 
                type="submit" 
                className="w-full"
                disabled={!selectedTimeSlot || !blockReason || blockTimeSlotMutation.isPending}
              >
                {blockTimeSlotMutation.isPending ? (
                  <>
                    <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                    {t.admin.schedule.blocking}
                  </>
                ) : (
                  <>{t.admin.schedule.blockBtn}</>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t.admin.schedule.currentlyBlockedTitle}</CardTitle>
            <CardDescription>
              {t.admin.schedule.viewManageBlocked}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingSchedule ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : daySchedule?.slots && daySchedule.slots.some(slot => slot.isBlocked) ? (
              <ScrollArea className="h-[300px]">
                <div className="space-y-4">
                  {daySchedule.slots
                    .filter(slot => slot.isBlocked)
                    .map(slot => (
                      <div key={slot.time} className="flex items-center justify-between border-b pb-2">
                        <div>
                          <p className="font-medium">{format(new Date(daySchedule.date), 'd בMMM yyyy', { locale: heLocale })} - {slot.time}</p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => unblockTimeSlotMutation.mutate({
                            date: daySchedule.date,
                            timeSlot: slot.time
                          })}
                          disabled={unblockTimeSlotMutation.isPending}
                        >
                          {unblockTimeSlotMutation.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            t.admin.schedule.unblockBtn
                          )}
                        </Button>
                      </div>
                    ))}
                </div>
              </ScrollArea>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <p>{t.admin.schedule.noBlockedForDate}</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}



// Component to view the full schedule (all time slots)
function AdminScheduleView() {
  const [startDate, setStartDate] = useState<Date>(new Date());
  const [endDate, setEndDate] = useState<Date>(new Date());
  const { toast } = useToast();
  
  // Initialize dates if not set
  useEffect(() => {
    const today = new Date();
    setStartDate(today);
    
    const nextWeek = new Date(today);
    nextWeek.setDate(today.getDate() + 7);
    setEndDate(nextWeek);
  }, []);

  // Get full schedule (including all time slots)
  const { data: fullSchedule = [], isLoading: isLoadingSchedule, error: scheduleError } = useQuery<DaySchedule[]>({
    queryKey: ['/api/admin/schedule/full', format(startDate, 'yyyy-MM-dd'), format(endDate, 'yyyy-MM-dd')],
    queryFn: async () => {
      const response = await fetch(
        `/api/admin/schedule/full?startDate=${format(startDate, 'yyyy-MM-dd')}&endDate=${format(endDate, 'yyyy-MM-dd')}`
      );
      
      if (!response.ok) {
        throw new Error('Failed to fetch full schedule');
      }
      
      return response.json();
    },
  });

  useEffect(() => {
    if (scheduleError) {
      toast({
        title: "Error",
        description: `Failed to load schedule: ${scheduleError.message}`,
        variant: "destructive",
      });
    }
  }, [scheduleError, toast]);

  const handleStartDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setStartDate(new Date(e.target.value));
  };

  const handleEndDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEndDate(new Date(e.target.value));
  };

  // Helper function to determine cell status class
  const getCellStatusClass = (slot: TimeSlot) => {
    if (slot.isBlocked) return "bg-gray-200";
    if (slot.bookingCount >= slot.maxCapacity) return "bg-red-100";
    if (slot.bookingCount > 0) return "bg-green-100";
    return "";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="w-full sm:w-1/2">
          <Label htmlFor="start-date">{t.admin.schedule.startDate}</Label>
          <Input
            id="start-date"
            type="date"
            value={format(startDate, 'yyyy-MM-dd')}
            onChange={handleStartDateChange}
            dir="ltr"
          />
        </div>
        <div className="w-full sm:w-1/2">
          <Label htmlFor="end-date">{t.admin.schedule.endDate}</Label>
          <Input
            id="end-date"
            type="date"
            value={format(endDate, 'yyyy-MM-dd')}
            onChange={handleEndDateChange}
            min={format(startDate, 'yyyy-MM-dd')}
            dir="ltr"
          />
        </div>
      </div>
      
      {isLoadingSchedule ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <span className="mr-2">{t.admin.schedule.loadingSchedule}</span>
        </div>
      ) : fullSchedule.length === 0 ? (
        <div className="text-center py-8 border rounded-md">
          <p className="text-muted-foreground">{t.admin.schedule.noScheduleData}</p>
        </div>
      ) : (
        <div className="rounded-md border overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="border p-2 bg-muted">{t.admin.schedule.slotTimeHeader}</th>
                {fullSchedule.map(day => (
                  <th key={day.date} className="border p-2 bg-muted">
                    {format(new Date(day.date), 'EEEE, d בMMM', { locale: heLocale })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fullSchedule[0]?.slots.map(slot => (
                <tr key={slot.time}>
                  <td className="border p-2 font-medium">{slot.time}</td>
                  {fullSchedule.map(day => {
                    const daySlot = day.slots.find(s => s.time === slot.time);
                    return (
                      <td 
                        key={`${day.date}-${slot.time}`} 
                        className={`border p-2 text-center ${daySlot ? getCellStatusClass(daySlot) : ""}`}
                      >
                        {daySlot ? (
                          <div>
                            <div className="font-medium">
                              {daySlot.bookingCount}/{daySlot.maxCapacity}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {daySlot.isBlocked ? (
                                <span className="font-medium text-red-600">{t.admin.schedule.slotBlocked}</span>
                              ) : daySlot.bookingCount >= daySlot.maxCapacity ? (
                                <span>{t.admin.schedule.slotWaitlist}: {daySlot.waitlistCount}</span>
                              ) : (
                                <span>{t.admin.schedule.slotAvailable}</span>
                              )}
                            </div>
                          </div>
                        ) : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Form schema for adding payments
const paymentFormSchema = z.object({
  userId: z.number({
    required_error: "Please select a customer",
  }),
  amount: z.coerce.number({
    required_error: "Amount is required",
  }).positive("Amount must be greater than 0"),
  paymentMethod: z.enum(["cash", "card", "transfer", "other"], {
    required_error: "Please select a payment method",
  }),
  status: z.enum(["pending", "completed"]).default("completed"),
  notes: z.string().optional(),
  packageName: z.string().optional(),
  sessionsBought: z.coerce.number().int().nonnegative().optional(),
  expiryDate: z.string().optional().transform(val => {
    // If there's a value, ensure it's in ISO format for datetime validation
    return val ? new Date(val).toISOString() : undefined;
  }),
});

// CustomerDetailsDialog Component 
interface CustomerDetailsDialogProps {
  customerId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function CustomerDetailsDialog({ customerId, open, onOpenChange }: CustomerDetailsDialogProps) {
  const { data: customerDetails, isLoading: isLoadingCustomerDetails } = useQuery<CustomerDetails>({
    queryKey: ["/api/admin/customer", customerId],
    queryFn: async () => {
      const response = await fetch(`/api/admin/customer/${customerId}`);
      if (!response.ok) throw new Error('Failed to fetch customer details');
      return response.json();
    },
    enabled: !!customerId && open,
  });

  const isMobile = useIsMobile();

  const formatDate = (dateInput: string | Date) => {
    const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    return format(date, 'd בMMM yyyy', { locale: heLocale });
  };

  const formatCurrency = (amount: string | number) => {
    const numAmount = typeof amount === 'string' ? parseFloat(amount) : amount;
    return new Intl.NumberFormat('he-IL', {
      style: 'currency',
      currency: 'ILS',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(numAmount);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={isMobile ? "w-[95vw] max-w-full rounded-md p-4" : ""}>
        <DialogHeader>
          <DialogTitle>{t.admin.customerDetails.title}</DialogTitle>
          <DialogDescription>
            {t.admin.customerDetails.description}
          </DialogDescription>
        </DialogHeader>

        {isLoadingCustomerDetails ? (
          <div className="flex justify-center py-8">
            <p>{t.admin.customerDetails.loadingDetails}</p>
          </div>
        ) : customerDetails && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customers.name}</h3>
                <span>{customerDetails.profile.name}</span>
              </div>
              <div className="space-y-1">
                <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customers.phone}</h3>
                <span dir="ltr">{customerDetails.profile.phone}</span>
              </div>
              <div className="space-y-1">
                <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customers.gender}</h3>
                <span>{customerDetails.profile.gender}</span>
              </div>
              <div className="space-y-1">
                <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customers.cityCol}</h3>
                <span>{customerDetails.profile.city}</span>
              </div>
              <div className="space-y-1">
                <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customers.joined}</h3>
                <span>{formatDate(customerDetails.profile.createdAt)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold">{t.admin.customerDetails.stats}</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="space-y-1">
                  <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customerDetails.totalSessions}</h3>
                  <span>{customerDetails.profile.sessionCount}</span>
                </div>
                <div className="space-y-1">
                  <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customerDetails.activeBookings}</h3>
                  <span>{customerDetails.bookings.filter(b => b.status === 'active').length}</span>
                </div>
                <div className="space-y-1">
                  <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customerDetails.onWaitlist}</h3>
                  <span>{customerDetails.bookings.filter(b => b.status === 'waitlist').length}</span>
                </div>
                <div className="space-y-1">
                  <h3 className="font-medium text-sm text-muted-foreground">{t.admin.customerDetails.paymentsCount}</h3>
                  <span>{customerDetails.payments.length}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold">{t.admin.customerDetails.bookingHistory}</h3>
              {customerDetails.bookings.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted">
                      <tr>
                        <th className="p-2 text-right">{t.admin.customerDetails.dateCol}</th>
                        <th className="p-2 text-right">{t.admin.customerDetails.timeCol}</th>
                        <th className="p-2 text-right">{t.admin.customerDetails.statusCol}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customerDetails.bookings.slice(0, 5).map((booking) => (
                        <tr key={booking.id} className="border-b">
                          <td className="p-2">{formatDate(booking.date)}</td>
                          <td className="p-2" dir="ltr">{booking.timeSlot}</td>
                          <td className="p-2">
                            <Badge variant={booking.status === 'active' ? 'default' : 
                                          booking.status === 'waitlist' ? 'outline' : 'secondary'}>
                              {booking.status}
                              {booking.waitlistPosition && booking.status === 'waitlist' && ` (#${booking.waitlistPosition})`}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t.admin.customerDetails.noBookingsFound}</p>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold">{t.admin.customerDetails.paymentHistory}</h3>
              {customerDetails.payments.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted">
                      <tr>
                        <th className="p-2 text-right">{t.admin.customerDetails.dateCol}</th>
                        <th className="p-2 text-right">{t.admin.customerDetails.amountCol}</th>
                        <th className="p-2 text-right">{t.admin.customerDetails.sessionsCol}</th>
                        <th className="p-2 text-right">{t.admin.customerDetails.statusCol}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customerDetails.payments.map((payment) => (
                        <tr key={payment.id} className="border-b">
                          <td className="p-2">{formatDate(payment.createdAt)}</td>
                          <td className="p-2">{formatCurrency(payment.amount)}</td>
                          <td className="p-2">{payment.sessionsBought || '-'}</td>
                          <td className="p-2">
                            <Badge variant={payment.status === 'completed' ? 'default' : 'outline'}>
                              {payment.status === 'completed' ? t.admin.payments.completed : t.admin.payments.pending}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t.admin.customerDetails.noPaymentsFound}</p>
              )}
            </div>
          </div>
        )}
        
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>{t.common.close}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminDashboard() {
  const { user, logout } = useUser();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  
  // State for customer management
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedTab, setSelectedTab] = useState("analytics");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [isAddPaymentOpen, setIsAddPaymentOpen] = useState(false);
  const [dateRange, setDateRange] = useState({
    startDate: format(subDays(new Date(), 30), 'yyyy-MM-dd'),
    endDate: format(new Date(), 'yyyy-MM-dd'),
  });

  // Call the init endpoint to ensure studio configuration is set up
  useEffect(() => {
    fetch("/api/init")
      .then(res => res.json())
      .then(data => console.log("Studio config initialized:", data))
      .catch(err => console.error("Failed to initialize studio config:", err));
  }, []);

  const { data: users = [] } = useQuery<User[]>({
    queryKey: ["/api/admin/users"],
  });

  const { data: bookingAnalytics, isLoading: isLoadingBookings } = useQuery<BookingAnalytics>({
    queryKey: ["/api/admin/analytics/bookings"],
  });

  const { data: userAnalytics, isLoading: isLoadingUsers } = useQuery<UserAnalytics>({
    queryKey: ["/api/admin/analytics/users"],
  });
  
  // Enhanced customer management queries
  const { data: paginatedCustomers, isLoading: isLoadingCustomers } = useQuery<PaginatedCustomers>({
    queryKey: ["/api/admin/customers", currentPage, searchQuery],
    queryFn: async () => {
      const response = await fetch(`/api/admin/customers?page=${currentPage}&limit=10${searchQuery ? `&search=${searchQuery}` : ''}`);
      if (!response.ok) throw new Error('Failed to fetch customers');
      return response.json();
    },
  });
  
  // Payment analytics query
  const { data: paymentAnalytics, isLoading: isLoadingPaymentAnalytics } = useQuery<PaymentAnalytics>({
    queryKey: ["/api/admin/analytics/payments", dateRange],
    queryFn: async () => {
      const response = await fetch(`/api/admin/analytics/payments?startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`);
      if (!response.ok) throw new Error('Failed to fetch payment analytics');
      return response.json();
    },
  });
  
  // All payments query
  const { data: allPayments = [], isLoading: isLoadingPayments } = useQuery<PaymentWithUser[]>({
    queryKey: ["/api/payments"],
    queryFn: async () => {
      const response = await fetch('/api/payments');
      if (!response.ok) throw new Error('Failed to fetch payments');
      return response.json();
    },
  });
  
  // Calculate default expiry date (1 month from now)
  const getDefaultExpiryDate = () => {
    const date = new Date();
    date.setMonth(date.getMonth() + 1);
    return format(date, 'yyyy-MM-dd');
  };

  // Setup form for adding payments
  const paymentForm = useForm<z.infer<typeof paymentFormSchema>>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      userId: selectedCustomerId || undefined,
      amount: 0, // This will be coerced to number by zod
      paymentMethod: "cash",
      status: "completed",
      notes: "",
      packageName: "",
      sessionsBought: 0, // This will be coerced to number by zod
      expiryDate: getDefaultExpiryDate(),
    },
  });
  
  // Reset form when selected customer changes
  useEffect(() => {
    if (selectedCustomerId) {
      paymentForm.setValue("userId", selectedCustomerId);
    }
  }, [selectedCustomerId, paymentForm]);
  
  // Handle adding a payment
  const addPaymentMutation = useMutation({
    mutationFn: async (data: z.infer<typeof paymentFormSchema>) => {
      const response = await fetch('/api/payments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to add payment');
      }
      
      return response.json();
    },
    onSuccess: () => {
      setIsAddPaymentOpen(false);
      paymentForm.reset();
      
      // Invalidate relevant queries
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      if (selectedCustomerId) {
        queryClient.invalidateQueries({ queryKey: ["/api/admin/customer", selectedCustomerId] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/admin/analytics/payments"] });
      
      toast({
        title: t.admin.payments.paymentAdded,
        description: t.admin.payments.paymentRecorded,
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t.admin.payments.failedToAdd,
        description: error.message,
      });
    },
  });
  
  // Handle updating a payment
  const updatePaymentMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number, data: Partial<Payment> }) => {
      const response = await fetch(`/api/payments/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to update payment');
      }
      
      return response.json();
    },
    onSuccess: () => {
      // Invalidate relevant queries
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      if (selectedCustomerId) {
        queryClient.invalidateQueries({ queryKey: ["/api/admin/customer", selectedCustomerId] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/admin/analytics/payments"] });
      
      toast({
        title: t.admin.payments.paymentUpdated,
        description: t.admin.payments.paymentUpdatedMsg,
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t.admin.payments.failedToUpdate,
        description: error.message,
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (userId: number) => {
      const response = await fetch(`/api/admin/users/${userId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to delete user");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      toast({
        title: t.common.success,
        description: t.admin.customers.userDeleted,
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
  
  // Handler for payment form submission
  const onSubmitPayment = (data: z.infer<typeof paymentFormSchema>) => {
    addPaymentMutation.mutate(data);
  };

  // Helper functions for formatting and calculations
  const formattedDailyBookings = bookingAnalytics?.dailyBookings?.map(booking => ({
    ...booking,
    date: format(new Date(booking.date), 'MMM dd'),
  })) || [];

  const formattedPeakHours = bookingAnalytics?.peakHours?.map(hour => ({
    ...hour,
    hour: format(new Date().setHours(Number(hour.hour)), 'ha'),
  })) || [];
  
  // Format payment methods for display
  const formatPaymentMethod = (method: string) => {
    switch (method) {
      case 'cash': return t.admin.payments.cash;
      case 'card': return t.admin.payments.card;
      case 'transfer': return t.admin.payments.bankTransfer;
      case 'other': return t.admin.payments.other;
      default: return method;
    }
  };
  
  const formatCurrency = (amount: string | number) => {
    const numAmount = typeof amount === 'string' ? parseFloat(amount) : amount;
    return new Intl.NumberFormat('he-IL', {
      style: 'currency',
      currency: 'ILS',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(numAmount);
  };
  
  const formatDate = (dateInput: string | Date) => {
    const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    return format(date, 'd בMMM yyyy', { locale: heLocale });
  };
  
  // Format time
  const formatTime = (timeString: string) => {
    const [hours, minutes] = timeString.split(':');
    const date = new Date();
    date.setHours(parseInt(hours, 10));
    date.setMinutes(parseInt(minutes, 10));
    return format(date, 'h:mm a');
  };
  
  // Payment method colors for charts
  const PAYMENT_METHOD_COLORS = {
    cash: '#10b981',
    card: '#3b82f6',
    transfer: '#8b5cf6',
    other: '#6b7280',
  };
  
  // Format payment data for charts
  const formattedPaymentMethodData = paymentAnalytics?.paymentMethodBreakdown?.map(item => ({
    ...item,
    total: parseFloat(item.total), // Convert to number for charts
    name: formatPaymentMethod(item.paymentMethod),
    color: PAYMENT_METHOD_COLORS[item.paymentMethod as keyof typeof PAYMENT_METHOD_COLORS] || '#6b7280',
  })) || [];
  
  const formattedDailyRevenue = paymentAnalytics?.dailyRevenue?.map(item => ({
    ...item,
    total: parseFloat(item.total),
    date: format(new Date(item.date), 'MMM dd'),
  })) || [];

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center">
            <Users className="h-8 w-8 text-primary ml-2" />
            <h1 className="text-xl font-semibold">{isMobile ? t.admin.admin : t.admin.adminDashboard}</h1>
          </div>
          <Button variant="ghost" onClick={() => logout()} className="gap-2">
            <LogOut className="h-4 w-4" />
            {isMobile ? "" : t.common.logout}
          </Button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-6">
        <div className="grid gap-4 md:gap-8 text-right">
          {/* Analytics Overview */}
          <section className="grid gap-2 md:gap-4 grid-cols-2 md:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
                <CardTitle className="text-sm font-medium">
                  {t.admin.totalBookings}
                </CardTitle>
                <Calendar className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold">
                  {bookingAnalytics?.totalBookings ?? 0}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.admin.activeSessionBookings}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
                <CardTitle className="text-sm font-medium">
                  {t.admin.activeUsers}
                </CardTitle>
                <Users className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold">
                  {userAnalytics?.totalUsers ?? 0}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.admin.registeredCustomers}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
                <CardTitle className="text-sm font-medium">
                  {t.admin.waitlistSize}
                </CardTitle>
                <Activity className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold">
                  {userAnalytics?.totalWaitlist ?? 0}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.admin.pendingWaitlistRequests}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
                <CardTitle className="text-sm font-medium">
                  {t.admin.totalRevenue}
                </CardTitle>
                <DollarSign className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold">
                  {paymentAnalytics ? formatCurrency(paymentAnalytics.totalRevenue) : "₪0"}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.admin.last30Days}
                </p>
              </CardContent>
            </Card>
          </section>

          {/* Main Dashboard Tabs */}
          <Tabs defaultValue="analytics" className="space-y-4" onValueChange={setSelectedTab}>
            <TabsList className="grid grid-cols-6 w-full">
              <TabsTrigger value="analytics">{t.admin.tabs.analytics}</TabsTrigger>
              <TabsTrigger value="customers">{t.admin.tabs.customers}</TabsTrigger>
              <TabsTrigger value="payments">{t.admin.tabs.payments}</TabsTrigger>
              <TabsTrigger value="whatsapp">{t.admin.tabs.whatsapp}</TabsTrigger>
              <TabsTrigger value="settings">{t.admin.tabs.settings}</TabsTrigger>
              <TabsTrigger value="schedule">{t.admin.tabs.schedule}</TabsTrigger>
            </TabsList>
            
            {/* Analytics Tab */}
            <TabsContent value="analytics" className="space-y-6">
              <div className="grid gap-6 md:grid-cols-2">
                {/* Booking Trends */}
                <Card>
                  <CardHeader>
                    <CardTitle>{t.admin.analytics.weeklyBookingTrends}</CardTitle>
                    <CardDescription>
                      {t.admin.analytics.bookingsLast7Days}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="h-[250px] md:h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={formattedDailyBookings}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" />
                        <YAxis />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="count"
                          stroke="hsl(var(--primary))"
                          strokeWidth={2}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                {/* Peak Hours */}
                <Card>
                  <CardHeader>
                    <CardTitle>{t.admin.analytics.peakHours}</CardTitle>
                    <CardDescription>
                      {t.admin.analytics.mostPopularTimes}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="h-[250px] md:h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={formattedPeakHours}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="hour" />
                        <YAxis />
                        <Tooltip />
                        <Bar
                          dataKey="count"
                          fill="hsl(var(--primary))"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>
              
              {/* Payment Analytics */}
              <div className="grid gap-6 md:grid-cols-2">
                {/* Daily Revenue */}
                <Card>
                  <CardHeader>
                    <CardTitle>{t.admin.analytics.revenueTrends}</CardTitle>
                    <CardDescription>
                      {t.admin.analytics.dailyRevenue30Days}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="h-[250px] md:h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={formattedDailyRevenue}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" />
                        <YAxis tickFormatter={(value) => `₪${value}`} />
                        <Tooltip formatter={(value) => [`₪${value}`, t.admin.totalRevenue]} />
                        <Line
                          type="monotone"
                          dataKey="total"
                          stroke="#10b981"
                          strokeWidth={2}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                {/* Payment Method Breakdown */}
                <Card>
                  <CardHeader>
                    <CardTitle>{t.admin.analytics.paymentMethods}</CardTitle>
                    <CardDescription>
                      {t.admin.analytics.paymentDistribution}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="h-[250px] md:h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={formattedPaymentMethodData}
                          dataKey="total"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={80}
                          label={(entry) => `${entry.name}: ${formatCurrency(entry.total)}`}
                        >
                          {formattedPaymentMethodData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value) => formatCurrency(value as number)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
            
            {/* Customers Tab */}
            <TabsContent value="customers" className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                <div className="flex items-center">
                  <UserIcon className="h-5 w-5 text-primary ml-2" />
                  <h2 className="text-xl font-semibold">{t.admin.customers.customerManagement}</h2>
                </div>
                <div className="flex gap-2">
                  <Dialog>
                    <DialogTrigger asChild>
                      <Button variant="default" size="sm" className="flex items-center">
                        <Plus className="ml-1 h-4 w-4" />
                        {t.admin.customers.addCustomer}
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-[500px]">
                      <DialogHeader>
                        <DialogTitle>{t.admin.customers.addNewCustomer}</DialogTitle>
                        <DialogDescription>
                          {t.admin.customers.addNewCustomerDesc}
                        </DialogDescription>
                      </DialogHeader>
                      <AddNewCustomerForm />
                      <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => document.getElementById('closeAddCustomerDialog')?.click()}>
                          {t.common.cancel}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  <div className="relative w-full md:w-64">
                    <Search className="absolute right-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder={t.admin.customers.searchCustomers}
                      className="pr-8"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              
              {isLoadingCustomers ? (
                <div className="flex justify-center py-8">
                  <p>{t.admin.customers.loadingCustomers}</p>
                </div>
              ) : (
                <>
                  <div className="bg-white rounded-lg shadow overflow-hidden overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t.admin.customers.name}</TableHead>
                          <TableHead className={isMobile ? "hidden md:table-cell" : ""}>{t.admin.customers.phone}</TableHead>
                          <TableHead className={isMobile ? "hidden md:table-cell" : ""}>{t.admin.customers.gender}</TableHead>
                          <TableHead className={isMobile ? "hidden md:table-cell" : ""}>{t.admin.customers.cityCol}</TableHead>
                          <TableHead>{t.admin.customers.sessionsCol}</TableHead>
                          <TableHead className={isMobile ? "hidden md:table-cell" : ""}>{t.admin.customers.joined}</TableHead>
                          <TableHead className="text-left">{t.admin.customers.actions}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {paginatedCustomers?.customers.map((customer) => (
                          <TableRow key={customer.id}>
                            <TableCell className="font-medium">{customer.name}</TableCell>
                            <TableCell className={isMobile ? "hidden md:table-cell" : ""} dir="ltr">{customer.phone}</TableCell>
                            <TableCell className={isMobile ? "hidden md:table-cell" : ""}>{customer.gender}</TableCell>
                            <TableCell className={isMobile ? "hidden md:table-cell" : ""}>{customer.city}</TableCell>
                            <TableCell>{customer.sessionCount}</TableCell>
                            <TableCell className={isMobile ? "hidden md:table-cell" : ""}>{formatDate(customer.createdAt)}</TableCell>
                            <TableCell className="text-left">
                              {isMobile ? (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => setSelectedCustomerId(customer.id)}
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              ) : (
                                <div className="flex justify-start gap-2">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setSelectedCustomerId(customer.id)}
                                  >
                                    <Eye className="h-4 w-4 ml-1" /> {t.common.view}
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      setSelectedCustomerId(customer.id);
                                      setIsAddPaymentOpen(true);
                                    }}
                                  >
                                    <CreditCard className="h-4 w-4 ml-1" /> {t.admin.customers.addPayment}
                                  </Button>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  
                  {/* Pagination Controls */}
                  {paginatedCustomers && paginatedCustomers.pagination.totalPages > 1 && (
                    <div className="flex justify-center gap-2 mt-4">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={currentPage === 1}
                      >
                        <ChevronRight className="h-4 w-4 ml-1" />
                        {!isMobile && t.common.previous}
                      </Button>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: paginatedCustomers.pagination.totalPages }, (_, i) => i + 1).map(page => (
                          <Button
                            key={page}
                            variant={currentPage === page ? "default" : "outline"}
                            size="sm"
                            onClick={() => setCurrentPage(page)}
                            className="w-8 h-8 p-0"
                          >
                            {page}
                          </Button>
                        ))}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, paginatedCustomers.pagination.totalPages))}
                        disabled={currentPage === paginatedCustomers.pagination.totalPages}
                      >
                        {!isMobile && t.common.next}
                        <ChevronLeft className="h-4 w-4 mr-1" />
                      </Button>
                    </div>
                  )}
                </>
              )}
            </TabsContent>
            
            {/* Payments Tab */}
            <TabsContent value="payments" className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                <div className="flex items-center">
                  <CreditCard className="h-5 w-5 text-primary ml-2" />
                  <h2 className="text-xl font-semibold">{t.admin.payments.paymentManagement}</h2>
                </div>
                <Button onClick={() => {
                  setSelectedCustomerId(null);
                  setIsAddPaymentOpen(true);
                }}>
                  <Plus className="h-4 w-4 ml-2" /> {t.admin.payments.addPaymentBtn}
                </Button>
              </div>
              
              {isLoadingPayments ? (
                <div className="flex justify-center py-8">
                  <p>{t.admin.payments.loadingPayments}</p>
                </div>
              ) : (
                <div className="bg-white rounded-lg shadow overflow-hidden overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t.admin.payments.dateCol}</TableHead>
                        <TableHead>{t.admin.payments.customerCol}</TableHead>
                        <TableHead>{t.admin.payments.amountCol}</TableHead>
                        <TableHead className={isMobile ? "hidden md:table-cell" : ""}>{t.admin.payments.methodCol}</TableHead>
                        <TableHead className={isMobile ? "hidden md:table-cell" : ""}>{t.admin.payments.packageCol}</TableHead>
                        <TableHead>{t.admin.payments.statusCol}</TableHead>
                        <TableHead className={isMobile ? "hidden md:table-cell" : ""}>{t.admin.payments.notesCol}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {allPayments.map((item) => (
                        <TableRow key={item.payment.id}>
                          <TableCell>{formatDate(item.payment.createdAt)}</TableCell>
                          <TableCell className="font-medium">{item.userName}</TableCell>
                          <TableCell>{formatCurrency(item.payment.amount)}</TableCell>
                          <TableCell className={isMobile ? "hidden md:table-cell" : ""}>{formatPaymentMethod(item.payment.paymentMethod)}</TableCell>
                          <TableCell className={isMobile ? "hidden md:table-cell" : ""}>{item.payment.packageName || '-'}</TableCell>
                          <TableCell>
                            <Badge variant={item.payment.status === 'completed' ? 'default' : 'outline'}>
                              {item.payment.status === 'completed' ? t.admin.payments.completed : t.admin.payments.pending}
                            </Badge>
                          </TableCell>
                          <TableCell className={`max-w-[200px] truncate ${isMobile ? "hidden md:table-cell" : ""}`}>{item.payment.notes || '-'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>
            
            {/* WhatsApp Tab */}
            <TabsContent value="whatsapp" className="space-y-4">
              <WhatsAppManager />
            </TabsContent>
            
            {/* Settings Tab */}
            <TabsContent value="settings" className="space-y-6">
              <div className="flex items-center mb-4">
                <Clock className="h-5 w-5 text-primary ml-2" />
                <h2 className="text-xl font-semibold">{t.admin.settings.studioSettings}</h2>
              </div>
              <StudioHours />
            </TabsContent>
            
            {/* Schedule Management Tab */}
            <TabsContent value="schedule" className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Calendar className="h-5 w-5 text-primary" />
                    {t.admin.schedule.scheduleManagement}
                  </CardTitle>
                  <CardDescription>
                    {t.admin.schedule.timeSlotRequests}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Tabs defaultValue="manual-booking" className="space-y-4">
                    <TabsList>
                      <TabsTrigger value="manual-booking">{t.admin.schedule.manualBooking}</TabsTrigger>
                      <TabsTrigger value="requests">{t.admin.schedule.timeSlotRequests}</TabsTrigger>
                      <TabsTrigger value="blocks">{t.admin.schedule.blockTimeSlot}</TabsTrigger>
                      <TabsTrigger value="schedule">{t.admin.schedule.fullSchedule}</TabsTrigger>
                    </TabsList>
                    
                    {/* Manual Booking Tab */}
                    <TabsContent value="manual-booking" className="space-y-4">
                      <ManualBookingPanel />
                    </TabsContent>
                    
                    {/* Time Slot Requests Tab */}
                    <TabsContent value="requests" className="space-y-4">
                      <TimeSlotRequestsPanel />
                    </TabsContent>
                    
                    {/* Block Time Slots Tab */}
                    <TabsContent value="blocks" className="space-y-4">
                      <TimeSlotBlockingPanel />
                    </TabsContent>
                    
                    {/* View Full Schedule Tab */}
                    <TabsContent value="schedule" className="space-y-4">
                      <h3 className="text-lg font-medium">{t.admin.schedule.fullSchedule}</h3>
                      <div className="rounded-md border">
                        <AdminScheduleView />
                      </div>
                    </TabsContent>
                  </Tabs>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </main>
      
      {/* Customer Details Dialog */}
      {selectedCustomerId && (
        <CustomerDetailsDialog 
          customerId={selectedCustomerId} 
          open={!!selectedCustomerId && !isAddPaymentOpen} 
          onOpenChange={(open) => !open && setSelectedCustomerId(null)}
        />
      )}
      
      {/* Add Payment Dialog - Moved to root level to ensure proper z-index and visibility */}
      <Dialog open={isAddPaymentOpen} onOpenChange={setIsAddPaymentOpen}>
        <DialogContent className={isMobile ? "w-[95vw] max-w-full rounded-md p-4" : ""}>
          <DialogHeader>
            <DialogTitle>{t.admin.payments.addPaymentBtn}</DialogTitle>
            <DialogDescription>
              {t.admin.payments.paymentManagement}
            </DialogDescription>
          </DialogHeader>
          
          <Form {...paymentForm}>
            <form onSubmit={paymentForm.handleSubmit(onSubmitPayment)} className="space-y-4">
              {!selectedCustomerId && (
                <FormField
                  control={paymentForm.control}
                  name="userId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t.admin.schedule.customer}</FormLabel>
                      <Select
                        value={field.value?.toString()}
                        onValueChange={(value) => field.onChange(parseInt(value))}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t.admin.payments.selectCustomer} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {users.map((user) => (
                            <SelectItem key={user.id} value={user.id.toString()}>
                              {user.name} ({user.phone})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              
              <FormField
                control={paymentForm.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.admin.payments.amountCol}</FormLabel>
                    <FormControl>
                      <Input 
                        placeholder={t.admin.payments.enterAmount} 
                        {...field} 
                        type="number"
                        min="0"
                        step="0.01"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={paymentForm.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.admin.payments.methodCol}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t.admin.payments.selectPaymentMethod} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="cash">{t.admin.payments.cash}</SelectItem>
                        <SelectItem value="card">{t.admin.payments.card}</SelectItem>
                        <SelectItem value="transfer">{t.admin.payments.bankTransfer}</SelectItem>
                        <SelectItem value="other">{t.admin.payments.other}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={paymentForm.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.admin.payments.statusCol}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t.admin.payments.selectStatus} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="completed">{t.admin.payments.completed}</SelectItem>
                        <SelectItem value="pending">{t.admin.payments.pending}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={paymentForm.control}
                name="packageName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.admin.payments.packageNameOptional}</FormLabel>
                    <FormControl>
                      <Input placeholder={t.admin.payments.packagePlaceholder} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={paymentForm.control}
                name="sessionsBought"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.admin.payments.sessionsBoughtOptional}</FormLabel>
                    <FormControl>
                      <Input 
                        placeholder={t.admin.payments.enterSessions} 
                        {...field} 
                        type="number"
                        min="0"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={paymentForm.control}
                name="expiryDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.admin.payments.expiryDate}</FormLabel>
                    <FormControl>
                      <Input 
                        type="date" 
                        {...field}
                        dir="ltr"
                      />
                    </FormControl>
                    <p className="text-sm text-muted-foreground">
                      {t.admin.payments.defaultExpiry}
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={paymentForm.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t.admin.payments.notesOptional}</FormLabel>
                    <FormControl>
                      <Input placeholder={t.admin.payments.addNotes} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <DialogFooter>
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={() => setIsAddPaymentOpen(false)}
                >
                  {t.common.cancel}
                </Button>
                <Button 
                  type="submit" 
                  disabled={addPaymentMutation.isPending}
                >
                  {addPaymentMutation.isPending ? t.admin.payments.adding : t.admin.payments.addPaymentBtn}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
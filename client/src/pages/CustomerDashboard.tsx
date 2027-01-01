import { Button } from "@/components/ui/button";
import { useUser } from "@/hooks/use-user";
import BookingCalendar from "@/components/BookingCalendar";
import SessionList from "@/components/SessionList";
import { 
  LogOut, 
  User, 
  Settings, 
  Calendar, 
  Clock, 
  LayoutDashboard,
  Ticket,
  Flame,
  Trophy,
  Heart,
  Gift,
  Star
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { useEffect, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

export default function CustomerDashboard() {
  const { user, logout } = useUser();
  const isMobile = useIsMobile();
  const [activeTab, setActiveTab] = useState("dashboard");
  const [location] = useLocation();

  useEffect(() => {
    fetch("/api/init")
      .then((res) => res.json())
      .then((data) => console.log("Studio config initialized:", data))
      .catch((err) =>
        console.error("Failed to initialize studio config:", err),
      );
  }, []);

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="bg-pink sticky top-0 z-50 text-white shadow-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3 flex items-center justify-between">
          <div className="flex items-center">
            <div className="w-10 h-10 rounded-full bg-blue/90 flex items-center justify-center ml-3 border-2 border-white/30">
              <User className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className={`font-semibold ${isMobile ? "text-base" : "text-xl"}`}>
                {isMobile ? user?.name?.split(' ')[0] || t.customer.user : `${t.customer.welcome}, ${user?.name || t.customer.user}`}
              </h1>
              <div className="flex items-center">
                <Badge variant="outline" className="bg-white/20 text-white border-white/30 px-2 py-0 h-5 text-xs font-medium">
                  <Flame className="h-3 w-3 ml-1" />
                  {user?.sessionsRemaining || 0} {t.common.sessions}
                </Badge>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!isMobile && (
              <Link href="/profile">
                <Button variant="secondary" size="sm" className="gap-1.5 h-8 bg-blue text-white hover:bg-blue/80 border-blue/50">
                  <Settings className="h-3.5 w-3.5" />
                  {t.common.profile}
                </Button>
              </Link>
            )}
            <Button 
              variant={isMobile ? "ghost" : "secondary"}
              size={isMobile ? "icon" : "sm"} 
              onClick={() => logout()} 
              className={isMobile ? 
                "h-8 w-8 p-0 text-white hover:bg-white/20" : 
                "gap-1.5 h-8 bg-blue text-white hover:bg-blue/80 border-blue/50"}
            >
              <LogOut className="h-3.5 w-3.5" />
              {!isMobile && t.common.logout}
            </Button>
          </div>
        </div>
      </header>

      {isMobile ? (
        <main className="flex-1 px-3 py-3 overflow-hidden flex flex-col">
          <Tabs 
            defaultValue="dashboard" 
            value={activeTab}
            onValueChange={setActiveTab}
            className="flex-1 flex flex-col"
          >
            <TabsList className="grid grid-cols-3 h-12 mb-4 bg-white rounded-xl p-1 shadow-sm">
              <TabsTrigger 
                value="dashboard" 
                className={cn(
                  "flex flex-col gap-1 h-full pt-1.5 pb-1 rounded-lg transition-all",
                  "data-[state=active]:bg-pink data-[state=active]:text-white",
                  "data-[state=inactive]:bg-transparent data-[state=inactive]:text-gray-800"
                )}
              >
                <LayoutDashboard className="h-4 w-4" />
                <span className="text-[10px]">{t.customer.dashboard}</span>
              </TabsTrigger>
              <TabsTrigger 
                value="book"  
                className={cn(
                  "flex flex-col gap-1 h-full pt-1.5 pb-1 rounded-lg transition-all",
                  "data-[state=active]:bg-blue data-[state=active]:text-white",
                  "data-[state=inactive]:bg-transparent data-[state=inactive]:text-gray-800"
                )}
              >
                <Calendar className="h-4 w-4" />
                <span className="text-[10px]">{t.customer.book}</span>
              </TabsTrigger>
              <TabsTrigger 
                value="sessions"  
                className={cn(
                  "flex flex-col gap-1 h-full pt-1.5 pb-1 rounded-lg transition-all",
                  "data-[state=active]:bg-blue/80 data-[state=active]:text-white",
                  "data-[state=inactive]:bg-transparent data-[state=inactive]:text-gray-800"
                )}
              >
                <Clock className="h-4 w-4" />
                <span className="text-[10px]">{t.customer.sessionsTab}</span>
              </TabsTrigger>
            </TabsList>
            
            <TabsContent value="dashboard" className="flex-1 overflow-y-auto mt-0 data-[state=active]:flex data-[state=active]:flex-col data-[state=active]:gap-4">
              <Card className="border-pink/30 shadow-sm animate-in fade-in-25 duration-300 overflow-hidden">
                <div className="bg-pink text-white p-2 px-4">
                  <h3 className="font-semibold text-sm">{t.customer.yourStats}</h3>
                </div>
                <CardContent className="p-4 pt-3 bg-white">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-white rounded-lg p-3 flex flex-col border border-pink/20 shadow-sm">
                      <div className="flex items-center mb-1">
                        <div className="w-5 h-5 rounded-full bg-pink flex items-center justify-center ml-1">
                          <Flame className="h-3 w-3 text-white" />
                        </div>
                        <span className="text-xs font-medium text-gray-800">{t.customer.available}</span>
                      </div>
                      <div className="flex items-baseline">
                        <span className="text-xl font-semibold">{user?.sessionsRemaining || 0}</span>
                        <span className="text-xs text-muted-foreground mr-1">{t.common.sessions}</span>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-3 flex flex-col border border-blue/20 shadow-sm">
                      <div className="flex items-center mb-1">
                        <div className="w-5 h-5 rounded-full bg-blue flex items-center justify-center ml-1">
                          <Trophy className="h-3 w-3 text-white" />
                        </div>
                        <span className="text-xs font-medium text-gray-800">{t.customer.completed}</span>
                      </div>
                      <div className="flex items-baseline">
                        <span className="text-xl font-semibold">{user?.sessionCount || 0}</span>
                        <span className="text-xs text-muted-foreground mr-1">{t.common.sessions}</span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
              
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-6 h-6 rounded-full bg-blue/80 flex items-center justify-center">
                    <Clock className="h-3 w-3 text-white" />
                  </div>
                  <h3 className="font-semibold text-sm">{t.customer.yourUpcomingSessions}</h3>
                </div>
                <Card className="border-blue/30">
                  <CardContent className="p-3 bg-white">
                    <SessionList compact={true} limit={3} />
                  </CardContent>
                </Card>
                <div className="mt-2 flex justify-center">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="text-xs rounded-full border-blue/80 text-blue hover:bg-blue/5 px-4" 
                    onClick={() => setActiveTab("sessions")}
                  >
                    {t.customer.viewAllSessions}
                  </Button>
                </div>
              </div>
              
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-6 h-6 rounded-full bg-pink flex items-center justify-center">
                    <Calendar className="h-3 w-3 text-white" />
                  </div>
                  <h3 className="font-semibold text-sm">{t.customer.bookYourNextSession}</h3>
                </div>
                <Card className="border-pink/20">
                  <CardContent className="p-3 bg-white">
                    <BookingCalendar quickView={true} />
                  </CardContent>
                </Card>
                <div className="mt-2 flex justify-center">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="text-xs rounded-full border-pink text-pink hover:bg-pink/5 px-4" 
                    onClick={() => setActiveTab("book")}
                  >
                    {t.customer.seeAllAvailableSlots}
                  </Button>
                </div>
              </div>
            </TabsContent>
            
            <TabsContent value="book" className="flex-1 mt-0 overflow-y-auto data-[state=active]:flex data-[state=active]:flex-col">
              <BookingCalendar />
            </TabsContent>
            
            <TabsContent value="sessions" className="flex-1 mt-0 overflow-y-auto data-[state=active]:flex data-[state=active]:flex-col">
              <SessionList />
            </TabsContent>
          </Tabs>
        </main>
      ) : (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="grid gap-6 md:grid-cols-[2fr,1fr]">
            <div className="space-y-6">
              <section>
                <h2 className="text-xl font-semibold mb-4">{t.customer.bookASession}</h2>
                <BookingCalendar />
              </section>
            </div>

            <div className="space-y-6">
              <section>
                <h2 className="text-xl font-semibold mb-4">{t.customer.yourSessions}</h2>
                <SessionList />
              </section>
            </div>
          </div>
        </main>
      )}
      
      {isMobile && (
        <footer className="bg-pink text-white py-2 px-4 fixed bottom-0 left-0 right-0 z-40 shadow-[0_-2px_10px_rgba(0,0,0,0.15)]">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center">
                <Flame className="h-3.5 w-3.5 text-white" />
              </div>
              <Badge variant="outline" className="px-2 py-1 text-xs border-white/30 bg-blue/80 text-white">
                {user?.sessionsRemaining || 0} {t.customer.sessionsAvailable}
              </Badge>
            </div>
            <Link href="/profile">
              <Button variant="secondary" size="sm" className="h-8 text-xs px-3 bg-blue text-white border-blue/50 rounded-full hover:bg-blue/80">
                <User className="h-3 w-3 ml-1.5" />
                {t.common.profile}
              </Button>
            </Link>
          </div>
        </footer>
      )}
    </div>
  );
}

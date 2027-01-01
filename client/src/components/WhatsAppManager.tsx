import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Save, MessageSquare, Send, Check, Plus, Trash, Clock } from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useIsMobile } from "@/hooks/use-mobile";
import { t } from "@/lib/i18n";

type NotificationType = "session_reminder" | "cancellation" | "waitlist" | "balance_update" | "announcement" | "time_request";

interface NotificationTemplate {
  id: number;
  type: NotificationType;
  title: string;
  body: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface NotificationSetting {
  id: number;
  type: NotificationType;
  hoursBeforeEvent: number | null;
  enabled: boolean;
  sendTimeStart: string;
  sendTimeEnd: string;
  batchSize: number;
  createdAt: string;
  updatedAt: string;
}

const templateSchema = z.object({
  type: z.enum(["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"]),
  title: z.string().min(3, "Title must be at least 3 characters"),
  body: z.string().min(10, "Message body must be at least 10 characters"),
  active: z.boolean().default(true),
});

const settingSchema = z.object({
  type: z.enum(["session_reminder", "cancellation", "waitlist", "balance_update", "announcement", "time_request"]),
  hoursBeforeEvent: z.number().min(0).max(72).nullable(),
  enabled: z.boolean(),
  sendTimeStart: z.string(),
  sendTimeEnd: z.string(),
  batchSize: z.number().min(1).max(500),
});

const testMessageSchema = z.object({
  templateId: z.number().min(1, "Template is required"),
  userId: z.number().min(1, "User is required"),
  customMessage: z.string().optional(),
});

export default function WhatsAppManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("templates");
  const [isEditing, setIsEditing] = useState<number | null>(null);
  const [isTestDialogOpen, setIsTestDialogOpen] = useState(false);
  const isMobile = useIsMobile();

  const { data: templates = [], isLoading: isLoadingTemplates } = useQuery<NotificationTemplate[]>({
    queryKey: ["/api/admin/notifications/templates"],
  });

  const { data: settings = [], isLoading: isLoadingSettings } = useQuery<NotificationSetting[]>({
    queryKey: ["/api/admin/notifications/settings"],
  });

  const { data: users = [], isLoading: isLoadingUsers } = useQuery<any[]>({
    queryKey: ["/api/admin/users"],
  });

  const templateForm = useForm<z.infer<typeof templateSchema>>({
    resolver: zodResolver(templateSchema),
    defaultValues: {
      type: "session_reminder",
      title: "",
      body: "",
      active: true,
    },
  });

  const settingForm = useForm<z.infer<typeof settingSchema>>({
    resolver: zodResolver(settingSchema),
    defaultValues: {
      type: "session_reminder",
      hoursBeforeEvent: 24,
      enabled: true,
      sendTimeStart: "09:00:00",
      sendTimeEnd: "20:00:00",
      batchSize: 50,
    },
  });

  const testMessageForm = useForm<z.infer<typeof testMessageSchema>>({
    resolver: zodResolver(testMessageSchema),
    defaultValues: {
      templateId: undefined,
      userId: undefined,
      customMessage: "",
    },
  });

  useEffect(() => {
    if (isEditing !== null && templates) {
      const template = templates.find(t => t.id === isEditing);
      if (template) {
        templateForm.reset({
          type: template.type,
          title: template.title,
          body: template.body,
          active: template.active,
        });
      }
    }
  }, [isEditing, templates, templateForm]);

  const createTemplateMutation = useMutation({
    mutationFn: async (data: z.infer<typeof templateSchema>) => {
      const response = await fetch("/api/admin/notifications/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to create template");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/notifications/templates"] });
      templateForm.reset({
        type: "session_reminder",
        title: "",
        body: "",
        active: true,
      });
      toast({
        title: t.common.success,
        description: t.whatsapp.templates.templateCreated,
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

  const updateTemplateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: z.infer<typeof templateSchema> }) => {
      const response = await fetch(`/api/admin/notifications/templates/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update template");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/notifications/templates"] });
      setIsEditing(null);
      templateForm.reset({
        type: "session_reminder",
        title: "",
        body: "",
        active: true,
      });
      toast({
        title: t.common.success,
        description: t.whatsapp.templates.templateUpdated,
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

  const deleteTemplateMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await fetch(`/api/admin/notifications/templates/${id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to delete template");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/notifications/templates"] });
      toast({
        title: t.common.success,
        description: t.whatsapp.templates.templateDeleted,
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

  const updateSettingMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: z.infer<typeof settingSchema> }) => {
      const response = await fetch(`/api/admin/notifications/settings/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update setting");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/notifications/settings"] });
      toast({
        title: t.common.success,
        description: t.whatsapp.settings.settingsUpdated,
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

  const sendTestMessageMutation = useMutation({
    mutationFn: async (data: z.infer<typeof testMessageSchema>) => {
      const response = await fetch("/api/admin/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to send test message");
      }
      return response.json();
    },
    onSuccess: () => {
      setIsTestDialogOpen(false);
      testMessageForm.reset();
      toast({
        title: t.common.success,
        description: t.whatsapp.testing.testSent,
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

  const handleTemplateSubmit = templateForm.handleSubmit((data) => {
    if (isEditing === null) {
      createTemplateMutation.mutate(data);
    } else {
      updateTemplateMutation.mutate({ id: isEditing, data });
    }
  });

  const handleSettingSubmit = (id: number, data: z.infer<typeof settingSchema>) => {
    updateSettingMutation.mutate({ id, data });
  };

  const handleTestMessageSubmit = testMessageForm.handleSubmit((data) => {
    sendTestMessageMutation.mutate(data);
  });

  const getTemplateTypeName = (type: NotificationType) => {
    switch (type) {
      case "session_reminder": return t.whatsapp.templates.types.session_reminder;
      case "cancellation": return t.whatsapp.templates.types.cancellation;
      case "waitlist": return t.whatsapp.templates.types.waitlist;
      case "balance_update": return t.whatsapp.templates.types.balance_update;
      case "announcement": return t.whatsapp.templates.types.announcement;
      case "time_request": return t.whatsapp.templates.types.time_request;
      default: return type;
    }
  };

  return (
    <div className="space-y-4 text-right">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
        <div className="flex items-center">
          <MessageSquare className="h-5 w-5 text-primary ml-2" />
          <h2 className="text-xl font-semibold">{t.whatsapp.title}</h2>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid grid-cols-3 w-full">
          <TabsTrigger value="templates">{t.whatsapp.tabs.templates}</TabsTrigger>
          <TabsTrigger value="settings">{t.whatsapp.tabs.settings}</TabsTrigger>
          <TabsTrigger value="testing">{t.whatsapp.tabs.testing}</TabsTrigger>
        </TabsList>

        <TabsContent value="templates" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t.whatsapp.templates.title}</CardTitle>
              <CardDescription>
                {t.whatsapp.templates.description}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingTemplates ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t.whatsapp.templates.type}</TableHead>
                          <TableHead>{t.whatsapp.templates.titleCol}</TableHead>
                          <TableHead className={isMobile ? "hidden" : ""}>{t.whatsapp.templates.message}</TableHead>
                          <TableHead>{t.whatsapp.templates.status}</TableHead>
                          <TableHead>{t.whatsapp.templates.actionsCol}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {templates.map((template) => (
                          <TableRow key={template.id}>
                            <TableCell>{getTemplateTypeName(template.type)}</TableCell>
                            <TableCell className="font-medium">{template.title}</TableCell>
                            <TableCell className={isMobile ? "hidden" : ""}>
                              <div className="max-w-[300px] truncate">{template.body}</div>
                            </TableCell>
                            <TableCell>
                              <span className={`px-2 py-1 rounded-full text-xs ${template.active ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-800"}`}>
                                {template.active ? t.whatsapp.templates.active : t.whatsapp.templates.inactive}
                              </span>
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setIsEditing(template.id)}
                                >
                                  {t.common.edit}
                                </Button>
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  onClick={() => deleteTemplateMutation.mutate(template.id)}
                                >
                                  <Trash className="h-4 w-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  <Card>
                    <CardHeader>
                      <CardTitle>{isEditing !== null ? t.whatsapp.templates.editTemplate : t.whatsapp.templates.createTemplate}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <Form {...templateForm}>
                        <form onSubmit={handleTemplateSubmit} className="space-y-4">
                          <div className="space-y-4">
                            <FormField
                              control={templateForm.control}
                              name="type"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>{t.whatsapp.templates.notificationType}</FormLabel>
                                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                                    <FormControl>
                                      <SelectTrigger>
                                        <SelectValue placeholder={t.whatsapp.templates.selectType} />
                                      </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                      <SelectItem value="session_reminder">{t.whatsapp.templates.types.session_reminder}</SelectItem>
                                      <SelectItem value="cancellation">{t.whatsapp.templates.types.cancellation}</SelectItem>
                                      <SelectItem value="waitlist">{t.whatsapp.templates.types.waitlist}</SelectItem>
                                      <SelectItem value="balance_update">{t.whatsapp.templates.types.balance_update}</SelectItem>
                                      <SelectItem value="announcement">{t.whatsapp.templates.types.announcement}</SelectItem>
                                      <SelectItem value="time_request">{t.whatsapp.templates.types.time_request}</SelectItem>
                                    </SelectContent>
                                  </Select>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={templateForm.control}
                              name="title"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>{t.whatsapp.templates.templateTitle}</FormLabel>
                                  <FormControl>
                                    <Input placeholder={t.whatsapp.templates.templateTitlePlaceholder} {...field} />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={templateForm.control}
                              name="body"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>{t.whatsapp.templates.messageBody}</FormLabel>
                                  <FormControl>
                                    <Textarea
                                      placeholder={t.whatsapp.templates.messagePlaceholder}
                                      rows={5}
                                      {...field}
                                    />
                                  </FormControl>
                                  <FormDescription>
                                    {t.whatsapp.templates.availableVars}: {'{'}user.name{'}'}, {'{'}user.phone{'}'}, {'{'}booking.date{'}'}, {'{'}booking.timeSlot{'}'}, {'{'}studioName{'}'}
                                  </FormDescription>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={templateForm.control}
                              name="active"
                              render={({ field }) => (
                                <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                                  <div className="space-y-0.5">
                                    <FormLabel>{t.whatsapp.templates.enableTemplate}</FormLabel>
                                    <FormDescription>
                                      {t.whatsapp.templates.enableDesc}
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

                          <div className="flex justify-start gap-2">
                            {isEditing !== null && (
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                  setIsEditing(null);
                                  templateForm.reset({
                                    type: "session_reminder",
                                    title: "",
                                    body: "",
                                    active: true,
                                  });
                                }}
                              >
                                {t.common.cancel}
                              </Button>
                            )}
                            <Button type="submit" disabled={createTemplateMutation.isPending || updateTemplateMutation.isPending}>
                              {(createTemplateMutation.isPending || updateTemplateMutation.isPending) && <Loader2 className="ml-2 h-4 w-4 animate-spin" />}
                              {isEditing !== null ? t.whatsapp.templates.updateTemplate : t.whatsapp.templates.createTemplateBtn}
                            </Button>
                          </div>
                        </form>
                      </Form>
                    </CardContent>
                  </Card>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t.whatsapp.settings.title}</CardTitle>
              <CardDescription>
                {t.whatsapp.settings.description}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingSettings ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <div className="space-y-6">
                  {settings.map((setting) => (
                    <Card key={setting.id} className="overflow-hidden">
                      <CardHeader className="bg-muted/50">
                        <CardTitle className="text-lg">{getTemplateTypeName(setting.type)}</CardTitle>
                      </CardHeader>
                      <CardContent className="pt-4">
                        <Form {...settingForm}>
                          <form 
                            onSubmit={(e) => {
                              e.preventDefault();
                              const formValues = {
                                type: setting.type,
                                hoursBeforeEvent: setting.hoursBeforeEvent,
                                enabled: setting.enabled,
                                sendTimeStart: setting.sendTimeStart,
                                sendTimeEnd: setting.sendTimeEnd,
                                batchSize: setting.batchSize
                              };
                              handleSettingSubmit(setting.id, formValues);
                            }}
                            className="space-y-4"
                          >
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="flex flex-row items-center justify-between rounded-lg border p-3">
                                <div className="space-y-0.5">
                                  <Label>{t.whatsapp.settings.enabled}</Label>
                                </div>
                                <Switch
                                  checked={setting.enabled}
                                  onCheckedChange={(checked) => {
                                    handleSettingSubmit(setting.id, {
                                      ...setting,
                                      enabled: checked,
                                    });
                                  }}
                                />
                              </div>
                              
                              <div className="space-y-2">
                                <Label>{t.whatsapp.settings.hoursBeforeEvent}</Label>
                                <Input
                                  type="number"
                                  value={setting.hoursBeforeEvent ?? ""}
                                  onChange={(e) => {
                                    const value = e.target.value ? parseInt(e.target.value) : null;
                                    handleSettingSubmit(setting.id, {
                                      ...setting,
                                      hoursBeforeEvent: value,
                                    });
                                  }}
                                  min={0}
                                  max={72}
                                  dir="ltr"
                                />
                              </div>
                            </div>
                            
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div className="space-y-2">
                                <Label>{t.whatsapp.settings.sendTimeStart}</Label>
                                <Input
                                  type="time"
                                  value={setting.sendTimeStart}
                                  onChange={(e) => {
                                    handleSettingSubmit(setting.id, {
                                      ...setting,
                                      sendTimeStart: e.target.value,
                                    });
                                  }}
                                  dir="ltr"
                                />
                              </div>
                              
                              <div className="space-y-2">
                                <Label>{t.whatsapp.settings.sendTimeEnd}</Label>
                                <Input
                                  type="time"
                                  value={setting.sendTimeEnd}
                                  onChange={(e) => {
                                    handleSettingSubmit(setting.id, {
                                      ...setting,
                                      sendTimeEnd: e.target.value,
                                    });
                                  }}
                                  dir="ltr"
                                />
                              </div>
                              
                              <div className="space-y-2">
                                <Label>{t.whatsapp.settings.batchSize}</Label>
                                <Input
                                  type="number"
                                  value={setting.batchSize}
                                  onChange={(e) => {
                                    handleSettingSubmit(setting.id, {
                                      ...setting,
                                      batchSize: parseInt(e.target.value) || 50,
                                    });
                                  }}
                                  min={1}
                                  max={500}
                                  dir="ltr"
                                />
                              </div>
                            </div>
                          </form>
                        </Form>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="testing" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t.whatsapp.testing.title}</CardTitle>
              <CardDescription>
                {t.whatsapp.testing.description}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Form {...testMessageForm}>
                <form onSubmit={handleTestMessageSubmit} className="space-y-4">
                  <FormField
                    control={testMessageForm.control}
                    name="templateId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t.whatsapp.testing.selectTemplate}</FormLabel>
                        <Select
                          onValueChange={(value) => field.onChange(parseInt(value))}
                          value={field.value?.toString()}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t.whatsapp.testing.selectTemplate} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {templates.map((template) => (
                              <SelectItem key={template.id} value={template.id.toString()}>
                                {template.title} ({getTemplateTypeName(template.type)})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={testMessageForm.control}
                    name="userId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t.whatsapp.testing.selectUser}</FormLabel>
                        <Select
                          onValueChange={(value) => field.onChange(parseInt(value))}
                          value={field.value?.toString()}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t.whatsapp.testing.selectUser} />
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

                  <FormField
                    control={testMessageForm.control}
                    name="customMessage"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t.whatsapp.testing.customMessage}</FormLabel>
                        <FormControl>
                          <Textarea
                            rows={3}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <Button type="submit" disabled={sendTestMessageMutation.isPending}>
                    {sendTestMessageMutation.isPending && <Loader2 className="ml-2 h-4 w-4 animate-spin" />}
                    <Send className="h-4 w-4 ml-2" />
                    {t.whatsapp.testing.sendTest}
                  </Button>
                </form>
              </Form>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

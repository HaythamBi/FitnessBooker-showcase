import { useState, useEffect } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { Loader2, Dumbbell } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { t } from "@/lib/i18n";

const loginSchema = z.object({
  phone: z
    .string()
    .min(10, t.auth.phoneValidation.length)
    .max(10, t.auth.phoneValidation.length)
    .regex(/^\d+$/, t.auth.phoneValidation.digitsOnly),
});

const registerSchema = z.object({
  name: z
    .string()
    .min(2, t.auth.nameValidation.min)
    .max(50, t.auth.nameValidation.max),
  familyName: z
    .string()
    .min(2, t.auth.familyNameValidation.min)
    .max(50, t.auth.familyNameValidation.max),
  phone: z
    .string()
    .min(10, t.auth.phoneValidation.length)
    .max(10, t.auth.phoneValidation.length)
    .regex(/^\d+$/, t.auth.phoneValidation.digitsOnly),
  gender: z.enum(["male", "female"]),
  city: z
    .string()
    .min(2, t.auth.cityValidation.min)
    .max(50, t.auth.cityValidation.max),
});

const verificationSchema = z.object({
  code: z
    .string()
    .min(6, t.auth.codeValidation.length)
    .max(6, t.auth.codeValidation.length)
    .regex(/^\d+$/, t.auth.codeValidation.digitsOnly),
});

type LoginFormData = z.infer<typeof loginSchema>;
type RegisterFormData = z.infer<typeof registerSchema>;
type VerificationFormData = z.infer<typeof verificationSchema>;

export default function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [isVerification, setIsVerification] = useState(false);
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [phoneToRegister, setPhoneToRegister] = useState("");
  const [phoneToVerify, setPhoneToVerify] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [verificationFormKey, setVerificationFormKey] = useState(0);
  const [isResending, setIsResending] = useState(false);
  const [resendAttempts, setResendAttempts] = useState(0);
  const [maxResendAttempts, setMaxResendAttempts] = useState(3);

  const loginForm = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      phone: "",
    },
  });

  const registerForm = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      familyName: "",
      phone: "",
      gender: "female",
      city: "",
    },
  });

  const verificationForm = useForm<VerificationFormData>({
    resolver: zodResolver(verificationSchema),
    defaultValues: {
      code: "",
    },
  });

  useEffect(() => {
    if (!isLogin && phoneToRegister) {
      registerForm.reset({
        name: "",
        familyName: "",
        phone: phoneToRegister,
        gender: "female",
        city: "",
      });
      setFormKey((prev) => prev + 1);
      setPhoneToRegister("");
    }
  }, [isLogin, phoneToRegister]);

  useEffect(() => {
    if (isVerification) {
      verificationForm.reset({
        code: "",
      });
      setVerificationFormKey((prev) => prev + 1);
      setResendAttempts(0);
    }
  }, [isVerification]);

  const handlePhoneInput = (
    e: React.ChangeEvent<HTMLInputElement>,
    form: any,
  ) => {
    const value = e.target.value.replace(/\D/g, "").slice(0, 10);
    form.setValue("phone", value);
  };

  const handleVerificationInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/\D/g, "").slice(0, 6);
    verificationForm.setValue("code", value);
  };

  const onSubmit = async (
    data: LoginFormData | RegisterFormData | VerificationFormData,
  ) => {
    try {
      setIsSubmitting(true);
      let endpoint = isLogin ? "/api/login" : "/api/register";
      let requestData = data;

      if (isVerification) {
        endpoint = "/api/verify";
        requestData = {
          code: (data as VerificationFormData).code,
          phone: phoneToVerify,
        };
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestData),
      });

      const result = await response.json();

      if (!response.ok) {
        const error = new Error(result.friendlyMessage || result.message || t.app.somethingWentWrong);
        throw error;
      }

      if (result.shouldRegister) {
        const phoneNumber = loginForm.getValues().phone;
        setPhoneToRegister(phoneNumber);
        setIsLogin(false);
        toast({
          title: t.auth.newUser,
          description: t.auth.completeYourRegistration,
        });
      }

      if (result.shouldVerify) {
        setPhoneToVerify(
          isLogin
            ? loginForm.getValues().phone
            : registerForm.getValues().phone,
        );
        setIsVerification(true);
        if (result.devCode) {
          toast({
            title: t.auth.devMode,
            description: `${t.auth.verificationCode}: ${result.devCode}`,
            duration: 10000,
          });
        }
      }

      if (result.user || result.sessionToken) {
        toast({
          title: t.common.success,
          description: t.auth.authSuccessful,
        });
        window.location.reload();
      }
    } catch (error: unknown) {
      console.error("Authentication error:", error);
      toast({
        variant: "destructive",
        title: t.common.error,
        description: error instanceof Error ? error.message : t.app.somethingWentWrong,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOTP = async () => {
    if (resendAttempts >= maxResendAttempts) {
      toast({
        variant: "destructive",
        title: t.auth.tooManyAttempts,
        description: t.auth.maxAttemptsReached,
      });
      return;
    }

    try {
      setIsResending(true);
      
      const response = await fetch("/api/resend-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ phone: phoneToVerify }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.friendlyMessage || result.message || t.auth.resendFailed);
      }

      setResendAttempts(result.remainingAttempts !== undefined ? (maxResendAttempts - result.remainingAttempts) : resendAttempts + 1);
      
      toast({
        title: t.auth.codeSent,
        description: result.friendlyMessage || t.auth.newCodeSent,
        duration: 5000,
      });

      if (result.devCode) {
        toast({
          title: t.auth.devMode,
          description: `${t.auth.verificationCode}: ${result.devCode}`,
          duration: 10000,
        });
      }

    } catch (error: unknown) {
      console.error("Resend OTP error:", error);
      const errorMessage = error instanceof Error ? error.message : t.auth.resendFailed;
      toast({
        variant: "destructive",
        title: t.auth.resendFailed,
        description: errorMessage,
      });
    } finally {
      setIsResending(false);
    }
  };

  const renderForm = () => {
    if (isVerification) {
      return (
        <Form {...verificationForm} key={verificationFormKey}>
          <form
            onSubmit={verificationForm.handleSubmit(onSubmit)}
            className="space-y-4"
          >
            <FormField
              control={verificationForm.control}
              name="code"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t.auth.verificationCode}</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t.auth.enterCode}
                      value={field.value}
                      onChange={handleVerificationInput}
                      onBlur={field.onBlur}
                      name={field.name}
                      dir="ltr"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting && (
                <Loader2 className="ml-2 h-4 w-4 animate-spin" />
              )}
              {t.auth.verifyCode}
            </Button>
            <div className="flex items-center justify-center mt-4">
              <Button
                type="button"
                variant="ghost"
                onClick={handleResendOTP}
                disabled={isResending || resendAttempts >= maxResendAttempts}
                className="text-sm text-muted-foreground hover:text-primary"
              >
                {isResending && (
                  <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                )}
                {resendAttempts >= maxResendAttempts
                  ? t.auth.maxAttempts
                  : t.auth.didntReceiveCode}
              </Button>
            </div>
            {resendAttempts > 0 && resendAttempts < maxResendAttempts && (
              <p className="text-xs text-muted-foreground text-center mt-2">
                {t.auth.resendAttempts}: {resendAttempts}/{maxResendAttempts}
              </p>
            )}
          </form>
        </Form>
      );
    }

    if (isLogin) {
      return (
        <Form {...loginForm}>
          <form
            onSubmit={loginForm.handleSubmit(onSubmit)}
            className="space-y-4"
          >
            <FormField
              control={loginForm.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t.auth.phoneLabel}</FormLabel>
                  <div className="flex">
                    <div className="flex-none bg-muted px-3 py-2 border rounded-s-md text-muted-foreground" dir="ltr">
                      +972
                    </div>
                    <FormControl>
                      <Input
                        placeholder={t.auth.phonePlaceholder}
                        className="rounded-s-none"
                        value={field.value}
                        onChange={(e) => handlePhoneInput(e, loginForm)}
                        onBlur={field.onBlur}
                        name={field.name}
                        dir="ltr"
                      />
                    </FormControl>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting && (
                <Loader2 className="ml-2 h-4 w-4 animate-spin" />
              )}
              {t.auth.continue}
            </Button>
          </form>
        </Form>
      );
    }

    return (
      <Form {...registerForm} key={formKey}>
        <form
          onSubmit={registerForm.handleSubmit(onSubmit)}
          className="space-y-4"
        >
          <FormField
            control={registerForm.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.auth.fullName}</FormLabel>
                <FormControl>
                  <Input placeholder={t.auth.enterFullName} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={registerForm.control}
            name="familyName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.auth.familyName}</FormLabel>
                <FormControl>
                  <Input placeholder={t.auth.enterFamilyName} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={registerForm.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.auth.phoneLabel}</FormLabel>
                <div className="flex">
                  <div className="flex-none bg-muted px-3 py-2 border rounded-s-md text-muted-foreground" dir="ltr">
                    +972
                  </div>
                  <FormControl>
                    <Input
                      className="rounded-s-none"
                      placeholder={t.auth.phonePlaceholder}
                      value={field.value}
                      onChange={(e) => handlePhoneInput(e, registerForm)}
                      onBlur={field.onBlur}
                      name={field.name}
                      dir="ltr"
                    />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={registerForm.control}
            name="gender"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.auth.gender}</FormLabel>
                <Select
                  onValueChange={field.onChange}
                  defaultValue={field.value}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder={t.auth.selectGender} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="female">{t.auth.female}</SelectItem>
                    <SelectItem value="male">{t.auth.male}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={registerForm.control}
            name="city"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t.auth.city}</FormLabel>
                <FormControl>
                  <Input placeholder={t.auth.enterCity} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="ml-2 h-4 w-4 animate-spin" />}
            {t.auth.completeRegistration}
          </Button>
        </form>
      </Form>
    );
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <div className="flex items-center justify-center mb-4">
            <Dumbbell className="h-12 w-12 text-primary" />
          </div>
          <CardTitle className="text-2xl text-center">
            {isVerification
              ? t.auth.enterVerificationCode
              : isLogin
                ? t.auth.welcomeBack
                : t.auth.createAccount}
          </CardTitle>
          <CardDescription className="text-center">
            {isVerification
              ? t.auth.weSentCode
              : isLogin
                ? t.auth.enterPhoneToSignIn
                : t.auth.signUpToBook}
          </CardDescription>
        </CardHeader>
        <CardContent>{renderForm()}</CardContent>
      </Card>
    </div>
  );
}

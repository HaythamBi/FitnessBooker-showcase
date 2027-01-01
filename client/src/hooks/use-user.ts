import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "@db/schema";
import { useToast } from "@/hooks/use-toast";

type LoginData = {
  phone: string;
  name?: string;
  gender?: "male" | "female" | "other";
  city?: string;
};

type RequestResult =
  | {
      ok: true;
      user?: User;
      shouldRegister?: boolean;
      shouldVerify?: boolean;
      shouldLogin?: boolean;
    }
  | {
      ok: false;
      message: string;
    };

async function handleRequest(
  url: string,
  method: string,
  body?: LoginData,
): Promise<RequestResult> {
  try {
    const response = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: "include",
    });

    if (!response.ok) {
      if (response.status >= 500) {
        return { ok: false, message: response.statusText };
      }

      const message = await response.text();
      return { ok: false, message };
    }

    const result = await response.json();
    return { ok: true, ...result };
  } catch (e: any) {
    return { ok: false, message: e.toString() };
  }
}

async function fetchUser(): Promise<User | null> {
  const response = await fetch("/api/user", {
    credentials: "include",
  });

  if (!response.ok) {
    if (response.status === 401) {
      return null;
    }
    throw new Error(`${response.status}: ${await response.text()}`);
  }

  return response.json();
}

export function useUser() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const {
    data: user,
    error,
    isLoading,
  } = useQuery<User | null>({
    queryKey: ["user"],
    queryFn: fetchUser,
  });

  const loginMutation = useMutation({
    mutationFn: (userData: LoginData) =>
      handleRequest("/api/login", "POST", userData),
    onSuccess: (result) => {
      if (result.ok) {
        if (result.user) {
          queryClient.setQueryData(["user"], result.user);
          toast({
            title: "Success",
            description: "Logged in successfully",
          });
        }
      } else {
        toast({
          variant: "destructive",
          title: "Error",
          description: result.message,
        });
      }
    },
  });

  const registerMutation = useMutation({
    mutationFn: (userData: LoginData) =>
      handleRequest("/api/register", "POST", userData),
    onSuccess: (result) => {
      if (result.ok) {
        if (result.user) {
          queryClient.setQueryData(["user"], result.user);
          toast({
            title: "Success",
            description: "Registered and logged in successfully",
          });
        }
      } else {
        toast({
          variant: "destructive",
          title: "Error",
          description: result.message,
        });
      }
    },
  });

  const logoutMutation = useMutation({
    mutationFn: () => handleRequest("/api/logout", "POST"),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData(["user"], null);
        toast({
          title: "Success",
          description: "Logged out successfully",
        });
      }
    },
  });

  return {
    user,
    isLoading,
    error,
    login: loginMutation.mutate,
    register: registerMutation.mutate,
    logout: logoutMutation.mutate,
  };
}

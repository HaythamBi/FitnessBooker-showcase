import { CheckCircle2, RefreshCcw, CloudOff } from "lucide-react";
import { cn } from "@/lib/utils";

interface SyncIndicatorProps {
  status: "synced" | "syncing" | "error";
  className?: string;
}

export function SyncIndicator({ status, className }: SyncIndicatorProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 px-3 py-1.5 text-sm rounded-md transition-colors",
        status === "synced" && "text-emerald-700 bg-emerald-50",
        status === "syncing" && "text-indigo-700 bg-indigo-50",
        status === "error" && "text-rose-700 bg-rose-50",
        className,
      )}
    >
      {status === "synced" && (
        <>
          <CheckCircle2 className="h-4 w-4" />
          <span className="font-medium">Up to date</span>
        </>
      )}
      {status === "syncing" && (
        <>
          <RefreshCcw className="h-4 w-4 animate-spin" />
          <span className="font-medium">Syncing...</span>
        </>
      )}
      {status === "error" && (
        <>
          <CloudOff className="h-4 w-4" />
          <span className="font-medium">Sync error</span>
        </>
      )}
    </div>
  );
}

"use client";

import { useAppSelector } from "@/store/hooks";

function formatLastConnection(value: string | null): string {
  if (!value) return "ثبت نشده";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "ثبت نشده";

  try {
    return date.toLocaleString("fa-IR", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return date.toLocaleString("fa-IR");
  }
}

export default function StatusToggle() {
  const { isSystemOnline, lastConnectedAt, pendingActivity, pendingCar, isSyncing } =
    useAppSelector((state) => state.system);

  const pendingCount = (pendingActivity || 0) + (pendingCar || 0);

  return (
    <div className="flex flex-col items-start gap-1" dir="rtl">
      <div className="flex items-center gap-2">
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            isSystemOnline ? "bg-green-400" : "bg-red-400"
          }`}
        />
        <span
          className={`text-sm font-medium ${
            isSystemOnline ? "text-green-400" : "text-red-400"
          }`}
        >
          {isSystemOnline ? "آنلاین" : "آفلاین"}
        </span>
        {isSyncing && (
          <span className="text-xs text-gray-400">در حال همگام‌سازی…</span>
        )}
      </div>

      {!isSystemOnline && (
        <span className="text-xs text-gray-300">
          آخرین اتصال به سرور: {formatLastConnection(lastConnectedAt)}
        </span>
      )}

      {pendingCount > 0 && (
        <span className="text-xs text-amber-300">
          {pendingCount} مورد در صف ارسال
        </span>
      )}
    </div>
  );
}

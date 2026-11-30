"use client";

import ActivityTable from "@/components/Activity/ActivityTable";
import StatusToggle from "@/components/User/StatusToggle";
import { useActivity } from "@/hooks/useActivity";
import { useEffect } from "react";
import usePlaque from "@/hooks/usePlaque";
import { useSync } from "@/hooks/common/useSync";
import { useAuth } from "@/hooks/common/useAuth";
import { useAppSelector } from "@/store/hooks";
import OperationSection from "@/app/Dashboard/(sections)/operation";
import MainModal from "./(modals)/main";

export default function () {
  const { logout } = useAuth();
  const { isSystemOnline } = useAppSelector((state) => state.system);
  const { flushPendingCars } = usePlaque();
  const { Activity_data, sendActivityData } = useActivity("normal");

  // Pulls vehicles, drivers, operations and activities from Django and keeps
  // them in the offline cache; also flushes the local queues.
  const { flushQueues, syncAll } = useSync();

  useEffect(() => {
    if (!isSystemOnline) return;

    // Drain anything stored in `.queue/logs` while we were offline, send the
    // activities that only exist in the client store, then refresh the cache.
    (async () => {
      await flushQueues();
      await sendActivityData();
      await flushPendingCars();
      await syncAll();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSystemOnline]);

  const hasActivities = Activity_data.length > 0;

  return (
    <main className="bg-gray-50 min-h-screen" dir="rtl">
      <div className="bg-gray-800 text-white py-4 border-b border-gray-300">
        <div className="max-w-7xl mx-auto px-4 flex items-center justify-between">
          <div className="flex items-center">
            <div className="ml-3">
              <img src="/logowhite.png" alt="Logo" className="w-20 h-20" />
            </div>
            <div>
              <h1 className="text-2xl font-serif">
                سیستم مدیریت باسکول شهرداری
              </h1>
              <p className="text-sm opacity-80">داشبورد اپراتور</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="bg-gray-700 px-4 py-2 rounded-lg">
              <StatusToggle />
            </div>
            <button
              className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg border border-red-700 font-medium transition-colors"
              onClick={logout}
            >
              خروج
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-6 h-full flex flex-col">
        <div className="flex flex-row w-full gap-6 h-full">
          <OperationSection />
          <div className="bg-white border border-gray-200 rounded flex-1">
            <div className="bg-gray-100 px-6 py-3 border-b border-gray-200">
              <h2 className="text-lg font-medium text-gray-800">
                گزارش فعالیت‌های کاربر
              </h2>
            </div>
            <div className="p-4">
              {hasActivities ? (
                <div className="max-h-[500px] overflow-y-auto">
                  <ActivityTable data={Activity_data} />
                </div>
              ) : (
                <div className="bg-white border border-gray-200 rounded p-6 text-center">
                  <p className="text-gray-600">
                    هیچ فعالیتی برای این کاربر ثبت نشده است
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-8 text-center text-sm text-gray-500">
          <p>سیستم مدیریت شهرداری نسخه ۱.۰ • تمامی حقوق محفوظ است</p>
          <p className="mt-1">فقط برای استفاده رسمی</p>
        </div>
      </div>
      <MainModal />
    </main>
  );
}

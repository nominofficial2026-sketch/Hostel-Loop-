"use client";

import { useEffect, useState } from "react";

export const TZ = "Asia/Kolkata";

/** Current time, refreshed every 5 seconds. Null on the server and first paint. */
export function useNow(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(id);
  }, []);
  return now;
}

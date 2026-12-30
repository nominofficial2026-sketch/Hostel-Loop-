"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, CloudOff, ImageOff, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Alert, Badge, Button } from "@/components/ui/primitives";
import { useSession } from "@/components/providers/SessionProvider";
import { formatDateTime } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import { STAGE_TONE, type ParcelStage } from "@/lib/shared/parcel-status";

export function StaleBanner({ stale, at }: { stale: boolean; at: string }) {
  if (!stale) return null;
  return (
    <Alert tone="warn" className="mb-4" title={<span className="flex items-center gap-2"><CloudOff className="h-4 w-4" aria-hidden="true" /> Offline — showing what was last loaded</span>}>
      Loaded {formatDateTime(at)}. Numbers may have changed. Nothing here is newer than the server copy.
    </Alert>
  );
}

export function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <Alert tone="danger" title={<span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" aria-hidden="true" /> Could not load</span>} action={<Button size="sm" variant="outline" onClick={onRetry}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry</Button>}>
      {error.message}
    </Alert>
  );
}

export function StageBadge({ stage }: { stage: ParcelStage }) {
  const { t } = useSession();
  return (
    <Badge tone={STAGE_TONE[stage]} dot>
      {t(`stage.${stage}`)}
    </Badge>
  );
}

export function TaskRow({ title, detail, href, tone, at }: { title: string; detail: string; href: string; tone: "warn" | "info" | "danger"; at?: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-[16px] px-3 py-3 transition-colors hover:bg-muted">
      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", tone === "danger" ? "bg-destructive" : tone === "warn" ? "bg-warning" : "bg-info")} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{title}</span>
        <span className="block truncate text-[12.5px] text-muted-foreground">
          {detail}
          {at ? ` · ${formatDateTime(at)}` : ""}
        </span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}

/** Parcel photo; parcels registered without one show a calm "no photo yet" tile, never a broken image. */
export function ParcelPhoto({ parcelId, className }: { parcelId: string; className?: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) {
    return (
      <div className={cn("@container grid place-items-center rounded-[16px] bg-muted text-center", className)}>
        <span className="flex flex-col items-center gap-2 px-2 text-muted-foreground">
          <ImageOff className="h-5 w-5 @[140px]:h-7 @[140px]:w-7" aria-label="No photo yet" />
          <span className="hidden text-[13.5px] @[140px]:block">No photo yet</span>
        </span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/photos/${encodeURIComponent(parcelId)}`} alt={`Photo of parcel ${parcelId}`} loading="lazy" onError={() => setMissing(true)} className={cn("rounded-[16px] bg-muted object-cover", className)} />
  );
}

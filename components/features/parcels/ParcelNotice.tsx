"use client";

import { useSession } from "@/components/providers/SessionProvider";
import { LoadError } from "@/components/features/common";
import { Loading } from "@/components/ui/Loading";
import { Button, PageHeader } from "@/components/ui/primitives";
import { clock12, formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { translate, type Lang } from "@/lib/shared/i18n";
import { Printer } from "lucide-react";
import { AllClear } from "./parts";

interface Notice {
  rows: Array<{ parcel_id: string; member_id: string; name: string; room: string; ready: boolean; available_from: string }>;
  generatedAt: string;
  window: { start: string; end: string };
}
const LANGS: Lang[] = ["en", "kn", "hi"];

/** The A4 sheet for the wall. Always in all three languages, because students read it, not the person signed in. */
export function ParcelNotice() {
  const { t, me } = useSession();
  const d = useData<Notice>("/api/data/parcel-notice", { pollMs: 60_000 });
  if (!d.data) return d.error ? <LoadError error={d.error} onRetry={d.reload} /> : <Loading />;
  const { rows, window: open, generatedAt } = d.data;
  return (
    <div className="hl-fade-up">
      <div className="hl-no-print">
        <PageHeader title={t("notice.button")} actions={<Button size="xl" disabled={!rows.length} onClick={() => window.print()}><Printer className="h-5 w-5" aria-hidden="true" /> {t("notice.print")}</Button>} />
      </div>
      {!rows.length ? <AllClear>{t("notice.empty")}</AllClear> : (
        <article className="notice-sheet mx-auto max-w-[860px] rounded-[28px] bg-white p-6 text-black md:p-10">
          <header className="border-b-2 border-black pb-5">
            <h2 className="font-display text-[34px] uppercase leading-none md:text-[52px]">{translate("en", "notice.title")}</h2>
            <p className="mt-3 text-[20px] font-medium md:text-[26px]">{translate("kn", "notice.title")} · {translate("hi", "notice.title")}</p>
          </header>
          <ol className="grid gap-4 border-b-2 border-black py-5 sm:grid-cols-3">
            {(["notice.step1", "notice.step2", "notice.step3"] as const).map((k, i) => (
              <li key={k} className="flex gap-3">
                <span className="font-display text-[34px] leading-none">{i + 1}</span>
                <span className="text-[13px] leading-snug">
                  {LANGS.map((l) => <span key={l} className={l === "en" ? "block text-[15px] font-medium" : "block"}>{translate(l, k)}</span>)}
                  {i === 1 && open.start ? <b className="block text-[16px]">{clock12(open.start)} – {clock12(open.end)}</b> : null}
                </span>
              </li>
            ))}
          </ol>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b-2 border-black text-[12px]">
                {(["common.memberId", "common.room", "notice.name", "notice.code", "notice.from"] as const).map((k) => (
                  <th key={k} className="py-2.5 pr-3 align-bottom font-medium">{LANGS.map((l) => <span key={l} className="block">{translate(l, k)}</span>)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.parcel_id} className="break-inside-avoid border-b border-black/30 text-[15px]">
                  <td className="py-2.5 pr-3 font-display text-[24px] leading-none">{r.member_id}</td>
                  <td className="py-2.5 pr-3 font-display text-[20px] leading-none">{r.room || "–"}</td>
                  <td className="py-2.5 pr-3">{r.name}</td>
                  <td className="whitespace-nowrap py-2.5 pr-3 font-medium">{r.parcel_id}</td>
                  <td className="whitespace-nowrap py-2.5 text-[13px]">{formatDateTime(r.available_from)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pt-4 text-[12px]">{me.branch.name} · {translate("en", "notice.printedAt")} {formatDateTime(generatedAt)}</p>
        </article>
      )}
    </div>
  );
}

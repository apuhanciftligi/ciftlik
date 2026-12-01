"use client";

/** Runs the Aras status sync now (the cron runs it once a day) and says what changed. */
import { Loader2, RefreshCw } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { syncArasStatusAction } from "@/features/cargo/application/sync-aras-status-action";

import type { ArasSyncSummary } from "@/features/cargo/application/sync-aras-status";

function describe(s: ArasSyncSummary): string {
  const parts = [`${s.checked} gönderi soruldu`];
  if (s.shipped > 0) parts.push(`${s.shipped} kargolandı`);
  if (s.delivered > 0) parts.push(`${s.delivered} teslim edildi`);
  if (s.shipped === 0 && s.delivered === 0) parts.push("değişiklik yok");
  if (s.returned > 0) parts.push(`${s.returned} iade dönüyor — kontrol edin`);
  if (s.failed > 0) parts.push(`${s.failed} güncellenemedi`);
  if (s.incomplete) parts.push("hepsine bakılamadı, tekrar basın");
  return parts.join(" · ");
}

export function SyncArasStatusButton() {
  const [pending, startTransition] = useTransition();

  const sync = () => {
    startTransition(async () => {
      const result = await syncArasStatusAction();
      if (result.status === "success") {
        const text = describe(result.summary);
        if (result.summary.returned > 0 || result.summary.failed > 0) toast.warning(text);
        else toast.success(text);
      } else {
        toast.error(result.message);
      }
    });
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={sync}
      className="gap-1.5"
    >
      {pending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <RefreshCw className="h-3.5 w-3.5" />
      )}
      Aras durumlarını güncelle
    </Button>
  );
}

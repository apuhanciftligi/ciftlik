import type { Metadata } from "next";
import { XCircleIcon } from "lucide-react";

import { verifyPaytrReturnToken } from "@/features/payments/application/paytr";
import {
  BANK_TRANSFER_ACCOUNT_HOLDER,
  BANK_TRANSFER_BANK_NAME,
  BANK_TRANSFER_IBAN,
  buildBankTransferWhatsAppLink,
} from "@/features/storefront/domain/bank-transfer";
import { ShopLinkButton } from "@/features/storefront/ui/kit/shop-button";
import { MetaPaymentFailedTracker } from "@/features/storefront/ui/meta-payment-failed-tracker";
import { ResumePaymentButton } from "@/features/storefront/ui/resume-payment-button";
import { isMetaPixelEnabled } from "@/shared/analytics/meta-pixel-config";

// Account / checkout page: crawlable (so Google sees this) but never indexed.
export const metadata: Metadata = {
  title: "Ödeme tamamlanamadı",
  robots: { index: false, follow: true },
};

export default async function PaymentFailedPage({
  searchParams,
}: {
  searchParams: Promise<{ no?: string | string[]; t?: string | string[] }>;
}) {
  const params = await searchParams;
  // A repeated query key arrives as an array; treat anything but one plain
  // string as absent rather than passing it on.
  const no = typeof params.no === "string" && params.no !== "" ? params.no : undefined;
  const t = typeof params.t === "string" && params.t !== "" ? params.t : undefined;
  // `t` is the signed return token PayTR hands back on the fail URL. With it a
  // guest can retry THIS order in one click; without it (a URL from before the
  // token was added, or typed by hand) the order is still reachable through
  // /hesap or /siparis-sorgula. Before this page offered the retry itself,
  // both of those hid "Ödemeyi tamamla" for the first 15 minutes
  // (CARD_CONFIRMATION_GRACE_MS) — exactly when the customer wanted it.
  const canRetry = Boolean(no && t && verifyPaytrReturnToken(no, t));

  return (
    <main className="mx-auto max-w-lg px-4 py-10 sm:py-16">
      {/* Meta Pixel PaymentFailed — only mounted when a Pixel ID is set. */}
      {isMetaPixelEnabled() ? <MetaPaymentFailedTracker orderNumber={no ?? null} /> : null}
      <div className="flex flex-col items-center gap-5 rounded-3xl border border-border bg-card p-5 text-center shadow-(--shop-shadow-sm) sm:p-8">
        <XCircleIcon className="size-16 text-destructive" aria-hidden />
        <h1 className="font-display text-3xl leading-tight">Ödeme tamamlanamadı</h1>
        {no ? (
          <p className="text-lg text-foreground">
            Sipariş numaranız:{" "}
            <span className="shop-money font-bold select-all">{no}</span>
            <br />
            Ödeme bekliyor.
          </p>
        ) : null}
        <p className="text-lg leading-relaxed text-muted-foreground">
          Ödemeniz alınamadı ve tutar hesabınızdan çekilmedi. Siparişiniz
          kaydedildi. Bazen banka kartı geçici olarak reddedebilir. Mümkünse
          başka bir bankanın kartıyla tekrar deneyin veya havale ile ödeyin.
        </p>
        {/* Deliberately NOT /odeme. That re-runs the whole checkout action and
            writes a SECOND order: the production data shows one customer
            placing four card orders in four minutes this way, and two others
            re-placing the identical basket as havale after the card failed.
            The retry below pays the SAME order. */}
        <div className="flex w-full flex-col gap-3">
          {canRetry && no && t ? (
            <ResumePaymentButton
              orderNumber={no}
              returnToken={t}
              label="Başka bir kartla tekrar dene"
              block
            />
          ) : (
            <>
              <ShopLinkButton href="/hesap" size="lg" block>
                Siparişlerime git
              </ShopLinkButton>
              <ShopLinkButton href="/siparis-sorgula" size="lg" variant="secondary" block>
                Hesabım yok, siparişimi sorgula
              </ShopLinkButton>
            </>
          )}
        </div>

        {no ? (
          <div className="w-full rounded-2xl border border-border p-4 text-left">
            <p className="text-lg font-bold text-foreground">Havale ile ödemek isterseniz</p>
            <dl className="mt-2 flex flex-col gap-1 text-base">
              <div>
                <dt className="inline text-muted-foreground">IBAN: </dt>
                <dd className="inline shop-money font-semibold select-all">
                  {BANK_TRANSFER_IBAN}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">Alıcı: </dt>
                <dd className="inline">{BANK_TRANSFER_ACCOUNT_HOLDER}</dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">Banka: </dt>
                <dd className="inline">{BANK_TRANSFER_BANK_NAME}</dd>
              </div>
            </dl>
            <p className="mt-2 text-base text-muted-foreground">
              Açıklamaya sipariş numaranızı yazın, dekontu WhatsApp&apos;tan gönderin.
            </p>
            <div className="mt-3">
              <ShopLinkButton
                href={buildBankTransferWhatsAppLink(no)}
                size="lg"
                variant="secondary"
                block
                target="_blank"
                rel="noopener noreferrer"
              >
                Dekontu WhatsApp&apos;tan gönder
              </ShopLinkButton>
            </div>
          </div>
        ) : null}

        <ShopLinkButton href="/" size="lg" variant="secondary" block>
          Alışverişe dön
        </ShopLinkButton>
      </div>
    </main>
  );
}

"use client";

import type { Language } from "../lib/i18n";
import type { VerificationReceipt } from "../lib/types";

export function ReportDownload({ language, receipts }: {
  language: Language;
  receipts: { index: number; receipt: VerificationReceipt }[];
}) {
  if (!receipts.length) return null;

  function download() {
    const images = receipts.map(({ index, receipt }) => ({
      index,
      policy: receipt.policy,
      categories: Object.fromEntries(Object.entries(receipt.categories).map(([category, status]) =>
        [category, status === "absent" && receipt.source_read_partial ? "unverified" : status])),
      orientation_corrected: receipt.orientation_corrected,
      reencoded: receipt.reencoded,
      redacted_regions: receipt.redacted_regions ?? 0,
      sha256: receipt.after.sha256 ?? null,
    }));
    const blob = new Blob([JSON.stringify({ version: 1, images }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "kontak-cleaning-report.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <button type="button" className="button secondary" onClick={download}>
    {language === "tr" ? "Temizleme raporunu indir" : "Download cleaning report"} · JSON
  </button>;
}

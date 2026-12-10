import { expansion } from "../lib/expansion-copy";
import type { Language } from "../lib/i18n";
import { fileSize } from "../lib/photo";
import { privacy } from "../lib/privacy-copy";
import { comparisonCopy } from "../lib/comparison-copy";
import { sharingFindings } from "../lib/sharing";
import { expectedRemoval } from "../lib/profiles";
import type { Inspection, MetadataCategory, Policy, VerificationReceipt, VerificationStatus } from "../lib/types";

export function Receipt({ receipt, inspection, policy = "all", language }: {
  receipt?: VerificationReceipt; inspection?: Inspection; policy?: Policy; language: Language;
}) {
  const t = expansion[language];
  const p = privacy[language];
  const c = comparisonCopy[language];
  const heading = receipt ? t.receipt : p.expected;
  const categories = Object.keys(t.category) as MetadataCategory[];
  const verifiedFields = new Map(receipt?.comparison?.map(row => [row.tag, row.status]));
  const expected = (key: MetadataCategory): VerificationStatus => {
    if (!inspection?.inventory?.includes(key)) {
      return !inspection?.inventory || inspection.metadata_read_partial ||
        inspection.unreadable_categories?.includes(key) ? "unverified" : "absent";
    }
    if (policy === "location" && (key === "exif" || key === "xmp" || key === "iptc") &&
        inspection.inventory.includes("location")) return "unverified";
    if ((policy === "portfolio" || policy === "archive") && (key === "exif" || key === "xmp")) return "unverified";
    return key === "icc" || (policy === "location" && key !== "gps" && key !== "location") ? "preserved" : "removed";
  };
  return <section className="receipt" aria-label={heading}>
    <h4>{heading}</h4>
    {receipt && <dl className="receipt-dimensions">
      {([["before", receipt.before], ["after", receipt.after]] as const).map(([key, image]) =>
        <div key={key}><dt>{t[key]}</dt><dd>{image.format} · {image.width} × {image.height} px · {fileSize(image.size_bytes, language)}</dd></div>
      )}
    </dl>}
    {receipt?.after.sha256 && <p className="receipt-digest"><span>SHA-256</span><code>{receipt.after.sha256}</code></p>}
    <dl className="receipt-categories">
      {categories.map(key => {
        const status = receipt?.categories[key] ?? expected(key);
        return <div key={key}><dt>{t.category[key]}</dt>
          <dd>{t.status[status === "absent" && (receipt?.source_read_partial || inspection?.metadata_read_partial)
            ? "unverified" : status]}</dd></div>;
      })}
      {inspection && sharingFindings(inspection).map(({ kind, tag }) => {
        if (kind === "location") return null;
        const status = receipt ? verifiedFields.get(tag) ?? receipt.field_status?.[tag] ?? "unverified"
          : expectedRemoval(policy, tag, inspection.location_fields) ? "removed" : "preserved";
        return <div key={tag}><dt>{tag}</dt><dd>{status === "changed" ? c.changed : t.status[status]}</dd></div>;
      })}
    </dl>
    {receipt && <p>{receipt.redacted_regions ? p.pngOutput : receipt.reencoded ? t.reencoded : t.noReencode} {receipt.orientation_corrected && t.rotated}</p>}
    {!!receipt?.redacted_regions && <p>{p.maskResult} · {receipt.redacted_regions}</p>}
  </section>;
}

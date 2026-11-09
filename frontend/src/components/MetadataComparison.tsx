import { comparisonCopy, metadataLabel, metadataValue } from "../lib/comparison-copy";
import { expansion } from "../lib/expansion-copy";
import type { Language } from "../lib/i18n";
import type { VerificationReceipt } from "../lib/types";

export function MetadataComparison({ receipt, language, heading: Heading = "h4" }: {
  receipt: VerificationReceipt; language: Language; heading?: "h3" | "h4";
}) {
  if (!receipt.comparison) return null;
  const c = comparisonCopy[language];
  const t = expansion[language];
  return <section className="metadata-comparison" aria-label={c.heading}>
    <Heading>{c.heading}</Heading>
    {receipt.categories.icc === "preserved" && <p>{c.icc}</p>}
    {receipt.comparison.length === 0 ? <p>{c.empty}</p> : <details>
      <summary>{language === "tr" ? "Alanları karşılaştır" : "Compare fields"} · {receipt.comparison.length}</summary>
      <ul>{receipt.comparison.map(row => <li key={row.tag}>
        <div className="comparison-title">
          <strong>{metadataLabel(row.tag, language)} <code>{row.tag}</code></strong>
          <span>{row.status === "changed"
            ? row.before === null ? (language === "tr" ? "Eklendi" : "Added") : c.changed
            : t.status[row.status]}</span>
        </div>
        <dl>
          <div><dt>{t.before}</dt><dd>{metadataValue(row.before, language)}</dd></div>
          <div><dt>{t.after}</dt><dd>{metadataValue(row.after, language)}</dd></div>
        </dl>
      </li>)}</ul>
    </details>}
  </section>;
}

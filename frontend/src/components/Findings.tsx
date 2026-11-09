import { copy, englishFields, groups, type Language } from "../lib/i18n";
import { privacy } from "../lib/privacy-copy";
import { comparisonCopy } from "../lib/comparison-copy";
import { expansion } from "../lib/expansion-copy";
import { sharingFindings } from "../lib/sharing";
import type { Field, Group, Inspection, Json, Policy, VerificationReceipt } from "../lib/types";
import { Icon } from "./Icon";

function format(value: Json, key: string, language: Language) {
  const t = copy[language];
  if (value === null) return t.missing;
  if (key === "icc") return value === "Var" ? t.yes : t.no;
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value !== "number") return String(value);
  if (key === "width" || key === "height") return `${value.toLocaleString(language)} px`;
  if (key === "altitude") return `${value.toLocaleString(language)} m`;
  if (key === "GPSLatitude" || key === "GPSLongitude") return `${value.toFixed(6)}°`;
  return String(value);
}

function lacksTimeZone(field: Field) {
  const { key, value } = field;
  return ["taken", "created", "modified"].includes(key) && typeof value === "string" &&
    !value.endsWith("Z") && !value.endsWith("z") && !/[+-]/.test(value.slice(10));
}

function groupPreview(group: Group, position: Inspection["coordinates"], language: Language) {
  const t = copy[language];
  const field = (key: string) => group.fields.find(item => item.key === key)?.value ?? null;
  switch (group.id) {
    case "image":
      return `${field("format") === "WEBP" ? "WebP" : field("format")} · ${field("width")} × ${field("height")} px · ICC ${field("icc") === "Var" ? t.iccYes : t.iccNo}`;
    case "device":
      return [field("make"), field("model"), field("software")].filter(Boolean).join(" / ") || t.missing;
    case "dates": {
      const first = group.fields.find(item => item.value !== null);
      if (!first) return t.missing;
      return `${format(first.value, first.key, language)}${lacksTimeZone(first) ? ` · ${t.noZone}` : ""}`;
    }
    case "location":
      return position ? `${position.latitude.toFixed(6)}°, ${position.longitude.toFixed(6)}°` : t.noCoordinates;
  }
}

function FieldRow({ field, language, rawField = false }: { field: Field; language: Language; rawField?: boolean }) {
  const t = copy[language];
  const translation = (language === "en" || !field.explanation) && !rawField ? englishFields[field.key] : undefined;
  const label = !field.explanation && language === "tr"
    ? ({ format: "Biçim", width: "Genişlik", height: "Yükseklik", mode: "Renk modu", icc: "ICC profili",
      make: "Üretici", model: "Model" } as Record<string, string>)[field.key] ?? field.label
    : translation?.[0] ?? field.label;
  const explanation = language === "tr" ? field.explanation :
    `${translation?.[1] ?? t.rawFallback}${lacksTimeZone(field) ? " No time zone was specified." : ""}`;
  return <div className="field" id={`metadata-${encodeURIComponent(field.key)}`} tabIndex={-1}>
    <dt>{label}</dt>
    <dd>
      <span className={field.value === null ? "missing" : undefined}>{format(field.value, field.key, language)}</span>
      {Object.keys(field.raw).length > 0 && <details className="raw">
        <summary>{t.raw}</summary>
        {explanation && <p>{explanation}</p>}
        <pre>{JSON.stringify(field.raw, null, 2)}</pre>
      </details>}
    </dd>
  </div>;
}

export function Findings({ result, language, policy, receipt }: {
  result: Inspection; language: Language; policy: Policy; receipt?: VerificationReceipt;
}) {
  const position = result.coordinates;
  const t = copy[language];
  const p = privacy[language];
  const findings = sharingFindings(result);
  const c = comparisonCopy[language];
  const statuses = expansion[language].status;
  const verified = new Map(receipt?.comparison?.map(row => [row.tag, row.status]));
  return <>
    <div className="result-banner">
      <Icon name={result.metadata_status === "present" ? "check" : "info"} size={18} />
      <div><strong>{result.metadata_status === "absent" && !result.metadata_read_partial ? t.absent : t.done}</strong>
        {!result.metadata_read_partial && result.metadata_status === "absent" && <p>{t.absentHint}</p>}
      </div>
    </div>
    <div className="groups">
      {result.groups.map((group, index) => <div className="finding" key={group.id}>
        <details className="group">
          <summary>
            <span className="row-index" aria-hidden="true">0{index + 1}</span>
            <span><strong>{groups[language][group.id]}</strong><span className="group-preview">{groupPreview(group, position, language)}</span></span>
          </summary>
          <dl>{group.fields.map(field => <FieldRow key={field.key} field={field} language={language} />)}</dl>
        </details>
        {group.id === "location" && position && <div className="map">
          <p>{t.mapNotice}</p>
          <a href={`https://www.openstreetmap.org/?mlat=${position.latitude}&mlon=${position.longitude}#map=15/${position.latitude}/${position.longitude}`}
            target="_blank" rel="noreferrer">{t.map} <Icon name="external" size={14} /></a>
        </div>}
      </div>)}
    </div>
    {result.other_metadata.length > 0 && <details className="group other">
      <summary><strong>{t.other}</strong></summary>
      <dl>{result.other_metadata.map(field => <FieldRow key={field.key} field={field} language={language} rawField />)}</dl>
    </details>}
    <section className="sharing" aria-label={p.sharing}>
      <h3>{p.sharing}</h3>
      {!findings.length && result.metadata_status !== "unverified" && !result.metadata_read_partial && <p>{c.none}</p>}
      <ul>{findings.map(({ kind, field, tag }) => <li key={kind}>
        <button type="button" onClick={() => {
          const row = document.getElementById(`metadata-${encodeURIComponent(field.key)}`);
          const group = row?.closest("details");
          if (group) group.open = true;
          const raw = row?.querySelector("details");
          if (raw) raw.open = true;
          row?.focus();
        }}><strong>{p.kinds[kind]}</strong><span>{tag}</span></button>
        <p>{c.why[kind]}</p>
        {kind === "location" && position && <p>GPS · {position.latitude.toFixed(6)}°, {position.longitude.toFixed(6)}°</p>}
        <p className="sharing-status">{(() => {
          if (!receipt) return expectedRemoval(policy, tag, result.location_fields) ? c.expectedRemoved : c.expectedPreserved;
          const status = verified.get(tag) ?? receipt.field_status?.[tag];
          return status === "changed" ? c.changed : status ? statuses[status] : c.unknown;
        })()}</p>
      </li>)}</ul>
      {(result.metadata_read_partial || result.metadata_status === "unverified") && <p>{result.metadata_read_partial ? c.partial : p.localLimited}</p>}
      <p>{c.locationNote}</p>
    </section>
  </>;
}
import { expectedRemoval } from "../lib/profiles";

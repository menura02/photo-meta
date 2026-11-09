import type { Field, Inspection } from "./types";

type Kind = "location" | "model" | "serial" | "artist" | "make" | "date" | "software" | "text" | "thumbnail";

function classify(tag: string, result: Inspection): Kind | null {
  if (tag.startsWith("Composite:")) return null;
  if (result.location_fields?.includes(tag)) return "location";
  const key = tag.split(":").at(-1) ?? "";
  if (key === "Model") return "model";
  if (key === "Make") return "make";
  if (/^(?:Body|Camera|Internal|Lens)?SerialNumber$/.test(key)) return "serial";
  if (/^(Artist|Creator|Author|By-line|XPAuthor|OwnerName|CameraOwnerName|Photographer)$/.test(key)) return "artist";
  if (/^(DateTimeOriginal|OffsetTimeOriginal|SubSecTimeOriginal|DateCreated|TimeCreated)$/.test(key)) return "date";
  if (/^(Software|CreatorTool|ProcessingSoftware|HistorySoftwareAgent)$/.test(key)) return "software";
  if (/^(Comment|UserComment|XPComment|Description|ImageDescription|Caption-Abstract|Title|Subject|Keywords|Headline|Instructions)$/.test(key)) return "text";
  if (/^(ThumbnailImage|PreviewImage|JpgFromRaw)$/.test(key)) return "thumbnail";
  return null;
}

export function sharingFindings(result: Inspection) {
  const hits = new Map<Kind, { kind: Kind; field: Field; tag: string }>();
  const fields = [...result.groups.flatMap(group => group.fields), ...result.other_metadata];
  for (const field of fields) {
    for (const [tag, value] of Object.entries(field.raw)) {
      if (value == null || value === "" || (Array.isArray(value) && !value.length)) continue;
      const kind = classify(tag, result);
      if (kind && !hits.has(kind)) hits.set(kind, { kind, field, tag });
    }
  }
  return [...hits.values()];
}

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, editPhoto, type EditOptions } from "../lib/api";
import { errorMessage, type Language } from "../lib/i18n";
import { extensions, fileSize, safeOutputStem } from "../lib/photo";
import type { ImageFormat, Inspection, VerifiedPhoto } from "../lib/types";
import { useObjectUrl } from "../lib/useObjectUrl";
import { MetadataComparison } from "./MetadataComparison";
import { PhotoComparison } from "./PhotoComparison";

const fields = ["author", "copyright", "description", "keywords", "date", "offset"] as const;
type Field = typeof fields[number];
type Change = "keep" | "set" | "remove";

const labels = {
  tr: {
    title: "Dosyayı düzenle", output: "Çıktı ayarları", format: "Dosya biçimi", name: "Çıktı adı",
    keep: "Koru", set: "Yeni değer gir", remove: "Sil", gps: "GPS koordinatları",
    approximate: "Yaklaştır (0,1°)", quality: "Kaliteyi değiştir", compression: "Görüntü kalitesi",
    author: "Yazar", copyright: "Telif", description: "Açıklama", keywords: "Anahtar kelimeler",
    date: "Çekim tarihi ve saati", offset: "Saat dilimi farkı", keywordsHint: "Kelimeleri virgülle ayırın.",
    offsetHint: "Örneğin +03:00 veya -05:30.", preview: "Çıktıyı ve boyutu önizle", busy: "Çıktı hazırlanıyor…",
    size: "İndirilecek dosya boyutu", download: "Düzenlenen dosyayı indir",
    scope: "Bu çıktı desteklenen düzenleme alanlarını ve seçtiğiniz GPS koordinatlarını taşır. Diğer gömülü bilgiler kaldırılır.",
    gpsHint: "Yaklaştırma koordinatları yaklaşık 11 km’lik enlem adımlarına yuvarlar. Konum bilgisi yine görünür.",
    latitude: "Enlem (−90 ile 90)", longitude: "Boylam (−180 ile 180)",
    gpsInvalid: "Enlem −90 ile 90, boylam −180 ile 180 arasında olmalı.",
    png: "PNG kayıpsızdır. Kalite ayarı JPEG ve WebP için kullanılabilir.",
    jpeg: "JPEG’e dönüştürülürken saydam alanlar beyaz olur.",
    editError: "Düzenleme değerlerini veya görüntünün renk profilini kontrol edin.",
  },
  en: {
    title: "Edit file", output: "Output settings", format: "File format", name: "Output name",
    keep: "Keep", set: "Enter new value", remove: "Remove", gps: "GPS coordinates",
    approximate: "Round (0.1°)", quality: "Change quality", compression: "Image quality",
    author: "Author", copyright: "Copyright", description: "Description", keywords: "Keywords",
    date: "Capture date and time", offset: "Time zone offset", keywordsHint: "Separate keywords with commas.",
    offsetHint: "For example +03:00 or -05:30.", preview: "Preview output and size", busy: "Preparing output…",
    size: "Download size", download: "Download edited file",
    scope: "The output carries supported editable fields and your selected GPS coordinates. Other embedded information is removed.",
    gpsHint: "Rounding puts coordinates on a grid with latitude steps of about 11 km. The location remains visible.",
    latitude: "Latitude (−90 to 90)", longitude: "Longitude (−180 to 180)",
    gpsInvalid: "Latitude must be between −90 and 90, and longitude between −180 and 180.",
    png: "PNG is lossless. Quality is adjustable for JPEG and WebP.",
    jpeg: "Transparent areas become white when converting to JPEG.",
    editError: "Check the edit values or the image’s color profile.",
  },
};

export function FileEditor({ file, source, format, inspection, language, disabled }: {
  file: File; source: string; format: ImageFormat; inspection: Inspection; language: Language; disabled: boolean;
}) {
  const t = labels[language];
  const [kind, setKind] = useState(format);
  const [customQuality, setCustomQuality] = useState(false);
  const [quality, setQuality] = useState(90);
  const [gps, setGps] = useState<EditOptions["gps"]>("keep");
  const [latitude, setLatitude] = useState(String(inspection.coordinates?.latitude ?? ""));
  const [longitude, setLongitude] = useState(String(inspection.coordinates?.longitude ?? ""));
  const [actions, setActions] = useState<Partial<Record<Field, Change>>>({});
  const [values, setValues] = useState<Partial<Record<Field, string>>>({});
  const [name, setName] = useState<string | null>(null);
  const [output, setOutput] = useState<VerifiedPhoto | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const url = useObjectUrl(output?.blob ?? null);
  const defaultName = `${safeOutputStem(file.name.replace(/\.[^.]+$/, "")) || "photo"}_edited`;
  const stem = safeOutputStem((name ?? defaultName).replace(/\.(?:jpe?g|png|webp)$/i, "")) || defaultName;
  const extension = extensions[kind];
  useEffect(() => () => pending.current?.abort(), []);

  function invalidate() {
    setOutput(null);
    setFailure(null);
  }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const options: EditOptions = { format: kind, gps };
    if (gps === "set") {
      const lat = Number(latitude.replace(",", "."));
      const lon = Number(longitude.replace(",", "."));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        setFailure(new ApiError("gps_range", ""));
        return;
      }
      options.latitude = lat;
      options.longitude = lon;
    }
    const controller = new AbortController();
    pending.current = controller;
    invalidate();
    setBusy(true);
    if (kind !== "PNG" && customQuality) options.quality = quality;
    for (const field of fields) {
      if (actions[field] === "set") options[field] = values[field]?.trim() ?? "";
      if (actions[field] === "remove") options[field] = "";
    }
    try {
      const edited = await editPhoto(file, { signal: controller.signal, onUploaded: () => {} }, options, language);
      if (!controller.signal.aborted) setOutput(edited);
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error instanceof ApiError ? error : new ApiError("processing_failed", t.editError));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <details className="clean file-editor">
    <summary>{t.title}</summary>
    <p>{t.scope}</p>
    <form onSubmit={preview}>
      <fieldset disabled={busy || disabled}>
        <legend>Metadata</legend>
        {fields.map(field => <div className="edit-field" key={field}>
          <label>{t[field]}<select value={actions[field] ?? "keep"} onChange={event => {
            setActions({ ...actions, [field]: event.target.value as Change }); invalidate();
          }}>
            <option value="keep">{t.keep}</option><option value="set">{t.set}</option><option value="remove">{t.remove}</option>
          </select></label>
          {actions[field] === "set" && <label>{t.set} · {t[field]}
            <input required maxLength={1000} type={field === "date" ? "datetime-local" : "text"}
              step={field === "date" ? 1 : undefined} pattern={field === "offset" ? "(?:\\+|-)[0-9]{2}:[0-9]{2}" : undefined}
              value={values[field] ?? ""} onChange={event => { setValues({ ...values, [field]: event.target.value }); invalidate(); }} />
            {field === "keywords" && <small>{t.keywordsHint}</small>}
            {field === "offset" && <small>{t.offsetHint}</small>}
          </label>}
        </div>)}
        <label>{t.gps}<select value={gps} onChange={event => { setGps(event.target.value as EditOptions["gps"]); invalidate(); }}>
          <option value="keep">{t.keep}</option><option value="remove">{t.remove}</option>
          <option value="approximate" disabled={!inspection.coordinates}>{t.approximate}</option>
          <option value="set">{t.set}</option>
        </select></label>
        {gps === "set" && <>
          <label>{t.latitude}<input required inputMode="decimal" pattern={"(?:\\+|-)?[0-9]+(?:[.,][0-9]+)?"}
            value={latitude} onChange={event => { setLatitude(event.target.value); invalidate(); }} /></label>
          <label>{t.longitude}<input required inputMode="decimal" pattern={"(?:\\+|-)?[0-9]+(?:[.,][0-9]+)?"}
            value={longitude} onChange={event => { setLongitude(event.target.value); invalidate(); }} /></label>
        </>}
        {gps === "approximate" && <p>{t.gpsHint}</p>}
      </fieldset>
      <fieldset disabled={busy || disabled}>
        <legend>{t.output}</legend>
        <label>{t.format}<select value={kind} onChange={event => { setKind(event.target.value as ImageFormat); invalidate(); }}>
          <option value="JPEG">JPEG</option><option value="PNG">PNG</option><option value="WEBP">WebP</option>
        </select></label>
        {kind === "PNG" ? <p>{t.png}</p> : <>
          <label className="edit-toggle"><input type="checkbox" checked={customQuality} onChange={event => {
            setCustomQuality(event.target.checked); invalidate();
          }} />{t.quality}</label>
          {customQuality && <label>{t.compression} · {quality}<input type="range" min={1} max={100} value={quality}
            onChange={event => { setQuality(event.target.valueAsNumber); invalidate(); }} /></label>}
        </>}
        {kind === "JPEG" && format !== "JPEG" && <p>{t.jpeg}</p>}
        <label>{t.name} (.{extension})<input value={name ?? defaultName} maxLength={120} onChange={event => setName(event.target.value)} /></label>
      </fieldset>
      <button className="button primary" type="submit" disabled={busy || disabled}>{busy ? t.busy : t.preview}</button>
    </form>
    {failure && <p role="alert">{failure.code === "gps_range" ? t.gpsInvalid : ["invalid_edit", "edit_color", "edit_no_gps"].includes(failure.code)
      ? t.editError : errorMessage(language, failure.code, failure.message)}</p>}
    {output && url && <>
      <p role="status">{t.size} · {fileSize(output.blob.size, language)} ({output.blob.size.toLocaleString(language)} B)</p>
      <PhotoComparison original={source} output={url} language={language} />
      <MetadataComparison receipt={output.receipt} language={language} heading="h3" />
      <a className="button primary" href={url} download={`${stem}.${extension}`}>{t.download}</a>
    </>}
  </details>;
}

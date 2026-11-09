import type { Language } from "../lib/i18n";
import type { Suggestion } from "../lib/types";

export const suggestionCopy = {
  tr: {
    title: "Hassas alan önerileri", scan: "Yüz, plaka ve yazı ara", busy: "Görüntü taranıyor…",
    hint: "Yerel tarama olası bölgeleri işaretler. Bazı alanları kaçırabilir. İndirmeden önce fotoğrafı kontrol edin.",
    empty: "Öneri bulunamadı. Elle bölge ekleyebilirsiniz.", error: "Hassas alan taraması tamamlanamadı.",
    accept: "Maskeye ekle", dismiss: "Kaldır", face: "Yüz", plate: "Plaka", text: "Yazı",
  },
  en: {
    title: "Sensitive area suggestions", scan: "Find faces, plates and text", busy: "Scanning image…",
    hint: "Local scanning marks possible regions. It can miss areas. Check the photo before downloading.",
    empty: "No suggestions found. You can still add regions manually.", error: "The scan for sensitive areas could not be completed.",
    accept: "Add mask", dismiss: "Dismiss", face: "Face", plate: "Plate", text: "Text",
  },
};

export function MaskSuggestions({ language, candidates, scan, status, disabled, full, review }: {
  language: Language;
  candidates: Suggestion[];
  scan: () => void;
  status: "idle" | "busy" | "done" | "error";
  disabled: boolean;
  full: boolean;
  review: (index: number, accept: boolean) => void;
}) {
  const t = suggestionCopy[language];
  return <fieldset className="mask-editor" disabled={disabled}>
    <legend>{t.title}</legend>
    <p>{t.hint}</p>
    <button className="button secondary" type="button" onClick={scan}>{status === "busy" ? t.busy : t.scan}</button>
    {status === "error" && <p role="alert">{t.error}</p>}
    {status === "done" && !candidates.length && <p role="status">{t.empty}</p>}
    {candidates.length > 0 && <ol className="mask-list">{candidates.map(({ kind, box }, index) => <li key={`${kind}-${box.join(",")}`}>
      <span>{index + 1} · {t[kind]}</span>
      <button className="button secondary" type="button" disabled={full} onClick={() => review(index, true)}
        aria-label={`${t.accept} · ${t[kind]} ${index + 1}`}>{t.accept}</button>
      <button className="button secondary" type="button" onClick={() => review(index, false)}
        aria-label={`${t.dismiss} · ${t[kind]} ${index + 1}`}>{t.dismiss}</button>
    </li>)}</ol>}
  </fieldset>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, inspect, sanitize, suggestRegions } from "../lib/api";
import { expansion } from "../lib/expansion-copy";
import { copy, errorMessage, groups, type Language } from "../lib/i18n";
import { localJpeg } from "../lib/local-jpeg";
import { privacy } from "../lib/privacy-copy";
import { extensions, fileSize, photoAccept, safeOutputStem } from "../lib/photo";
import type { Inspection, Mask, Phase, Policy, Suggestion, VerifiedPhoto } from "../lib/types";
import { useObjectUrl } from "../lib/useObjectUrl";
import { Batch } from "./Batch";
import { Findings } from "./Findings";
import { FileEditor } from "./FileEditor";
import { Icon } from "./Icon";
import { MaskEditor, MaskOverlay } from "./Masks";
import { MaskSuggestions } from "./MaskSuggestions";
import { MetadataComparison } from "./MetadataComparison";
import { PhotoComparison } from "./PhotoComparison";
import { PolicyPicker } from "./PolicyPicker";
import { Receipt } from "./Receipt";
import { ReportDownload } from "./ReportDownload";

const tabs = [
  { id: "image", icon: "image" },
  { id: "device", icon: "camera" },
  { id: "dates", icon: "clock" },
  { id: "location", icon: "pin" },
] as const;

export function Inspector() {
  const [language, setLanguage] = useState<Language>("tr");
  const [ready, setReady] = useState(false);
  const t = copy[language];
  const x = expansion[language];
  const p = privacy[language];
  const [mode, setMode] = useState<"single" | "batch">("single");
  const [menuOpen, setMenuOpen] = useState(false);
  const [policy, setPolicy] = useState<Policy>("all");
  const [local, setLocal] = useState(false);
  const [localIssue, setLocalIssue] = useState<ApiError | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [outputName, setOutputName] = useState<string | null>(null);
  const [result, setResult] = useState<Inspection | null>(null);
  const [clean, setClean] = useState<VerifiedPhoto | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [size, setSize] = useState<[number, number] | null>(null);
  const [history, setHistory] = useState<Mask[][]>([[]]);
  const [drawing, setDrawing] = useState(false);
  const [candidates, setCandidates] = useState<Suggestion[]>([]);
  const [scanStatus, setScanStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const input = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const previewUrl = useObjectUrl(file);
  const downloadUrl = useObjectUrl(clean?.blob ?? null);
  const sourceStem = safeOutputStem(file?.name.replace(/^(.+)\.[^.]+$/, "$1") ?? "");
  const defaultOutputName = sourceStem ? sourceStem + t.outputNameSuffix : t.downloadName;
  const outputExtension = clean && extensions[clean.receipt.after.format];
  const downloadStem = outputName === null ? defaultOutputName :
    safeOutputStem(outputName.trim().replace(/\.(?:jpe?g|jpe|jfif|png|webp)$/i, "")) || defaultOutputName;
  const imageFields = result?.groups.find(group => group.id === "image")?.fields;
  const format = imageFields?.find(field => field.key === "format")?.value;
  const colorMode = imageFields?.find(field => field.key === "mode")?.value;
  const masks = history[history.length - 1];
  const canMask = !local && policy === "all" && format === "JPEG" && (colorMode === "RGB" || colorMode === "L");
  const describeError = (failure: ApiError) => {
    if (failure.code === "local_format" || failure.code === "local_icc" || failure.code === "local_orientation" ||
        failure.code === "mask_format" || failure.code === "mask_bounds") return p[failure.code];
    const messages: Record<string, string> = { upload_limit: "Dosya yükleme boyutu sınırını aşıyor.",
      pixel_limit: "Fotoğraf piksel sınırını aşıyor.", timeout: "İşlem süresi doldu.",
      verification_failed: "Temiz kopyanın doğrulaması başarısız oldu." };
    return errorMessage(language, failure.code, failure.message || messages[failure.code] || "Fotoğraf işlenemedi.");
  };

  function editMasks(next: Mask[]) {
    setHistory(previous => [...previous.slice(-49), next]);
    setClean(null);
    setError(null);
  }

  function chooseEngine(browser: boolean) {
    setLocal(browser);
    setPolicy("all");
    setResult(null);
    setClean(null);
    setError(null);
    setHistory([[]]);
    setDrawing(false);
    setCandidates([]);
    setScanStatus("idle");
  }

  useEffect(() => () => pending.current?.abort(), []);

  useEffect(() => {
    setReady(true);
    try {
      if (localStorage.getItem("kontak-language") === "en") setLanguage("en");
    } catch {
      // The selector remains usable when browser storage is disabled.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t.documentTitle;
  }, [language, t.documentTitle]);

  function changeLanguage(next: Language) {
    setLanguage(next);
    try {
      localStorage.setItem("kontak-language", next);
    } catch {
      // The selection still applies to the current page.
    }
  }

  function select(files: FileList | null) {
    if (!files?.length) return;
    pending.current?.abort();
    pending.current = null;
    setPhase("idle");
    setUploading(false);
    setResult(null);
    setClean(null);
    setPolicy("all");
    setPreviewFailed(false);
    setSize(null);
    setLocalIssue(null);
    setHistory([[]]);
    setDrawing(false);
    setCandidates([]);
    setScanStatus("idle");
    setError(files.length > 1 ? new ApiError("multiple_files", "Bir seferde tek bir JPEG fotoğraf seçin.") : null);
    setFile(files.length === 1 ? files[0] : null);
    setOutputName(null);
  }

  async function scan() {
    if (!file || !size || !canMask || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setPhase("suggesting");
    setScanStatus("busy");
    setCandidates([]);
    try {
      const data = await suggestRegions(file, { signal: controller.signal, onUploaded: () => {} });
      controller.signal.throwIfAborted();
      if (data.width !== size[0] || data.height !== size[1]) throw new Error("Suggestion dimensions differ");
      setCandidates(data.candidates.filter(({ box }) => !masks.some(mask => mask.every((value, index) => value === box[index]))));
      setScanStatus("done");
    } catch {
      if (!controller.signal.aborted) setScanStatus("error");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setPhase("idle");
      }
    }
  }

  async function run(action: "inspect" | "sanitize") {
    if (!file || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setError(null);
    setClean(null);
    setPhase(action === "inspect" ? "inspecting" : "sanitizing");
    setUploading(!local);
    const events = {
      signal: controller.signal,
      onUploaded: () => { if (pending.current === controller) setUploading(false); },
    };
    try {
      if (action === "inspect") {
        setResult(null);
        const data = local ? await localJpeg<Inspection>(file, false, controller.signal) : await inspect(file, events);
        if (!controller.signal.aborted) setResult(data);
      } else {
        const photo = local ? await localJpeg<VerifiedPhoto>(file, true, controller.signal) :
          await sanitize(file, events, policy, false, masks);
        if (!controller.signal.aborted) setClean(photo);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        const failure = cause instanceof ApiError ? cause : new ApiError(local ? "local_format" : "processing_failed", "");
        if (local) { setLocalIssue(failure); setResult(null); }
        else setError(failure);
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setPhase("idle");
        setUploading(false);
      }
    }
  }

  const tr = language === "tr";
  const desk = tr ? "İnceleme masası" : "Inspection desk";
  const help = tr ? "İşleme ve gizlilik" : "Processing and privacy";
  const output = tr ? "Temiz kopyalar" : "Clean copies";
  const title = mode === "batch" ? (tr ? "Birlikte işle, ayrı ayrı kontrol et." : "Process together, review separately.")
    : result ? (tr ? "Her ayrıntı, yerli yerinde." : "Every detail, in view.")
    : (tr ? "Bir fotoğrafla başla." : "Start with a photo.");

  return <div className="app-layout">
    <header className="topbar">
      <div className="topbar-inner">
        <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="workspace-nav"
          aria-label={tr ? "Çalışma alanı menüsü" : "Workspace menu"} onClick={() => setMenuOpen(open => !open)}>
          <Icon name="menu" size={21} />
        </button>
        <a className="brand" href="/" aria-label={tr ? "Kontak ana sayfa" : "Kontak home"}><span className="brand-mark"><Icon name="scan" size={26} /></span>kontak</a>
        <div className="language-switch" role="group" aria-label={t.language}>
          <button type="button" lang="tr" aria-label="TR · Türkçe" aria-pressed={language === "tr"} onClick={() => changeLanguage("tr")}>TR</button>
          <button type="button" lang="en" aria-label="EN · English" aria-pressed={language === "en"} onClick={() => changeLanguage("en")}>EN</button>
        </div>
      </div>
      <nav id="workspace-nav" className={menuOpen ? "workspace-nav is-open" : "workspace-nav"} aria-label={tr ? "Çalışma alanı" : "Workspace"}>
        <a className="nav-current" href="#workspace" onClick={() => setMenuOpen(false)}><Icon name="scan" size={17} />{desk}</a>
        <a href={mode === "batch" || file ? "#workspace-output" : undefined}
          aria-disabled={mode === "single" && !file ? true : undefined}
          onClick={() => setMenuOpen(false)}><Icon name="download" size={17} />{output}</a>
        <a href="#processing-help" onClick={() => setMenuOpen(false)}><Icon name="info" size={17} />{help}</a>
      </nav>
      <div className="sidebar-note"><Icon name="shield" size={17} /><strong>{help}</strong>
        <p>{mode === "single" && local ? p.localHint : t.privacy}</p></div>
    </header>
    <main className="shell" id="workspace" tabIndex={-1}>
      <div className="workspace-heading">
        <div className="breadcrumb">{tr ? "Kişisel alan" : "Personal workspace"} <span aria-hidden="true">/</span> {mode === "batch" ? x.batch : desk}</div>
        <h1 id="source-title">{title}</h1>
        <p>{mode === "batch" ? x.batchLimits : t.intro}</p>
      </div>
      <div className="workflow-switch" role="group" aria-label={x.workflow}>
        <button type="button" aria-pressed={mode === "single"} disabled={phase !== "idle"} onClick={() => setMode("single")}>{x.single}</button>
        <button type="button" aria-pressed={mode === "batch"} disabled={phase !== "idle"} onClick={() => setMode("batch")}>{x.batch}</button>
      </div>
      {mode === "single" && file && <ol className="workflow-steps" aria-label={x.workflow}>
        {[tr ? "Fotoğraf seç" : "Choose photo", tr ? "Bilgileri incele" : "Review details", tr ? "Çıktıyı hazırla" : "Prepare output"].map((step, index) =>
          <li key={step} aria-current={index === (clean ? 2 : 1) ? "step" : undefined}><span>0{index + 1}</span> {step}</li>)}
      </ol>}
      {mode === "batch" ? <Batch language={language} /> : <div className={file ? "workspace has-photo" : "workspace awaiting-photo"}>
        <div className="inspection-card">
          <section className="source" aria-labelledby="source-title">
            <input ref={input} type="file" accept={photoAccept} hidden aria-label={t.chooseLabel}
              onChange={event => { select(event.currentTarget.files); event.currentTarget.value = ""; }} />
            <div className={`dropzone${dragging ? " dragging" : ""}${file ? " selected" : ""}`}
              onDragEnter={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); dragDepth.current++; setDragging(true); } }}
              onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
              onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
              onDrop={event => { event.preventDefault(); dragDepth.current = 0; setDragging(false); select(event.dataTransfer.files); }}>
              <div className="film-label"><span>{t.frame} / {typeof format === "string" ? format : "JPEG · PNG · WebP"}</span><span>{size && `${size[0]} × ${size[1]} PX`}</span></div>
              <div className="stage">
                {previewUrl && (!local || result) && !previewFailed && !dragging ? <img src={previewUrl} alt={t.preview}
                  onLoad={event => { const { naturalWidth, naturalHeight } = event.currentTarget; setSize([naturalWidth, naturalHeight]); }}
                  onError={() => setPreviewFailed(true)} /> : <div className="drop-content">
                    <span className="upload-mark"><Icon name="imageAdd" size={42} /></span>
                    <strong>{dragging ? t.dropNow : file ? (local && !result && !localIssue ? p.localBefore : t.previewError) : t.dropHere}</strong>
                    <p>{dragging ? t.dropHint : file ? (local ? "" : t.verifyHint) : t.onePhoto}</p>
                    {!file && <button className="button primary" disabled={!ready} onClick={() => input.current?.click()}>{t.choose} <Icon name="upload" size={17} /></button>}
                  </div>}
                {size && canMask && !dragging && !previewFailed && <MaskOverlay size={size} masks={masks} suggestions={candidates}
                  enabled={drawing && phase === "idle" && masks.length < 20} add={region => editMasks([...masks, region])} />}
              </div>
            </div>
            {file && <div className="source-controls">
              <div className="file-info"><Icon name="image" size={17} /><div><strong>{file.name}</strong><span>{fileSize(file.size, language)}</span></div></div>
              <div className="source-actions">
                <button className="button secondary" onClick={() => input.current?.click()}>{t.replace}</button>
                <button className={`button ${result ? "secondary" : "primary"}`} disabled={phase !== "idle" || (local && !!localIssue)} onClick={() => run("inspect")}>
                  {phase === "inspecting" ? (uploading ? t.uploading : t.inspecting) : result ? t.reinspect : t.inspect} <Icon name="arrow" size={17} />
                </button>
                {canMask && size && <button className="button secondary" type="button" aria-pressed={drawing}
                  disabled={phase !== "idle"} onClick={() => setDrawing(!drawing)}>{p.draw}</button>}
              </div>
            </div>}
          </section>
          <section className="results" aria-labelledby="results-title" aria-busy={phase !== "idle"} hidden={!file && !error}>
            <div className="panel-header"><p className="eyebrow">{t.resultsLabel}</p><h2 id="results-title">{t.results}</h2></div>
            {error && <p className="error" role="alert">{describeError(error)}</p>}
            {result ? <Findings result={result} language={language} policy={policy} receipt={clean?.receipt} /> : <>
              <ul className="category-list" aria-label={t.categories}>
                {tabs.map(tab => <li key={tab.id}><Icon name={tab.icon} size={16} /> {groups[language][tab.id]}</li>)}
              </ul>
              <div className="empty">
                <span className="empty-mark"><Icon name="scan" size={26} /></span>
                <strong>{phase === "inspecting" ? (uploading ? t.photoUploading : t.photoInspecting) : t.empty}</strong>
                <p>{phase === "inspecting" ? (uploading ? t.uploadHint : t.inspectHint)
                  : t.emptyHint}</p>
              </div>
            </>}
          </section>
        </div>
        {size && canMask && <MaskEditor size={size} masks={masks} change={editMasks} canUndo={history.length > 1}
          undo={() => { setHistory(previous => previous.slice(0, -1)); setClean(null); setError(null); }}
          language={language} disabled={phase !== "idle"} />}
        {size && canMask && <MaskSuggestions language={language} candidates={candidates} scan={() => void scan()}
          status={scanStatus} disabled={phase !== "idle"} full={masks.length >= 20} review={(index, accept) => {
            if (accept) editMasks([...masks, candidates[index].box]);
            setCandidates(current => current.filter((_, i) => i !== index));
            if (candidates.length === 1) setScanStatus("idle");
          }} />}
        <div className="processing-card" id="processing-help" tabIndex={-1}>
          <h2>{p.engine}</h2>
          <div className="engine-switch" role="group" aria-label={p.engine}>
            <button className="button secondary" type="button" aria-pressed={!local} disabled={phase !== "idle"} onClick={() => {
              if (local) chooseEngine(false);
            }}>{p.server}</button>
            <button className="button secondary" type="button" aria-pressed={local}
              disabled={phase !== "idle" || !!localIssue} onClick={() => { if (!local) chooseEngine(true); }}>{p.local}</button>
          </div>
          {localIssue && <p className="queue-error engine-note" role="alert">{describeError(localIssue)}</p>}
          <div className="privacy"><Icon name="shield" size={18} /><p>{local ? p.localHint : t.privacy}</p></div>
        </div>
        <div className="output-stack" hidden={!file}>
          {!local && file && previewUrl && result && (format === "JPEG" || format === "PNG" || format === "WEBP") &&
            <FileEditor key={previewUrl} file={file} source={previewUrl} format={format}
              inspection={result} language={language} disabled={phase !== "idle"} />}
          <div className="clean" id="workspace-output" tabIndex={-1}>
            <p className="eyebrow">{t.output}</p>
            <h3>{t.clean}</h3>
            {!local && <PolicyPicker language={language} policy={policy} setPolicy={next => {
              setPolicy(next); setClean(null); setError(null); setHistory([[]]); setDrawing(false);
              setCandidates([]); setScanStatus("idle");
            }} disabled={phase !== "idle" || !result} locationAllowed={!result || format === "JPEG"} />}
            {local && <p>{t.policy}</p>}
            {clean && <p className="success"><Icon name="check" size={16} /> {clean.receipt.policy === "location" ? x.locationDone
              : clean.receipt.policy === "all" ? t.verified : language === "tr" ? "Profil uygulandı ve çıktı doğrulandı." : "Profile applied and output verified."}</p>}
            {clean?.receipt.comparison && <p className="receipt-summary">{(() => {
              const rows = clean.receipt.comparison;
              const removed = rows.filter(row => row.status === "removed").length;
              const kept = rows.filter(row => row.status !== "removed").length;
              return language === "tr"
                ? `${removed} alan kaldırıldı · ${kept} alan korundu`
                : `${removed} fields removed · ${kept} kept`;
            })()}</p>}
            {result && <Receipt receipt={clean?.receipt} inspection={result} policy={policy} language={language} />}
            {clean && <MetadataComparison receipt={clean.receipt} language={language} />}
            {downloadUrl && clean && outputExtension ? <>
              {previewUrl && <PhotoComparison key={downloadUrl} original={previewUrl} output={downloadUrl} language={language} />}
              <label className="output-name">
                {t.outputNameLabel}
                <span>
                  <input type="text" value={outputName ?? defaultOutputName} placeholder={defaultOutputName}
                    onChange={event => setOutputName(event.currentTarget.value)} />
                  <span aria-hidden="true">.{outputExtension}</span>
                </span>
              </label>
              <a className="button primary" href={downloadUrl} download={`${downloadStem}.${outputExtension}`}>
                <Icon name="download" size={17} /> {t.download.replace("JPEG", clean.receipt.after.format === "WEBP" ? "WebP" : clean.receipt.after.format)}
              </a>
              <ReportDownload language={language} receipts={[{ index: 1, receipt: clean.receipt }]} />
            </>
              : <button className="button primary" disabled={!result || phase !== "idle"} onClick={() => run("sanitize")}>
                {phase === "sanitizing" ? (uploading ? t.uploading : t.preparing) : t.prepare} <Icon name="arrow" size={17} />
              </button>}
            <p>{masks.length ? p.masked : t.visible}</p>
          </div>
        </div>
      </div>}
      <p className="sr-only" role="status">{uploading ? t.uploadStatus
        : phase === "inspecting" ? t.inspectStatus
        : phase === "sanitizing" ? t.cleanStatus
        : clean ? t.ready : result ? `${result.metadata_status === "absent" && !result.metadata_read_partial ? t.absent : t.done}.`
        : file ? t.selected : ""}</p>
      <footer><span>{t.footer}</span><span>{t.format}</span></footer>
    </main>
  </div>;
}

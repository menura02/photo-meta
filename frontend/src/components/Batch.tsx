import { useEffect, useRef, useState } from "react";
import { ApiError, sanitize } from "../lib/api";
import { expansion } from "../lib/expansion-copy";
import { copy, errorMessage, type Language } from "../lib/i18n";
import { fileSize, jpegAccept } from "../lib/photo";
import { privacy } from "../lib/privacy-copy";
import { policies, policyLabel } from "../lib/profiles";
import type { Policy, VerifiedPhoto } from "../lib/types";
import { useObjectUrl } from "../lib/useObjectUrl";
import { zipJpegs, zipPhotoName } from "../lib/zip";
import { Icon } from "./Icon";
import { PolicyPicker } from "./PolicyPicker";
import { Receipt } from "./Receipt";
import { ReportDownload } from "./ReportDownload";

const MiB = 1024 * 1024;
const maxCount = 10;
const maxFile = 20 * MiB;
const maxTotal = 60 * MiB;
const maxOutput = 100 * MiB;

type Status = "waiting" | "uploading" | "processing" | "verified" | "failed";
type Item = { file: File; status: Status; override?: Policy; photo?: VerifiedPhoto; error?: ApiError };

function invalidate(item: Item): Item {
  return { ...item, status: "waiting", photo: undefined, error: undefined };
}

export function Batch({ language }: { language: Language }) {
  const t = expansion[language];
  const shared = copy[language];
  const p = privacy[language];
  const [items, setItems] = useState<Item[]>([]);
  const [policy, setPolicy] = useState<Policy>("all");
  const [work, setWork] = useState<"processing" | "zip" | null>(null);
  const [issue, setIssue] = useState<"queueLimit" | "zipError" | null>(null);
  const [archive, setArchive] = useState<Blob | null>(null);
  const [prefix, setPrefix] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const archiveUrl = useObjectUrl(archive);
  const verified = items.flatMap((item, index) => item.photo && item.photo.receipt.policy === (item.override ?? policy)
    ? [{ index: index + 1, blob: item.photo.blob, receipt: item.photo.receipt }] : []);

  useEffect(() => () => active.current?.abort(), []);

  function select(files: FileList | null) {
    if (!files?.length || active.current) return;
    const next = Array.from(files);
    if (next.length > maxCount || next.reduce((sum, file) => sum + file.size, 0) > maxTotal) {
      setIssue("queueLimit");
      return;
    }
    setIssue(null);
    setArchive(null);
    setItems(next.map(file => ({ file, status: "waiting" })));
  }

  function update(index: number, change: Partial<Item>) {
    setItems(current => current.map((item, i) => i === index ? { ...item, ...change } : item));
  }

  async function process(indexes: number[]) {
    if (active.current || !indexes.length) return;
    const controller = new AbortController();
    active.current = controller;
    setArchive(null);
    setIssue(null);
    setWork("processing");
    let total = verified.reduce((sum, item) => sum + item.blob.size, 0);
    try {
      for (const index of indexes) {
        if (controller.signal.aborted) break;
        const { file, override } = items[index];
        try {
          if (file.size > maxFile) throw new ApiError("upload_limit", "Dosya yükleme boyutu sınırını aşıyor.");
          update(index, { status: "uploading", error: undefined });
          const photo = await sanitize(file, { signal: controller.signal,
            onUploaded: () => update(index, { status: "processing" }) }, override ?? policy, true);
          controller.signal.throwIfAborted();
          if (total + photo.blob.size > maxOutput) {
            throw new ApiError("batch_output_limit", expansion.tr.outputLimit);
          }
          total += photo.blob.size;
          update(index, { status: "verified", photo });
        } catch (cause) {
          if (controller.signal.aborted) {
            update(index, { status: "waiting", error: undefined });
            break;
          }
          update(index, { status: "failed", error: cause instanceof ApiError ? cause : new ApiError("processing_failed", "Fotoğraf işlenemedi.") });
        }
      }
    } finally {
      active.current = null;
      setWork(null);
    }
  }

  async function archiveFiles() {
    if (active.current || !verified.length) return;
    const controller = new AbortController();
    active.current = controller;
    setIssue(null);
    setWork("zip");
    try {
      const zip = await zipJpegs(verified, controller.signal, prefix);
      if (!controller.signal.aborted) setArchive(zip);
    } catch {
      if (!controller.signal.aborted) setIssue("zipError");
    } finally {
      active.current = null;
      setWork(null);
    }
  }

  return <div className="workspace batch-workspace">
    <section className="source" aria-labelledby="source-title">
      <div className="dropzone batch-drop" onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); select(event.dataTransfer.files); }}>
        <div className="drop-content"><span className="upload-mark"><Icon name="imageAdd" size={36} /></span><strong>{t.batchDrop}</strong>
          <input ref={input} type="file" multiple hidden accept={jpegAccept} onChange={event => {
            select(event.currentTarget.files);
            event.currentTarget.value = "";
          }} />
          <button className="button primary" disabled={!!work} onClick={() => input.current?.click()}>
            {items.length ? t.batchReplace : t.batchChoose} <Icon name="upload" size={17} />
          </button>
        </div>
      </div>
      <div className="privacy" id="processing-help" tabIndex={-1}><Icon name="shield" size={18} /><p>{shared.privacy}</p></div>
      {items.length > 0 && <ol className="queue" aria-label={t.queueLabel}>
        {items.map((item, index) => <li key={index}>
          <div className="queue-row">
            <div className="queue-file"><strong>{item.file.name}</strong><span>{fileSize(item.file.size, language)}</span></div>
            <span className="queue-status" role="status">{t.queueStatus[item.status]}</span>
            {item.status === "failed" && <button className="button secondary" disabled={!!work}
              onClick={() => void process([index])}>{t.retry}</button>}
          </div>
          <label className="file-policy">
            <span>{p.filePolicy} · {item.override ? p.custom : p.inherit}</span>
            <select disabled={!!work} value={item.override ?? ""} onChange={event => {
              const override = (event.currentTarget.value || undefined) as Policy | undefined;
              const changed = (item.override ?? policy) !== (override ?? policy);
              if (changed) setArchive(null);
              update(index, changed ? invalidate({ ...item, override }) : { override });
            }}>
              <option value="">{p.inherit} · {policyLabel(policy, language)}</option>
              {policies.map(value => <option key={value} value={value}>{policyLabel(value, language)}</option>)}
            </select>
          </label>
          {item.error && <p className="queue-error">{item.error.code === "batch_output_limit" ? t.outputLimit :
            errorMessage(language, item.error.code, item.error.message)}</p>}
          {item.photo && <details className="queue-receipt">
            <summary>{t.receipt}</summary><Receipt receipt={item.photo.receipt} language={language} />
          </details>}
        </li>)}
      </ol>}
    </section>
    <section className="results" id="workspace-output" tabIndex={-1} aria-labelledby="batch-output">
      <div className="panel-header"><p className="eyebrow">{shared.output}</p><h2 id="batch-output">{t.batchOutput}</h2></div>
      <PolicyPicker language={language} policy={policy} setPolicy={next => {
        setPolicy(next);
        setArchive(null);
        setItems(current => current.map(item => item.override ? item : invalidate(item)));
      }} locationAllowed disabled={!!work} />
      {issue && <p className="error" role="alert">{t[issue]}</p>}
      <div className="batch-actions">
        <button className="button primary" disabled={!!work || !items.some(item => item.status === "waiting")}
          onClick={() => void process(items.flatMap((item, index) => item.status === "waiting" ? [index] : []))}>{t.run}</button>
        {work && <button className="button secondary" onClick={() => active.current?.abort()}>{t.stop}</button>}
      </div>
      <div className="clean">
        <p>{t.zipHint}</p>
        <p role="status">{verified.length} / {items.length} · {t.queueStatus.verified}</p>
        {items.length > 0 && <label className="file-policy">
          <span>{language === "tr" ? "ZIP dosya adı öneki (isteğe bağlı)" : "ZIP filename prefix (optional)"}</span>
          <input disabled={!!work} maxLength={40} placeholder="photo" value={prefix} onChange={event => {
            setPrefix(event.currentTarget.value);
            setArchive(null);
          }} />
        </label>}
        {verified.length > 0 && <details className="queue-receipt">
          <summary>{language === "tr" ? "ZIP içindeki dosya adları" : "ZIP filenames"}</summary>
          <ul>{verified.map(({ index }) => <li key={index}>{zipPhotoName(index, prefix)}</li>)}</ul>
        </details>}
        {archiveUrl ? <a className="button primary" href={archiveUrl} download="kontak-01.zip">{t.zip} <Icon name="download" size={17} /></a> :
          <button className="button primary" disabled={!!work || !verified.length}
            onClick={() => void archiveFiles()}>{work === "zip" ? t.zipping : t.createZip}</button>}
        <p>{shared.visible}</p>
        <ReportDownload language={language} receipts={verified} />
      </div>
    </section>
  </div>;
}

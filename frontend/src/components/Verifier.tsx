"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, verifyPhoto } from "../lib/api";
import { errorMessage, type Language } from "../lib/i18n";
import { fileSize, photoAccept } from "../lib/photo";
import type { VerificationResult } from "../lib/types";
import { verifyCopy } from "../lib/verify-copy";
import { Icon } from "./Icon";

export function Verifier() {
  const [language, setLanguage] = useState<Language>("tr");
  const [file, setFile] = useState<File | null>(null);
  const [digest, setDigest] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const t = verifyCopy[language];

  useEffect(() => {
    try {
      if (localStorage.getItem("kontak-language") === "en") setLanguage("en");
    } catch { /* Storage may be unavailable. */ }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${t.title} · kontak`;
  }, [language, t.title]);

  useEffect(() => () => pending.current?.abort(), []);

  function changeLanguage(next: Language) {
    setLanguage(next);
    try {
      localStorage.setItem("kontak-language", next);
    } catch { /* The in-page selection still works. */ }
  }

  function choose(files: FileList | null) {
    if (!files?.length) return;
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setFile(files[0]);
    setResult(null);
    setError(null);
  }

  async function check(event: FormEvent) {
    event.preventDefault();
    if (!file || !digest.trim() || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setResult(null);
    setError(null);
    try {
      const answer = await verifyPhoto(file, { signal: controller.signal, onUploaded: () => {} },
        digest.trim(), language);
      if (!controller.signal.aborted) setResult(answer);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof ApiError ? cause : new ApiError("processing_failed", ""));
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return <div className="verify-shell">
    <header className="verify-bar">
      <a className="brand" href="/"><span className="brand-mark"><Icon name="scan" size={26} /></span>kontak</a>
      <a className="verify-back" href="/incele/">{t.back}</a>
      <div className="language-switch" role="group" aria-label={language === "tr" ? "Dil" : "Language"}>
        <button type="button" lang="tr" aria-label="TR · Türkçe" aria-pressed={language === "tr"} onClick={() => changeLanguage("tr")}>TR</button>
        <button type="button" lang="en" aria-label="EN · English" aria-pressed={language === "en"} onClick={() => changeLanguage("en")}>EN</button>
      </div>
    </header>
    <main className="verify-page">
      <p className="eyebrow">{t.label}</p>
      <h1>{t.title}</h1>
      <p className="verify-intro">{t.intro}</p>
      <form className="verify-card" onSubmit={check}>
        <input ref={input} type="file" accept={photoAccept} hidden aria-label={t.choose}
          onChange={event => { choose(event.currentTarget.files); event.currentTarget.value = ""; }} />
        <div className={`verify-drop${dragging ? " dragging" : ""}${file ? " selected" : ""}`}
          onDragEnter={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
          onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files); }}>
          <Icon name="imageAdd" size={30} />
          {file ? <div className="verify-file"><strong>{file.name}</strong><span>{fileSize(file.size, language)}</span></div>
            : <strong>{t.dropHere}</strong>}
          <button className="button secondary" type="button" disabled={busy} onClick={() => input.current?.click()}>
            {file ? t.replace : t.choose} <Icon name="upload" size={17} />
          </button>
        </div>
        <label className="verify-hash">{t.digest}
          <input type="text" value={digest} maxLength={64} spellCheck={false} autoComplete="off"
            placeholder={t.digestPlaceholder} onChange={event => { setDigest(event.currentTarget.value); setResult(null); setError(null); }} />
        </label>
        <button className="button primary" type="submit" disabled={busy || !file || !digest.trim()}>
          {busy ? t.checking : t.check} <Icon name="check" size={17} />
        </button>
        {error && <p className="error" role="alert">{errorMessage(language, error.code, error.message)}</p>}
        {result && <div className={`verify-result ${result.verified ? "match" : "mismatch"}`}>
          <p role="status"><Icon name={result.verified ? "check" : "info"} size={16} />{result.verified ? t.match : t.mismatch}</p>
          <p className="verify-computed">{t.computed}<code>{result.sha256}</code></p>
        </div>}
        {!file && <p className="verify-hint">{t.missing}</p>}
        <p className="verify-hint">{t.hint}</p>
      </form>
    </main>
  </div>;
}

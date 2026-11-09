"use client";

import { useState, type UIEvent } from "react";
import type { Language } from "../lib/i18n";

export function PhotoComparison({ original, output, language }: {
  original: string;
  output: string;
  language: Language;
}) {
  const [zoom, setZoom] = useState(100);
  const tr = language === "tr";

  function sync(event: UIEvent<HTMLDivElement>) {
    const pane = event.currentTarget;
    const sibling = pane.parentElement?.parentElement?.querySelector<HTMLDivElement>(
      pane.dataset.side === "original" ? '[data-side="output"]' : '[data-side="original"]',
    );
    if (!sibling) return;
    const position = (value: number, extent: number, target: number) => Math.round(extent > 0 ? value / extent * target : 0);
    const left = position(pane.scrollLeft, pane.scrollWidth - pane.clientWidth, sibling.scrollWidth - sibling.clientWidth);
    const top = position(pane.scrollTop, pane.scrollHeight - pane.clientHeight, sibling.scrollHeight - sibling.clientHeight);
    if (Math.abs(sibling.scrollLeft - left) > 1 || Math.abs(sibling.scrollTop - top) > 1) sibling.scrollTo(left, top);
  }

  return <details className="photo-comparison">
    <summary>{tr ? "Fotoğrafları karşılaştır" : "Compare photos"}</summary>
    <label>{tr ? "Yakınlaştırma" : "Zoom"} · {zoom}%
      <input type="range" min={100} max={300} step={25} value={zoom} onChange={event => setZoom(event.currentTarget.valueAsNumber)} />
    </label>
    <div className="photo-comparison-grid">
      {([["original", original, tr ? "Orijinal" : "Original"],
        ["output", output, tr ? "Doğrulanmış çıktı" : "Verified output"]] as const).map(([side, url, label]) =>
        <figure key={side}>
          <figcaption>{label}</figcaption>
          <div data-side={side} role="region" aria-label={label} tabIndex={0} onScroll={sync}>
            {/* Both images use the same zoom and the actual download URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" loading="lazy" style={{ width: `${zoom}%` }} />
          </div>
        </figure>)}
    </div>
  </details>;
}

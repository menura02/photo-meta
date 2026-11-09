import { useRef, useState, type PointerEvent } from "react";
import { privacy } from "../lib/privacy-copy";
import type { Language } from "../lib/i18n";
import type { Mask, Suggestion } from "../lib/types";

type Size = [number, number];
type Point = [number, number];

export function MaskOverlay({ size, masks, suggestions, enabled, add }: {
  size: Size; masks: Mask[]; suggestions: Suggestion[]; enabled: boolean; add: (mask: Mask) => void;
}) {
  const start = useRef<Point | null>(null);
  const [draft, setDraft] = useState<Mask | null>(null);

  function point(event: PointerEvent<SVGSVGElement>, clamp: boolean): Point | null {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (!clamp && (x < 0 || y < 0 || x >= size[0] || y >= size[1])) return null;
    return [Math.round(Math.min(size[0], Math.max(0, x))), Math.round(Math.min(size[1], Math.max(0, y)))];
  }

  function box(event: PointerEvent<SVGSVGElement>): Mask | null {
    const end = point(event, true);
    if (!start.current || !end) return null;
    const [x, y] = start.current;
    return [Math.min(x, end[0]), Math.min(y, end[1]), Math.abs(x - end[0]), Math.abs(y - end[1])];
  }

  return <svg className={`mask-overlay${enabled ? " mask-draw" : ""}`} viewBox={`0 0 ${size[0]} ${size[1]}`}
    aria-hidden="true" onPointerDown={event => {
      if (!enabled || event.button !== 0 || !event.isPrimary) return;
      start.current = point(event, false);
      if (start.current) event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => { if (event.isPrimary && start.current) setDraft(box(event)); }}
    onPointerUp={event => {
      if (!event.isPrimary) return;
      const region = box(event);
      start.current = null;
      setDraft(null);
      if (enabled && region && region[2] && region[3]) add(region);
    }} onPointerCancel={() => { start.current = null; setDraft(null); }}>
    {suggestions.map(({ box: [x, y, width, height] }, index) =>
      <g key={index}>
        <rect x={x} y={y} width={width} height={height} fill="none" stroke="var(--yellow)"
          strokeWidth="2" strokeDasharray="6 3" vectorEffect="non-scaling-stroke" />
        <text x={x} y={y + height / 2} fontSize={Math.min(...size) / 23}
          fill="var(--yellow)" stroke="#141411" strokeWidth="2" paintOrder="stroke" vectorEffect="non-scaling-stroke">{index + 1}</text>
      </g>)}
    {[...masks, ...(draft ? [draft] : [])].map(([x, y, width, height], index) =>
      <rect key={index} x={x} y={y} width={width} height={height} fill="#000" stroke="var(--cyan)" vectorEffect="non-scaling-stroke" />
    )}
  </svg>;
}

export function MaskEditor({ size, masks, change, undo, canUndo, language, disabled }: {
  size: Size; masks: Mask[]; change: (next: Mask[]) => void; undo: () => void;
  canUndo: boolean; language: Language; disabled: boolean;
}) {
  const t = privacy[language];
  const [selected, setSelected] = useState<number | null>(null);
  const [values, setValues] = useState(["0", "0", "1", "1"]);
  const [invalid, setInvalid] = useState(false);
  const editing = selected !== null && selected < masks.length;
  const reset = () => { setSelected(null); setInvalid(false); };

  return <fieldset className="mask-editor" disabled={disabled}>
    <legend>{t.mask}</legend>
    <p>{t.maskHint}</p>
    <form onSubmit={event => {
      event.preventDefault();
      const region = values.map(Number) as Mask;
      if (values.some(value => !value.trim()) || region.some(value => !Number.isSafeInteger(value) || value < 0) ||
          !region[2] || !region[3] || region[0] + region[2] > size[0] || region[1] + region[3] > size[1]) {
        setInvalid(true);
        return;
      }
      if (editing) change(masks.map((mask, index) => index === selected ? region : mask));
      else if (masks.length < 20) change([...masks, region]);
      reset();
    }}>
      <div className="mask-values">{([t.x, t.y, t.width, t.height]).map((label, index) =>
        <label key={index}>{label}<input type="number" required min={index < 2 ? 0 : 1}
          value={values[index]} onChange={event => setValues(current => current.map((value, i) => i === index ? event.target.value : value))} /></label>
      )}</div>
      <div className="source-actions">
        <button className="button secondary" type="submit" disabled={!editing && masks.length >= 20}>{editing ? t.edit : t.add}</button>
        <button className="button secondary" type="button" disabled={!canUndo} onClick={() => { undo(); reset(); }}>{t.undo}</button>
      </div>
      {invalid && <p role="alert">{t.mask_bounds}</p>}
    </form>
    {masks.length > 0 && <ol className="mask-list">{masks.map((region, index) => <li key={index}>
      <button className="button secondary" type="button" aria-pressed={selected === index} onClick={() => {
        setSelected(index);
        setValues(region.map(String));
        setInvalid(false);
      }}>{t.region} {index + 1} · {region.join(", ")}</button>
      <button className="button secondary" type="button" aria-label={`${t.remove} · ${t.region} ${index + 1}`}
        onClick={() => { change(masks.filter((_, i) => i !== index)); reset(); }}>{t.remove}</button>
    </li>)}</ol>}
  </fieldset>;
}

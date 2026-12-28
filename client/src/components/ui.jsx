import { useEffect, useRef, useState } from "react";
import { CalendarIcon } from "./icons.jsx";
import { SearchSelect } from "./SearchSelect.jsx";

export function Errors({ errors, title = "Please fix the following" }) {
  if (!errors?.length) return null;
  return (
    <div className="alert error" role="alert">
      <strong>{title}</strong>
      <ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
    </div>
  );
}

export function Field({ label, hint, children, wide }) {
  return (
    <label className={`field ${wide ? "wide" : ""}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function Card({ title, subtitle, actions, children, className = "" }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header>
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p className="subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stepper({ steps, current }) {
  return (
    <ol className="stepper">
      {steps.map((label, i) => {
        const n = i + 1;
        const state = n < current ? "done" : n === current ? "active" : "";
        return (
          <li key={label} className={state}>
            <span className="bubble">{n < current ? "✓" : n}</span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={active === t.id}
          className={`tab ${active === t.id ? "active" : ""}`} onClick={() => onChange(t.id)}>
          <span>{t.label}</span>
          {t.badge}
        </button>
      ))}
    </div>
  );
}

export function Status({ issues }) {
  return issues.length
    ? <span className="badge warn">{issues.length} {issues.length === 1 ? "detail" : "details"} missing</span>
    : <span className="badge ok">✓ Ready</span>;
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="card-actions">{actions}</div>}
    </div>
  );
}

/** Drop area for PDF files, or click to browse. */
export function Dropzone({ busy, onFiles, title, hint }) {
  const input = useRef();
  const [over, setOver] = useState(false);
  return (
    <div
      className={`dropzone ${busy ? "busy" : ""} ${over ? "over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]); }}
      onClick={() => input.current.click()}
      role="button"
      tabIndex={0}
    >
      <input ref={input} type="file" accept="application/pdf" multiple hidden
        onChange={(e) => { onFiles([...e.target.files]); e.target.value = ""; }} />
      <div className="dropzone-icon">⇪</div>
      <strong>{busy ? "Reading the files…" : title}</strong>
      <span>{busy ? "Please wait" : hint}</span>
    </div>
  );
}

/** Distinct colours for exam groups in tables and the seat preview. */
export const GROUP_COLORS = ["#2563eb", "#d97706", "#059669", "#db2777", "#7c3aed", "#0891b2"];

/** The college's departments, printed on the duty letters as "Department of <department>". */
export const DEPARTMENTS = [
  "Applied Sciences and Humanities",
  "Computer Science and Engineering",
  "Electrical Engineering (Electronics & Power)",
  "Electronics & Telecommunication Engineering",
  "Information Technology",
  "Mechanical Engineering",
  "Master of Business Administration (MBA)",
];

/**
 * Department of an invigilator, optional: choose one from the list or type one that is not in it
 * (`known` adds the departments already in use); an empty box means no department.
 */
export function DepartmentSelect({ value, onChange, known = [], className = "" }) {
  const options = [...new Set([...DEPARTMENTS, ...known.filter(Boolean)])].map((d) => ({ value: d, label: d }));
  return (
    <SearchSelect free className={className} value={value || ""} options={options} onChange={onChange}
      freeNote="Not in the list – the typed department is used"
      placeholder="Department (optional) – choose or type" ariaLabel="Department (optional)" />
  );
}

// ------------------------------------------------------------------ dates

const toDmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

/** "08/10/2026" -> "2026-10-08"; "" -> ""; an incomplete or impossible date -> null. */
function fromDmy(text) {
  if (!text) return "";
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  const [, d, mo, y] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  return date.getUTCDate() === Number(d) && date.getUTCMonth() === Number(mo) - 1 ? `${y}-${mo}-${d}` : null;
}

/**
 * Date field shown as DD/MM/YYYY whatever the browser's language (the native
 * date box follows the computer's locale, e.g. MM/DD/YYYY). `value` and
 * `onChange` use YYYY-MM-DD; the calendar button opens the browser's picker.
 */
export function DateInput({ value, onChange, className = "", ...rest }) {
  const [text, setText] = useState(toDmy(value));
  const native = useRef(null);
  useEffect(() => {
    if (fromDmy(text) !== (value || "")) setText(toDmy(value));
  }, [value]);

  function type(raw) {
    const digits = raw.replace(/\D/g, "").slice(0, 8);
    const masked = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/");
    setText(masked);
    const iso = fromDmy(masked);
    if (iso !== null && iso !== (value || "")) onChange(iso);
  }
  function openPicker() {
    try {
      native.current.showPicker();
    } catch {
      native.current.focus();
    }
  }

  const invalid = text.length === 10 && fromDmy(text) === null;
  return (
    <span className={`date-input ${className}`}>
      <input {...rest} value={text} placeholder="DD/MM/YYYY" inputMode="numeric" maxLength={10}
        className={invalid ? "invalid" : ""} title={invalid ? "Not a valid date" : ""}
        onChange={(e) => type(e.target.value)} onBlur={() => fromDmy(text) === null && setText(toDmy(value))} />
      <button type="button" className="cal" aria-label="Open calendar" onClick={openPicker}><CalendarIcon size={17} /></button>
      <input ref={native} type="date" className="date-native" tabIndex={-1} aria-hidden="true" value={value || ""}
        onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}

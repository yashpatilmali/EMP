import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorList } from "../api.js";
import { Dropzone, Errors, Stepper } from "../components/ui.jsx";
import { byDay, dayLabel, dayOf } from "../lib/form.js";

const candidates = (sheet) => sheet.subjects.reduce((n, s) => n + s.rolls.length, 0);
const examOf = (s) => `${s.degree} SEM-${s.sem} (${s.scheme})`;
const EXAM_FIELDS = [
  ["degree", "Exam", "BE"], ["sem", "Semester", "IV"], ["scheme", "Scheme", "NEP"],
  ["session", "Session", "Summer / Winter"], ["year", "Year", "2026"],
];
const blank = (v) => !String(v ?? "").trim();

export default function ControlSheets() {
  const [saved, setSaved] = useState([]);
  const [review, setReview] = useState(null); // sheets awaiting confirmation
  const [readErrors, setReadErrors] = useState([]);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  const load = () => api.get("/api/control-sheets").then(setSaved).catch((e) => setErrors(errorList(e)));
  useEffect(() => { load(); }, []);

  async function readFiles(files) {
    const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) return setReadErrors(["Only PDF files can be uploaded."]);
    const form = new FormData();
    pdfs.forEach((f) => form.append("files", f));
    setBusy("read");
    setErrors([]);
    setNotice("");
    try {
      const res = await api.post("/api/control-sheets/preview", form);
      setReadErrors(res.errors);
      // NEP sheets print a clipped exam name, so the session / year may not be in the PDF.
      setReview(res.sheets.length
        ? res.sheets.map((s) => ({ ...s, missing: EXAM_FIELDS.map(([k]) => k).filter((k) => blank(s[k])) }))
        : null);
    } catch (e) {
      setReadErrors(errorList(e));
    } finally {
      setBusy("");
    }
  }

  async function confirm() {
    setBusy("save");
    setErrors([]);
    try {
      const res = await api.post("/api/control-sheets", { sheets: review });
      setNotice(`${res.saved.length} control sheet${res.saved.length > 1 ? "s" : ""} saved.`);
      setReview(null);
      setReadErrors([]);
      load();
    } catch (e) {
      setErrors(errorList(e));
    } finally {
      setBusy("");
    }
  }

  // A detail missing from several PDFs is typed once: the sheets lacking it follow
  // the edited one for as long as they still hold the same value.
  const editSheet = (i, key, value) => setReview(review.map((s, k) => (
    k === i || (review[i].missing.includes(key) && s.missing.includes(key) && s[key] === review[i][key])
      ? { ...s, [key]: value } : s)));
  const dropSheet = (i) => {
    const next = review.filter((_, k) => k !== i);
    setReview(next.length ? next : null);
  };

  async function remove(sheet) {
    if (!window.confirm(`Remove ${sheet.filename}? Exam days already created from it are not affected.`)) return;
    await api.del(`/api/control-sheets/${sheet._id}`);
    load();
  }

  const step = review ? 2 : saved.length ? 3 : 1;

  return (
    <section className="page">
      <div className="page-title">
        <div>
          <h1>Control Sheets</h1>
          <p className="subtitle">Upload the control-sheet PDF files received from the university, check the details read from them, and save them for use on exam days.</p>
        </div>
        {saved.length > 0 && !review && <Link className="button primary" to="/generate">Go to Generate Documents →</Link>}
      </div>

      <Stepper steps={["Upload PDF files", "Review the details", "Save to the system"]} current={step} />

      {!review && (
        <Dropzone busy={busy === "read"} onFiles={readFiles} title="Drag and drop the control-sheet PDF files here"
          hint="or click to browse – CBCS or NEP, for example 1st SEM-EX-CBCS-ALL.pdf or 4TH ELPO NEP.pdf" />
      )}
      <Errors title="These files could not be read" errors={readErrors} />
      {notice && <div className="alert ok">{notice}</div>}

      {review && (
        <div className="review">
          <div className="review-head">
            <h2>Review {review.length} control sheet{review.length > 1 ? "s" : ""}</h2>
            <p className="subtitle">Check the exam details and roll numbers read from each file. Correct the exam details if needed, then save.</p>
          </div>
          {review.map((sheet, i) => (
            <ReviewCard key={`${sheet.filename}-${i}`} sheet={sheet}
              onChange={(key, value) => editSheet(i, key, value)} onDrop={() => dropSheet(i)} />
          ))}
          <Errors errors={errors} />
          <div className="action-bar">
            <button onClick={() => { setReview(null); setReadErrors([]); }}>Cancel</button>
            <button className="primary" disabled={busy === "save"} onClick={confirm}>
              {busy === "save" ? "Saving…" : `Save ${review.length} control sheet${review.length > 1 ? "s" : ""}`}
            </button>
          </div>
        </div>
      )}

      <h2 className="section-title">Saved control sheets</h2>
      {saved.length === 0 && <p className="empty-state">No control sheets saved yet. Upload the PDF files above to begin.</p>}
      {byDay(saved, (s) => dayOf(s.updatedAt)).map(({ day, items }) => (
        <section key={day}>
          <div className="day-line">
            <strong>{dayLabel(day)}</strong>
            <span>{items.length} control sheet{items.length > 1 ? "s" : ""}</span>
          </div>
          <div className="sheet-list">
            {items.map((s) => <SavedSheet key={s._id} sheet={s} onRemove={() => remove(s)} />)}
          </div>
        </section>
      ))}
    </section>
  );
}

function ReviewCard({ sheet, onChange, onDrop }) {
  const [open, setOpen] = useState(null);
  const empty = EXAM_FIELDS.filter(([key]) => blank(sheet[key])).map(([, label]) => label.toLowerCase());
  return (
    <article className="card review-card">
      <header>
        <div>
          <h3>{sheet.filename}</h3>
          <span className="muted">{sheet.examination}</span>
        </div>
        <div className="card-actions">
          {sheet.existing && <span className="badge warn">Already saved – saving again will replace it</span>}
          <button className="link danger" onClick={onDrop}>Skip this file</button>
        </div>
      </header>

      <div className="fields six">
        {EXAM_FIELDS.map(([key, label, example]) => (
          <label className="field" key={key}>
            <span className="label">{label}</span>
            <input className={blank(sheet[key]) ? "invalid" : ""} value={sheet[key]} placeholder={example}
              onChange={(e) => onChange(key, e.target.value)} />
          </label>
        ))}
        <label className="field">
          <span className="label">Candidate type</span>
          <select value={sheet.type} onChange={(e) => onChange("type", e.target.value)}>
            <option value="EX">Ex-students (EX)</option>
            <option value="REG">Regular (REG)</option>
          </select>
        </label>
      </div>

      <div className="checks">
        <span className="badge ok">✓ {sheet.subjects.length} subjects</span>
        <span className="badge ok">✓ {candidates(sheet)} candidates</span>
        <span className="badge ok">✓ Candidate count of every subject matches the PDF</span>
        {empty.length > 0 && <span className="badge warn">Enter the {empty.join(", ")} above</span>}
        {sheet.warnings.map((w) => <span key={w} className="badge warn">{w}</span>)}
      </div>

      <table className="grid">
        <thead>
          <tr><th>Subject code</th><th>Subject name</th><th>Paper</th><th>Medium</th><th className="num">Candidates</th><th>Roll numbers</th><th /></tr>
        </thead>
        <tbody>
          {sheet.subjects.map((s, i) => (
            <SubjectRow key={s.code} subject={s} startNo={sheet.subjects
              .slice(0, i).reduce((n, subject) => n + subject.rolls.length, 0) + 1}
              open={open === s.code} onToggle={() => setOpen(open === s.code ? null : s.code)} />
          ))}
        </tbody>
      </table>
    </article>
  );
}

function SubjectRow({ subject: s, startNo, open, onToggle }) {
  return (
    <>
      <tr>
        <td><strong>{s.code}</strong></td>
        <td>{s.name}</td>
        <td>{s.paper}</td>
        <td>{s.medium}</td>
        <td className="num">{s.rolls.length}</td>
        <td className="mono muted">{s.rolls[0]} … {s.rolls[s.rolls.length - 1]}</td>
        <td><button className="link" onClick={onToggle}>{open ? "Hide" : "Show all"}</button></td>
      </tr>
      {open && (
        <tr className="detail">
          <td colSpan={7}>
            <ol className="roll-grid" start={startNo}>{s.rolls.map((r) => <li key={r}>{r}</li>)}</ol>
          </td>
        </tr>
      )}
    </>
  );
}

function SavedSheet({ sheet, onRemove }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="card sheet-card">
      <header>
        <div>
          <h3>{examOf(sheet)} <span className={`badge ${sheet.type === "EX" ? "neutral" : "info"}`}>{sheet.type}</span></h3>
          <span className="muted">{sheet.filename} · {sheet.session} {sheet.year} · uploaded at {new Date(sheet.updatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
        </div>
        <div className="stats">
          <div><strong>{sheet.subjects.length}</strong><span>subjects</span></div>
          <div><strong>{candidates(sheet)}</strong><span>candidates</span></div>
        </div>
        <div className="card-actions">
          <button className="link" onClick={() => setOpen(!open)}>{open ? "Hide subjects" : "View subjects"}</button>
          <button className="link danger" onClick={onRemove}>Remove</button>
        </div>
      </header>
      {open && (
        <table className="grid">
          <thead><tr><th>Subject code</th><th>Subject name</th><th className="num">Candidates</th><th>Roll numbers</th></tr></thead>
          <tbody>
            {sheet.subjects.map((s) => (
              <tr key={s.code}>
                <td><strong>{s.code}</strong></td><td>{s.name}</td><td className="num">{s.rolls.length}</td>
                <td className="mono muted">{s.rolls[0]} … {s.rolls[s.rolls.length - 1]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </article>
  );
}

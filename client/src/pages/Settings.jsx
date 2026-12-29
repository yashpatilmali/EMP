import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { roomLayout } from "@shared/planner.js";
import { api, errorList } from "../api.js";
import { useBrand } from "../brand.jsx";
import { byDay, clock, dayLabel, dayOf } from "../lib/form.js";
import { CentreFields, CollegeFields, LogoField, detail } from "../components/CollegeForm.jsx";
import { StaffPaste, parseStaff } from "../components/StaffPaste.jsx";
import { Card, DepartmentSelect, Dropzone, Errors, Field, PageHeader, Tabs } from "../components/ui.jsx";
import { SearchIcon } from "../components/icons.jsx";
import { BenchesEditor, RoomDiagram } from "../components/RoomLayout.jsx";

/** What the College tab saves. */
const COLLEGE_DETAILS = ["college", "shortName", "place", "centre", "controlRoom", "headUniversity", "headCollege", "centreName"];

const SECTIONS = [
  { id: "subjects", label: "Subjects" },
  { id: "rooms", label: "Rooms" },
  { id: "shifts", label: "Shifts" },
  { id: "staff", label: "Invigilators" },
  { id: "attendance", label: "Attendance sheets" },
  { id: "college", label: "College" },
  { id: "general", label: "Signatories & dispatch" },
];

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = SECTIONS.some((s) => s.id === params.get("tab")) ? params.get("tab") : "subjects";
  return (
    <section className="page">
      <PageHeader title="Settings"
        subtitle="Details that are not in the control sheets but are printed on the documents. They are filled in automatically on the Generate Documents page." />
      <Tabs active={tab} onChange={(id) => setParams({ tab: id }, { replace: true })}
        tabs={SECTIONS.map((s) => ({ id: s.id, label: s.label }))} />
      <div className="tab-body">
        {tab === "subjects" && <Subjects />}
        {tab === "rooms" && <Rooms />}
        {tab === "shifts" && <Shifts />}
        {tab === "staff" && <Invigilators />}
        {tab === "attendance" && <AttendanceSheets />}
        {tab === "college" && <College />}
        {tab === "general" && <General />}
      </div>
    </section>
  );
}

function useList(url) {
  const [items, setItems] = useState([]);
  const [errors, setErrors] = useState([]);
  const [notice, setNotice] = useState("");
  const load = () => api.get(url).then(setItems).catch((e) => setErrors(errorList(e)));
  useEffect(() => { load(); }, [url]);
  const run = async (fn, message) => {
    setErrors([]);
    setNotice("");
    try {
      await fn();
      await load();
      if (message) setNotice(message);
    } catch (e) {
      setErrors(errorList(e));
    }
  };
  return { items, setItems, errors, notice, run };
}

function Feedback({ errors, notice }) {
  return (
    <>
      <Errors errors={errors} />
      {notice && <div className="alert ok">{notice}</div>}
    </>
  );
}

// ------------------------------------------------------------------ subjects

function Subjects() {
  const { items, setItems, errors, notice, run } = useList("/api/subjects");
  const edit = (code, patch) => setItems(items.map((s) => (s.code === code ? { ...s, ...patch, changed: true } : s)));
  return (
    <Card
      title="Subjects"
      subtitle="The short name and paper code of each subject (for example BEE and 1B3). New subjects are added automatically when a control sheet is saved."
    >
      <Feedback errors={errors} notice={notice} />
      {items.length === 0 ? (
        <p className="empty-state">
          No subjects yet – they appear after you save a control sheet.
        </p>
      ) : (
        <table className="grid">
          <thead>
            <tr>
              <th>Subject code</th>
              <th>Subject name</th>
              <th>Short name</th>
              <th>Branch</th>
              <th>Paper code</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.code}>
                <td>
                  <strong>{s.code}</strong>
                </td>
                <td>{s.name}</td>
                <td>
                  <input
                    className="sm"
                    value={s.abbr || ""}
                    placeholder="e.g. BEE"
                    onChange={(e) =>
                      edit(s.code, { abbr: e.target.value.toUpperCase() })
                    }
                  />
                </td>
                <td>
                  <select
                    className="sm"
                    value={s.branch || ""}
                    onChange={(e) => edit(s.code, { branch: e.target.value })}
                  >
                    <option value="">Select Branch</option>
                    {["CSE", "IT", "EXTC", "ELPO", "MBA", "MECH", "ASH"].map(
                      (branch) => (
                        <option key={branch} value={branch}>
                          {branch}
                        </option>
                      ),
                    )}
                  </select>
                </td>
                <td>
                  <input
                    className="sm"
                    value={s.paperCode || ""}
                    placeholder="e.g. 1B3"
                    onChange={(e) =>
                      edit(s.code, { paperCode: e.target.value.toUpperCase() })
                    }
                  />
                </td>
                <td className="actions">
                  <button
                    className={s.changed ? "primary" : ""}
                    disabled={!s.changed}
                    onClick={() =>
                      run(
                        () => api.put(`/api/subjects/${s.code}`, s),
                        `Subject ${s.code} saved.`,
                      )
                    }
                  >
                    Save
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ rooms

/** Also a step of the setup wizard, which asks through `onDraft` whether a room is being entered. */
export function Rooms({ onDraft }) {
  const { items, errors, notice, run } = useList("/api/rooms");
  const blank = { _id: null, name: "", sheet: "", benches: [] };
  const [draft, setDraft] = useState(blank);
  const entering = Boolean(draft.name.trim() || draft.benches.length);
  useEffect(() => {
    onDraft?.(entering);
    return () => onDraft?.(false);
  }, [entering]);
  const editor = useRef(null);
  const sheetFor = (name) => name.split("/")[0].trim();
  const valid = draft.name.trim() && draft.benches.length > 0 && draft.benches.every((b) => Number(b) > 0);

  function edit(r) {
    setDraft({ _id: r._id, name: r.name, sheet: r.sheet, benches: roomLayout(r).benches });
    editor.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function save() {
    const body = { name: draft.name, sheet: draft.sheet || sheetFor(draft.name), benches: draft.benches.map(Number) };
    run(async () => {
      if (draft._id) await api.put(`/api/rooms/${draft._id}`, body);
      else await api.post("/api/rooms", body);
      setDraft(blank);
    }, draft._id ? `Room ${draft.name} saved.` : `Room ${draft.name} added.`);
  }

  return (
    <Card title="Examination rooms"
      subtitle="Rooms used for exams. Add the columns of benches one by one, starting with the column farthest from the entry (the entry is beside the last column): seats are numbered down column 1, then column 2, and so on, and each column is one Seat No + Roll No pair on the seating plan. The sheet code names the room's sheets in Form-C (code-1 and code-2, then code-1(2), code-2(2)… when a room needs more than one Form-C); 25 characters at most.">
      <Feedback errors={errors} notice={notice} />
      {items.length > 0 && (
        <table className="grid">
          <thead><tr><th>Room number</th><th>Form-C sheet code</th><th>Benches per column (from the side opposite the entry)</th><th className="num">Seats</th><th /></tr></thead>
          <tbody>
            {items.map((r) => {
              const layout = roomLayout(r);
              return (
                <tr key={r._id} className={draft._id === r._id ? "editing" : ""}>
                  <td><strong>{r.name}</strong></td>
                  <td>{r.sheet}</td>
                  <td className="mono">{layout.benches.join(" · ")} <span className="muted">({layout.cols} columns)</span></td>
                  <td className="num">{layout.capacity}</td>
                  <td className="actions">
                    <button onClick={() => edit(r)}>Edit</button>
                    <button className="link danger" onClick={() => window.confirm(`Delete room ${r.name}?`) && run(async () => {
                      await api.del(`/api/rooms/${r._id}`);
                      if (draft._id === r._id) setDraft(blank);
                    }, `Room ${r.name} deleted.`)}>Delete</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="room-editor" ref={editor}>
        <h3>{draft._id ? `Edit room ${items.find((r) => r._id === draft._id)?.name || ""}` : "Add a room"}</h3>
        <div className="room-editor-body">
          <div className="room-editor-form">
            <div className="fields two">
              <Field label="Room number">
                <input value={draft.name} placeholder="e.g. 101" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </Field>
              <Field label="Form-C sheet code">
                <input value={draft.sheet} placeholder={sheetFor(draft.name) || "Sheet code"} onChange={(e) => setDraft({ ...draft, sheet: e.target.value })} />
              </Field>
            </div>
            <span className="label">Columns of benches, starting from the side opposite the entry</span>
            <BenchesEditor benches={draft.benches} onChange={(benches) => setDraft({ ...draft, benches })} />
            <div className="row">
              <button className="primary" disabled={!valid} onClick={save}>{draft._id ? "Save changes" : "Add room"}</button>
              {(draft._id || draft.name || draft.benches.length > 0) && <button className="link" onClick={() => setDraft(blank)}>Cancel</button>}
            </div>
          </div>
          <RoomDiagram benches={draft.benches} />
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ shifts

function Shifts() {
  const { items, setItems, errors, notice, run } = useList("/api/shifts");
  const blank = { name: "", start: "", end: "" };
  const [draft, setDraft] = useState(blank);
  const edit = (id, patch) => setItems(items.map((x) => (x._id === id ? { ...x, ...patch, changed: true } : x)));
  const timing = (x) => (x.start && x.end ? `${clock(x.start)} – ${clock(x.end)}` : "–");
  return (
    <Card title="Exam shifts"
      subtitle="Shifts held at the centre with their usual timing. Choosing a shift on the Generate Documents page fills in its start and end time (they can still be changed for one exam day).">
      <Feedback errors={errors} notice={notice} />
      <table className="grid">
        <thead><tr><th>Shift</th><th>Start time</th><th>End time</th><th>Printed as</th><th /></tr></thead>
        <tbody>
          {items.map((x) => (
            <tr key={x._id}>
              <td><input className="sm" value={x.name} onChange={(e) => edit(x._id, { name: e.target.value })} /></td>
              <td><input type="time" value={x.start} onChange={(e) => edit(x._id, { start: e.target.value })} /></td>
              <td><input type="time" value={x.end} onChange={(e) => edit(x._id, { end: e.target.value })} /></td>
              <td className="muted">Shift {x.name} · {timing(x)}</td>
              <td className="actions">
                <button className={x.changed ? "primary" : ""} disabled={!x.changed}
                  onClick={() => run(() => api.put(`/api/shifts/${x._id}`, x), `Shift ${x.name} saved.`)}>Save</button>
                <button className="link danger" onClick={() => window.confirm(`Delete shift ${x.name}?`) && run(() => api.del(`/api/shifts/${x._id}`), `Shift ${x.name} deleted.`)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="add-row">
            <td><input className="sm" value={draft.name} placeholder="e.g. III" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></td>
            <td><input type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} /></td>
            <td><input type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} /></td>
            <td className="muted">{draft.name.trim() ? `Shift ${draft.name.trim()} · ${timing(draft)}` : ""}</td>
            <td className="actions">
              <button className="primary" disabled={!draft.name.trim() || !draft.start || !draft.end} onClick={() => run(async () => {
                await api.post("/api/shifts", draft);
                setDraft(blank);
              }, "Shift added.")}>Add shift</button>
            </td>
          </tr>
        </tfoot>
      </table>
    </Card>
  );
}

// ------------------------------------------------------------------ invigilators

function Invigilators() {
  const { items, setItems, errors, notice, run } = useList("/api/faculty");
  const blank = { name: "", department: "" };
  const [draft, setDraft] = useState(blank);
  const [pasted, setPasted] = useState(null); // text of the box for a list of names; null: closed
  const people = parseStaff(pasted ?? "");
  const edit = (id, patch) => setItems(items.map((f) => (f._id === id ? { ...f, ...patch, changed: true } : f)));
  const knownDepartments = items.map((f) => f.department);
  const add = () => draft.name.trim() && run(async () => {
    await api.post("/api/faculty", { name: draft.name.trim(), department: draft.department.trim() });
    setDraft(blank);
  }, "Invigilator added.");
  const addPasted = () => run(async () => {
    await api.post("/api/faculty/bulk", { people });
    setPasted(null);
  }, "The names are in the list. Those that were already there were not added again.");
  return (
    <Card title="Invigilators"
      subtitle="Faculty names (with the title, e.g. Mr or Dr.) offered when you assign duties, invigilators, replacements and relievers. Add them with the last row, or paste a whole list: the name is required, the department is optional (choose one from the list or type it). The department is filled in automatically when the invigilator is chosen on the Assign Duty page."
      actions={pasted === null && <button onClick={() => setPasted("")}>Paste a list</button>}>
      <Feedback errors={errors} notice={notice} />
      {pasted !== null && (
        <>
          <StaffPaste text={pasted} onChange={setPasted} />
          <div className="row">
            <button className="primary" disabled={!people.length} onClick={addPasted}>Add {people.length || "the"} name{people.length === 1 ? "" : "s"}</button>
            <button className="link" onClick={() => setPasted(null)}>Cancel</button>
          </div>
        </>
      )}
      <table className="grid">
        <thead><tr><th>Name</th><th>Department</th><th /></tr></thead>
        <tbody>
          {items.map((f) => (
            <tr key={f._id}>
              <td><input className="wide" value={f.name} onChange={(e) => edit(f._id, { name: e.target.value })} /></td>
              <td><DepartmentSelect className="wide" value={f.department} known={knownDepartments} onChange={(department) => edit(f._id, { department })} /></td>
              <td className="actions">
                <button className={f.changed ? "primary" : ""} disabled={!f.changed}
                  onClick={() => run(() => api.put(`/api/faculty/${f._id}`, f), `${f.name} saved.`)}>Save</button>
                <button className="link danger" onClick={() => window.confirm(`Remove ${f.name}?`) && run(() => api.del(`/api/faculty/${f._id}`), `${f.name} removed.`)}>Remove</button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="add-row">
            <td><input className="wide" value={draft.name} placeholder="Full name, e.g. Mr. VAIBHAV ASHOK NAGPURE" onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && add()} /></td>
            <td><DepartmentSelect className="wide" value={draft.department} known={knownDepartments} onChange={(department) => setDraft({ ...draft, department })} /></td>
            <td className="actions"><button className="primary" disabled={!draft.name.trim()} onClick={add}>Add invigilator</button></td>
          </tr>
        </tfoot>
      </table>
    </Card>
  );
}

// ------------------------------------------------------------------ attendance sheets

function AttendanceSheets() {
  const { items, errors, notice, run } = useList("/api/attendance-sheets");
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState({ sheets: [], errors: [] }); // result of the last upload

  async function upload(files) {
    const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) return setRead({ sheets: [], errors: ["Only PDF files can be uploaded."] });
    const body = new FormData();
    pdfs.forEach((f) => body.append("files", f));
    setBusy(true);
    setRead({ sheets: [], errors: [] });
    await run(async () => setRead(await api.post("/api/attendance-sheets", body)));
    setBusy(false);
  }

  return (
    <Card title="Attendance sheets"
      subtitle="The university attendance-sheet PDFs, with one page per student (for example 4th sem ELPO NEP.pdf). The students' names are read from them and filled in when you mark a student absent. Uploading a file again replaces it; removing a sheet keeps the names already read.">
      <Feedback errors={errors} notice={notice} />
      <Dropzone busy={busy} onFiles={upload} title="Drag and drop the attendance-sheet PDF files here"
        hint="or click to browse – for example 4th sem ELPO NEP.pdf (not the control sheets)" />
      {read.sheets.map((s) => (
        <p key={s.filename} className="attendance-read">
          ✓ {s.filename}: {s.rolls.length} students read
          {s.warnings.length > 0 && <span className="muted"> · {s.warnings.join("; ")}</span>}
        </p>
      ))}
      <Errors title="These files could not be read" errors={read.errors} />

      {items.length === 0 && <p className="empty-state">No attendance sheets uploaded yet.</p>}
      {byDay(items, (s) => dayOf(s.updatedAt)).map(({ day, items: sheets }) => (
        <section key={day}>
          <div className="day-line">
            <strong>{dayLabel(day)}</strong>
            <span>{sheets.length} attendance sheet{sheets.length > 1 ? "s" : ""}</span>
          </div>
          <div className="sheet-list">
            {sheets.map((s) => (
              <AttendanceSheetCard key={s._id} sheet={s}
                onRemove={() => window.confirm(`Remove ${s.filename}? The names already read are kept.`)
                  && run(() => api.del(`/api/attendance-sheets/${s._id}`), `${s.filename} removed.`)} />
            ))}
          </div>
        </section>
      ))}
    </Card>
  );
}

function AttendanceSheetCard({ sheet, onRemove }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = sheet.students.filter((s) => words.every((w) => `${s.roll} ${s.name}`.toLowerCase().includes(w)));
  return (
    <article className="card sheet-card">
      <header>
        <div>
          <h3>{sheet.filename}</h3>
          <span className="muted">
            {sheet.examination} · uploaded at {new Date(sheet.updatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
          </span>
        </div>
        <div className="stats"><div><strong>{sheet.students.length}</strong><span>students</span></div></div>
        <div className="card-actions">
          <button className="link" onClick={() => setOpen(!open)}>{open ? "Hide students" : "View students"}</button>
          <button className="link danger" onClick={onRemove}>Remove</button>
        </div>
      </header>
      {open && (
        <>
          <label className="search sheet-search">
            <SearchIcon size={18} />
            <input type="search" value={query} placeholder="Search roll number or name" onChange={(e) => setQuery(e.target.value)} />
          </label>
          <table className="grid">
            <thead><tr><th>Roll number</th><th>Name of the candidate</th></tr></thead>
            <tbody>
              {shown.map((s) => <tr key={s.roll}><td className="mono">{s.roll}</td><td>{s.name}</td></tr>)}
              {shown.length === 0 && <tr><td colSpan={2} className="empty">No student matches “{query}”.</td></tr>}
            </tbody>
          </table>
        </>
      )}
    </article>
  );
}

// ------------------------------------------------------------------ college

function College() {
  const { settings, setSettings } = useBrand();
  const [form, setForm] = useState(settings);
  const [notice, setNotice] = useState("");
  const [errors, setErrors] = useState([]);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  async function save() {
    setErrors([]);
    setNotice("");
    try {
      const saved = await api.put("/api/settings", Object.fromEntries(COLLEGE_DETAILS.map((key) => [key, form[key] ?? ""])));
      setSettings(saved);
      setForm(saved);
      setNotice("The details of the college are saved.");
    } catch (e) {
      setErrors(errorList(e));
    }
  }
  const actions = <button className="primary" onClick={save}>Save changes</button>;

  return (
    <>
      <Card title="College" subtitle="Shown in the portal, on the invigilators' letters and on the slips, notices and posters." actions={actions}>
        <Feedback errors={errors} notice={notice} />
        <CollegeFields form={form} set={set} />
        <LogoField />
      </Card>
      <Card title="Examination centre and letterhead" subtitle="Printed at the top of the documents and on the papers sent with the answer books." actions={actions}>
        {settings.sampleHeadings && <div className="alert warn">The documents are printed with the headings of the sample files. When you change a detail on this page, they are printed with the details entered here instead.</div>}
        <CentreFields form={form} set={set} />
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ signatories

function General() {
  const [s, setS] = useState(null);
  const [notice, setNotice] = useState("");
  const [errors, setErrors] = useState([]);
  useEffect(() => {
    api.get("/api/settings").then((data) => setS({
      chief: data?.chief || "", officer: data?.officer || "",
      collectionCentre: data?.collectionCentre || "", letter: data?.letter || "",
    })).catch((e) => setErrors(errorList(e)));
  }, []);
  if (!s) return <Errors errors={errors} />;

  async function save() {
    setErrors([]);
    setNotice("");
    try {
      await api.put("/api/settings", s);
      setNotice("Settings saved.");
    } catch (e) {
      setErrors(errorList(e));
    }
  }

  const field = (key) => detail(s, (patch) => setS({ ...s, ...patch }), key);

  return (
    <>
      <Card title="Signatories"
        subtitle="Names printed in the signature area of the documents."
        actions={<button className="primary" onClick={save}>Save changes</button>}>
        <Feedback errors={errors} notice={notice} />
        <div className="fields two">
          <Field label="Chief Invigilator"><input placeholder="Name of the Chief Invigilator" {...field("chief")} /></Field>
          <Field label="Officer In-Charge"><input placeholder="Name of the Officer In-Charge" {...field("officer")} /></Field>
        </div>
      </Card>
      <Card title="Answer-book dispatch"
        subtitle={<>Printed on the Answerbook Details statement and the Abstract Slip sent with the bundles to the collection centre. Filled in once; each exam day can still change them. The centre's number and name are in <Link to="/settings?tab=college">College</Link>.</>}
        actions={<button className="primary" onClick={save}>Save changes</button>}>
        <div className="fields two">
          <Field label="Letter number" hint="The bundle codes are numbered from it (L-21 → L21-01, L21-02…)"><input placeholder="L-21" {...field("letter")} /></Field>
          <Field label="Collection centre (संकलन केंद्र)" wide><input placeholder="As it is printed on the paper" {...field("collectionCentre")} /></Field>
        </div>
      </Card>
    </>
  );
}

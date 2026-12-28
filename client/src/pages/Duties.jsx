import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, downloadFile, errorList } from "../api.js";
import { Card, DateInput, DepartmentSelect, Errors, Field, PageHeader } from "../components/ui.jsx";
import { SearchSelect } from "../components/SearchSelect.jsx";
import { clock, dmy } from "../lib/form.js";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (iso) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Summer exams are held in the first half of the year, Winter exams in the second. */
const defaultSession = () => (new Date().getMonth() >= 6 ? "Winter" : "Summer");

const DUTY_DOCUMENTS = [
  { kind: "letters", title: "Appointment letters", about: "“To, … you are appointed as an invigilator” letter with the dates under each shift and the instructions." },
  { kind: "sign", title: "Duty sign sheet", about: "One table, date-wise in ascending order: a row for each date and shift (Sr No, day & date, shift) with all its invigilators and a column for their signatures, signed by the Officer In-Charge at the end. It runs on to the next page when a page is full." },
];

export default function Duties() {
  const [masters, setMasters] = useState(null);
  const [duties, setDuties] = useState([]);
  const [draft, setDraft] = useState({ date: "", shift: "", name: "", department: "" });
  const [filter, setFilter] = useState({ from: "", to: "", q: "" });
  const [editing, setEditing] = useState(null); // duty being changed in its row: {_id, date, shift, name, department}
  const [docs, setDocs] = useState({ session: defaultSession(), year: String(new Date().getFullYear()) });
  const [busy, setBusy] = useState("");
  const [errors, setErrors] = useState([]);
  const [notice, setNotice] = useState("");

  const loadDuties = () => api.get("/api/duties").then(setDuties);
  const loadFaculty = () => api.get("/api/faculty").then((faculty) => setMasters((m) => ({ ...m, faculty })));
  useEffect(() => {
    Promise.all([api.get("/api/faculty"), api.get("/api/shifts"), api.get("/api/settings"), api.get("/api/duties")])
      .then(([faculty, shifts, settings, list]) => {
        setMasters({ faculty, shifts, settings });
        setDuties(list);
        setDraft((d) => ({ ...d, shift: shifts[0]?.name || "" }));
      })
      .catch((e) => setErrors(errorList(e)));
  }, []);

  const shiftOrder = (name) => {
    const i = masters?.shifts.findIndex((s) => s.name === name) ?? -1;
    return i < 0 ? Infinity : i;
  };
  const shown = useMemo(() => duties
    .filter((d) => (!filter.from || d.date >= filter.from) && (!filter.to || d.date <= filter.to))
    .filter((d) => !filter.q.trim() || `${d.name} ${d.department}`.toLowerCase().includes(filter.q.trim().toLowerCase()))
    .sort((a, b) => a.date.localeCompare(b.date) || shiftOrder(a.shift) - shiftOrder(b.shift) || a.name.localeCompare(b.name)),
  [duties, filter, masters]);

  if (!masters) return <section className="page"><Errors errors={errors} />{!errors.length && <p className="muted">Loading…</p>}</section>;

  const people = new Set(shown.map((d) => d.name)).size;
  const knownDepartments = [...masters.faculty, ...duties].map((x) => x.department);
  const facultyOptions = masters.faculty.map((f) => ({ value: f.name, label: f.name, hint: f.department }));

  /** Choosing a known invigilator fills in the department saved for them. */
  function withName(duty, name) {
    const f = masters.faculty.find((x) => same(x.name, name));
    return { ...duty, name: f ? f.name : name, department: f?.department || (f ? "" : duty.department) };
  }

  async function run(fn) {
    setErrors([]);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setErrors(errorList(e));
    }
  }

  const assign = () => run(async () => {
    await api.post("/api/duties", draft);
    setNotice(`${draft.name.trim()} is assigned to ${dmy(draft.date)}, Shift ${draft.shift}.`);
    setDraft({ ...draft, name: "", department: "" });
    await Promise.all([loadDuties(), loadFaculty()]);
  });

  const saveEdit = () => run(async () => {
    await api.put(`/api/duties/${editing._id}`, editing);
    setNotice(`The duty of ${editing.name.trim()} on ${dmy(editing.date)}, Shift ${editing.shift} is saved.`);
    setEditing(null);
    await Promise.all([loadDuties(), loadFaculty()]);
  });

  const remove = (d) => window.confirm(`Remove the duty of ${d.name} on ${dmy(d.date)} (Shift ${d.shift})?`) && run(async () => {
    await api.del(`/api/duties/${d._id}`);
    await loadDuties();
  });

  const download = (kind) => run(async () => {
    setBusy(kind);
    try {
      const { name } = await downloadFile(`/api/duty-documents/${kind}`, { ids: shown.map((d) => d._id), ...docs }, `${kind}.docx`);
      setNotice(`${name} has been downloaded.`);
    } finally {
      setBusy("");
    }
  });

  return (
    <section className="page">
      <PageHeader title="Assign Duty"
        subtitle="Give invigilation duties for each date and shift, then print the appointment letters and the duty sign sheet for the invigilators." />
      <Errors errors={errors} />
      {notice && <div className="alert ok">{notice}</div>}

      <Card title="Assign a duty" subtitle="Choosing an invigilator from the list fills in the department. New names are added to the invigilator list in Settings.">
        <div className="fields duty-fields">
          <Field label="Date"><DateInput value={draft.date} onChange={(v) => setDraft({ ...draft, date: v })} /></Field>
          <Field label="Shift" hint={masters.shifts.length ? "" : <>No shifts yet – <Link to="/settings?tab=shifts">add them in Settings</Link></>}>
            <select value={draft.shift} onChange={(e) => setDraft({ ...draft, shift: e.target.value })}>
              <option value="">Choose a shift…</option>
              {masters.shifts.map((s) => <option key={s._id} value={s.name}>Shift {s.name} · {clock(s.start)} – {clock(s.end)}</option>)}
            </select>
          </Field>
          <Field label="Name of the invigilator">
            <SearchSelect free value={draft.name} options={facultyOptions} placeholder="Search, or type a new name" ariaLabel="Name of the invigilator"
              onChange={(name) => setDraft(withName(draft, name))} />
          </Field>
          <Field label="Department">
            <DepartmentSelect value={draft.department} known={knownDepartments} onChange={(department) => setDraft({ ...draft, department })} />
          </Field>
        </div>
        <div className="action-bar">
          <button className="primary" disabled={!draft.date || !draft.shift || !draft.name.trim()} onClick={assign}>Assign duty</button>
        </div>
      </Card>

      <Card title="Assigned duties" subtitle={`${shown.length} ${shown.length === 1 ? "duty" : "duties"} of ${people} ${people === 1 ? "invigilator" : "invigilators"} in the list. The documents below are printed for this list.`}>
        <div className="fields six">
          <Field label="From date"><DateInput value={filter.from} onChange={(v) => setFilter({ ...filter, from: v })} /></Field>
          <Field label="To date"><DateInput value={filter.to} onChange={(v) => setFilter({ ...filter, to: v })} /></Field>
          <Field label="Invigilator or department" wide>
            <input type="search" value={filter.q} placeholder="Search" onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
          </Field>
        </div>
        {shown.length === 0 ? (
          <p className="empty-state">{duties.length ? "No duties match the search." : "No duties assigned yet."}</p>
        ) : (
          <table className="grid">
            <thead><tr><th>Date</th><th>Day</th><th>Shift</th><th>Invigilator</th><th>Department</th><th /></tr></thead>
            <tbody>
              {shown.map((d) => (editing?._id === d._id ? (
                <tr key={d._id} className="editing">
                  <td><DateInput value={editing.date} onChange={(v) => setEditing({ ...editing, date: v })} /></td>
                  <td>{editing.date ? weekday(editing.date) : ""}</td>
                  <td>
                    <select value={editing.shift} onChange={(e) => setEditing({ ...editing, shift: e.target.value })}>
                      {masters.shifts.map((s) => <option key={s._id} value={s.name}>Shift {s.name}</option>)}
                      {!masters.shifts.some((s) => s.name === editing.shift) && <option value={editing.shift}>Shift {editing.shift}</option>}
                    </select>
                  </td>
                  <td><SearchSelect free className="wide" value={editing.name} options={facultyOptions} placeholder="Search" ariaLabel="Invigilator"
                    onChange={(name) => setEditing(withName(editing, name))} /></td>
                  <td><DepartmentSelect className="wide" value={editing.department} known={knownDepartments} onChange={(department) => setEditing({ ...editing, department })} /></td>
                  <td className="actions">
                    <button className="primary" disabled={!editing.date || !editing.shift || !editing.name.trim()} onClick={saveEdit}>Save</button>
                    <button className="link" onClick={() => setEditing(null)}>Cancel</button>
                  </td>
                </tr>
              ) : (
                <tr key={d._id}>
                  <td>{dmy(d.date)}</td>
                  <td>{weekday(d.date)}</td>
                  <td><span className="badge info">Shift {d.shift}</span></td>
                  <td>{d.name}</td>
                  <td>{d.department || <span className="muted">–</span>}</td>
                  <td className="actions">
                    <button className="link" onClick={() => setEditing({ ...d, department: d.department || "" })}>Edit</button>
                    <button className="link danger" onClick={() => remove(d)}>Remove</button>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Duty documents" subtitle="Word files for the duties in the list above, in the format of the sample documents: a letter page for each invigilator, and one sign sheet for all of them.">
        <div className="fields six">
          <Field label="Session">
            <select value={docs.session} onChange={(e) => setDocs({ ...docs, session: e.target.value })}>
              <option>Summer</option><option>Winter</option>
            </select>
          </Field>
          <Field label="Year"><input value={docs.year} onChange={(e) => setDocs({ ...docs, year: e.target.value })} /></Field>
        </div>
        {!masters.settings?.officer && (
          <div className="alert warn">The letters and the sign sheet are signed by the Officer In-Charge – enter the name in <Link to="/settings?tab=general">Settings → Signatories</Link>.</div>
        )}
        <table className="grid">
          <tbody>
            {DUTY_DOCUMENTS.map((d) => (
              <tr key={d.kind}>
                <td><strong>{d.title}</strong> <span className="badge neutral">Word</span><div className="muted">{d.about}</div></td>
                <td className="actions">
                  <button className="primary" disabled={Boolean(busy) || !shown.length} onClick={() => download(d.kind)}>
                    {busy === d.kind ? "Preparing…" : `Download ${d.title.toLowerCase()}`}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}

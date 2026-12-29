import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { buildContext, checkDocuments, examLabel, roomLayout } from "@shared/planner.js";
import { api, downloadFile, errorList } from "../api.js";
import { Card, DateInput, Errors, Field, GROUP_COLORS, Status, Tabs } from "../components/ui.jsx";
import { PrintSheets, PrintsSection } from "../components/Prints.jsx";
import { SearchSelect } from "../components/SearchSelect.jsx";
import {
  AbsenteesSection, BundlesSection, InvigilatorsSection, RoomsSection, SeatingSection, SignatoriesSection,
} from "../components/Sections.jsx";
import {
  DOCUMENTS, PRINTS_TAB, SEM_ORDER, blankInvigilator, byDay, clock, dayLabel, dayOf, distribute, dmy, emptyForm, fromDay, groupKey,
  moveItem, pickedCount, sheetOrder, toBody, uid, withColumns, withLayout,
} from "../lib/form.js";

const DRAFT_KEY = "examPortal.draft";
const TABS = [...DOCUMENTS, PRINTS_TAB];

function readDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
}
export function writeDraft(form) {
  try {
    if (form) localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
    else localStorage.removeItem(DRAFT_KEY);
  } catch { /* storage unavailable – nothing to keep */ }
}

/** The exam's start and end time are those of its shift in Settings (kept as saved for a shift no longer listed). */
function withShiftTimes(form, shifts) {
  const s = (shifts || []).find((x) => x.name === form.shift);
  return s ? { ...form, start: s.start, end: s.end } : form;
}

export default function Generate() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((d) => d.kind === params.get("doc")) ? params.get("doc") : "formc";

  const [masters, setMasters] = useState(null);
  const [form, setForm] = useState(null);
  const [names, setNames] = useState({});
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [busy, setBusy] = useState("");
  const [errors, setErrors] = useState([]);
  const [notice, setNotice] = useState("");
  const [grab, setGrab] = useState(null); // control-sheet card held by its drag handle
  const [drag, setDrag] = useState(null); // { from, over }: card positions while dragging
  const [arrows, setArrows] = useState({}); // corridor posters: room name -> "left", "up" or "right" (the default)
  const [printing, setPrinting] = useState(null); // { kind, ctx, at }: pages handed to the print dialog
  const loadedId = useRef(undefined);

  // ---- masters
  useEffect(() => {
    Promise.all([
      api.get("/api/control-sheets"), api.get("/api/subjects"), api.get("/api/rooms"),
      api.get("/api/faculty"), api.get("/api/settings"), api.get("/api/shifts"),
    ]).then(([sheets, subjects, rooms, faculty, settings, shifts]) => {
      sheets.sort((a, b) => a.degree.localeCompare(b.degree) || SEM_ORDER.indexOf(a.sem) - SEM_ORDER.indexOf(b.sem)
        || a.type.localeCompare(b.type));
      setMasters({ sheets, subjects: Object.fromEntries(subjects.map((s) => [s.code, s])), rooms, faculty, settings, shifts });
    }).catch((e) => setErrors(errorList(e)));
  }, []);

  // ---- the exam day being edited (saved one, or the unsaved draft)
  useEffect(() => {
    if (!masters || loadedId.current === (id || null)) return;
    loadedId.current = id || null;
    if (id) {
      api.get(`/api/exam-days/${id}`).then((day) => {
        const f = fromDay(day);
        setForm(f);
        setSavedSnapshot(JSON.stringify(toBody(withShiftTimes(f, masters.shifts))));
        lookupNames(f.groups);
      }).catch((e) => setErrors(errorList(e)));
    } else {
      const draft = readDraft();
      if (draft) {
        // Rooms of a draft kept when column 1 was the one at the entry are turned round to keep their shape.
        draft.rooms = draft.rooms.map(withLayout).map((r) => (draft.columnsFromFarSide ? r
          : withColumns({ ...r, benches: [...r.benches].reverse() }, draft.groups)));
        draft.columnsFromFarSide = true;
      }
      setForm(draft || emptyForm(masters.settings, masters.shifts));
      setSavedSnapshot(null);
      if (draft) lookupNames(draft.groups);
    }
  }, [id, masters]);

  useEffect(() => {
    if (form && !id) writeDraft(form);
  }, [form, id]);

  async function lookupNames(groups) {
    const rolls = groups.flatMap((g) => g.rolls);
    if (!rolls.length) return;
    const found = await api.post("/api/students/lookup", { rolls });
    setNames((n) => ({ ...n, ...found }));
  }

  const body = useMemo(() => form && toBody(withShiftTimes(form, masters?.shifts)), [form, masters]);
  const issues = useMemo(() => (body ? checkDocuments(body) : {}), [body]);
  const prints = useMemo(() => (body && !issues.prints?.length ? buildContext(body, "prints") : null), [body, issues]);
  const dirty = Boolean(id && savedSnapshot && body && JSON.stringify(body) !== savedSnapshot);

  if (!masters || !form) {
    return <section className="page"><Errors errors={errors} />{!errors.length && <p className="muted">Loading…</p>}</section>;
  }

  if (!masters.sheets.length) {
    return (
      <section className="page">
        <h1>Generate Documents</h1>
        <div className="empty-state big">
          <strong>No control sheets have been saved yet.</strong>
          <p>Upload the control-sheet PDF files and save them before generating documents.</p>
          <Link className="button primary" to="/control-sheets">Go to Control Sheets</Link>
        </div>
      </section>
    );
  }

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const color = (key) => GROUP_COLORS[form.groups.findIndex((g) => g.key === key) % GROUP_COLORS.length];

  // ---- actions shared by the sections
  const updateRoom = (u, patch) => setForm((f) => ({ ...f, rooms: f.rooms.map((r) => (r.uid === u ? { ...r, ...patch } : r)) }));
  const act = {
    /** A classroom from Settings (or "__new" with its benches) with the number of students, or roll numbers, of each exam. */
    addRoom(value, alloc, picks, benches) {
      const m = masters.rooms.find((r) => r._id === value);
      const room = {
        uid: uid(), name: m?.name || "", sheet: m?.sheet || "", benches: m ? roomLayout(m).benches : benches,
        alloc, picks, invigilators: [blankInvigilator()],
      };
      setForm((f) => ({ ...f, rooms: [...f.rooms, withColumns(room, f.groups)] }));
    },
    updateRoom,
    setBenches: (room, benches) => updateRoom(room.uid, withColumns({ ...room, benches }, form.groups)),
    removeRoom: (u) => setForm((f) => ({ ...f, rooms: f.rooms.filter((r) => r.uid !== u) })),
    autoDistribute: () => setForm((f) => ({ ...f, rooms: distribute(f.groups, f.rooms) })),
    setAlloc: (room, key, value) => updateRoom(room.uid, withColumns({ ...room, alloc: { ...room.alloc, [key]: value } }, form.groups)),
    setPick(room, key, spec) {
      const group = form.groups.find((g) => g.key === key);
      const n = pickedCount(spec, group);
      const alloc = n === null ? room.alloc : { ...room.alloc, [key]: n };
      updateRoom(room.uid, withColumns({ ...room, alloc, picks: { ...room.picks, [key]: spec } }, form.groups));
    },
    setColumn: (room, c, key, value) => updateRoom(room.uid, {
      columns: room.columns.map((col, i) => (i === c ? { ...col, [key]: value } : col)),
    }),
    setInvigilator: (room, i, patch) => updateRoom(room.uid, {
      invigilators: room.invigilators.map((inv, k) => (k === i ? { ...inv, ...patch } : inv)),
    }),
    addInvigilator: (room) => updateRoom(room.uid, { invigilators: [...room.invigilators, blankInvigilator()] }),
    removeInvigilator: (room, i) => updateRoom(room.uid, { invigilators: room.invigilators.filter((_, k) => k !== i) }),
    /** Bundle details of one subject (count, answer books, bundle code, malpractice rolls). */
    setBundle: (key, patch) => setForm((f) => ({
      ...f, bundles: { ...f.bundles, [key]: { ...(f.bundles?.[key] || {}), ...patch } },
    })),
    addReliever: () => set({ relievers: [...form.relievers, ""] }),
    setReliever: (i, v) => set({ relievers: form.relievers.map((x, k) => (k === i ? v : x)) }),
    removeReliever: (i) => set({ relievers: form.relievers.filter((_, k) => k !== i) }),
    toggleAbsent(key, roll) {
      const current = { ...(form.absentees[key] || {}) };
      if (roll in current) delete current[roll];
      else current[roll] = names[roll] || "";
      set({ absentees: { ...form.absentees, [key]: current } });
    },
    setAbsentName: (key, roll, name) => set({
      absentees: { ...form.absentees, [key]: { ...form.absentees[key], [roll]: name.toUpperCase() } },
    }),
    /** Read attendance-sheet PDFs: their names are used for absent students (also those already marked without one). */
    async uploadAttendance(files) {
      const body = new FormData();
      files.forEach((f) => body.append("files", f));
      const res = await api.post("/api/attendance-sheets", body);
      setNames((n) => ({ ...n, ...res.names }));
      setForm((f) => ({
        ...f,
        absentees: Object.fromEntries(Object.entries(f.absentees).map(([key, absent]) => [key,
          Object.fromEntries(Object.entries(absent).map(([roll, name]) => [roll, name || res.names[roll] || ""]))])),
      }));
      return res;
    },
  };

  /** Subject codes chosen from each control sheet: { sheetId: [code, ...] }. */
  const pickedCodes = () => {
    const picks = {};
    for (const g of form.groups) (picks[String(g.sheetId)] ||= []).push(g.code);
    return picks;
  };
  const order = sheetOrder(form);
  /**
   * The subjects of the day, any number per control sheet: the sheets in the order they
   * were added (or dragged into), each sheet's subjects in control-sheet order.
   */
  function setSubjects(picks, sheets = order) {
    const existing = Object.fromEntries(form.groups.map((g) => [g.key, g]));
    const chosen = sheets.map((sid) => masters.sheets.find((s) => s._id === sid)).filter(Boolean);
    const groups = chosen.flatMap((s) => s.subjects.filter((sub) => picks[s._id]?.includes(sub.code)).map((sub) => {
      const key = groupKey(s._id, sub.code);
      const master = masters.subjects[sub.code] || {};
      return existing[key] || {
        key, sheetId: s._id, degree: s.degree, sem: s.sem, scheme: s.scheme, type: s.type,
        code: sub.code, name: sub.name, abbr: master.abbr || "", paperCode: master.paperCode || "", branch: master.branch || "", rolls: sub.rolls,
      };
    }));
    const first = chosen.find((s) => picks[s._id]?.length);
    set({
      sheets,
      groups,
      session: form.session || first?.session || "",
      year: form.year || first?.year || "",
      rooms: distribute(groups, form.rooms),
      absentees: Object.fromEntries(Object.entries(form.absentees).filter(([k]) => groups.some((g) => g.key === k))),
    });
    lookupNames(groups);
  }
  const updateGroup = (key, patch) => set({ groups: form.groups.map((g) => (g.key === key ? { ...g, ...patch } : g)) });
  const addSubject = (sheet, code) => {
    const picks = pickedCodes();
    setSubjects({ ...picks, [sheet._id]: [...(picks[sheet._id] || []), code] });
  };
  function removeSubject(sheet, code) {
    const picks = pickedCodes(); // the sheet stays in the list, to choose another subject
    setSubjects({ ...picks, [sheet._id]: (picks[sheet._id] || []).filter((c) => c !== code) });
  }
  function removeSheet(sheet) {
    const sheets = order.filter((x) => x !== sheet._id);
    if (form.groups.some((g) => String(g.sheetId) === sheet._id)) setSubjects({ ...pickedCodes(), [sheet._id]: [] }, sheets);
    else set({ sheets });
  }
  /** New order of the control sheets: their subjects follow, and the rooms are filled again in that order. */
  function moveSheet(from, to) {
    if (from === to || to < 0 || to >= order.length) return;
    setSubjects(pickedCodes(), moveItem(order, from, to));
  }
  function moveByKey(e, i, sheetId) {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    moveSheet(i, i + step);
    requestAnimationFrame(() => document.querySelector(`[data-handle="${sheetId}"]`)?.focus());
  }

  // ---- save / download
  function afterSave(dayId) {
    setSavedSnapshot(JSON.stringify(body));
    if (dayId && dayId !== id) {
      writeDraft(null);
      loadedId.current = dayId;
      navigate(`/generate/${dayId}?doc=${tab}`, { replace: true });
    }
  }

  async function download(kind) {
    setBusy(kind);
    setErrors([]);
    setNotice("");
    try {
      const { name, res } = await downloadFile(`/api/documents/${kind}`, body, `${kind}.${kind === "formc" ? "xlsx" : "docx"}`);
      setNotice(`${name} has been downloaded. This exam day is saved in History.`);
      afterSave(res.headers.get("X-Exam-Day-Id"));
    } catch (e) {
      setErrors(e.errors || errorList(e));
    } finally {
      setBusy("");
    }
  }

  async function saveDraft() {
    setBusy("save");
    setErrors([]);
    try {
      const res = await api.put("/api/exam-days", body);
      setNotice("Saved. You can find this exam day in History.");
      afterSave(res.id);
    } catch (e) {
      setErrors(errorList(e));
    } finally {
      setBusy("");
    }
  }

  /** Slips, notices and posters: the exam day is saved, as for a download, and the print dialog opens. */
  async function print(kind) {
    setBusy(kind);
    setErrors([]);
    setNotice("");
    try {
      const res = await api.put("/api/exam-days", body);
      setPrinting({ kind, ctx: prints, at: Date.now() });
      setNotice("This exam day is saved in History.");
      afterSave(res.id);
    } catch (e) {
      setErrors(errorList(e));
    } finally {
      setBusy("");
    }
  }

  function startNew() {
    if (!window.confirm("Start a new exam day? Unsaved changes on this page will be lost.")) return;
    writeDraft(null);
    loadedId.current = undefined;
    setNotice("");
    setErrors([]);
    if (id) navigate("/generate");
    else {
      setForm(emptyForm(masters.settings, masters.shifts));
      loadedId.current = null;
    }
  }

  // Only the control sheets with an exam on this day are shown, in the order they were added; the others
  // are offered in a list, newest upload first.
  const chosenSheets = order.map((sid) => masters.sheets.find((s) => s._id === sid)).filter(Boolean);
  const otherSheets = masters.sheets.filter((s) => !order.includes(s._id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // A student cannot sit two papers in one shift.
  const papersOf = new Map();
  for (const g of form.groups) for (const roll of g.rolls) papersOf.set(roll, [...(papersOf.get(roll) || []), g.code]);
  const clashes = [...papersOf].filter(([, codes]) => codes.length > 1).map(([roll, codes]) => `${roll} (${codes.join(", ")})`);

  const doc = TABS.find((d) => d.kind === tab);
  const docIssues = issues[tab] || [];
  const allReady = DOCUMENTS.every((d) => !(issues[d.kind] || []).length);
  const savedShift = masters.shifts.some((x) => x.name === form.shift);
  const needsRooms = ["formc", "sp", "cp", "duty", "prints"].includes(tab);

  return (
    <section className="page">
      <div className="page-title">
        <div>
          <h1>
            {id
              ? `Exam day ${dmy(form.date)} · Shift ${form.shift}`
              : "Generate Documents"}
          </h1>
          <p className="subtitle">
            Enter the exam date, choose the subjects of the day, then complete
            and download each document.
            {dirty && <span className="badge warn">Unsaved changes</span>}
          </p>
        </div>
        <div className="card-actions">
          <button onClick={startNew}>New exam day</button>
          <button disabled={busy === "save"} onClick={saveDraft}>
            {busy === "save" ? "Saving…" : "Save progress"}
          </button>
        </div>
      </div>

      <Card
        title="Step 1 · Exam date and shift"
        subtitle="Printed on every document. The start and end time are taken from the shift (Settings → Shifts)."
      >
        <div className="fields">
          <Field label="Exam date">
            <DateInput value={form.date} onChange={(v) => set({ date: v })} />
          </Field>
          <Field
            label="Shift"
            wide
            hint={
              masters.shifts.length ? (
                ""
              ) : (
                <>
                  No shifts yet –{" "}
                  <Link to="/settings?tab=shifts">add them in Settings</Link>
                </>
              )
            }
          >
            <select
              value={form.shift}
              onChange={(e) => {
                const s = masters.shifts.find((x) => x.name === e.target.value);
                set({
                  shift: e.target.value,
                  ...(s ? { start: s.start, end: s.end } : {}),
                });
              }}
            >
              <option value="">Choose a shift…</option>
              {masters.shifts.map((x) => (
                <option key={x._id} value={x.name}>
                  Shift {x.name} · {clock(x.start)} – {clock(x.end)}
                </option>
              ))}
              {form.shift && !savedShift && (
                <option value={form.shift}>Shift {form.shift}</option>
              )}
            </select>
          </Field>
          <Field label="Session">
            <input
              value={form.session}
              placeholder="Summer"
              onChange={(e) => set({ session: e.target.value })}
            />
          </Field>
          <Field label="Year">
            <input
              value={form.year}
              placeholder="2026"
              onChange={(e) => set({ year: e.target.value })}
            />
          </Field>
        </div>
      </Card>

      <Card
        title="Step 2 · Subjects of the day"
        subtitle="Choose the control sheets that have an exam on this date, and the subjects examined from each – one or more, e.g. the electives written together. The exams are seated and listed in the order of the cards: drag a card by ⠿ to change it."
        actions={<Link to="/control-sheets">+ Upload a control sheet</Link>}
      >
        {chosenSheets.length > 0 && (
          <div className="sheet-picker">
            {chosenSheets.map((s, i) => {
              const picked = form.groups.filter(
                (g) => String(g.sheetId) === s._id,
              );
              const others = s.subjects.filter(
                (sub) => !picked.some((g) => g.code === sub.code),
              );
              const dropHere = drag && drag.over === i && drag.from !== i;
              return (
                <div
                  key={s._id}
                  draggable={grab === s._id}
                  className={`pick ${picked.length ? "selected" : ""} ${drag?.from === i ? "dragging" : ""} ${dropHere ? "drop-target" : ""}`}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", s._id);
                    setDrag({ from: i, over: i });
                  }}
                  onDragOver={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    if (drag.over !== i) setDrag({ ...drag, over: i });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (drag) moveSheet(drag.from, i);
                    setDrag(null);
                    setGrab(null);
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setGrab(null);
                  }}
                >
                  <div className="pick-head">
                    <button
                      className="drag-handle"
                      data-handle={s._id}
                      title="Drag to change the order (or use the arrow keys)"
                      aria-label={`Position ${i + 1} of ${chosenSheets.length}: drag, or press the arrow keys, to move ${examLabel(s)}`}
                      onMouseDown={() => setGrab(s._id)}
                      onMouseUp={() => setGrab(null)}
                      onKeyDown={(e) => moveByKey(e, i, s._id)}
                    >
                      ⠿
                    </button>
                    <span className="pick-order">{i + 1}</span>
                    <strong>{examLabel(s)}</strong>
                    <span
                      className={`badge ${s.type === "EX" ? "neutral" : "info"}`}
                    >
                      {s.type}
                    </span>
                    <button
                      className="link danger pick-remove"
                      onClick={() => removeSheet(s)}
                    >
                      Remove
                    </button>
                  </div>
                  <div className="muted">{s.filename}</div>
                  {picked.length > 0 && (
                    <ul className="pick-subjects">
                      {picked.map((g) => (
                        <li key={g.key}>
                          <span
                            className="dot"
                            style={{ background: color(g.key) }}
                          />
                          <span className="pick-subject">
                            {g.code} – {g.name}
                          </span>
                          <span className="muted">{g.rolls.length}</span>
                          <button
                            className="link danger"
                            title={`Remove ${g.code}`}
                            aria-label={`Remove ${g.code}`}
                            onClick={() => removeSubject(s, g.code)}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {others.length > 0 && (
                    <SearchSelect
                      value=""
                      onChange={(code) => addSubject(s, code)}
                      ariaLabel={`Add a subject of ${s.filename}`}
                      placeholder={
                        picked.length
                          ? "+ Add another subject – search code or name"
                          : "Choose the subject – search code or name"
                      }
                      options={others.map((sub) => ({
                        value: sub.code,
                        label: `${sub.code} – ${sub.name}`,
                        hint: `${sub.rolls.length} students`,
                      }))}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
        {otherSheets.length > 0 && (
          <SearchSelect
            className="sheet-add"
            value=""
            onChange={(sheetId) => set({ sheets: [...order, sheetId] })}
            placeholder={`${chosenSheets.length ? "+ Add another control sheet" : "+ Choose a control sheet"} – search exam, scheme or file`}
            ariaLabel="Add a control sheet"
            options={byDay(otherSheets, (s) => dayOf(s.updatedAt)).flatMap(
              ({ day, items }) =>
                items.map((s) => ({
                  value: s._id,
                  label: `${examLabel(s)} · ${s.type}`,
                  hint: s.filename,
                  group: `Uploaded ${dayLabel(day)}`,
                })),
            )}
          />
        )}

        {clashes.length > 0 && (
          <div className="alert warn">
            <strong>
              {clashes.length} student{clashes.length > 1 ? "s are" : " is"} in
              more than one subject of this shift
            </strong>
            <p>
              A student cannot sit two papers at once – check the subjects
              chosen: {clashes.slice(0, 6).join(", ")}
              {clashes.length > 6 ? ` and ${clashes.length - 6} more` : ""}.
            </p>
          </div>
        )}
        {form.groups.length > 0 && (
          <table className="grid">
            <thead>
              <tr>
                <th>Examination</th>
                <th>Subject</th>
                <th className="num">Students</th>
                <th>Short name</th>
                <th>Branch</th>
                <th>Paper code</th>
                <th>Candidate type</th>
              </tr>
            </thead>
            <tbody>
              {form.groups.map((g) => (
                <tr key={g.key}>
                  <td>
                    <span
                      className="dot"
                      style={{ background: color(g.key) }}
                    />
                    {examLabel(g)}
                  </td>
                  <td>
                    {g.code} – {g.name}
                  </td>
                  <td className="num">{g.rolls.length}</td>
                  <td>
                    <input
                      className="sm"
                      value={g.abbr}
                      placeholder="BEE"
                      onChange={(e) =>
                        updateGroup(g.key, {
                          abbr: e.target.value.toUpperCase(),
                        })
                      }
                    />
                  </td>
                  <td>
                    <select
                      className="sm"
                      value={g.branch || ""}
                      onChange={(e) =>
                        updateGroup(g.key, { branch: e.target.value })
                      }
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
                      value={g.paperCode}
                      placeholder="1B3"
                      onChange={(e) =>
                        updateGroup(g.key, {
                          paperCode: e.target.value.toUpperCase(),
                        })
                      }
                    />
                  </td>
                  <td>
                    <select
                      value={g.type}
                      onChange={(e) =>
                        updateGroup(g.key, { type: e.target.value })
                      }
                    >
                      <option>EX</option>
                      <option>REG</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card
        title="Step 3 · Documents"
        subtitle="Open each document, fill in the details it needs and download it. Details entered in one tab (such as rooms) are used in the others too."
        className="documents"
      >
        <Tabs
          active={tab}
          onChange={(kind) => {
            setNotice("");
            setErrors([]);
            setParams({ doc: kind }, { replace: true });
          }}
          tabs={TABS.map((d) => ({
            id: d.kind,
            label: d.title,
            badge: <Status issues={issues[d.kind] || []} />,
          }))}
        />

        <div className="tab-panel">
          <div className="doc-intro">
            <div>
              <h3>
                {doc.title} <span className="badge neutral">{doc.file}</span>
              </h3>
              <p className="muted">{doc.about}</p>
            </div>
          </div>

          {needsRooms && (
            <RoomsSection
              form={form}
              masters={masters}
              act={act}
              color={color}
              showSheet={tab === "formc"}
            />
          )}
          {["sp", "prints"].includes(tab) && (
            <SeatingSection form={form} act={act} color={color} />
          )}
          {tab === "duty" && (
            <InvigilatorsSection
              form={form}
              act={act}
              faculty={masters.faculty}
            />
          )}
          {["daily", "abstract"].includes(tab) && (
            <AbsenteesSection
              form={form}
              act={act}
              color={color}
              names={names}
            />
          )}
          {["answerbook", "abstract"].includes(tab) && (
            <BundlesSection form={form} set={set} act={act} color={color} />
          )}
          {["cp", "daily", "duty"].includes(tab) && (
            <SignatoriesSection form={form} set={set} />
          )}
          {tab === "prints" && (
            <PrintsSection
              ctx={prints}
              busy={busy}
              arrows={arrows}
              onArrow={(room, to) => setArrows({ ...arrows, [room]: to })}
              onPrint={print}
            />
          )}

          <div className="doc-footer">
            {docIssues.length > 0 ? (
              <Errors
                title={
                  tab === "prints"
                    ? "Before printing, please complete:"
                    : `Before downloading the ${doc.title}, please complete:`
                }
                errors={docIssues}
              />
            ) : (
              <div className="alert ok">
                {tab === "prints"
                  ? "The seating is complete – the slips, notices and posters are ready to print."
                  : `All details for the ${doc.title} are complete – it is ready to download.`}
              </div>
            )}
            <Errors errors={errors} />
            {notice && <div className="alert ok">{notice}</div>}
            {tab !== "prints" && (
              <div className="action-bar">
                <button
                  className="primary big"
                  disabled={Boolean(busy) || docIssues.length > 0}
                  onClick={() => download(tab)}
                >
                  {busy === tab ? "Preparing…" : `Download ${doc.title}`}
                </button>
                <button
                  disabled={Boolean(busy) || !allReady}
                  onClick={() => download("all")}
                  title={
                    allReady
                      ? ""
                      : `Complete all ${DOCUMENTS.length} documents to download them together`
                  }
                >
                  {busy === "all"
                    ? "Preparing…"
                    : `Download all ${DOCUMENTS.length} documents (ZIP)`}
                </button>
              </div>
            )}
          </div>
        </div>
      </Card>
      {printing && (
        <PrintSheets
          key={printing.at}
          kind={printing.kind}
          ctx={printing.ctx}
          arrows={arrows}
          onDone={() => setPrinting(null)}
        />
      )}
    </section>
  );
}

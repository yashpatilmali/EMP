import { Fragment, useRef, useState } from "react";
import { bundleCode, examLabel, pickRolls, roomLayout } from "@shared/planner.js";
import { errorList } from "../api.js";
import { pickedCount, seatKeys, suggestCounts, unseated, withColumns } from "../lib/form.js";
import { BenchesEditor, RoomDiagram } from "./RoomLayout.jsx";
import { SearchSelect } from "./SearchSelect.jsx";
import { Errors, Field } from "./ui.jsx";

const Dot = ({ color }) => <span className="dot" style={{ background: color }} />;

const ROLLS_HINT = "e.g. 22BO112337-22BO112400, 23BO110725";
const seatsText = ({ cols, capacity }) => `${cols} column${cols === 1 ? "" : "s"}, ${capacity} seats`;

// ------------------------------------------------------------------ rooms

export function RoomsSection({ form, masters, act, color, showSheet }) {
  const [open, setOpen] = useState(null); // room whose columns are being changed
  const unused = masters.rooms.filter((m) => !form.rooms.some((r) => r.name === m.name));
  const width = 4 + (showSheet ? 1 : 0) + form.groups.length;
  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h3>Rooms and number of students</h3>
          <p className="hint">
            Choose a classroom and how many students of each exam sit in it. Students are taken in roll-number order;
            to seat particular students instead, enter their roll numbers (ranges and single rolls, separated by commas).
          </p>
        </div>
        {form.rooms.length > 0 && (
          <div className="card-actions">
            <button onClick={act.autoDistribute} title="Fill the rooms in order up to their seats (roll numbers you entered are kept)">Re-assign automatically</button>
          </div>
        )}
      </div>

      <AddRoom form={form} rooms={unused} act={act} color={color} />

      {form.rooms.length === 0 ? (
        <p className="empty-state">No rooms added. Choose a classroom above to seat the students of this shift.</p>
      ) : (
        <table className="grid rooms-table">
          <thead>
            <tr>
              <th>Room number</th>
              {showSheet && <th>Form-C sheet code</th>}
              <th>Benches per column</th>
              {form.groups.map((g) => (
                <th key={g.key}><Dot color={color(g.key)} />{examLabel(g)}<div className="muted">{g.abbr || g.code} · students, roll numbers (optional)</div></th>
              ))}
              <th className="num">Assigned</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {form.rooms.map((r) => {
              const { benches, capacity } = roomLayout(r);
              const total = form.groups.reduce((n, g) => n + (Number(r.alloc[g.key]) || 0), 0);
              return (
                <Fragment key={r.uid}>
                  <tr className={open === r.uid ? "editing" : ""}>
                    <td><input value={r.name} placeholder="Room number" onChange={(e) => act.updateRoom(r.uid, { name: e.target.value })} /></td>
                    {showSheet && (
                      <td><input className="sm" value={r.sheet} placeholder="Sheet code" onChange={(e) => act.updateRoom(r.uid, { sheet: e.target.value })} /></td>
                    )}
                    <td>
                      <button className="link layout-link" title="Show the room and change its columns for this exam day"
                        onClick={() => setOpen(open === r.uid ? null : r.uid)}>
                        {benches.length ? benches.join(" · ") : "Enter the columns"}
                      </button>
                    </td>
                    {form.groups.map((g) => (
                      <td key={g.key}>
                        <RollsInput group={g} count={r.alloc[g.key] ?? 0} spec={r.picks?.[g.key] || ""}
                          onCount={(v) => act.setAlloc(r, g.key, v)} onSpec={(v) => act.setPick(r, g.key, v)} />
                      </td>
                    ))}
                    <td className={`num ${capacity > 0 && total > capacity ? "bad" : ""}`}>{total}{capacity ? ` / ${capacity}` : ""}</td>
                    <td><button className="link danger" onClick={() => act.removeRoom(r.uid)}>Remove</button></td>
                  </tr>
                  {open === r.uid && (
                    <tr className="detail">
                      <td colSpan={width}>
                        <div className="room-layout">
                          <div>
                            <span className="label">Columns of benches, starting from the side opposite the entry (this exam day only – Settings keeps the room as saved)</span>
                            <BenchesEditor benches={r.benches || []} onChange={(b) => act.setBenches(r, b)} />
                          </div>
                          <RoomDiagram benches={r.benches || []} seats={seatKeys(r, form.groups)} color={color} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={showSheet ? 3 : 2}>Assigned / total</td>
              {form.groups.map((g) => {
                const placed = form.rooms.reduce((n, r) => n + (Number(r.alloc[g.key]) || 0), 0);
                return <td key={g.key} className={placed === g.rolls.length ? "good" : "bad"}>{placed} / {g.rolls.length}</td>;
              })}
              <td className="num">{form.rooms.reduce((n, r) => n + form.groups.reduce((m, g) => m + (Number(r.alloc[g.key]) || 0), 0), 0)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      )}
    </div>
  );
}

/** Number of students, or (optional) the roll numbers that set it. */
function RollsInput({ group, count, spec, onCount, onSpec }) {
  const picked = spec.trim() ? pickRolls(spec, group.rolls) : null;
  return (
    <div className="rolls-input">
      <input className="xs" type="number" min="0" value={picked ? picked.rolls.length : count} disabled={Boolean(picked)}
        title={picked ? "Set by the roll numbers" : ""} aria-label="Number of students" onChange={(e) => onCount(e.target.value)} />
      <input className={`rolls ${picked?.errors.length ? "invalid" : ""}`} value={spec} placeholder={ROLLS_HINT}
        aria-label="Roll numbers (optional)" onChange={(e) => onSpec(e.target.value)} />
      {picked?.errors.map((e) => <div key={e} className="field-error">{e}</div>)}
    </div>
  );
}

function AddRoom({ form, rooms, act, color }) {
  const [roomId, setRoomId] = useState("");
  const [counts, setCounts] = useState({});
  const [picks, setPicks] = useState({});
  const [benches, setBenches] = useState([]); // columns of "another room"
  const master = rooms.find((m) => m._id === roomId);
  const layout = master ? roomLayout(master) : roomId === "__new" ? roomLayout({ benches }) : null;
  const left = unseated(form.groups, form.rooms);
  const countOf = (g) => pickedCount(picks[g.key], g) ?? (Number(counts[g.key]) || 0);
  const total = form.groups.reduce((n, g) => n + countOf(g), 0);
  const alloc = Object.fromEntries(form.groups.map((g) => [g.key, countOf(g)]));
  const preview = layout && withColumns({ benches: layout.benches, alloc }, form.groups);

  function choose(id) {
    const m = rooms.find((x) => x._id === id);
    setRoomId(id);
    setCounts(suggestCounts(form.groups, form.rooms, m ? roomLayout(m).capacity : 0));
    setPicks({});
    setBenches([]);
  }
  function changeBenches(next) {
    setBenches(next);
    setCounts(suggestCounts(form.groups, form.rooms, roomLayout({ benches: next }).capacity));
  }
  function add() {
    act.addRoom(roomId, alloc, picks, layout.benches);
    setRoomId("");
    setCounts({});
    setPicks({});
    setBenches([]);
  }

  return (
    <div className="add-room">
      <Field label="Add a classroom">
        <SearchSelect value={roomId} onChange={choose} placeholder="Choose a classroom – search room number" ariaLabel="Add a classroom"
          options={[
            ...rooms.map((m) => ({ value: m._id, label: m.name, hint: seatsText(roomLayout(m)) })),
            { value: "__new", label: "Another room", hint: "enter its columns here, its number in the table" },
          ]} />
      </Field>
      {roomId && form.groups.length === 0 && <p className="muted">Choose the subjects of the day in Step 2 first.</p>}
      {roomId && form.groups.length > 0 && (
        <div className="room-layout">
          <div>
            {roomId === "__new" && (
              <>
                <span className="label">Columns of benches, starting from the side opposite the entry</span>
                <BenchesEditor benches={benches} onChange={changeBenches} />
              </>
            )}
            <table className="grid compact">
              <thead>
                <tr><th>Examination</th><th className="num">Not yet seated</th><th className="num">Students to seat</th><th>Roll numbers (optional)</th></tr>
              </thead>
              <tbody>
                {form.groups.map((g) => (
                  <tr key={g.key}>
                    <td><Dot color={color(g.key)} />{examLabel(g)} <span className="muted">· {g.abbr || g.code}</span></td>
                    <td className="num">{left[g.key]}</td>
                    <td colSpan={2}>
                      <RollsInput group={g} count={counts[g.key] ?? 0} spec={picks[g.key] || ""}
                        onCount={(v) => setCounts({ ...counts, [g.key]: v })} onSpec={(v) => setPicks({ ...picks, [g.key]: v })} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Students in this room</td>
                  <td colSpan={2} className={layout && total > layout.capacity ? "bad" : ""}>
                    {total}{layout ? ` of ${seatsText(layout)}` : ""}
                  </td>
                </tr>
              </tfoot>
            </table>
            <div className="row">
              <button className="primary" disabled={!layout.cols || layout.benches.includes(0)} onClick={add}>Add room</button>
              <button className="link" onClick={() => setRoomId("")}>Cancel</button>
            </div>
          </div>
          <RoomDiagram benches={layout.benches} seats={seatKeys(preview, form.groups)} color={color} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ seating

export function SeatingSection({ form, act, color }) {
  const rooms = form.rooms.filter((r) => roomLayout(r).capacity > 0);
  if (!rooms.length) return null;
  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h3>Seating arrangement</h3>
          <p className="hint">Seats are numbered down each column of the room, starting with column 1 on the side opposite the entry, so students fill the room from the far side towards the door: each column is filled to its last bench before the next one is started, one exam after another. Change a number to move students between columns.</p>
        </div>
      </div>
      {rooms.map((room) => <RoomSeats key={room.uid} room={room} groups={form.groups} act={act} color={color} />)}
    </div>
  );
}

function RoomSeats({ room, groups, act, color }) {
  const layout = roomLayout(room);
  const caps = layout.benches;
  const inRoom = groups.filter((g) => Number(room.alloc[g.key]) > 0);

  return (
    <div className="room-seats">
      <h4>{room.name || "Room (number not entered)"} <span className="muted">· {seatsText(layout)}</span></h4>
      {inRoom.length === 0 ? <p className="muted">No students are assigned to this room.</p> : (
        <div className="seating">
          <table className="grid compact">
            <thead><tr><th />{caps.map((_, c) => <th key={c} className="num">Column {c + 1}{c === caps.length - 1 && <div className="muted">entry</div>}</th>)}</tr></thead>
            <tbody>
              {inRoom.map((g) => (
                <tr key={g.key}>
                  <td><Dot color={color(g.key)} />{examLabel(g)}</td>
                  {room.columns.map((col, c) => (
                    <td key={c} className="num"><input className="xs" type="number" min="0" value={col[g.key] ?? 0} onChange={(e) => act.setColumn(room, c, g.key, e.target.value)} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Occupied / seats</td>
                {room.columns.map((col, c) => {
                  const used = groups.reduce((n, g) => n + (Number(col[g.key]) || 0), 0);
                  return <td key={c} className={`num ${used > caps[c] ? "bad" : ""}`}>{used} / {caps[c]}</td>;
                })}
              </tr>
            </tfoot>
          </table>
          <RoomDiagram benches={layout.benches} seats={seatKeys(room, groups)} color={color} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ invigilators

export function InvigilatorsSection({ form, act, faculty }) {
  const people = faculty.map((f) => ({ value: f.name, label: f.name, hint: f.department }));
  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h3>Invigilators</h3>
          <p className="hint">Assign at least one invigilator to each room. Names saved under Settings appear as suggestions.</p>
        </div>
      </div>
      {form.rooms.length === 0 && <p className="empty-state">Add the examination rooms above first.</p>}
      {form.rooms.length > 0 && (
        <table className="grid">
          <thead><tr><th>Room</th><th>Invigilator name</th><th>In place of (in lieu of)</th><th>Remarks</th><th /></tr></thead>
          <tbody>
            {form.rooms.flatMap((room) => room.invigilators.map((inv, i) => (
              <tr key={`${room.uid}-${i}`}>
                <td>{i === 0 ? <strong>{room.name || "Room (number not entered)"}</strong> : ""}</td>
                <td><SearchSelect free className="wide" value={inv.name} options={people} placeholder="Invigilator name – search" ariaLabel="Invigilator name"
                  onChange={(name) => act.setInvigilator(room, i, { name })} /></td>
                <td><SearchSelect free value={inv.inLieu} options={people} placeholder="Search" ariaLabel="In place of"
                  onChange={(inLieu) => act.setInvigilator(room, i, { inLieu })} /></td>
                <td><input value={inv.remarks} onChange={(e) => act.setInvigilator(room, i, { remarks: e.target.value })} /></td>
                <td className="actions">
                  {i === room.invigilators.length - 1 && <button className="link" onClick={() => act.addInvigilator(room)}>+ Add another</button>}
                  {room.invigilators.length > 1 && <button className="link danger" onClick={() => act.removeInvigilator(room, i)}>Remove</button>}
                </td>
              </tr>
            )))}
          </tbody>
        </table>
      )}

      <h3 className="sub">Relievers</h3>
      {form.relievers.length === 0 && <p className="muted">No relievers added. The document will show “RELIEVER(S): 00”.</p>}
      {form.relievers.map((name, i) => (
        <div className="row" key={i}>
          <SearchSelect free value={name} options={people} placeholder="Reliever name – search" ariaLabel="Reliever name"
            onChange={(v) => act.setReliever(i, v)} />
          <button className="link danger" onClick={() => act.removeReliever(i)}>Remove</button>
        </div>
      ))}
      <button onClick={act.addReliever}>+ Add reliever</button>
    </div>
  );
}

// ------------------------------------------------------------------ absentees

export function AbsenteesSection({ form, act, color, names }) {
  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h3>Absent students</h3>
          <p className="hint">
            Upload the attendance sheets to read the students' names, then find each absent student by roll number or name.
            The name from the attendance sheet is filled in – check it before downloading. Names are remembered for future exams.
          </p>
        </div>
      </div>
      <AttendanceUpload groups={form.groups} names={names} onUpload={act.uploadAttendance} />
      {form.groups.map((g) => {
        const absent = form.absentees[g.key] || {};
        const count = Object.keys(absent).length;
        return (
          <div className="absent-group" key={g.key}>
            <h4>
              <Dot color={color(g.key)} />{examLabel(g)} · {g.abbr || g.code}
              <span className="muted"> · {g.rolls.length - count} present, {count} absent</span>
            </h4>
            <SearchSelect className="absent-search" value="" onChange={(roll) => act.toggleAbsent(g.key, roll)}
              placeholder="Mark a student absent – search roll number or name" ariaLabel={`Mark a student of ${g.abbr || g.code} absent`}
              options={g.rolls.filter((r) => !(r in absent)).map((r) => ({ value: r, label: r, hint: names[r] || "name not known yet" }))} />
            <div className="chips">
              {g.rolls.map((roll) => (
                <button key={roll} className={`chip ${roll in absent ? "on" : ""}`} aria-pressed={roll in absent}
                  title={names[roll] || "Name not known yet"} onClick={() => act.toggleAbsent(g.key, roll)}>{roll}</button>
              ))}
            </div>
            {count > 0 && (
              <table className="grid compact">
                <thead><tr><th>Roll number</th><th>Student name</th><th /></tr></thead>
                <tbody>
                  {g.rolls.filter((roll) => roll in absent).map((roll) => (
                    <tr key={roll}>
                      <td className="mono">{roll}</td>
                      <td>
                        <input className="wide" value={absent[roll]} placeholder="Full name of the student" onChange={(e) => act.setAbsentName(g.key, roll, e.target.value)} />
                        {names[roll] && names[roll] !== absent[roll] && (
                          <button className="link" onClick={() => act.setAbsentName(g.key, roll, names[roll])}>Use “{names[roll]}”</button>
                        )}
                      </td>
                      <td className="actions"><button className="link danger" onClick={() => act.toggleAbsent(g.key, roll)}>Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {count === 0 && <p className="muted">All students present. The report will show “NIL”.</p>}
          </div>
        );
      })}
    </div>
  );
}

/** Attendance-sheet PDFs, read for the names of the students. */
function AttendanceUpload({ groups, names, onUpload }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [result, setResult] = useState(null); // { sheets, errors } of the last upload
  const rolls = groups.flatMap((g) => g.rolls);
  const inShift = new Set(rolls);
  const known = rolls.filter((r) => names[r]).length;

  async function read(files) {
    const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) return setResult({ sheets: [], errors: ["Only PDF files can be uploaded."] });
    setBusy(true);
    try {
      setResult(await onUpload(pdfs));
    } catch (e) {
      setResult({ sheets: [], errors: errorList(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`attendance-upload ${over ? "over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); read([...e.dataTransfer.files]); }}>
      <div className="attendance-head">
        <div>
          <span className="label">Attendance sheets</span>
          <p className="hint">The university attendance-sheet PDFs of this shift's exams, e.g. 4th sem ELPO NEP.pdf – drop them here or upload. They can also be uploaded once in Settings → Attendance sheets.</p>
        </div>
        <div className="row">
          {rolls.length > 0 && (
            <span className={`badge ${known === rolls.length ? "ok" : "warn"}`}>Names known for {known} of {rolls.length} students</span>
          )}
          <button disabled={busy} onClick={() => input.current.click()}>{busy ? "Reading…" : "Upload attendance sheet PDF"}</button>
        </div>
      </div>
      <input ref={input} type="file" accept="application/pdf" multiple hidden
        onChange={(e) => { read([...e.target.files]); e.target.value = ""; }} />
      {result?.sheets.map((s) => (
        <p key={s.filename} className="attendance-read">
          ✓ {s.filename}: {s.rolls.length} students read, {s.rolls.filter((r) => inShift.has(r)).length} of them in this shift's exams
          {s.warnings.length > 0 && <span className="muted"> · {s.warnings.join("; ")}</span>}
        </p>
      ))}
      <Errors title="These files could not be read" errors={result?.errors} />
    </div>
  );
}

// ------------------------------------------------------------------ answer-book bundles

/**
 * What the answer-book dispatch papers need beyond the exam day itself: the
 * letter it is sent under, the collection centre it goes to, and the bundles of
 * each subject. Everything here is filled in from the exam day and Settings;
 * what the portal does not hold is left empty on the paper, to be written by hand.
 */
export function BundlesSection({ form, set, act, color }) {
  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h3>Answer-book bundles and dispatch</h3>
          <p className="hint">
            The counts are taken from this exam day: each subject sends one bundle of the answer books of the students
            present (its absent students are those marked for the Daily Student Attendance Report). Change a count only
            when the bundle was packed differently. The centre's own details come from Settings → College and
            Signatories &amp; dispatch.
          </p>
        </div>
      </div>

      <div className="fields">
        <Field label="Letter number" hint="Printed as पत्र क्रमांक; the bundle codes are numbered from it (L-21 → L21-01, L21-02…)">
          <input value={form.letter} placeholder="L-21" onChange={(e) => set({ letter: e.target.value })} />
        </Field>
        <Field label="Letter date" hint="Leave empty to fill in by hand">
          <input type="date" value={form.letterDate} onChange={(e) => set({ letterDate: e.target.value })} />
        </Field>
        <Field label="Examination centre number" wide>
          <input value={form.centre} placeholder="0312" onChange={(e) => set({ centre: e.target.value })} />
        </Field>
        <Field label="Examination centre (name)" wide>
          <input value={form.centreName} placeholder="As it is printed on the paper"
            onChange={(e) => set({ centreName: e.target.value })} />
        </Field>
        <Field label="Collection centre (संकलन केंद्र)" wide>
          <input value={form.collectionCentre} placeholder="As it is printed on the paper"
            onChange={(e) => set({ collectionCentre: e.target.value })} />
        </Field>
      </div>

      <table className="grid">
        <thead>
          <tr>
            <th>Examination</th>
            <th>Subject</th>
            <th>Also written by</th>
            <th className="num">Bundles</th>
            <th className="num">Answer books</th>
            <th>Bundle code</th>
            <th>Malpractice roll numbers</th>
            <th>Copy case</th>
          </tr>
        </thead>
        <tbody>
          {form.groups.map((g, i) => {
            const b = form.bundles?.[g.key] || {};
            const absent = Object.keys(form.absentees[g.key] || {}).length;
            const present = g.rolls.length - absent;
            return (
              <tr key={g.key}>
                <td><Dot color={color(g.key)} />{examLabel(g)}</td>
                <td>{g.abbr || g.code}<div className="muted">{g.paperCode}</div></td>
                <td>
                  <input className="sm" value={b.withBranches || ""} placeholder="e.g. ELPO+EXTC"
                    title="The other branches writing this same paper, printed under the paper code"
                    onChange={(e) => act.setBundle(g.key, { withBranches: e.target.value.toUpperCase() })} />
                </td>
                <td className="num">
                  <input className="xs" type="number" min="1" value={b.count ?? ""} placeholder="1"
                    onChange={(e) => act.setBundle(g.key, { count: e.target.value })} />
                </td>
                <td className="num">
                  <input className="xs" type="number" min="0" value={b.answerbooks ?? ""} placeholder={String(present)}
                    onChange={(e) => act.setBundle(g.key, { answerbooks: e.target.value })} />
                  <div className="muted">{present} present</div>
                </td>
                <td>
                  <input className="sm" value={b.remark || ""} placeholder={bundleCode(form.letter, i) || "L21-01"}
                    onChange={(e) => act.setBundle(g.key, { remark: e.target.value.toUpperCase() })} />
                </td>
                <td>
                  <input className="wide" value={b.malpractice || ""} placeholder="None – leave empty"
                    onChange={(e) => act.setBundle(g.key, { malpractice: e.target.value.toUpperCase() })} />
                </td>
                <td>
                  <label className="row">
                    <input type="checkbox" checked={Boolean(b.copyCase)}
                      onChange={(e) => act.setBundle(g.key, { copyCase: e.target.checked })} />
                    <span className="muted">COPY CASE</span>
                  </label>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!form.groups.length && <p className="empty-state">Choose the subjects of the day in Step 2 first.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ signatories

export function SignatoriesSection({ form, set }) {
  return (
    <div className="section">
      <div className="section-head"><div><h3>Signatories</h3></div></div>
      <div className="fields two">
        <Field label="Chief Invigilator"><input value={form.chief} onChange={(e) => set({ chief: e.target.value })} /></Field>
        <Field label="Officer In-Charge"><input value={form.officer} onChange={(e) => set({ officer: e.target.value })} /></Field>
      </div>
    </div>
  );
}

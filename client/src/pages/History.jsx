import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorList } from "../api.js";
import { Errors, PageHeader } from "../components/ui.jsx";
import { SearchIcon } from "../components/icons.jsx";
import { byDay, dayLabel, dayOf, dmy } from "../lib/form.js";

const weekday = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long" });

function time12(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export default function History() {
  const [days, setDays] = useState(null);
  const [errors, setErrors] = useState([]);
  const [query, setQuery] = useState("");

  // Newest saved first, like the saved control sheets.
  const load = () => api.get("/api/exam-days")
    .then((list) => setDays(list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))))
    .catch((e) => setErrors(errorList(e)));
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!days || !q) return days || [];
    return days.filter((d) => [
      dmy(d.date), d.shift, ...d.rooms.map((r) => r.name),
      ...d.groups.map((g) => `${g.degree} sem-${g.sem} ${g.abbr} ${g.code}`),
    ].join(" ").toLowerCase().includes(q));
  }, [days, query]);

  async function remove(day) {
    if (!window.confirm(`Delete the record of ${dmy(day.date)} (Shift ${day.shift})? This cannot be undone.`)) return;
    try {
      await api.del(`/api/exam-days/${day._id}`);
      load();
    } catch (e) {
      setErrors(errorList(e));
    }
  }

  return (
    <section className="page">
      <PageHeader title="History"
        subtitle="Every exam day is saved here when you download one of its documents. Open a record to review it, change it or download the documents again." />
      <Errors errors={errors} />

      {days && days.length > 0 && (
        <div className="toolbar">
          <label className="search">
            <SearchIcon size={18} />
            <input type="search" value={query} placeholder="Search by date, subject or room" onChange={(e) => setQuery(e.target.value)} />
          </label>
          <span className="muted">{shown.length} of {days.length} exam day{days.length === 1 ? "" : "s"}</span>
        </div>
      )}

      {days === null && !errors.length && <p className="muted">Loading…</p>}
      {days && days.length === 0 && (
        <div className="empty-state big">
          <strong>No exam days yet</strong>
          <p>When you download a document from Generate Documents, the exam day is recorded here.</p>
          <Link className="button primary" to="/generate">Generate documents</Link>
        </div>
      )}

      {shown.length > 0 && (
        <div className="card flush">
          <table className="grid history">
            <thead>
              <tr><th>Exam date</th><th>Shift</th><th>Subjects</th><th>Rooms</th><th className="num">Students</th><th>Saved at</th><th /></tr>
            </thead>
            <tbody>
              {/* A date line for each day on which exam days were saved. */}
              {byDay(shown, (d) => dayOf(d.updatedAt)).map(({ day, items }) => (
                <Fragment key={day}>
                  <tr className="day-row">
                    <td colSpan={7}>
                      <div className="day-line">
                        <strong>{dayLabel(day)}</strong>
                        <span>{items.length} exam day{items.length > 1 ? "s" : ""} saved</span>
                      </div>
                    </td>
                  </tr>
                  {items.map((d) => (
                    <tr key={d._id}>
                      <td>
                        <Link className="strong-link" to={`/generate/${d._id}`}>{dmy(d.date)}</Link>
                        <div className="muted">{weekday(d.date)}</div>
                      </td>
                      <td>
                        <span className="badge info">Shift {d.shift}</span>
                        <div className="muted">{time12(d.start)} – {time12(d.end)}</div>
                      </td>
                      <td>
                        <div className="tag-list">
                          {d.groups.map((g, i) => <span key={i} className="badge neutral">{g.degree} Sem-{g.sem} · {g.abbr || g.code}</span>)}
                          {!d.groups.length && <span className="muted">Not chosen</span>}
                        </div>
                      </td>
                      <td>{d.rooms.map((r) => r.name).join(", ") || <span className="muted">None</span>}</td>
                      <td className="num"><strong>{d.total}</strong></td>
                      <td className="muted">{new Date(d.updatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</td>
                      <td className="actions">
                        <Link className="button" to={`/generate/${d._id}`}>Open</Link>
                        <Link className="button" to={`/generate/${d._id}?doc=prints`}>Slips &amp; posters</Link>
                        <button className="link danger" onClick={() => remove(d)}>Delete</button>
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {days && days.length > 0 && shown.length === 0 && <p className="empty-state">No exam day matches “{query}”.</p>}
    </section>
  );
}

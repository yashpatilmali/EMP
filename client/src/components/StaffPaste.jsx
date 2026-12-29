import { Field } from "./ui.jsx";

/**
 * Pasted lines -> [{ name, department }]: "Mr. A B", "Mr. A B, Mechanical Engineering" or the columns of a
 * spreadsheet. A serial number in front is dropped, and so are lines without a name.
 */
export function parseStaff(text) {
  return text.split(/\r?\n/).map((line) => {
    const entry = line.trim().replace(/^\d+\s*(?:[.)]\s*|\s+)/, "");
    const cells = entry.includes("\t") ? entry.split("\t") : [entry.split(",")[0], entry.split(",").slice(1).join(",")];
    const [name, department = ""] = cells.map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);
    return { name: name ?? "", department };
  }).filter((p) => /\p{L}/u.test(p.name));
}

/** A box to paste the staff list into, with the names read from it. */
export function StaffPaste({ text, onChange }) {
  const people = parseStaff(text);
  return (
    <div className="staff-paste">
      <Field label="Paste the names, one on each line" hint="With the title. The department is optional, after a comma, or in the next column when copied from a spreadsheet.">
        <textarea rows={9} value={text} placeholder={"Mr. VAIBHAV ASHOK NAGPURE, Mechanical Engineering\nDr. SUNIL BHIKAMCHAND SOMANI"}
          onChange={(e) => onChange(e.target.value)} />
      </Field>
      {people.length > 0 && (
        <div>
          <span className="label">{people.length} name{people.length === 1 ? "" : "s"} read</span>
          <div className="staff-read">
            <table className="grid compact">
              <thead><tr><th>Name</th><th>Department</th></tr></thead>
              <tbody>{people.map((p, i) => <tr key={i}><td>{p.name}</td><td>{p.department || <span className="muted">–</span>}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

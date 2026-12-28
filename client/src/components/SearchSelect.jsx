import { Fragment, useEffect, useId, useMemo, useState } from "react";

const MAX_SHOWN = 200;

/**
 * A list to choose from with a search box: type to filter the options (every
 * word must appear in the label or the hint), then pick with the mouse or
 * ↑ ↓ and Enter. Options: [{ value, label, hint?, group? }].
 *
 * With `free`, the typed text itself is the value and the options are only
 * suggestions (e.g. an invigilator who is not in the list yet). With
 * `value=""` and no matching option it works as an "add" list: the box is
 * empty again after each pick. `freeNote` is shown when a typed `free` value is not in the list.
 */
export function SearchSelect({
  options, value, onChange, placeholder = "Search…", free = false, freeNote = "Not in the list – the typed name is used", className = "", ariaLabel,
}) {
  const [query, setQuery] = useState(null); // null: not searching, the box shows the chosen option
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [toLeft, setToLeft] = useState(false); // a box on the right of the screen opens its list leftwards
  const id = useId();
  const selected = free ? null : options.find((o) => o.value === value);
  const text = free ? (value ?? "") : (query ?? selected?.label ?? "");

  const shown = useMemo(() => {
    const words = String(free ? (value ?? "") : (query ?? "")).toLowerCase().split(/\s+/).filter(Boolean);
    return options
      .filter((o) => words.every((w) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(w)))
      .slice(0, MAX_SHOWN);
  }, [options, query, value, free]);

  useEffect(() => {
    if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, id]);

  function pick(option) {
    onChange(option.value);
    setQuery(null);
    setOpen(false);
  }
  function type(next) {
    if (free) onChange(next);
    else setQuery(next);
    setOpen(true);
    setActive(0);
  }
  function onKeyDown(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => Math.min(Math.max(a + step, 0), Math.max(shown.length - 1, 0)));
    } else if (e.key === "Enter" && open && shown[active]) {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      setQuery(null);
    }
  }

  return (
    <div className={`search-select ${open ? "open" : ""} ${className}`}>
      <input role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-label={ariaLabel}
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
        value={text} placeholder={placeholder} autoComplete="off"
        onFocus={(e) => {
          setOpen(true);
          setActive(0);
          setToLeft(e.target.getBoundingClientRect().left > window.innerWidth / 2);
          if (!free) e.target.select();
        }}
        onBlur={() => { setOpen(false); setQuery(null); }}
        onChange={(e) => type(e.target.value)} onKeyDown={onKeyDown} />
      <span className="search-select-caret" aria-hidden="true">▾</span>
      {open && (
        <ul className={`search-options ${toLeft ? "to-left" : ""}`} id={`${id}-list`} role="listbox">
          {shown.length === 0 && <li className="search-none">{free ? freeNote : "No match"}</li>}
          {shown.map((o, i) => (
            <Fragment key={`${o.group ?? ""}|${o.value}`}>
              {o.group && o.group !== shown[i - 1]?.group && <li className="search-group" role="presentation">{o.group}</li>}
              <li id={`${id}-${i}`} role="option" aria-selected={o.value === value}
                className={`${i === active ? "active" : ""} ${o.value === value ? "chosen" : ""}`}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}>
                <span>{o.label}</span>
                {o.hint && <span className="search-hint">{o.hint}</span>}
              </li>
            </Fragment>
          ))}
        </ul>
      )}
    </div>
  );
}

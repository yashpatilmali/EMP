import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Generate from "./pages/Generate.jsx";
import ControlSheets from "./pages/ControlSheets.jsx";
import History from "./pages/History.jsx";
import Settings from "./pages/Settings.jsx";
import Duties from "./pages/Duties.jsx";
import Setup from "./pages/Setup.jsx";
import { useBrand } from "./brand.jsx";
import { Errors } from "./components/ui.jsx";
import { DocumentsIcon, DutyIcon, HistoryIcon, MenuIcon, SettingsIcon, UploadIcon } from "./components/icons.jsx";

const NAV = [
  { to: "/duties", label: "Assign Duty", hint: "Invigilators for each shift", Icon: DutyIcon, step: 1 },
  { to: "/control-sheets", label: "Control Sheets", hint: "Upload and review", Icon: UploadIcon, step: 2 },
  { to: "/generate", label: "Generate Documents", hint: "Fill details and download", Icon: DocumentsIcon, step: 3 },
  { to: "/history", label: "History", hint: "Previous exam days", Icon: HistoryIcon },
  { to: "/settings", label: "Settings", hint: "College, subjects, rooms, staff", Icon: SettingsIcon },
];

export default function App() {
  const { settings, logo, errors, reload } = useBrand();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname]);

  const portal = settings?.setupDone ? `${settings.shortName} · Exam Centre Portal` : "Exam Centre Portal";
  useEffect(() => { document.title = portal; }, [portal]);

  if (!settings) {
    return (
      <main className="setup">
        {errors.length ? <><Errors title="The portal could not be opened" errors={errors} /><button onClick={reload}>Try again</button></> : <p className="muted">Loading…</p>}
      </main>
    );
  }
  if (!settings.setupDone) return <Setup />;

  return (
    <div className={`app ${menuOpen ? "menu-open" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          {logo ? <img className="logo" src={logo} alt="" /> : <span className="logo">EC</span>}
          <div>
            <strong>{settings.shortName}</strong>
            <span>Exam Centre Portal</span>
          </div>
        </div>

        <nav aria-label="Main">
          <span className="nav-label">Workflow</span>
          {NAV.filter((n) => n.step).map((n) => <NavItem key={n.to} {...n} />)}
          <span className="nav-label">Records</span>
          {NAV.filter((n) => !n.step).map((n) => <NavItem key={n.to} {...n} />)}
        </nav>

        <div className="sidebar-foot">
          <strong>{settings.college}</strong>
          <span>{settings.place} · Centre No. {settings.centre}</span>
          <span>Sant Gadge Baba Amravati University</span>
        </div>
      </aside>

      <div className="content">
        <header className="mobile-bar">
          <button className="icon-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="Open menu"><MenuIcon /></button>
          <strong>{portal}</strong>
        </header>
        <div className="backdrop" onClick={() => setMenuOpen(false)} />
        <main>
          <Routes>
            <Route path="/" element={<Navigate to="/generate" replace />} />
            <Route path="/duties" element={<Duties />} />
            <Route path="/control-sheets" element={<ControlSheets />} />
            <Route path="/generate/:id?" element={<Generate />} />
            <Route path="/history" element={<History />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/masters" element={<Navigate to="/settings" replace />} />
            <Route path="*" element={<Navigate to="/generate" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function NavItem({ to, label, hint, Icon, step }) {
  return (
    <NavLink to={to} className="nav-item">
      <span className="nav-icon"><Icon /></span>
      <span className="nav-text">
        <span>{step && <em>Step {step} · </em>}{label}</span>
        <small>{hint}</small>
      </span>
    </NavLink>
  );
}

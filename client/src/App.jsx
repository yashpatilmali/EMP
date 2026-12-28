import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Generate from "./pages/Generate.jsx";
import ControlSheets from "./pages/ControlSheets.jsx";
import History from "./pages/History.jsx";
import Settings from "./pages/Settings.jsx";
import Duties from "./pages/Duties.jsx";
import { DocumentsIcon, DutyIcon, HistoryIcon, MenuIcon, SettingsIcon, UploadIcon } from "./components/icons.jsx";

const NAV = [
  { to: "/duties", label: "Assign Duty", hint: "Invigilators for each shift", Icon: DutyIcon, step: 1 },
  { to: "/control-sheets", label: "Control Sheets", hint: "Upload and review", Icon: UploadIcon, step: 2 },
  { to: "/generate", label: "Generate Documents", hint: "Fill details and download", Icon: DocumentsIcon, step: 3 },
  { to: "/history", label: "History", hint: "Previous exam days", Icon: HistoryIcon },
  { to: "/settings", label: "Settings", hint: "Subjects, rooms, staff", Icon: SettingsIcon },
];

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className={`app ${menuOpen ? "menu-open" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">EC</span>
          <div>
            <strong>Exam Centre</strong>
            <span>Document Portal</span>
          </div>
        </div>

        <nav aria-label="Main">
          <span className="nav-label">Workflow</span>
          {NAV.filter((n) => n.step).map((n) => <NavItem key={n.to} {...n} />)}
          <span className="nav-label">Records</span>
          {NAV.filter((n) => !n.step).map((n) => <NavItem key={n.to} {...n} />)}
        </nav>

        <div className="sidebar-foot">
          <strong>SSGMCE College of Engineering</strong>
          <span>Shegaon · Centre No. 0312</span>
          <span>Sant Gadge Baba Amravati University</span>
        </div>
      </aside>

      <div className="content">
        <header className="mobile-bar">
          <button className="icon-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="Open menu"><MenuIcon /></button>
          <strong>Exam Centre Portal</strong>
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

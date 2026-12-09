import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { IconCalendar, IconHome, IconMore, IconPlus, IconReceipt, IconUsers } from '../components/icons';
import { Toasts } from '../components/ui';
import { toast } from '../lib/events';
import { isSharedDevice, signOutAndErase, SHARED_IDLE_MINUTES } from '../sync/device';

const NAV = [
  { to: '/', label: 'Today', icon: <IconHome />, end: true },
  { to: '/calendar', label: 'Calendar', icon: <IconCalendar /> },
  { to: '/clients', label: 'Clients', icon: <IconUsers /> },
  { to: '/invoices', label: 'Money', icon: <IconReceipt /> },
  { to: '/more', label: 'More', icon: <IconMore /> },
];

const QUICK = [
  { label: '📅 New appointment / call-out', to: '/calendar/new' },
  { label: '⏱ Start timer at a client', to: '/work/start?kind=onsite' },
  { label: '🏠 Start off-site (home) work timer', to: '/work/start?kind=offsite' },
  { label: '👤 New client', to: '/clients/new' },
  { label: '🧾 New invoice', to: '/invoices/new' },
  { label: '🔎 Ask / search', to: '/search' },
];

export function Layout() {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const hideFab = loc.pathname.startsWith('/field/') || loc.pathname.endsWith('/new') || loc.pathname.endsWith('/edit');

  return (
    <div className="app">
      <nav className="bottomnav no-print">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
            {n.icon}
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="content-col">
        {isSharedDevice() ? (
          <div className="shared-banner no-print">
            <span>Shared computer: signs out when the browser closes or after {SHARED_IDLE_MINUTES} min idle</span>
            <button className="btn sm ghost" onClick={() => void signOutAndErase().catch((e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error'))}>
              Sign out now
            </button>
          </div>
        ) : null}
        <Outlet />
      </div>
      {open ? (
        <>
          <div className="scrim" onClick={() => setOpen(false)} />
          <div className="fab-menu">
            {QUICK.map((q) => (
              <button
                key={q.to}
                onClick={() => {
                  setOpen(false);
                  nav(q.to);
                }}
              >
                {q.label}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {hideFab ? null : (
        <button className="fab no-print" aria-label="Quick add" onClick={() => setOpen(!open)} style={open ? { transform: 'rotate(45deg)' } : undefined}>
          <IconPlus />
        </button>
      )}
      <Toasts />
    </div>
  );
}

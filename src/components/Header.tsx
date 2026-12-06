import { useEffect, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  FileSpreadsheet,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  PhoneCall,
  QrCode,
  Shield,
  Ticket,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import hotelLogoUrl from '../assets/hotel-cm-park-logo.jpg';
import { APP_CONFIG, EVENT_CONFIG } from '../lib/config';
import {
  AUTH_STATE_CHANGED_EVENT,
  authService,
  ROLE_PERMISSIONS,
  type AuthenticatedStaffActor,
} from '../services/authService';
import { demoRepository } from '../services/demoRepository';
import type { AppUserRole } from '../types/booking';

const ROLE_LABELS: Record<AppUserRole, string> = {
  admin: 'Admin / Owner',
  manager: 'Manager',
  gate_staff: 'Gate Staff',
};

export function Header() {
  const location = useLocation();
  const navigate = useNavigate();
  const [actor, setActor] = useState<AuthenticatedStaffActor | null>(() =>
    authService.getCurrentActor()
  );

  useEffect(() => {
    const syncActor = () => {
      setActor(authService.getCurrentActor());
    };
    syncActor();
    window.addEventListener(AUTH_STATE_CHANGED_EVENT, syncActor);
    window.addEventListener('storage', syncActor);
    return () => {
      window.removeEventListener(AUTH_STATE_CHANGED_EVENT, syncActor);
      window.removeEventListener('storage', syncActor);
    };
  }, [location.pathname]);

  const role: AppUserRole = actor?.role ?? 'admin';

  const navItems = [
    ...(ROLE_PERMISSIONS.canViewDashboardAndReports(role)
      ? [
          {
            to: '/',
            label: 'Dashboard',
            icon: LayoutDashboard,
            match: (p: string) => p === '/' || p.startsWith('/check-in'),
          },
        ]
      : []),
    {
      to: '/events',
      label: 'Events',
      icon: CalendarDays,
      match: (p: string) => p.startsWith('/events'),
    },
    ...(ROLE_PERMISSIONS.canManageBookings(role)
      ? [
          {
            to: '/booking',
            label: 'Bookings',
            icon: Ticket,
            match: (p: string) => p.startsWith('/booking'),
          },
        ]
      : []),
    ...(ROLE_PERMISSIONS.canManageLeads(role)
      ? [
          {
            to: '/leads',
            label: 'Potential Customers',
            icon: PhoneCall,
            match: (p: string) => p.startsWith('/leads'),
          },
        ]
      : []),
    {
      to: '/scanner',
      label: 'Gate Scanner',
      icon: QrCode,
      match: (p: string) => p.startsWith('/scanner'),
    },
    ...(ROLE_PERMISSIONS.canViewDashboardAndReports(role)
      ? [
          {
            to: '/reports',
            label: 'Reports',
            icon: FileSpreadsheet,
            match: (p: string) => p.startsWith('/reports'),
          },
        ]
      : []),
    ...(ROLE_PERMISSIONS.canManageStaff(role)
      ? [
          {
            to: '/staff',
            label: 'Staff',
            icon: Shield,
            match: (p: string) => p.startsWith('/staff'),
          },
        ]
      : []),
  ];

  const handleDemoRoleSwitch = (userId: string) => {
    demoRepository.setActiveDemoStaff(userId);
    const updated = authService.getCurrentActor();
    if (updated?.role === 'gate_staff' && location.pathname !== '/scanner') {
      navigate('/scanner');
    }
  };

  const handleSignOut = async () => {
    await authService.signOut();
    window.location.reload();
  };

  const demoStaff = !APP_CONFIG.isSupabaseConfigured ? demoRepository.getStaffList() : [];

  return (
    <header className="no-print border-b border-champagne/40 bg-gradient-to-r from-[#12070B] via-burgundy to-[#2C0B17] text-warmwhite shadow-md">
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
        <div className="flex flex-col gap-3">
          {/* Top Row: Official Hotel CM Park Logo + Brand Title + Active Staff Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link to="/" className="group flex items-center gap-3.5 focus:outline-none">
              <div className="flex h-16 shrink-0 items-center justify-center rounded-xl border border-champagne/70 bg-[#030303] p-1 shadow-sm transition-transform group-hover:scale-[1.02]">
                <img
                  src={hotelLogoUrl}
                  alt="Hotel CM Park official logo"
                  className="h-full w-auto object-contain"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-champagne">
                    {EVENT_CONFIG.hotelName}
                  </span>

                  {APP_CONFIG.isSupabaseConfigured ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-950/60 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                      <CheckCircle2 className="h-3 w-3" />
                      LIVE SUPABASE
                    </span>
                  ) : (
                    <span
                      data-testid="demo-mode-badge"
                      className="inline-flex items-center gap-1 rounded-full border border-champagne/60 bg-champagne/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-champagne-light"
                    >
                      <FlaskConical className="h-3 w-3" />
                      DEMO MODE
                    </span>
                  )}
                </div>

                <h1 className="font-display text-lg font-bold tracking-tight text-warmwhite sm:text-xl">
                  {EVENT_CONFIG.appTitle}
                </h1>

                <p className="mt-0.5 text-xs text-champagne-light/90">
                  {EVENT_CONFIG.hotelTagline}
                </p>
              </div>
            </Link>

            {/* Staff Identity / Demo Role Switcher */}
            <div className="flex items-center gap-2">
              {!APP_CONFIG.isSupabaseConfigured && demoStaff.length > 0 ? (
                <select
                  aria-label="Active demo staff role"
                  value={actor?.userId ?? demoStaff[0].user_id}
                  onChange={(e) => handleDemoRoleSwitch(e.target.value)}
                  className="rounded-xl border border-champagne/40 bg-black/35 px-3 py-2 text-xs font-semibold text-champagne-light focus:outline-none focus:ring-2 focus:ring-champagne/50"
                >
                  {demoStaff
                    .filter((s) => s.is_active)
                    .map((s) => (
                      <option key={s.user_id} value={s.user_id} className="text-charcoal">
                        {ROLE_LABELS[s.role]}: {s.full_name}
                      </option>
                    ))}
                </select>
              ) : actor ? (
                <div className="flex items-center gap-2 rounded-xl border border-champagne/30 bg-black/30 px-3 py-1.5 text-xs">
                  <div className="text-right">
                    <p className="font-bold text-warmwhite">{actor.fullName}</p>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-champagne">
                      {ROLE_LABELS[actor.role]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    title="Sign out"
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-warmwhite hover:bg-white/20"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {/* Bottom Row: Unclipped Responsive Navigation */}
          <nav
            aria-label="Primary event management navigation"
            className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-champagne/25 bg-black/30 p-1.5 backdrop-blur-sm"
          >
            {navItems.map(({ to, label, icon: Icon, match }) => {
              const active = match(location.pathname);
              return (
                <Link
                  key={to}
                  to={to}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all sm:px-3.5 sm:text-sm ${
                    active
                      ? 'bg-champagne text-charcoal shadow-sm'
                      : 'text-warmwhite/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
}

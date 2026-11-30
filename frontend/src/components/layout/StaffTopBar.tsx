import { Link } from 'react-router-dom';
import { LayoutDashboard, LogOut, Wrench } from 'lucide-react';
import { useAuth } from '../../features/auth/AuthContext';
import logoUrl from '../../assets/logo-solecraft.webp';

export function StaffTopBar({ active }: { active: 'admin' | 'workshop' }) {
  const { user, logout } = useAuth();

  return (
    <header className="sticky top-0 z-30 bg-workshop-bg/92 backdrop-blur-md border-b border-workshop-border">
      <div className="max-w-6xl mx-auto px-4 h-15 flex items-center justify-between gap-3">
        <Link
          to={user?.role === 'ADMIN' ? '/admin' : '/workshop'}
          className="flex items-center gap-3 shrink-0"
        >
          <img
            src={logoUrl}
            alt="SoleCraft Lab"
            className="h-9 w-auto object-contain"
          />
          <div className="hidden sm:flex flex-col border-l border-workshop-border pl-3">
            <span className="font-mono text-[10px] tracking-[0.14em] uppercase text-workshop-muted">
              {active === 'admin' ? 'OPERATIONAL DISPATCH' : 'WORKSHOP BENCH'}
            </span>
            <span className="text-xs font-semibold text-workshop-text leading-tight">
              SoleCraft Lab Bandung
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          {user?.role === 'ADMIN' && (
            <nav
              aria-label="Navigasi Panel"
              className="flex items-center bg-workshop-surface border border-workshop-border rounded-md p-0.5"
            >
              <Link
                to="/admin"
                className={`h-9 px-3 rounded-[4px] text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  active === 'admin'
                    ? 'bg-accent text-workshop-bg font-bold'
                    : 'text-workshop-muted hover:text-workshop-text'
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>Admin</span>
              </Link>
              <Link
                to="/workshop"
                className={`h-9 px-3 rounded-[4px] text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  active === 'workshop'
                    ? 'bg-accent text-workshop-bg font-bold'
                    : 'text-workshop-muted hover:text-workshop-text'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Bengkel</span>
              </Link>
            </nav>
          )}

          {user && (
            <div className="hidden md:flex flex-col items-end px-2 border-r border-workshop-border">
              <span className="text-xs font-semibold text-workshop-text leading-tight">
                {user.full_name}
              </span>
              <span className="font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-muted">
                {user.role === 'ADMIN' ? 'ADMIN' : 'TEKNISI'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={logout}
            title="Keluar"
            className="h-10 px-3 rounded-md bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border text-workshop-muted hover:text-workshop-text text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Keluar</span>
          </button>
        </div>
      </div>
    </header>
  );
}

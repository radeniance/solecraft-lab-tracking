import { Link } from 'react-router-dom';
import { LayoutDashboard, LogOut, Wrench } from 'lucide-react';
import { useAuth } from '../../features/auth/AuthContext';
import logoUrl from '../../assets/logo-solecraft.webp';

export function StaffTopBar({ active }: { active: 'admin' | 'workshop' }) {
  const { user, logout } = useAuth();

  return (
    <header className="sticky top-0 z-30 bg-workshop-bg/95 backdrop-blur border-b border-workshop-border">
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
        <Link
          to={user?.role === 'ADMIN' ? '/admin' : '/workshop'}
          className="flex items-center gap-2.5 shrink-0"
        >
          <img
            src={logoUrl}
            alt="SoleCraft Lab"
            className="h-10 w-auto object-contain"
          />
        </Link>

        <div className="flex items-center gap-2">
          {user?.role === 'ADMIN' && (
            <div className="flex items-center bg-workshop-surface border border-workshop-border rounded-xl p-1">
              <Link
                to="/admin"
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  active === 'admin'
                    ? 'bg-accent text-white'
                    : 'text-workshop-muted hover:text-workshop-text'
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Admin</span>
              </Link>
              <Link
                to="/workshop"
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  active === 'workshop'
                    ? 'bg-accent text-white'
                    : 'text-workshop-muted hover:text-workshop-text'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Bengkel</span>
              </Link>
            </div>
          )}

          {user && (
            <div className="hidden md:flex flex-col items-end mr-1">
              <span className="text-xs font-semibold text-workshop-text leading-tight">
                {user.full_name}
              </span>
              <span className="text-[10px] font-mono uppercase text-accent">
                {user.role === 'ADMIN' ? 'ADMIN' : 'TEKNISI'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={logout}
            title="Keluar"
            className="min-h-10 px-3 rounded-xl bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border text-workshop-muted hover:text-workshop-text text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Keluar</span>
          </button>
        </div>
      </div>
    </header>
  );
}

import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, Loader2, ShieldAlert, User } from 'lucide-react';
import { useAuth } from './AuthContext';
import logoUrl from '../../assets/logo-solecraft.webp';

export function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user) {
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/workshop'} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const loggedIn = await login(username.trim(), password);
      navigate(loggedIn.role === 'ADMIN' ? '/admin' : '/workshop', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-workshop-bg atelier-grid-bg flex flex-col justify-between px-4 py-8">
      <div className="max-w-md w-full mx-auto">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-workshop-muted hover:text-workshop-text transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Halaman Tracking Customer
        </Link>
      </div>

      <div className="w-full max-w-md mx-auto my-8">
        <div className="mb-7 space-y-3">
          <img
            src={logoUrl}
            alt="SoleCraft Lab"
            className="h-14 w-auto object-contain"
          />
          <div>
            <p className="font-mono text-[10px] tracking-[0.16em] uppercase text-workshop-muted">
              SOLECRAFT LAB BANDUNG // INTERNAL ACCESS
            </p>
            <h1 className="font-display text-2xl font-bold text-workshop-text tracking-tight mt-1">
              Masuk Portal Bengkel
            </h1>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-workshop-surface border border-workshop-border rounded-lg p-6 space-y-5"
        >
          {error && (
            <div className="flex items-start gap-2.5 rounded-md border-l-2 border-l-status-danger border border-status-danger/30 bg-status-danger/10 p-3.5 text-sm text-status-danger">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-workshop-muted">
              Username Staff
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-workshop-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin atau tech1"
                className="w-full h-12 pl-10 pr-4 rounded-md bg-workshop-elevated border border-workshop-border text-sm text-workshop-text placeholder:text-workshop-subtle focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-workshop-muted">
              Password
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-workshop-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password akun"
                className="w-full h-12 pl-10 pr-4 rounded-md bg-workshop-elevated border border-workshop-border text-sm text-workshop-text placeholder:text-workshop-subtle focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[52px] rounded-md bg-accent hover:bg-accent-hover active:scale-[0.99] disabled:opacity-60 text-workshop-bg font-display font-bold text-sm tracking-wide uppercase flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Memproses...
              </>
            ) : (
              'Masuk Sekarang'
            )}
          </button>
        </form>
      </div>

      <p className="text-center font-mono text-[10px] tracking-[0.12em] uppercase text-workshop-subtle">
        SoleCraft Lab Workshop Tracking System
      </p>
    </div>
  );
}

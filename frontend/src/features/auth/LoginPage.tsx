import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { KeyRound, Loader2, ShieldAlert, User } from 'lucide-react';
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
    <div className="min-h-screen bg-workshop-bg flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-md mx-auto">
        <div className="flex flex-col items-center mb-8">
          <Link to="/">
            <img
              src={logoUrl}
              alt="SoleCraft Lab"
              className="h-24 w-auto object-contain mb-3"
            />
          </Link>
          <span className="text-xs font-mono uppercase tracking-widest text-workshop-muted border border-workshop-border bg-workshop-surface px-3 py-1 rounded-full">
            Portal Internal Staff & Teknisi
          </span>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-workshop-surface border border-workshop-border rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5"
        >
          <div>
            <h1 className="font-display text-2xl font-bold text-workshop-text">
              Masuk ke Sistem
            </h1>
            <p className="text-sm text-workshop-muted mt-1">
              Gunakan akun Teknisi Workshop atau Admin SoleCraft Lab.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-status-danger/40 bg-status-danger/10 p-3.5 text-sm text-status-danger">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-workshop-muted">
              Username
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-workshop-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Contoh: tech1 atau admin"
                className="w-full min-h-12 pl-10 pr-4 rounded-xl bg-workshop-elevated border border-workshop-border text-workshop-text placeholder:text-workshop-muted/50 focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-workshop-muted">
              Password
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-workshop-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                className="w-full min-h-12 pl-10 pr-4 rounded-xl bg-workshop-elevated border border-workshop-border text-workshop-text placeholder:text-workshop-muted/50 focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-12 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Memproses...
              </>
            ) : (
              'Masuk Sekarang'
            )}
          </button>

          <div className="pt-3 border-t border-workshop-border text-center">
            <Link
              to="/"
              className="text-sm text-workshop-muted hover:text-workshop-text transition"
            >
              &larr; Kembali ke Halaman Cek Status Customer
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}

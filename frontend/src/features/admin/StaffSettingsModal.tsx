import React, { useEffect, useState } from 'react';
import { Hash, Loader2, Shield, UserPlus, Users, X } from 'lucide-react';
import { adminApi } from '../../api/client';
import { useAuth } from '../auth/AuthContext';
import type { Role, StaffUser } from '../../types';

interface StaffSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function StaffSettingsModal({ open, onClose }: StaffSettingsModalProps) {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [nextOrderCode, setNextOrderCode] = useState('');
  const [nextNumberInput, setNextNumberInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<Role>('TECHNICIAN');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    setFeedback(null);
    Promise.all([adminApi.listUsers(), adminApi.getOrderSequence()])
      .then(([uRes, seqRes]) => {
        setUsers(uRes.users);
        setNextOrderCode(seqRes.next_order_code);
        setNextNumberInput(String(seqRes.next_number));
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Gagal memuat pengaturan')
      )
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await adminApi.createUser({
        username: newUsername.trim(),
        full_name: newFullName.trim(),
        password: newPassword,
        role: newRole,
      });
      setUsers((prev) => [...prev, res.user]);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setFeedback(`Akun ${res.user.username} berhasil ditambahkan`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun');
    }
  };

  const handleToggleActive = async (target: StaffUser) => {
    if (currentUser && target.id === currentUser.id) return;
    setError(null);
    try {
      const res = await adminApi.updateUser(target.id, {
        is_active: !target.is_active,
      });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status akun');
    }
  };

  const handleUpdateSequence = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const num = Number(nextNumberInput);
    if (!Number.isInteger(num) || num < 1) {
      setError('Nomor urut harus berupa angka bulat positif');
      return;
    }
    try {
      const res = await adminApi.setOrderSequence(num);
      setNextOrderCode(res.next_order_code);
      setFeedback(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengatur nomor urut');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/82 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-workshop-surface border border-workshop-border rounded-lg my-auto max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-workshop-border">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-accent" />
            <h2 className="font-display text-lg font-bold text-workshop-text">
              Akun Staff &amp; Nomor Urut Nota
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 w-10 rounded-md bg-workshop-elevated hover:bg-workshop-border flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-6">
          {feedback && (
            <div className="rounded-md border-l-2 border-l-status-ready border border-status-ready/35 bg-status-ready/10 p-3 text-xs text-status-ready">
              {feedback}
            </div>
          )}
          {error && (
            <div className="rounded-md border-l-2 border-l-status-danger border border-status-danger/35 bg-status-danger/10 p-3 text-xs text-status-danger">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-accent" />
            </div>
          ) : (
            <>
              {/* Order Sequence Section */}
              <form
                onSubmit={handleUpdateSequence}
                className="rounded-md bg-workshop-elevated border border-workshop-border p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-workshop-muted flex items-center gap-1.5">
                    <Hash className="w-3.5 h-3.5 text-accent" />
                    Nomor Nota Otomatis Berikutnya
                  </span>
                  <span className="font-mono text-sm font-bold text-accent">
                    {nextOrderCode}
                  </span>
                </div>
                <p className="text-xs text-workshop-muted">
                  Sesuaikan angka awal agar menyambung dengan buku nota fisik SoleCraft Lab (hanya bisa dinaikkan untuk mencegah duplikasi).
                </p>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    value={nextNumberInput}
                    onChange={(e) => setNextNumberInput(e.target.value)}
                    className="flex-1 h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm font-mono text-workshop-text focus:outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    className="h-11 px-4 rounded-md bg-workshop-surface hover:bg-workshop-border border border-workshop-border text-xs font-semibold text-workshop-text cursor-pointer"
                  >
                    Simpan Nomor
                  </button>
                </div>
              </form>

              {/* Existing Staff List */}
              <div className="space-y-2.5">
                <h3 className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-workshop-muted">
                  Daftar Akun Staff ({users.length})
                </h3>
                <div className="divide-y divide-workshop-border rounded-md border border-workshop-border bg-workshop-elevated overflow-hidden">
                  {users.map((u) => {
                    const isSelf = currentUser?.id === u.id;
                    return (
                      <div
                        key={u.id}
                        className="p-3.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-workshop-text">
                            {u.full_name}{' '}
                            <span className="font-mono text-xs text-workshop-muted">
                              (@{u.username})
                            </span>
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded-[4px] bg-workshop-surface border border-workshop-border text-accent">
                              {u.role}
                            </span>
                            <span
                              className={`font-mono text-[11px] ${
                                u.is_active ? 'text-status-ready' : 'text-status-danger'
                              }`}
                            >
                              {u.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                        </div>

                        {isSelf ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em] px-2.5 py-1.5 rounded-[4px] bg-workshop-surface border border-workshop-border text-workshop-muted">
                            <Shield className="w-3 h-3 text-accent" />
                            Akun Anda
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="h-9 px-3 rounded-[4px] bg-workshop-surface hover:bg-workshop-border border border-workshop-border text-xs font-semibold text-workshop-muted hover:text-workshop-text cursor-pointer"
                          >
                            {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Add New Staff Form */}
              <form
                onSubmit={handleCreateUser}
                className="rounded-md bg-workshop-elevated border border-workshop-border p-4 space-y-3"
              >
                <h3 className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-workshop-muted flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-accent" />
                  Tambah Akun Teknisi / Admin Baru
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Username (contoh: tech3)"
                    className="h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Nama Lengkap"
                    className="h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Password (min. 6 karakter)"
                    className="h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                  />
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as Role)}
                    className="h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                  >
                    <option value="TECHNICIAN">TECHNICIAN (Teknisi Bengkel)</option>
                    <option value="ADMIN">ADMIN (Full Akses)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="h-11 px-5 rounded-md bg-accent hover:bg-accent-hover text-workshop-bg font-display text-xs font-bold uppercase tracking-wide cursor-pointer"
                >
                  Buat Akun Staff
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

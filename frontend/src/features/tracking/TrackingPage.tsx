import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  MessageCircle,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  ApiError,
  getCustomerToken,
  publicApi,
  setCustomerToken,
} from '../../api/client';
import type { ItemPhoto, OrderItem, PublicOrder } from '../../types';
import {
  formatDateTimeID,
  getServiceLabel,
  STAGE_LABELS,
} from '../../lib/formatters';
import { buildRevisionCapAdminWAUrl } from '../../lib/whatsappTemplates';
import { StageStepper } from '../../components/ui/StageStepper';
import { PhotoLightbox } from '../../components/ui/PhotoLightbox';
import logoUrl from '../../assets/logo-solecraft.webp';

export function TrackingPage() {
  const { orderCode: routeCode } = useParams<{ orderCode?: string }>();
  const navigate = useNavigate();

  const [orderCodeInput, setOrderCodeInput] = useState(
    routeCode ? routeCode.toUpperCase() : ''
  );
  const [phoneLast4Input, setPhoneLast4Input] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [loadingCached, setLoadingCached] = useState(false);
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [customerToken, setTokenState] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Per-item interactive approval/revision UI states
  const [confirmApproveId, setConfirmApproveId] = useState<number | null>(null);
  const [revisionOpenId, setRevisionOpenId] = useState<number | null>(null);
  const [revisionNote, setRevisionNote] = useState('');
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{
    photo: ItemPhoto;
    title: string;
  } | null>(null);

  // Auto-restore verified session from sessionStorage if customer reloads /track/SC-XXX
  useEffect(() => {
    if (!routeCode) return;
    const normalized = routeCode.trim().toUpperCase();
    setOrderCodeInput(normalized);

    const savedToken = getCustomerToken(normalized);
    if (!savedToken) return;

    setLoadingCached(true);
    publicApi
      .getOrder(normalized, savedToken)
      .then((res) => {
        setTokenState(savedToken);
        setOrder(res.order);
      })
      .catch(() => {
        setCustomerToken(normalized, null);
        setTokenState(null);
        setOrder(null);
      })
      .finally(() => setLoadingCached(false));
  }, [routeCode]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setActionFeedback(null);

    const normalizedCode = orderCodeInput.trim().toUpperCase();
    const cleanDigits = phoneLast4Input.replace(/\D/g, '');
    if (!normalizedCode || cleanDigits.length !== 4) {
      setError(
        'Masukkan kode order (contoh: SC-084) dan tepat 4 digit terakhir nomor WhatsApp.'
      );
      return;
    }

    setVerifying(true);
    try {
      const res = await publicApi.verifyOrder(normalizedCode, cleanDigits);
      setCustomerToken(res.order.order_code, res.token);
      setTokenState(res.token);
      setOrder(res.order);
      if (routeCode?.toUpperCase() !== res.order.order_code) {
        navigate(`/track/${res.order.order_code}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verifikasi gagal');
    } finally {
      setVerifying(false);
    }
  };

  const handleResetLookup = () => {
    if (order) {
      setCustomerToken(order.order_code, null);
    }
    setOrder(null);
    setTokenState(null);
    setPhoneLast4Input('');
    setActionFeedback(null);
    setError(null);
    navigate('/');
  };

  const handleApprove = async (item: OrderItem) => {
    if (!customerToken) return;
    setBusyItemId(item.id);
    setError(null);
    try {
      const res = await publicApi.approveItem(item.id, customerToken);
      setOrder(res.order);
      setConfirmApproveId(null);
      setActionFeedback(res.message);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleResetLookup();
      }
      setError(err instanceof Error ? err.message : 'Gagal menyetujui sketsa');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleRequestRevision = async (item: OrderItem) => {
    if (!customerToken) return;
    if (!revisionNote.trim()) {
      setError('Mohon tuliskan detail bagian warna/sketsa yang ingin direvisi.');
      return;
    }
    setBusyItemId(item.id);
    setError(null);
    try {
      const res = await publicApi.requestRevision(
        item.id,
        revisionNote.trim(),
        customerToken
      );
      setOrder(res.order);
      setRevisionOpenId(null);
      setRevisionNote('');
      setActionFeedback(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim permintaan revisi');
    } finally {
      setBusyItemId(null);
    }
  };

  return (
    <div className="min-h-screen bg-workshop-bg pb-16">
      <header className="sticky top-0 z-30 bg-workshop-bg/95 backdrop-blur border-b border-workshop-border">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <Link to="/" onClick={handleResetLookup} className="flex items-center gap-2.5">
            <img src={logoUrl} alt="SoleCraft Lab" className="h-10 w-auto object-contain" />
          </Link>
          <Link
            to="/login"
            className="min-h-10 px-3.5 rounded-xl bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted hover:text-workshop-text flex items-center"
          >
            Login Staff
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-6 sm:pt-10 space-y-6">
        {loadingCached ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-workshop-muted">
            <Loader2 className="w-8 h-8 animate-spin text-accent" />
            <p className="text-sm">Memuat status sepatu Anda...</p>
          </div>
        ) : !order ? (
          /* Public Lookup & 4-Digit Verification Card */
          <div className="max-w-md mx-auto space-y-6">
            <div className="text-center space-y-3">
              <img
                src={logoUrl}
                alt="SoleCraft Lab"
                className="h-24 w-auto mx-auto object-contain"
              />
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-workshop-text">
                Cek Progres &amp; Approval Sepatu
              </h1>
              <p className="text-sm text-workshop-muted">
                Pantau pengerjaan sepatu secara real-time tanpa perlu antre chat.
              </p>
            </div>

            <form
              onSubmit={handleVerify}
              className="bg-workshop-surface border border-workshop-border rounded-2xl p-6 shadow-2xl space-y-4"
            >
              {error && (
                <div className="rounded-xl border border-status-danger/40 bg-status-danger/10 p-3.5 text-xs sm:text-sm text-status-danger flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-workshop-muted mb-1.5">
                  Kode Order (Nota)
                </label>
                <input
                  type="text"
                  required
                  value={orderCodeInput}
                  onChange={(e) => setOrderCodeInput(e.target.value.toUpperCase())}
                  placeholder="Contoh: SC-084"
                  className="w-full min-h-12 px-4 rounded-xl bg-workshop-elevated border border-workshop-border font-mono text-base font-bold uppercase text-workshop-text placeholder:text-workshop-muted/50 focus:outline-none focus:border-accent"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-workshop-muted mb-1.5">
                  4 Digit Terakhir Nomor WhatsApp
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  required
                  value={phoneLast4Input}
                  onChange={(e) =>
                    setPhoneLast4Input(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder="Contoh: 7890"
                  className="w-full min-h-12 px-4 rounded-xl bg-workshop-elevated border border-workshop-border font-mono text-lg tracking-widest text-workshop-text placeholder:text-workshop-muted/50 placeholder:tracking-normal focus:outline-none focus:border-accent"
                />
                <p className="text-[11px] text-workshop-muted mt-1.5 flex items-center gap-1">
                  <Lock className="w-3 h-3 text-accent" />
                  Verifikasi ringan untuk menjaga privasi foto &amp; approval order Anda.
                </p>
              </div>

              <button
                type="submit"
                disabled={verifying}
                className="w-full min-h-12 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {verifying ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Memverifikasi...
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    Lihat Status Sepatu
                  </>
                )}
              </button>
            </form>
          </div>
        ) : (
          /* Verified Multi-Shoe Order View */
          <div className="space-y-5">
            {/* Order Summary Banner */}
            <div className="rounded-2xl bg-workshop-surface border border-workshop-border p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="text-xs uppercase tracking-widest text-workshop-muted">
                    Kode Order Terverifikasi
                  </span>
                  <div className="flex items-center gap-2.5 mt-0.5">
                    <h1 className="font-mono text-2xl font-bold text-accent">
                      {order.order_code}
                    </h1>
                    <span className="text-sm font-semibold text-workshop-text">
                      &bull; {order.customer_name}
                    </span>
                  </div>
                  <p className="text-xs text-workshop-muted mt-1">
                    Tanggal Masuk: {formatDateTimeID(order.created_at)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleResetLookup}
                  className="min-h-10 px-3.5 rounded-xl bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-xs font-semibold text-workshop-muted hover:text-workshop-text flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Cek Kode Lain
                </button>
              </div>

              {order.status === 'CANCELLED' ? (
                <div className="rounded-xl bg-status-danger/15 border border-status-danger/40 p-3.5 text-sm text-status-danger font-semibold">
                  Order ini telah dibatalkan
                  {order.cancel_reason ? ` (${order.cancel_reason})` : ''}.
                </div>
              ) : (
                <div className="rounded-xl bg-workshop-elevated border border-workshop-border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-sm font-bold text-workshop-text">
                    Progres Keseluruhan:{' '}
                    <span className="text-status-ready">
                      {order.summary.ready_for_pickup + order.summary.picked_up}/{order.summary.total_items}{' '}
                      Sepatu Siap Ambil
                    </span>
                  </span>
                  {order.summary.waiting_approval > 0 && (
                    <span className="text-xs font-bold px-3 py-1 rounded-full bg-accent text-white animate-pulse">
                      {order.summary.waiting_approval} Sepatu Menunggu Approval Anda!
                    </span>
                  )}
                </div>
              )}
            </div>

            {actionFeedback && (
              <div className="rounded-xl border border-status-ready/40 bg-status-ready/10 p-4 text-sm text-status-ready flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>{actionFeedback}</span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-status-danger/40 bg-status-danger/10 p-4 text-sm text-status-danger flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Individual Shoe Cards */}
            <div className="space-y-5">
              {order.items.map((item) => {
                const maxRev = item.max_revisions ?? 2;
                const remainingRevisions = Math.max(0, maxRev - item.revision_count);
                const sketchPhotos =
                  item.photos?.filter((p) => p.stage === 'SKETCH_BASECOAT') || [];
                const latestSketchPhoto = sketchPhotos[0] || item.photos?.[0] || null;
                const isWaitingApproval =
                  order.status === 'ACTIVE' &&
                  item.current_stage === 'SKETCH_BASECOAT' &&
                  item.approval_status === 'WAITING_APPROVAL';
                const isBusy = busyItemId === item.id;

                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border p-5 space-y-5 ${
                      isWaitingApproval
                        ? 'bg-workshop-surface border-accent shadow-xl shadow-accent/10'
                        : 'bg-workshop-surface border-workshop-border'
                    }`}
                  >
                    {/* Shoe Card Header */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-mono uppercase text-workshop-muted">
                          Sepatu #{item.item_index} &bull; {item.workflow_type}
                        </span>
                        <h2 className="font-display text-xl font-bold text-workshop-text mt-0.5">
                          {item.shoe_brand_model}
                        </h2>
                        <p className="text-xs text-workshop-muted mt-0.5">
                          Ukuran <span className="text-workshop-text">{item.shoe_size}</span>{' '}
                          &bull; Warna Awal:{' '}
                          <span className="text-workshop-text">{item.initial_color}</span>
                        </p>
                      </div>

                      <span
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          item.current_stage === 'READY_FOR_PICKUP' ||
                          item.current_stage === 'PICKED_UP'
                            ? 'bg-status-ready/15 text-status-ready border-status-ready/40'
                            : 'bg-workshop-elevated text-accent border-workshop-border'
                        }`}
                      >
                        {STAGE_LABELS[item.current_stage]}
                      </span>
                    </div>

                    {/* Services & Notes */}
                    <div className="flex flex-wrap gap-1.5">
                      {item.services.map((svc) => (
                        <span
                          key={svc}
                          className="text-xs px-2.5 py-1 rounded-lg bg-workshop-elevated border border-workshop-border text-workshop-text"
                        >
                          {getServiceLabel(svc)}
                        </span>
                      ))}
                    </div>

                    {item.special_notes && (
                      <div className="rounded-xl bg-workshop-elevated border border-workshop-border p-3 text-xs text-workshop-muted">
                        <strong className="text-workshop-text">Catatan Order:</strong>{' '}
                        {item.special_notes}
                      </div>
                    )}

                    {/* MANDATORY APPROVAL GATE UI */}
                    {isWaitingApproval && (
                      <div className="rounded-2xl bg-workshop-elevated border border-accent/60 p-4 sm:p-5 space-y-4">
                        <div className="space-y-1">
                          <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-accent text-white">
                            Konfirmasi Diperlukan
                          </span>
                          <h3 className="font-display text-lg font-bold text-workshop-text pt-1">
                            Cek Hasil Sketsa / Cat Dasar Sebelum Finishing
                          </h3>
                          <p className="text-xs text-workshop-muted">
                            Periksa foto warna dan detail sketsa di bawah ini. Tahap pelapisan akhir (Finishing) baru akan dikerjakan setelah Anda klik Setuju.
                          </p>
                        </div>

                        {latestSketchPhoto && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                photo: latestSketchPhoto,
                                title: `${order.order_code} — ${item.shoe_brand_model}`,
                              })
                            }
                            className="w-full rounded-xl overflow-hidden border border-workshop-border bg-black block cursor-pointer group"
                          >
                            <img
                              src={latestSketchPhoto.public_url}
                              alt="Foto Sketsa / Cat Dasar"
                              className="w-full max-h-80 object-contain mx-auto group-hover:scale-[1.01] transition"
                            />
                            <span className="block py-2 text-center text-[11px] text-workshop-muted bg-workshop-surface border-t border-workshop-border">
                              Ketuk foto untuk memperbesar layar penuh
                            </span>
                          </button>
                        )}

                        {/* Confirmation Guard for Approve */}
                        {confirmApproveId === item.id ? (
                          <div className="rounded-xl bg-workshop-surface border border-accent p-4 space-y-3">
                            <p className="text-xs sm:text-sm text-workshop-text font-medium">
                              Apakah Anda yakin warna &amp; sketsa sudah sesuai? Persetujuan akan dikunci permanen dan teknisi segera lanjut ke tahap <strong>Finishing</strong>.
                            </p>
                            <div className="flex flex-col sm:flex-row gap-2.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApprove(item)}
                                className="flex-1 min-h-12 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                              >
                                {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                                <span>Ya, Kunci Approval &amp; Lanjut Finishing</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmApproveId(null)}
                                className="min-h-12 px-4 rounded-xl bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted cursor-pointer"
                              >
                                Kembali
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRevisionOpenId(null);
                                setConfirmApproveId(item.id);
                              }}
                              className="w-full min-h-12 rounded-xl bg-accent hover:bg-accent-hover text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-accent/20 cursor-pointer"
                            >
                              <ShieldCheck className="w-5 h-5" />
                              <span>Setuju, Lanjut Finishing</span>
                            </button>

                            {/* 2x Revision Cap Enforcement */}
                            {remainingRevisions > 0 ? (
                              revisionOpenId === item.id ? (
                                <div className="rounded-xl bg-workshop-surface border border-workshop-border p-4 space-y-3">
                                  <label className="block text-xs font-semibold text-workshop-text">
                                    Tuliskan bagian yang ingin direvisi (Kuota revisi tersisa:{' '}
                                    {remainingRevisions}x):
                                  </label>
                                  <textarea
                                    rows={3}
                                    value={revisionNote}
                                    onChange={(e) => setRevisionNote(e.target.value)}
                                    placeholder="Contoh: Warna biru navy pada bagian swoosh mohon dibuat sedikit lebih gelap..."
                                    className="w-full p-3 rounded-xl bg-workshop-elevated border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                                  />
                                  <div className="flex flex-col sm:flex-row gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleRequestRevision(item)}
                                      className="flex-1 min-h-11 rounded-xl bg-status-danger hover:opacity-90 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                      {isBusy && (
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                      )}
                                      <span>Kirim Permintaan Revisi</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevisionOpenId(null);
                                        setRevisionNote('');
                                      }}
                                      className="min-h-11 px-4 rounded-xl bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmApproveId(null);
                                    setRevisionOpenId(item.id);
                                  }}
                                  className="w-full min-h-12 rounded-xl bg-workshop-surface hover:bg-workshop-border border border-workshop-border text-workshop-text font-semibold text-sm cursor-pointer"
                                >
                                  Minta Revisi (Sisa kuota sistem: {remainingRevisions}x)
                                </button>
                              )
                            ) : (
                              <div className="rounded-xl bg-status-waiting/10 border border-status-waiting/40 p-4 space-y-3">
                                <p className="text-xs sm:text-sm text-status-waiting font-semibold">
                                  Batas revisi di sistem (maks. 2x) sudah tercapai. Hubungi Admin untuk revisi lanjutan.
                                </p>
                                <a
                                  href={buildRevisionCapAdminWAUrl(
                                    order.order_code,
                                    item.shoe_brand_model
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full min-h-11 rounded-xl bg-workshop-surface hover:bg-workshop-border border border-status-waiting/50 text-workshop-text font-bold text-xs sm:text-sm flex items-center justify-center gap-2"
                                >
                                  <MessageCircle className="w-4 h-4 text-status-ready" />
                                  <span>Hubungi Admin SoleCraft Lab via WhatsApp</span>
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Status Notice if Revision is in Progress */}
                    {item.approval_status === 'REVISION_REQUESTED' && (
                      <div className="rounded-xl bg-status-danger/10 border border-status-danger/40 p-4 space-y-1">
                        <p className="text-xs font-bold text-status-danger uppercase">
                          Revisi #{item.revision_count}/2 Sedang Dikerjakan Teknisi
                        </p>
                        {item.latest_revision_note && (
                          <p className="text-sm text-workshop-text">
                            Catatan Anda: &ldquo;{item.latest_revision_note}&rdquo;
                          </p>
                        )}
                      </div>
                    )}

                    {/* Immutable Approved Stamp */}
                    {item.approval_status === 'APPROVED' && (
                      <div className="rounded-xl bg-status-ready/10 border border-status-ready/40 p-3.5 flex items-center gap-2.5 text-xs sm:text-sm text-status-ready font-semibold">
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>
                          Sketsa / Cat Dasar disetujui pada{' '}
                          {formatDateTimeID(item.approved_at)}
                        </span>
                      </div>
                    )}

                    {/* Timeline & Photo Gallery */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-workshop-border">
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-workshop-muted mb-3">
                          Timeline Pengerjaan
                        </h3>
                        <StageStepper
                          workflowType={item.workflow_type}
                          currentStage={item.current_stage}
                          approvalStatus={item.approval_status}
                          stageLogs={item.stage_logs}
                        />
                      </div>

                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-workshop-muted mb-3">
                          Dokumentasi Foto ({item.photos?.length || 0})
                        </h3>
                        {item.photos && item.photos.length > 0 ? (
                          <div className="grid grid-cols-3 gap-2">
                            {item.photos.map((photo) => (
                              <button
                                key={photo.id}
                                type="button"
                                onClick={() =>
                                  setLightbox({
                                    photo,
                                    title: `${order.order_code} — ${item.shoe_brand_model}`,
                                  })
                                }
                                className="aspect-square rounded-xl overflow-hidden border border-workshop-border bg-black relative group cursor-pointer"
                              >
                                <img
                                  src={photo.public_url}
                                  alt={STAGE_LABELS[photo.stage]}
                                  loading="lazy"
                                  className="w-full h-full object-cover group-hover:scale-105 transition"
                                />
                                <span className="absolute inset-x-0 bottom-0 bg-black/75 text-[10px] text-white px-1 py-0.5 truncate">
                                  {STAGE_LABELS[photo.stage]}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-workshop-muted">
                            Foto progres akan muncul otomatis saat teknisi mengunggah dokumentasi.
                          </p>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </main>

      <PhotoLightbox
        photo={lightbox?.photo || null}
        shoeTitle={lightbox?.title}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}

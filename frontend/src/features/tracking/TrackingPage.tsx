import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  Maximize2,
  MessageCircle,
  Pencil,
  Search,
  X,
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
  getStageLabel,
} from '../../lib/formatters';
import { buildRevisionCapAdminWAUrl } from '../../lib/whatsappTemplates';
import { StageStepper } from '../../components/ui/StageStepper';
import { PhotoLightbox } from '../../components/ui/PhotoLightbox';
import { SafePhoto } from '../../components/ui/SafePhoto';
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
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Interactive approval / revision drawer states
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [revisionSheetOpen, setRevisionSheetOpen] = useState(false);
  const [revisionNote, setRevisionNote] = useState('');
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{
    photo: ItemPhoto;
    title: string;
  } | null>(null);

  // Auto-select priority shoe (waiting approval first, else first shoe)
  useEffect(() => {
    if (!order || order.items.length === 0) {
      setSelectedItemId(null);
      return;
    }
    const stillExists = order.items.some((i) => i.id === selectedItemId);
    if (stillExists) return;
    const priority =
      order.items.find(
        (i) =>
          i.current_stage === 'SKETCH_BASECOAT' &&
          i.approval_status === 'WAITING_APPROVAL'
      ) || order.items[0];
    setSelectedItemId(priority.id);
  }, [order, selectedItemId]);

  // Restore verified session from sessionStorage when refreshing /track/SC-XXX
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
      setSelectedItemId(null);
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
    setSelectedItemId(null);
    setPhoneLast4Input('');
    setConfirmApproveOpen(false);
    setRevisionSheetOpen(false);
    setRevisionNote('');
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
      setConfirmApproveOpen(false);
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
      setError('Mohon tuliskan detail bagian warna atau sketsa yang ingin direvisi.');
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
      setRevisionSheetOpen(false);
      setRevisionNote('');
      setActionFeedback(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim permintaan revisi');
    } finally {
      setBusyItemId(null);
    }
  };

  const activeItem =
    order?.items.find((i) => i.id === selectedItemId) || order?.items[0] || null;

  const isWaitingApproval =
    !!order &&
    order.status === 'ACTIVE' &&
    !!activeItem &&
    activeItem.current_stage === 'SKETCH_BASECOAT' &&
    activeItem.approval_status === 'WAITING_APPROVAL';

  const maxRev = activeItem?.max_revisions ?? 2;
  const remainingRevisions = activeItem
    ? Math.max(0, maxRev - activeItem.revision_count)
    : 0;

  const activePhotos = activeItem?.photos || [];
  const featuredPhoto =
    activePhotos.find((p) => p.stage === 'SKETCH_BASECOAT') ||
    activePhotos[0] ||
    null;

  return (
    <div className="min-h-screen bg-workshop-bg text-workshop-text">
      {/* Minimal Calm Header */}
      <header className="sticky top-0 z-30 bg-workshop-bg/92 backdrop-blur-md border-b border-workshop-border">
        <div className="max-w-lg mx-auto px-4 h-15 flex items-center justify-between gap-3">
          <Link
            to="/"
            onClick={() => {
              if (order) handleResetLookup();
            }}
            className="flex items-center gap-2.5"
          >
            <img
              src={logoUrl}
              alt="SoleCraft Lab"
              className="h-9 w-auto object-contain"
            />
          </Link>

          {order ? (
            <button
              type="button"
              onClick={handleResetLookup}
              className="text-xs font-medium text-workshop-muted hover:text-workshop-text py-2 px-2 transition-colors cursor-pointer"
            >
              Cek Lain
            </button>
          ) : (
            <Link
              to="/login"
              className="text-xs font-medium text-workshop-muted hover:text-workshop-text py-2 px-2 transition-colors"
            >
              Login Staff
            </Link>
          )}
        </div>
      </header>

      <main
        className={`max-w-lg mx-auto px-4 ${
          isWaitingApproval ? 'pb-48' : 'pb-16'
        }`}
      >
        {loadingCached ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-workshop-muted">
            <Loader2 className="w-7 h-7 animate-spin text-accent" />
            <p className="text-sm">Memuat status tiket order...</p>
          </div>
        ) : !order ? (
          /* Public Lookup — Clean Workshop Claim Terminal */
          <div className="pt-8 sm:pt-12 space-y-7">
            <div className="space-y-2.5">
              <p className="font-mono text-[10px] tracking-[0.16em] uppercase text-accent">
                BANDUNG WORKSHOP // LIVE TRACKER
              </p>
              <h1 className="font-display text-3xl font-bold tracking-tight text-workshop-text leading-tight">
                Lacak Progres &amp; Approval Sepatu
              </h1>
              <p className="text-[15px] text-workshop-muted leading-relaxed">
                Masukkan kode nota dan 4 digit terakhir nomor WhatsApp untuk melihat foto progres serta konfirmasi warna.
              </p>
            </div>

            <form
              onSubmit={handleVerify}
              className="bg-workshop-surface border border-workshop-border rounded-lg p-5 sm:p-6 space-y-5"
            >
              {error && (
                <div className="rounded-md border-l-2 border-l-status-danger border border-status-danger/30 bg-status-danger/10 p-3.5 text-sm text-status-danger flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-workshop-muted">
                  Kode Order (Nota)
                </label>
                <input
                  type="text"
                  required
                  value={orderCodeInput}
                  onChange={(e) => setOrderCodeInput(e.target.value.toUpperCase())}
                  placeholder="SC-084"
                  className="w-full h-13 px-4 rounded-md bg-workshop-elevated border border-workshop-border font-mono text-lg font-bold uppercase tracking-wider text-workshop-text placeholder:text-workshop-subtle focus:outline-none focus:border-accent"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-workshop-muted">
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
                  placeholder="5432"
                  className="w-full h-13 px-4 rounded-md bg-workshop-elevated border border-workshop-border font-mono text-xl font-bold tracking-[0.35em] text-workshop-text placeholder:text-workshop-subtle placeholder:tracking-normal focus:outline-none focus:border-accent"
                />
                <p className="text-xs text-workshop-subtle pt-0.5 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  Verifikasi ringan untuk menjaga privasi foto dan approval order Anda.
                </p>
              </div>

              <button
                type="submit"
                disabled={verifying}
                className="w-full min-h-[52px] rounded-md bg-accent hover:bg-accent-hover active:scale-[0.99] disabled:opacity-60 text-workshop-bg font-display font-bold text-sm tracking-wide uppercase flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {verifying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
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
          /* Verified Claim Ticket + Editorial Atelier + Thumb-Zone Dock */
          <div className="pt-5 space-y-6">
            {/* Digital Claim Ticket Header */}
            <section className="space-y-4">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-workshop-subtle">
                    NOMOR KLAIM TIKET
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <h1 className="font-display text-3xl font-bold tracking-tight text-workshop-text">
                      {order.order_code}
                    </h1>
                    {order.summary.waiting_approval > 0 && (
                      <span className="w-2 h-2 rounded-full bg-status-waiting" />
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-workshop-text">
                    {order.customer_name}
                  </p>
                  <p className="font-mono text-[11px] text-workshop-muted">
                    {formatDateTimeID(order.created_at)}
                  </p>
                </div>
              </div>

              <div className="ticket-perforation" />

              {order.status === 'CANCELLED' ? (
                <div className="rounded-md border-l-2 border-l-status-danger bg-status-danger/10 px-4 py-3 text-sm text-status-danger font-medium">
                  Order ini telah dibatalkan
                  {order.cancel_reason ? ` (${order.cancel_reason})` : ''}.
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 text-workshop-muted">
                    <span className="w-2 h-2 rounded-full bg-status-ready" />
                    {order.summary.total_items > 0 &&
                    order.summary.picked_up === order.summary.total_items ? (
                      <>
                        <span className="text-status-ready font-semibold">
                          Semua sepatu ({order.summary.picked_up}/{order.summary.total_items})
                        </span>{' '}
                        telah diambil
                      </>
                    ) : order.summary.picked_up > 0 ? (
                      <>
                        <span className="text-workshop-text font-semibold">
                          {order.summary.ready_for_pickup} siap diambil
                        </span>{' '}
                        · {order.summary.picked_up} dari {order.summary.total_items} sudah diambil
                      </>
                    ) : (
                      <>
                        <span className="text-workshop-text font-semibold">
                          {order.summary.ready_for_pickup} dari {order.summary.total_items}
                        </span>{' '}
                        pasang sepatu siap diambil
                      </>
                    )}
                  </span>
                  {order.summary.waiting_approval > 0 && (
                    <span className="font-mono text-[10px] font-bold tracking-[0.08em] uppercase text-status-waiting">
                      Perlu Approval
                    </span>
                  )}
                </div>
              )}
            </section>

            {/* Horizontal Multi-Shoe Switcher (Zero Vertical Scroll Fatigue) */}
            {order.items.length > 1 && (
              <div
                role="tablist"
                aria-label="Pilih sepatu dalam order"
                className="flex items-center gap-1.5 bg-workshop-surface p-1 rounded-lg border border-workshop-border overflow-x-auto no-scrollbar"
              >
                {order.items.map((item) => {
                  const selected = activeItem?.id === item.id;
                  const dotClass =
                    item.current_stage === 'READY_FOR_PICKUP' ||
                    item.current_stage === 'PICKED_UP'
                      ? 'bg-status-ready'
                      : item.approval_status === 'REVISION_REQUESTED'
                        ? 'bg-status-danger'
                        : item.approval_status === 'WAITING_APPROVAL'
                          ? 'bg-status-waiting'
                          : 'bg-workshop-subtle';
                  return (
                    <button
                      key={item.id}
                      role="tab"
                      aria-selected={selected}
                      type="button"
                      onClick={() => {
                        setSelectedItemId(item.id);
                        setConfirmApproveOpen(false);
                        setRevisionSheetOpen(false);
                      }}
                      className={`flex-1 min-h-11 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                        selected
                          ? 'bg-workshop-elevated text-workshop-text border border-workshop-border'
                          : 'text-workshop-muted hover:text-workshop-text border border-transparent'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
                      <span className="truncate max-w-[140px]">
                        {item.item_index}. {item.shoe_brand_model}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Status Banners */}
            {actionFeedback && (
              <div className="rounded-md border-l-2 border-l-status-ready bg-status-ready/10 px-4 py-3 text-sm text-status-ready flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{actionFeedback}</span>
              </div>
            )}

            {error && (
              <div className="rounded-md border-l-2 border-l-status-danger bg-status-danger/10 px-4 py-3 text-sm text-status-danger flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Selected Shoe View */}
            {activeItem && (
              <article className="space-y-6">
                {/* Approval Waiting Status Callout */}
                {isWaitingApproval && (
                  <div className="rounded-md bg-workshop-surface border-l-2 border-l-status-waiting px-4 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-mono text-[10px] font-bold tracking-[0.12em] uppercase text-status-waiting">
                        PERSETUJUAN DIPERLUKAN
                      </p>
                      <p className="text-sm text-workshop-text mt-0.5">
                        Foto Sketsa / Cat Dasar siap Anda tinjau sebelum tahap Finishing.
                      </p>
                    </div>
                  </div>
                )}

                {activeItem.approval_status === 'REVISION_REQUESTED' && (
                  <div className="rounded-md bg-workshop-surface border-l-2 border-l-status-danger px-4 py-3.5 space-y-1">
                    <p className="font-mono text-[10px] font-bold tracking-[0.12em] uppercase text-status-danger">
                      REVISI #{activeItem.revision_count}/2 SEDANG DIKERJAKAN
                    </p>
                    {activeItem.latest_revision_note && (
                      <p className="text-sm text-workshop-text">
                        &ldquo;{activeItem.latest_revision_note}&rdquo;
                      </p>
                    )}
                  </div>
                )}

                {activeItem.approval_status === 'APPROVED' && (
                  <div className="rounded-md bg-workshop-surface border-l-2 border-l-status-ready px-4 py-3 flex items-center gap-2.5 text-sm text-status-ready">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Sketsa disetujui pada {formatDateTimeID(activeItem.approved_at)}
                    </span>
                  </div>
                )}

                {/* Dominant Studio Photo Inspection Frame */}
                {featuredPhoto && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setLightbox({
                          photo: featuredPhoto,
                          title: `${order.order_code} · ${activeItem.shoe_brand_model}`,
                        })
                      }
                      className="relative w-full aspect-[4/3] rounded-lg overflow-hidden bg-workshop-surface block group cursor-pointer"
                    >
                      <SafePhoto
                        src={featuredPhoto.public_url}
                        alt={getStageLabel(featuredPhoto.stage, activeItem.services)}
                        variant="featured"
                        className="w-full h-full object-cover group-hover:scale-[1.01] transition-transform duration-300"
                      />
                      <span className="absolute top-3 right-3 h-9 w-9 rounded-md bg-black/65 backdrop-blur-sm text-workshop-text flex items-center justify-center">
                        <Maximize2 className="w-4 h-4" />
                      </span>
                      <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-[4px] bg-black/72 backdrop-blur-sm font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-text flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                        {getStageLabel(featuredPhoto.stage, activeItem.services)}
                      </span>
                    </button>

                    {activePhotos.length > 1 && (
                      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                        {activePhotos.map((photo) => (
                          <button
                            key={photo.id}
                            type="button"
                            onClick={() =>
                              setLightbox({
                                photo,
                                title: `${order.order_code} · ${activeItem.shoe_brand_model}`,
                              })
                            }
                            className="w-16 h-16 rounded-md overflow-hidden bg-workshop-surface border border-workshop-border shrink-0 cursor-pointer"
                          >
                            <SafePhoto
                              src={photo.public_url}
                              alt={getStageLabel(photo.stage, activeItem.services)}
                              loading="lazy"
                              variant="thumbnail"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Shoe Title + Crisp Hairline 3-Column Spec Grid */}
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-2xl font-bold tracking-tight text-workshop-text">
                        {activeItem.shoe_brand_model}
                      </h2>
                      <p className="text-sm text-workshop-muted mt-0.5">
                        {activeItem.services.map(getServiceLabel).join(' · ')}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] font-bold tracking-[0.1em] uppercase px-2 py-1 rounded-[4px] bg-workshop-surface border border-workshop-border text-workshop-muted shrink-0">
                      {activeItem.workflow_type}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-workshop-border rounded-md bg-workshop-surface border border-workshop-border">
                    <div className="p-3">
                      <p className="font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-subtle">
                        UKURAN
                      </p>
                      <p className="text-sm font-semibold text-workshop-text mt-0.5">
                        {activeItem.shoe_size}
                      </p>
                    </div>
                    <div className="p-3">
                      <p className="font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-subtle">
                        WARNA ASLI
                      </p>
                      <p className="text-sm font-semibold text-workshop-text mt-0.5 truncate">
                        {activeItem.initial_color}
                      </p>
                    </div>
                    <div className="p-3">
                      <p className="font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-subtle">
                        STATUS
                      </p>
                      <p className="text-sm font-semibold text-accent mt-0.5 truncate">
                        {getStageLabel(activeItem.current_stage, activeItem.services)}
                      </p>
                    </div>
                  </div>

                  {/* Compact Segmented Progress Bar */}
                  <StageStepper
                    workflowType={activeItem.workflow_type}
                    currentStage={activeItem.current_stage}
                    approvalStatus={activeItem.approval_status}
                    services={activeItem.services}
                    compact
                  />
                </div>

                {/* Special Notes */}
                {activeItem.special_notes && (
                  <div className="rounded-md bg-workshop-surface px-4 py-3.5 space-y-1">
                    <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-workshop-subtle">
                      CATATAN KHUSUS ORDER
                    </p>
                    <p className="text-sm text-workshop-text leading-relaxed">
                      {activeItem.special_notes}
                    </p>
                  </div>
                )}

                {/* Formal Workshop Sign-Off Explanation when Awaiting Approval */}
                {isWaitingApproval && (
                  <div className="rounded-md bg-workshop-surface border border-workshop-border p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-bold tracking-[0.12em] uppercase text-accent">
                        /// LEMBAR PERSETUJUAN KUSTOM
                      </span>
                      <span className="font-mono text-[10px] text-workshop-subtle">
                        REVISI {activeItem.revision_count}/{maxRev}
                      </span>
                    </div>
                    <p className="text-sm text-workshop-muted leading-relaxed">
                      Pengecatan finishing dan lapisan pelindung baru akan dimulai setelah Anda menyetujui foto Sketsa / Cat Dasar di atas.
                    </p>
                  </div>
                )}

                {/* Clean Vertical Stage Timeline */}
                <div className="pt-2 space-y-4">
                  <p className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-workshop-subtle">
                    RIWAYAT PENGERJAAN STUDIO
                  </p>
                  <StageStepper
                    workflowType={activeItem.workflow_type}
                    currentStage={activeItem.current_stage}
                    approvalStatus={activeItem.approval_status}
                    services={activeItem.services}
                    stageLogs={activeItem.stage_logs}
                  />
                </div>

                {/* Other Shoes Summary Strip if Multi-Shoe Order */}
                {order.items.length > 1 && (
                  <div className="pt-2 space-y-2">
                    <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-workshop-subtle">
                      SEPATU LAIN DALAM NOTA INI
                    </p>
                    <div className="divide-y divide-workshop-border rounded-md bg-workshop-surface border border-workshop-border">
                      {order.items
                        .filter((other) => other.id !== activeItem.id)
                        .map((other) => (
                          <button
                            key={other.id}
                            type="button"
                            onClick={() => {
                              setSelectedItemId(other.id);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-workshop-elevated transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-workshop-text truncate">
                                #{other.item_index} {other.shoe_brand_model}
                              </p>
                              <p className="text-xs text-workshop-muted truncate">
                                {other.services.map(getServiceLabel).join(', ')}
                              </p>
                            </div>
                            <span
                              className={`font-mono text-[11px] font-semibold shrink-0 ${
                                other.current_stage === 'READY_FOR_PICKUP' ||
                                other.current_stage === 'PICKED_UP'
                                  ? 'text-status-ready'
                                  : other.approval_status === 'WAITING_APPROVAL'
                                    ? 'text-status-waiting'
                                    : 'text-workshop-muted'
                              }`}
                            >
                              {getStageLabel(other.current_stage, other.services)} &rarr;
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </article>
            )}
          </div>
        )}
      </main>

      {/* Fixed Bottom Ergonomic Thumb-Zone Approval Dock */}
      {isWaitingApproval && activeItem && order && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-workshop-surface/96 backdrop-blur-md border-t border-workshop-border">
          <div className="max-w-lg mx-auto px-4 py-3.5 space-y-2.5">
            {confirmApproveOpen ? (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-workshop-text leading-relaxed">
                  Kunci persetujuan untuk <strong>{activeItem.shoe_brand_model}</strong>? Setelah disetujui, teknisi segera masuk tahap <strong>Finishing</strong>.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyItemId === activeItem.id}
                    onClick={() => handleApprove(activeItem)}
                    className="flex-1 min-h-[52px] rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {busyItemId === activeItem.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4 stroke-[2.5]" />
                    )}
                    <span>Ya, Kunci &amp; Finishing</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyItemId === activeItem.id}
                    onClick={() => setConfirmApproveOpen(false)}
                    className="min-h-[52px] px-4 rounded-md bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted hover:text-workshop-text cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyItemId === activeItem.id}
                  onClick={() => {
                    setRevisionSheetOpen(false);
                    setConfirmApproveOpen(true);
                  }}
                  className="w-full min-h-[52px] rounded-md bg-accent hover:bg-accent-hover active:scale-[0.99] text-workshop-bg font-display font-bold text-sm tracking-wide uppercase flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>Setuju, Lanjut Finishing</span>
                </button>

                {remainingRevisions > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmApproveOpen(false);
                      setRevisionSheetOpen(true);
                    }}
                    className="w-full min-h-12 rounded-md bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-workshop-text/90 font-medium text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-workshop-muted" />
                    <span>
                      Minta Revisi{' '}
                      <span className="text-workshop-muted">
                        (Sisa {remainingRevisions}x)
                      </span>
                    </span>
                  </button>
                ) : (
                  <div className="rounded-md bg-workshop-elevated border border-status-waiting/40 p-3 space-y-2">
                    <p className="text-xs text-status-waiting leading-snug">
                      Batas revisi di sistem (maks. 2x) sudah tercapai. Hubungi Admin untuk revisi lanjutan.
                    </p>
                    <a
                      href={buildRevisionCapAdminWAUrl(
                        order.order_code,
                        activeItem.shoe_brand_model
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-11 rounded-md bg-workshop-surface hover:bg-workshop-border border border-workshop-border text-workshop-text font-semibold text-xs flex items-center justify-center gap-2"
                    >
                      <MessageCircle className="w-4 h-4 text-status-ready" />
                      <span>Hubungi Admin SoleCraft Lab via WhatsApp</span>
                    </a>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Clean Bottom Sheet Modal for Request Revision */}
      {revisionSheetOpen && activeItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setRevisionSheetOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-workshop-surface border-t sm:border border-workshop-border rounded-t-xl sm:rounded-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-status-danger">
                  PERMINTAAN REVISI ({remainingRevisions}X TERSISA)
                </p>
                <h3 className="font-display text-lg font-bold text-workshop-text">
                  {activeItem.shoe_brand_model}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRevisionSheetOpen(false)}
                className="h-10 w-10 rounded-md bg-workshop-elevated flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-workshop-muted">
                Jelaskan bagian warna atau detail sketsa yang ingin diperbaiki:
              </label>
              <textarea
                rows={4}
                autoFocus
                value={revisionNote}
                onChange={(e) => setRevisionNote(e.target.value)}
                placeholder="Contoh: Warna biru navy pada bagian swoosh mohon dibuat sedikit lebih gelap..."
                className="w-full p-3.5 rounded-md bg-workshop-elevated border border-workshop-border text-sm text-workshop-text placeholder:text-workshop-subtle focus:outline-none focus:border-accent"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={busyItemId === activeItem.id}
                onClick={() => handleRequestRevision(activeItem)}
                className="flex-1 min-h-12 rounded-md bg-status-danger hover:opacity-90 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {busyItemId === activeItem.id && (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                <span>Kirim Permintaan Revisi</span>
              </button>
              <button
                type="button"
                onClick={() => setRevisionSheetOpen(false)}
                className="min-h-12 px-4 rounded-md bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      <PhotoLightbox
        photo={lightbox?.photo || null}
        shoeTitle={lightbox?.title}
        services={activeItem?.services}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}

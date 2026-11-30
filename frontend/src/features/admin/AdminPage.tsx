import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  MessageCircle,
  PackageCheck,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
} from 'lucide-react';
import { StaffTopBar } from '../../components/layout/StaffTopBar';
import { ApprovalBadge, StageBadge, WorkflowBadge } from '../../components/ui/Badges';
import { PhotoLightbox } from '../../components/ui/PhotoLightbox';
import { SafePhoto } from '../../components/ui/SafePhoto';
import { StageStepper } from '../../components/ui/StageStepper';
import { CreateOrderModal } from './CreateOrderModal';
import { EditOrderModal } from './EditOrderModal';
import { StaffSettingsModal } from './StaffSettingsModal';
import { adminApi, ApiError, workshopApi } from '../../api/client';
import { compressWorkshopPhoto } from '../../lib/imageCompression';
import {
  formatDateTimeID,
  getPrevStage,
  getStageLabel,
  isPhotoImmutable,
  isSoleWaitingSketchPhoto,
  SERVICE_LABELS,
} from '../../lib/formatters';
import {
  buildApprovalNeededWAUrl,
  buildOrderCreatedWAUrl,
  buildReadyForPickupWAUrl,
} from '../../lib/whatsappTemplates';
import type { AdminQueueCounts, ItemPhoto, Order, OrderItem } from '../../types/domain';

type AdminQueueTab =
  | 'NEEDS_WA'
  | 'REVISION_REQUESTED'
  | 'ACTIVE'
  | 'READY'
  | 'COMPLETED'
  | 'ALL'
  | 'CANCELLED';

export function AdminPage() {
  const [queue, setQueue] = useState<AdminQueueTab>('ACTIVE');
  const [search, setSearch] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState<AdminQueueCounts>({
    needs_wa: 0,
    revision_requested: 0,
    active_workshop: 0,
    ready_for_pickup: 0,
    completed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [expandedLogs, setExpandedLogs] = useState<Record<number, boolean>>({});
  const [lightbox, setLightbox] = useState<{
    item: OrderItem;
    photo: ItemPhoto;
    title: string;
  } | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const pendingReplaceRef = useRef<{ item: OrderItem; photo: ItemPhoto } | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.listOrders({
        queue,
        search: search.trim() || undefined,
      });
      setOrders(res.orders || []);
      if (res.counts) {
        setCounts(res.counts);
      }
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal memuat daftar order');
    } finally {
      setLoading(false);
    }
  }, [queue, search, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchOrders();
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchOrders]);

  const handleOpenWAAndAck = async (
    url: string,
    targetType: 'ORDER' | 'ITEM',
    targetId: number,
    successMsg: string
  ) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    try {
      await adminApi.ackWA(targetType, targetId);
      showToast('ok', successMsg);
      await fetchOrders();
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal mencatat status WA');
    }
  };

  const handlePickupItem = async (item: OrderItem) => {
    setBusyKey(`pickup-item-${item.id}`);
    try {
      await adminApi.pickupItem(item.id);
      showToast('ok', `${item.shoe_brand_model} ditandai Sudah Diambil`);
      await fetchOrders();
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal menandai diambil');
    } finally {
      setBusyKey(null);
    }
  };

  const handlePickupAll = async (order: Order) => {
    setBusyKey(`pickup-order-${order.id}`);
    try {
      const res = await adminApi.pickupAllOrderItems(order.id);
      showToast('ok', `${order.order_code}: ${res.message}`);
      await fetchOrders();
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal menandai semua diambil');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelOrder = async (order: Order) => {
    const reason = window.prompt(
      `Batalkan Order ${order.order_code} (${order.customer_name})?\nMasukkan alasan pembatalan:`,
      'Salah input order'
    );
    if (reason === null) return;

    setBusyKey(`cancel-${order.id}`);
    try {
      await adminApi.updateOrder(order.id, {
        status: 'CANCELLED',
        cancel_reason: reason.trim() || 'Dibatalkan oleh Admin',
      });
      showToast('ok', `Order ${order.order_code} telah dibatalkan`);
      await fetchOrders();
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal membatalkan order');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevertItemStage = async (order: Order, item: OrderItem) => {
    const prevStage = getPrevStage(item.workflow_type, item.current_stage);
    if (!prevStage) return;

    const currentLabel = getStageLabel(item.current_stage, item.services);
    const prevLabel = getStageLabel(prevStage, item.services);

    const reason = window.prompt(
      `Koreksi mundur ${order.order_code} (${item.shoe_brand_model}) dari "${currentLabel}" kembali ke "${prevLabel}"?\n\nTuliskan alasan koreksi (wajib tercatat di log audit):`,
      'Koreksi salah tekan tahap oleh teknisi'
    );
    if (reason === null) return;
    if (!reason.trim()) {
      showToast('err', 'Alasan koreksi tahap wajib diisi');
      return;
    }

    setBusyKey(`revert-item-${item.id}`);
    try {
      await adminApi.revertItemStage(item.id, reason.trim());
      showToast(
        'ok',
        `${order.order_code} (${item.shoe_brand_model}) dikembalikan ke ${prevLabel}`
      );
      await fetchOrders();
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal memundurkan tahap');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdminDeletePhoto = async (item: OrderItem, photo: ItemPhoto) => {
    const ok = window.confirm(
      `Hapus foto tahap ${getStageLabel(photo.stage, item.services)} pada ${item.shoe_brand_model}? File juga akan dihapus dari cloud storage.`
    );
    if (!ok) return;

    setBusyKey(`photo-${photo.id}`);
    try {
      await workshopApi.deletePhoto(item.id, photo.id);
      setLightbox(null);
      showToast('ok', 'Foto berhasil dihapus');
      await fetchOrders();
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal menghapus foto');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdminReplacePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    const target = pendingReplaceRef.current;
    pendingReplaceRef.current = null;
    if (!rawFile || !target) return;

    setBusyKey(`photo-${target.photo.id}`);
    try {
      const compressed = await compressWorkshopPhoto(rawFile);
      await workshopApi.replacePhoto(target.item.id, target.photo.id, compressed.file);
      setLightbox(null);
      showToast('ok', 'Foto berhasil diganti');
      await fetchOrders();
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Gagal mengganti foto');
    } finally {
      setBusyKey(null);
    }
  };

  const telemetryCells: Array<{
    key: AdminQueueTab;
    label: string;
    value: number;
    accentClass: string;
  }> = [
    { key: 'NEEDS_WA', label: 'PERLU KIRIM WA', value: counts.needs_wa, accentClass: 'text-accent' },
    {
      key: 'REVISION_REQUESTED',
      label: 'MINTA REVISI',
      value: counts.revision_requested,
      accentClass: 'text-status-danger',
    },
    { key: 'ACTIVE', label: 'AKTIF BENGKEL', value: counts.active_workshop, accentClass: 'text-workshop-text' },
    { key: 'READY', label: 'SIAP AMBIL', value: counts.ready_for_pickup, accentClass: 'text-status-ready' },
  ];

  const queueTabs: Array<{ key: AdminQueueTab; label: string; badge?: number }> = [
    { key: 'ACTIVE', label: 'Aktif', badge: counts.active_workshop },
    { key: 'NEEDS_WA', label: 'Perlu WA', badge: counts.needs_wa },
    { key: 'REVISION_REQUESTED', label: 'Revisi', badge: counts.revision_requested },
    { key: 'READY', label: 'Siap Ambil', badge: counts.ready_for_pickup },
    { key: 'COMPLETED', label: 'Selesai', badge: counts.completed },
    { key: 'ALL', label: 'Semua' },
    { key: 'CANCELLED', label: 'Dibatalkan' },
  ];

  return (
    <div className="min-h-screen bg-workshop-bg pb-16">
      <StaffTopBar active="admin" />

      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        onChange={handleAdminReplacePhotoFile}
        className="hidden"
      />

      {toast && (
        <div className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-4 sm:w-96 z-40">
          <div
            className={`rounded-md px-4 py-3 border text-sm font-medium flex items-center gap-2.5 bg-workshop-surface ${
              toast.type === 'ok'
                ? 'border-status-ready/45 border-l-2 border-l-status-ready text-status-ready'
                : 'border-status-danger/45 border-l-2 border-l-status-danger text-status-danger'
            }`}
          >
            {toast.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 pt-6 space-y-5">
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-workshop-subtle">
              SOLECRAFT LAB // ADMIN DISPATCH
            </p>
            <h1 className="font-display text-2xl font-bold text-workshop-text tracking-tight mt-0.5">
              Kontrol Operasional Order
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="h-11 px-3.5 rounded-md bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-text flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="h-4 w-4 text-workshop-muted" />
              <span>Staff &amp; No. Nota</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="h-11 px-4 rounded-md bg-accent hover:bg-accent-hover text-workshop-bg font-display text-xs sm:text-sm font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              <span>Order Baru</span>
            </button>
          </div>
        </div>

        {/* Flush 4-Cell Operational Telemetry Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 rounded-lg bg-workshop-surface border border-workshop-border divide-y lg:divide-y-0 divide-x divide-workshop-border overflow-hidden">
          {telemetryCells.map((cell) => {
            const isSelected = queue === cell.key;
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => setQueue(cell.key)}
                className={`text-left px-4 py-3.5 transition-colors cursor-pointer relative ${
                  isSelected ? 'bg-workshop-elevated' : 'hover:bg-workshop-elevated/50'
                }`}
              >
                {isSelected && (
                  <span className="absolute inset-x-0 top-0 h-0.5 bg-accent" />
                )}
                <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-workshop-muted">
                  {cell.label}
                </p>
                <p className={`font-mono text-2xl sm:text-3xl font-bold mt-1 ${cell.accentClass}`}>
                  {String(cell.value).padStart(2, '0')}
                </p>
              </button>
            );
          })}
        </div>

        {/* Search + Clean Underline Queue Tabs */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-workshop-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari SC-084, nama customer, nomor WA, atau merk sepatu..."
                className="w-full h-11 pl-10 pr-4 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text placeholder:text-workshop-subtle focus:outline-none focus:border-accent"
              />
            </div>
            <button
              type="button"
              onClick={fetchOrders}
              disabled={loading}
              className="h-11 w-11 rounded-md bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer shrink-0"
              title="Muat ulang"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-accent' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-1 border-b border-workshop-border overflow-x-auto no-scrollbar">
            {queueTabs.map((tab) => {
              const active = queue === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setQueue(tab.key)}
                  className={`h-10 px-3.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                    active
                      ? 'border-accent text-workshop-text'
                      : 'border-transparent text-workshop-muted hover:text-workshop-text'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span className="font-mono text-[10px] text-workshop-subtle">
                      ({tab.badge})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Orders Dispatch Board */}
        {loading && orders.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-workshop-muted">
            <Loader2 className="h-7 w-7 animate-spin text-accent" />
            <p className="text-sm">Memuat daftar order...</p>
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-lg bg-workshop-surface border border-workshop-border p-10 text-center space-y-1">
            <p className="font-display font-semibold text-workshop-text">
              Tidak ada order di antrean ini
            </p>
            <p className="text-xs text-workshop-muted">
              Klik &ldquo;Order Baru&rdquo; di kanan atas atau pilih tab filter lain.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const totalShoes = order.items.length;
              const readyCount = order.items.filter(
                (it) => it.current_stage === 'READY_FOR_PICKUP'
              ).length;
              const pickedCount = order.items.filter(
                (it) => it.current_stage === 'PICKED_UP'
              ).length;
              const hasRevision = order.items.some(
                (it) => it.approval_status === 'REVISION_REQUESTED'
              );
              const isExpanded = !!expandedLogs[order.id];

              const allPickedUp = totalShoes > 0 && pickedCount === totalShoes;

              const leftRail =
                order.status === 'CANCELLED'
                  ? 'border-l-[3px] border-l-workshop-subtle opacity-70'
                  : hasRevision
                    ? 'border-l-[3px] border-l-status-danger'
                    : order.pending_order_wa ||
                        order.items.some((it) => it.pending_wa_event !== null)
                      ? 'border-l-[3px] border-l-accent'
                      : readyCount > 0 || allPickedUp
                        ? 'border-l-[3px] border-l-status-ready'
                        : 'border-l-[3px] border-l-workshop-border';

              return (
                <section
                  key={order.id}
                  className={`rounded-lg bg-workshop-surface border border-workshop-border ${leftRail} overflow-hidden`}
                >
                  {/* Order Top Header Strip */}
                  <div className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-workshop-border">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-mono text-lg font-bold text-accent tracking-tight">
                          {order.order_code}
                        </span>
                        <span className="font-display text-base font-bold text-workshop-text">
                          {order.customer_name}
                        </span>
                        <span className="font-mono text-[11px] text-workshop-muted">
                          +{order.customer_phone} · PIN {order.customer_phone_last4}
                        </span>
                        {order.status === 'CANCELLED' ? (
                          <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-[4px] bg-status-danger/12 text-status-danger border border-status-danger/40">
                            DIBATALKAN
                          </span>
                        ) : allPickedUp ? (
                          <span className="font-mono text-[11px] font-semibold text-status-ready">
                            · {pickedCount}/{totalShoes} Selesai (Diambil)
                          </span>
                        ) : pickedCount > 0 && readyCount > 0 ? (
                          <span className="font-mono text-[11px] text-workshop-muted">
                            · {readyCount} Siap Ambil · {pickedCount}/{totalShoes} Diambil
                          </span>
                        ) : pickedCount > 0 ? (
                          <span className="font-mono text-[11px] text-workshop-muted">
                            · {pickedCount}/{totalShoes} Diambil
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] text-workshop-muted">
                            · {readyCount}/{totalShoes} Siap Ambil
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-workshop-subtle">
                        Masuk: {formatDateTimeID(order.created_at)}
                        {order.last_wa_notified_at
                          ? ` · WA Nota: ${formatDateTimeID(order.last_wa_notified_at)}`
                          : ''}
                      </p>
                    </div>

                    {/* Order-Level Action Controls */}
                    <div className="flex flex-wrap items-center gap-2">
                      {order.status === 'ACTIVE' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenWAAndAck(
                                buildOrderCreatedWAUrl(order),
                                'ORDER',
                                order.id,
                                `WA Nota ${order.order_code} tercatat`
                              )
                            }
                            className={`h-9 px-3 rounded-[4px] text-xs font-bold flex items-center gap-1.5 border cursor-pointer ${
                              order.pending_order_wa
                                ? 'bg-accent border-accent text-workshop-bg'
                                : 'bg-workshop-elevated border-workshop-border text-workshop-text hover:border-workshop-muted'
                            }`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>
                              {order.pending_order_wa ? 'Kirim WA Nota' : 'WA Nota'}
                            </span>
                          </button>

                          {readyCount > 0 && (
                            <button
                              type="button"
                              disabled={busyKey === `pickup-order-${order.id}`}
                              onClick={() => handlePickupAll(order)}
                              className="h-9 px-3 rounded-[4px] bg-status-ready hover:opacity-90 text-workshop-bg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                            >
                              <CheckCheck className="w-3.5 h-3.5" />
                              <span>Tandai Semua Diambil ({readyCount})</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setEditingOrder(order)}
                            className="h-9 px-3 rounded-[4px] bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-xs font-medium text-workshop-text flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5 text-workshop-muted" />
                            <span>Edit</span>
                          </button>
                        </>
                      )}

                      <Link
                        to={`/track/${order.order_code}`}
                        target="_blank"
                        className="h-9 px-2.5 rounded-[4px] bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-xs font-medium text-workshop-muted hover:text-workshop-text flex items-center gap-1"
                        title="Buka halaman tracking publik"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Publik</span>
                      </Link>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLogs((prev) => ({
                            ...prev,
                            [order.id]: !prev[order.id],
                          }))
                        }
                        className="h-9 px-2.5 rounded-[4px] bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-xs font-medium text-workshop-text flex items-center gap-1 cursor-pointer"
                      >
                        <span>Log</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Flat Hairline-Divided Shoe Rows (Zero Box-in-Box Clutter) */}
                  <div className="divide-y divide-workshop-border">
                    {order.items.map((item) => {
                      const needsApprovalWA =
                        item.pending_wa_event === 'APPROVAL_NEEDED' ||
                        (item.current_stage === 'SKETCH_BASECOAT' &&
                          item.approval_status === 'WAITING_APPROVAL');
                      const needsReadyWA =
                        item.pending_wa_event === 'READY_FOR_PICKUP' ||
                        item.current_stage === 'READY_FOR_PICKUP';

                      return (
                        <div
                          key={item.id}
                          className={`px-4 sm:px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                            item.approval_status === 'REVISION_REQUESTED'
                              ? 'bg-status-danger/[0.06]'
                              : ''
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs text-workshop-subtle">
                                #{item.item_index}
                              </span>
                              <span className="text-sm font-semibold text-workshop-text">
                                {item.shoe_brand_model}
                              </span>
                              <span className="font-mono text-[11px] text-workshop-muted">
                                Size {item.shoe_size} · {item.initial_color}
                              </span>
                              <WorkflowBadge workflow={item.workflow_type} />
                              <StageBadge stage={item.current_stage} services={item.services} />
                              <ApprovalBadge
                                status={item.approval_status}
                                revisionCount={item.revision_count}
                              />
                            </div>

                            <p className="text-xs text-workshop-muted">
                              {item.services
                                .map((s) => SERVICE_LABELS[s] || s)
                                .join(' · ')}
                              {item.special_notes ? ` — "${item.special_notes}"` : ''}
                            </p>

                            {item.approval_status === 'REVISION_REQUESTED' &&
                              item.latest_revision_note && (
                                <p className="text-xs text-status-danger font-medium pt-0.5 flex items-start gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>
                                    Catatan Revisi #{item.revision_count}/2: &ldquo;
                                    {item.latest_revision_note}&rdquo;
                                  </span>
                                </p>
                              )}
                          </div>

                          {/* Contextual Item WA & Pickup Actions */}
                          {order.status === 'ACTIVE' && (
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {needsApprovalWA && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenWAAndAck(
                                      buildApprovalNeededWAUrl(order, item),
                                      'ITEM',
                                      item.id,
                                      `WA Minta Approval (${item.shoe_brand_model}) tercatat`
                                    )
                                  }
                                  className={`h-9 px-3 rounded-[4px] text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                                    item.pending_wa_event === 'APPROVAL_NEEDED'
                                      ? 'bg-accent text-workshop-bg'
                                      : 'bg-workshop-elevated border border-workshop-border text-workshop-text'
                                  }`}
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>
                                    {item.pending_wa_event === 'APPROVAL_NEEDED'
                                      ? 'Kirim WA Approval'
                                      : 'WA Approval'}
                                  </span>
                                </button>
                              )}

                              {needsReadyWA && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenWAAndAck(
                                      buildReadyForPickupWAUrl(order, item),
                                      'ITEM',
                                      item.id,
                                      `WA Siap Ambil (${item.shoe_brand_model}) tercatat`
                                    )
                                  }
                                  className={`h-9 px-3 rounded-[4px] text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                                    item.pending_wa_event === 'READY_FOR_PICKUP'
                                      ? 'bg-status-ready text-workshop-bg'
                                      : 'bg-workshop-elevated border border-workshop-border text-workshop-text'
                                  }`}
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>
                                    {item.pending_wa_event === 'READY_FOR_PICKUP'
                                      ? 'Kirim WA Siap Ambil'
                                      : 'WA Siap Ambil'}
                                  </span>
                                </button>
                              )}

                              {item.current_stage === 'READY_FOR_PICKUP' && (
                                <button
                                  type="button"
                                  disabled={busyKey === `pickup-item-${item.id}`}
                                  onClick={() => handlePickupItem(item)}
                                  className="h-9 px-3 rounded-[4px] bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-xs font-semibold text-status-ready flex items-center gap-1.5 cursor-pointer"
                                >
                                  <PackageCheck className="w-3.5 h-3.5" />
                                  <span>Sudah Diambil</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Expanded Audit Log, Photos & Cancel Action */}
                  {isExpanded && (
                    <div className="border-t border-workshop-border bg-[#151515] px-4 sm:px-5 py-4 space-y-5">
                      {order.items.map((item) => (
                        <div
                          key={item.id}
                          className="grid grid-cols-1 md:grid-cols-2 gap-5 pb-4 border-b border-workshop-border last:border-b-0 last:pb-0"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-3">
                              <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-workshop-subtle">
                                RIWAYAT TAHAP · #{item.item_index} {item.shoe_brand_model}
                              </p>
                              {order.status === 'ACTIVE' &&
                                getPrevStage(item.workflow_type, item.current_stage) &&
                                !(
                                  item.workflow_type === 'CUSTOM' &&
                                  item.current_stage === 'SKETCH_BASECOAT' &&
                                  item.approval_status === 'APPROVED'
                                ) && (
                                  <button
                                    type="button"
                                    disabled={busyKey === `revert-item-${item.id}`}
                                    onClick={() => handleRevertItemStage(order, item)}
                                    className="h-8 px-2.5 rounded-[4px] bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border text-[11px] font-semibold text-status-waiting flex items-center gap-1 cursor-pointer shrink-0"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Mundurkan 1 Tahap</span>
                                  </button>
                                )}
                            </div>
                            <StageStepper
                              workflowType={item.workflow_type}
                              currentStage={item.current_stage}
                              approvalStatus={item.approval_status}
                              services={item.services}
                              stageLogs={item.stage_logs}
                            />
                          </div>

                          <div className="space-y-4">
                            <div>
                              <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-workshop-subtle mb-2">
                                DOKUMENTASI FOTO ({item.photos?.length || 0})
                              </p>
                              {item.photos && item.photos.length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                  {item.photos.map((photo) => (
                                    <button
                                      key={photo.id}
                                      type="button"
                                      onClick={() =>
                                        setLightbox({
                                          item,
                                          photo,
                                          title: `${order.order_code} · ${item.shoe_brand_model}`,
                                        })
                                      }
                                      className="w-20 h-20 rounded-md overflow-hidden border border-workshop-border cursor-pointer"
                                    >
                                      <SafePhoto
                                        src={photo.public_url}
                                        alt={getStageLabel(photo.stage, item.services)}
                                        loading="lazy"
                                        variant="thumbnail"
                                        className="w-full h-full object-cover"
                                      />
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-workshop-subtle">
                                  Belum ada foto diunggah.
                                </p>
                              )}
                            </div>

                            {item.approval_logs && item.approval_logs.length > 0 && (
                              <div>
                                <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-workshop-subtle mb-2">
                                  LOG KEPUTUSAN CUSTOMER
                                </p>
                                <div className="divide-y divide-workshop-border rounded-md bg-workshop-surface border border-workshop-border">
                                  {item.approval_logs.map((al) => (
                                    <div key={al.id} className="p-2.5 text-xs space-y-0.5">
                                      <span
                                        className={
                                          al.action === 'APPROVED'
                                            ? 'font-mono font-bold text-status-ready'
                                            : 'font-mono font-bold text-status-danger'
                                        }
                                      >
                                        {al.action === 'APPROVED'
                                          ? 'DISETUJUI'
                                          : `MINTA REVISI #${al.revision_number}`}
                                      </span>{' '}
                                      <span className="font-mono text-[11px] text-workshop-subtle">
                                        · {formatDateTimeID(al.created_at)}
                                      </span>
                                      {al.note && (
                                        <p className="text-workshop-text">{al.note}</p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}

                      {order.status === 'ACTIVE' && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            disabled={busyKey === `cancel-${order.id}`}
                            onClick={() => handleCancelOrder(order)}
                            className="h-9 px-3.5 rounded-[4px] bg-status-danger/10 hover:bg-status-danger/20 border border-status-danger/40 text-xs font-semibold text-status-danger flex items-center gap-1.5 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Batalkan Nota Salah Input</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>

      <CreateOrderModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => fetchOrders()}
      />

      <EditOrderModal
        order={editingOrder}
        onClose={() => setEditingOrder(null)}
        onSaved={() => {
          showToast('ok', 'Perubahan data order & sepatu berhasil disimpan');
          fetchOrders();
        }}
      />

      <StaffSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />

      <PhotoLightbox
        photo={lightbox?.photo || null}
        shoeTitle={lightbox?.title}
        services={lightbox?.item.services}
        onClose={() => setLightbox(null)}
        staffControls={
          lightbox
            ? {
                isImmutable: isPhotoImmutable(lightbox.item, lightbox.photo),
                cannotDeleteLastSketch: isSoleWaitingSketchPhoto(
                  lightbox.item,
                  lightbox.photo
                ),
                busy: busyKey === `photo-${lightbox.photo.id}`,
                onReplace: () => {
                  pendingReplaceRef.current = {
                    item: lightbox.item,
                    photo: lightbox.photo,
                  };
                  if (replaceInputRef.current) {
                    replaceInputRef.current.value = '';
                    replaceInputRef.current.click();
                  }
                },
                onDelete: () =>
                  handleAdminDeletePhoto(lightbox.item, lightbox.photo),
              }
            : undefined
        }
      />
    </div>
  );
}

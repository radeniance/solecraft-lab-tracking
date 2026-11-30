import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  MessageCircle,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Settings,
} from 'lucide-react';
import { StaffTopBar } from '../../components/layout/StaffTopBar';
import { ApprovalBadge, StageBadge, WorkflowBadge } from '../../components/ui/Badges';
import { PhotoLightbox } from '../../components/ui/PhotoLightbox';
import { CreateOrderModal } from './CreateOrderModal';
import { StaffSettingsModal } from './StaffSettingsModal';
import { adminApi, ApiError } from '../../api/client';
import {
  formatDateTimeID,
  formatRelativeTimeID,
  SERVICE_LABELS,
  STAGE_LABELS,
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [expandedLogs, setExpandedLogs] = useState<Record<number, boolean>>({});
  const [lightboxPhoto, setLightboxPhoto] = useState<ItemPhoto | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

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

  const queueTabs: Array<{
    key: AdminQueueTab;
    label: string;
    badge?: number;
    tone?: 'accent' | 'danger' | 'ready';
  }> = [
    { key: 'NEEDS_WA', label: 'Perlu Kirim WA', badge: counts.needs_wa, tone: 'accent' },
    {
      key: 'REVISION_REQUESTED',
      label: 'Minta Revisi',
      badge: counts.revision_requested,
      tone: 'danger',
    },
    { key: 'ACTIVE', label: 'Aktif Workshop', badge: counts.active_workshop },
    { key: 'READY', label: 'Siap Ambil', badge: counts.ready_for_pickup, tone: 'ready' },
    { key: 'COMPLETED', label: 'Selesai', badge: counts.completed },
    { key: 'ALL', label: 'Semua' },
    { key: 'CANCELLED', label: 'Dibatalkan' },
  ];

  return (
    <div className="min-h-screen bg-workshop-bg pb-16">
      <StaffTopBar active="admin" />

      {toast && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-40">
          <div
            className={`rounded-xl px-4 py-3.5 shadow-2xl border text-sm font-semibold flex items-center gap-2.5 ${
              toast.type === 'ok'
                ? 'bg-workshop-surface border-status-ready/60 text-status-ready'
                : 'bg-workshop-surface border-status-danger/60 text-status-danger'
            }`}
          >
            {toast.type === 'ok' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0" />
            ) : (
              <AlertTriangle className="h-5 w-5 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 pt-5">
        {/* Top Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-workshop-text tracking-tight">
              Admin Dashboard
            </h1>
            <p className="text-xs text-workshop-muted">
              Kelola order multi-sepatu, antrean WA customer, approval, dan serah terima.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="h-11 px-3.5 rounded-xl bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border text-xs sm:text-sm font-semibold text-workshop-text flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="h-4 w-4 text-workshop-muted" />
              Staff &amp; Nota
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="h-11 px-4 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-accent/20"
            >
              <Plus className="h-4 w-4" />
              Order Baru
            </button>
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <button
            type="button"
            onClick={() => setQueue('NEEDS_WA')}
            className="text-left rounded-2xl bg-workshop-surface border border-workshop-border hover:border-accent/60 p-4 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-workshop-muted">Perlu Kirim WA</p>
            <p className="font-display text-3xl font-bold text-accent mt-1">{counts.needs_wa}</p>
          </button>
          <button
            type="button"
            onClick={() => setQueue('REVISION_REQUESTED')}
            className="text-left rounded-2xl bg-workshop-surface border border-workshop-border hover:border-status-danger/60 p-4 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-workshop-muted">Permintaan Revisi</p>
            <p className="font-display text-3xl font-bold text-status-danger mt-1">
              {counts.revision_requested}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setQueue('ACTIVE')}
            className="text-left rounded-2xl bg-workshop-surface border border-workshop-border hover:border-workshop-muted p-4 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-workshop-muted">Order Aktif</p>
            <p className="font-display text-3xl font-bold text-workshop-text mt-1">
              {counts.active_workshop}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setQueue('READY')}
            className="text-left rounded-2xl bg-workshop-surface border border-workshop-border hover:border-status-ready/60 p-4 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-workshop-muted">Siap Ambil</p>
            <p className="font-display text-3xl font-bold text-status-ready mt-1">
              {counts.ready_for_pickup}
            </p>
          </button>
        </div>

        {/* Search & Queue Tabs */}
        <div className="flex items-center gap-2 mb-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-workshop-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari SC-084, nama customer, nomor WA, atau merk sepatu..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-workshop-surface border border-workshop-border text-sm text-workshop-text placeholder:text-workshop-muted focus:outline-none focus:border-accent"
            />
          </div>
          <button
            type="button"
            onClick={fetchOrders}
            disabled={loading}
            className="h-11 w-11 rounded-xl bg-workshop-surface border border-workshop-border flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer shrink-0"
            title="Muat ulang"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-accent' : ''}`} />
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3 mb-3">
          {queueTabs.map((tab) => {
            const active = queue === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setQueue(tab.key)}
                className={`h-9 px-3.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                  active
                    ? 'bg-accent text-white border-accent'
                    : 'bg-workshop-surface text-workshop-muted border-workshop-border hover:text-workshop-text'
                }`}
              >
                {tab.label}
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                      active
                        ? 'bg-black/25 text-white'
                        : tab.tone === 'danger'
                          ? 'bg-status-danger/20 text-status-danger'
                          : tab.tone === 'accent'
                            ? 'bg-accent/20 text-accent'
                            : tab.tone === 'ready'
                              ? 'bg-status-ready/20 text-status-ready'
                              : 'bg-workshop-elevated text-workshop-text'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Orders List */}
        {loading && orders.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-workshop-muted gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-accent" />
            <p className="text-sm">Memuat daftar order...</p>
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl bg-workshop-surface border border-workshop-border p-10 text-center">
            <p className="font-semibold text-workshop-text">Tidak ada order di antrean ini</p>
            <p className="text-xs text-workshop-muted mt-1">
              Semua notifikasi beres atau coba ganti filter di atas.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const readyCount = order.items.filter(
                (it) => it.current_stage === 'READY_FOR_PICKUP'
              ).length;
              const pickedCount = order.items.filter(
                (it) => it.current_stage === 'PICKED_UP'
              ).length;
              const isCancelled = order.status === 'CANCELLED';

              return (
                <section
                  key={order.id}
                  className={`rounded-2xl bg-workshop-surface border overflow-hidden ${
                    isCancelled ? 'border-workshop-border opacity-75' : 'border-workshop-border'
                  }`}
                >
                  {/* Order Header */}
                  <div className="p-4 sm:p-5 border-b border-workshop-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-mono text-lg font-bold text-accent">
                          {order.order_code}
                        </span>
                        <span className="font-display font-bold text-base text-workshop-text">
                          {order.customer_name}
                        </span>
                        <span className="font-mono text-xs text-workshop-muted">
                          +{order.customer_phone} (4 digit: {order.customer_phone_last4})
                        </span>
                        {isCancelled && (
                          <span className="px-2 py-0.5 rounded bg-status-danger/20 text-status-danger text-[10px] font-bold uppercase">
                            Dibatalkan
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-workshop-muted mt-1">
                        {order.items.length} sepatu · {readyCount} Siap Ambil · {pickedCount} Sudah
                        Diambil · Dibuat {formatDateTimeID(order.created_at)}
                      </p>
                      {isCancelled && order.cancel_reason && (
                        <p className="text-xs text-status-danger mt-1">
                          Alasan: {order.cancel_reason}
                        </p>
                      )}
                    </div>

                    {/* Order-Level Quick Actions */}
                    {!isCancelled && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenWAAndAck(
                              buildOrderCreatedWAUrl(order),
                              'ORDER',
                              order.id,
                              `WA Order Baru (${order.order_code}) tercatat terkirim`
                            )
                          }
                          className={`h-9 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer border ${
                            order.pending_order_wa
                              ? 'bg-status-ready text-black border-status-ready hover:bg-status-ready/90'
                              : 'bg-workshop-elevated text-workshop-muted border-workshop-border hover:text-workshop-text'
                          }`}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {order.pending_order_wa ? 'WA Order Baru' : 'Kirim Ulang WA Nota'}
                        </button>

                        {readyCount > 0 && (
                          <button
                            type="button"
                            disabled={busyKey === `pickup-order-${order.id}`}
                            onClick={() => handlePickupAll(order)}
                            className="h-9 px-3 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCheck className="h-4 w-4" />
                            Tandai Semua Diambil ({readyCount})
                          </button>
                        )}

                        {pickedCount === 0 && (
                          <button
                            type="button"
                            disabled={busyKey === `cancel-${order.id}`}
                            onClick={() => handleCancelOrder(order)}
                            className="h-9 px-2.5 rounded-lg bg-workshop-elevated hover:bg-status-danger/15 hover:text-status-danger border border-workshop-border text-workshop-muted text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            title="Batalkan order"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Batalkan
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Shoe Items inside Order */}
                  <div className="divide-y divide-workshop-border">
                    {order.items.map((item) => {
                      const logsOpen = !!expandedLogs[item.id];
                      const needsApprovalWA = item.pending_wa_event === 'APPROVAL_NEEDED';
                      const needsReadyWA = item.pending_wa_event === 'READY_FOR_PICKUP';

                      return (
                        <div key={item.id} className="p-4 sm:p-5 bg-workshop-surface">
                          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                            {/* Left: Shoe Info */}
                            <div className="space-y-2 flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs text-workshop-muted">
                                  #{item.item_index}
                                </span>
                                <h3 className="font-display font-bold text-base text-workshop-text">
                                  {item.shoe_brand_model}
                                </h3>
                                <span className="text-xs text-workshop-muted">
                                  Size {item.shoe_size} · {item.initial_color}
                                </span>
                                <WorkflowBadge workflow={item.workflow_type} />
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <StageBadge stage={item.current_stage} />
                                <ApprovalBadge
                                  status={item.approval_status}
                                  revisionCount={item.revision_count}
                                />
                                {item.services.map((srv) => (
                                  <span
                                    key={srv}
                                    className="px-2 py-0.5 rounded bg-workshop-elevated text-[11px] text-workshop-muted border border-workshop-border"
                                  >
                                    {SERVICE_LABELS[srv] || srv}
                                  </span>
                                ))}
                              </div>

                              {item.special_notes && (
                                <p className="text-xs text-workshop-muted">
                                  <strong className="text-workshop-text">Catatan:</strong>{' '}
                                  {item.special_notes}
                                </p>
                              )}

                              {item.approval_status === 'REVISION_REQUESTED' &&
                                item.latest_revision_note && (
                                  <div className="rounded-xl bg-status-danger/15 border border-status-danger/45 px-3 py-2 text-xs text-workshop-text">
                                    <span className="font-bold text-status-danger uppercase mr-1.5">
                                      Revisi #{item.revision_count}/2:
                                    </span>
                                    "{item.latest_revision_note}"
                                  </div>
                                )}

                              {item.last_wa_notified_at && (
                                <p className="text-[11px] text-workshop-muted">
                                  Terakhir dikabari WA: {formatRelativeTimeID(item.last_wa_notified_at)}
                                </p>
                              )}
                            </div>

                            {/* Right: Per-Item WA & Handover Buttons */}
                            {!isCancelled && (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {item.current_stage === 'SKETCH_BASECOAT' &&
                                  item.approval_status === 'WAITING_APPROVAL' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenWAAndAck(
                                          buildApprovalNeededWAUrl(order, item),
                                          'ITEM',
                                          item.id,
                                          `WA Minta Approval (${item.shoe_brand_model}) tercatat terkirim`
                                        )
                                      }
                                      className={`h-9 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer border ${
                                        needsApprovalWA
                                          ? 'bg-status-waiting text-black border-status-waiting hover:bg-status-waiting/90'
                                          : 'bg-workshop-elevated text-workshop-text border-workshop-border'
                                      }`}
                                    >
                                      <MessageCircle className="h-3.5 w-3.5" />
                                      {needsApprovalWA ? 'WA Minta Approval' : 'Kirim Ulang WA Approval'}
                                    </button>
                                  )}

                                {item.current_stage === 'READY_FOR_PICKUP' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenWAAndAck(
                                          buildReadyForPickupWAUrl(order, item),
                                          'ITEM',
                                          item.id,
                                          `WA Siap Ambil (${item.shoe_brand_model}) tercatat terkirim`
                                        )
                                      }
                                      className={`h-9 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer border ${
                                        needsReadyWA
                                          ? 'bg-status-ready text-black border-status-ready hover:bg-status-ready/90'
                                          : 'bg-workshop-elevated text-workshop-text border-workshop-border'
                                      }`}
                                    >
                                      <MessageCircle className="h-3.5 w-3.5" />
                                      {needsReadyWA ? 'WA Siap Ambil' : 'Kirim Ulang WA Ambil'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyKey === `pickup-item-${item.id}`}
                                      onClick={() => handlePickupItem(item)}
                                      className="h-9 px-3 rounded-lg bg-workshop-elevated hover:bg-status-ready/20 hover:text-status-ready border border-workshop-border text-workshop-text text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <PackageCheck className="h-4 w-4" />
                                      Sudah Diambil
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Photos & Audit Trail Toggle */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                              {(item.photos || []).map((photo) => (
                                <button
                                  key={photo.id}
                                  type="button"
                                  onClick={() => setLightboxPhoto(photo)}
                                  className="h-12 w-12 rounded-lg overflow-hidden border border-workshop-border hover:border-accent cursor-pointer shrink-0"
                                >
                                  <img
                                    src={photo.public_url}
                                    alt={STAGE_LABELS[photo.stage]}
                                    loading="lazy"
                                    className="h-full w-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedLogs((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                              }
                              className="text-xs font-semibold text-workshop-muted hover:text-workshop-text inline-flex items-center gap-1 cursor-pointer"
                            >
                              <History className="h-3.5 w-3.5" />
                              Riwayat &amp; Audit Log ({(item.stage_logs || []).length})
                              {logsOpen ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>

                          {logsOpen && (
                            <div className="mt-3 rounded-xl bg-workshop-bg border border-workshop-border p-3.5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              <div>
                                <p className="font-bold uppercase tracking-wider text-[10px] text-workshop-muted mb-2">
                                  Log Progres Teknisi
                                </p>
                                <div className="space-y-2">
                                  {(item.stage_logs || []).map((log) => (
                                    <div key={log.id} className="border-l-2 border-workshop-border pl-2.5">
                                      <p className="font-semibold text-workshop-text">
                                        {STAGE_LABELS[log.to_stage]}{' '}
                                        {log.actor_name && (
                                          <span className="font-normal text-workshop-muted">
                                            oleh {log.actor_name}
                                          </span>
                                        )}
                                      </p>
                                      {log.note && (
                                        <p className="text-workshop-muted">{log.note}</p>
                                      )}
                                      <p className="text-[10px] text-workshop-muted/80">
                                        {formatDateTimeID(log.created_at)}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div>
                                <p className="font-bold uppercase tracking-wider text-[10px] text-workshop-muted mb-2">
                                  Audit Persetujuan Customer
                                </p>
                                {!item.approval_logs || item.approval_logs.length === 0 ? (
                                  <p className="text-workshop-muted">Belum ada catatan persetujuan.</p>
                                ) : (
                                  <div className="space-y-2">
                                    {item.approval_logs.map((al) => (
                                      <div
                                        key={al.id}
                                        className={`border-l-2 pl-2.5 ${
                                          al.action === 'APPROVED'
                                            ? 'border-status-ready'
                                            : 'border-status-danger'
                                        }`}
                                      >
                                        <p className="font-semibold text-workshop-text">
                                          {al.action === 'APPROVED'
                                            ? 'Disetujui Customer'
                                            : `Minta Revisi #${al.revision_number}`}
                                        </p>
                                        {al.note && (
                                          <p className="text-workshop-muted">"{al.note}"</p>
                                        )}
                                        <p className="text-[10px] font-mono text-workshop-muted/80">
                                          {formatDateTimeID(al.created_at)}
                                          {al.client_ip ? ` · IP ${al.client_ip}` : ''}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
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
      <StaffSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <PhotoLightbox photo={lightboxPhoto} onClose={() => setLightboxPhoto(null)} />
    </div>
  );
}

import type {
  AdminQueueCounts,
  Order,
  OrderItem,
  PublicOrder,
  Role,
  ServiceCode,
  StaffUser,
  Stage,
} from '../types/domain';

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1'
).replace(/\/$/, '');

const STAFF_TOKEN_KEY = 'solecraft_staff_token';
const CUSTOMER_TOKEN_PREFIX = 'solecraft_track_token:';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getStaffToken(): string | null {
  return localStorage.getItem(STAFF_TOKEN_KEY);
}

export function setStaffToken(token: string | null): void {
  if (token) {
    localStorage.setItem(STAFF_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(STAFF_TOKEN_KEY);
  }
}

export function getCustomerToken(orderCode: string): string | null {
  return sessionStorage.getItem(CUSTOMER_TOKEN_PREFIX + orderCode.toUpperCase());
}

export function setCustomerToken(orderCode: string, token: string | null): void {
  const key = CUSTOMER_TOKEN_PREFIX + orderCode.toUpperCase();
  if (token) {
    sessionStorage.setItem(key, token);
  } else {
    sessionStorage.removeItem(key);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error || 'API_ERROR',
      data.message || 'Terjadi kesalahan jaringan atau server'
    );
  }
  return data as T;
}

export const publicApi = {
  verifyOrder: (orderCode: string, phoneLast4: string) =>
    request<{ token: string; expires_at: string; order: PublicOrder }>(
      '/public/orders/verify',
      {
        method: 'POST',
        body: JSON.stringify({ order_code: orderCode, phone_last4: phoneLast4 }),
      }
    ),

  getOrder: (orderCode: string, customerToken: string) =>
    request<{ order: PublicOrder }>(
      `/public/orders/${encodeURIComponent(orderCode)}`,
      { method: 'GET' },
      customerToken
    ),

  approveItem: (itemId: number, customerToken: string) =>
    request<{ message: string; order: PublicOrder }>(
      `/public/items/${itemId}/approve`,
      { method: 'POST' },
      customerToken
    ),

  requestRevision: (itemId: number, note: string, customerToken: string) =>
    request<{ message: string; order: PublicOrder }>(
      `/public/items/${itemId}/request-revision`,
      {
        method: 'POST',
        body: JSON.stringify({ note }),
      },
      customerToken
    ),
};

export const authApi = {
  login: (username: string, password: string) =>
    request<{ token: string; expires_at: string; user: StaffUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  me: () =>
    request<{ user: StaffUser }>('/auth/me', { method: 'GET' }, getStaffToken()),
};

export const workshopApi = {
  listItems: (params?: {
    stage?: string;
    approval_status?: string;
    search?: string;
    include_picked?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.stage && params.stage !== 'ALL') qs.set('stage', params.stage);
    if (params?.approval_status) qs.set('approval_status', params.approval_status);
    if (params?.search) qs.set('search', params.search);
    if (params?.include_picked) qs.set('include_picked', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ items: OrderItem[] }>(
      `/staff/items${suffix}`,
      { method: 'GET' },
      getStaffToken()
    );
  },

  advanceItem: (
    itemId: number,
    targetStage: Stage,
    opts?: { photo?: File; note?: string }
  ) => {
    if (opts?.photo) {
      const fd = new FormData();
      fd.append('target_stage', targetStage);
      if (opts.note) fd.append('note', opts.note);
      fd.append('photo', opts.photo);
      return request<{ message: string; item: OrderItem }>(
        `/staff/items/${itemId}/advance`,
        { method: 'POST', body: fd },
        getStaffToken()
      );
    }
    return request<{ message: string; item: OrderItem }>(
      `/staff/items/${itemId}/advance`,
      {
        method: 'POST',
        body: JSON.stringify({ target_stage: targetStage, note: opts?.note || '' }),
      },
      getStaffToken()
    );
  },

  reuploadSketch: (itemId: number, photoFile: File, note?: string) => {
    const fd = new FormData();
    fd.append('photo', photoFile);
    if (note) fd.append('note', note);
    return request<{ message: string; item: OrderItem }>(
      `/staff/items/${itemId}/reupload-sketch`,
      { method: 'POST', body: fd },
      getStaffToken()
    );
  },

  uploadPhoto: (itemId: number, photoFile: File) => {
    const fd = new FormData();
    fd.append('photo', photoFile);
    return request<{ message: string; item: OrderItem }>(
      `/staff/items/${itemId}/photos`,
      { method: 'POST', body: fd },
      getStaffToken()
    );
  },

  replacePhoto: (itemId: number, photoId: number, photoFile: File) => {
    const fd = new FormData();
    fd.append('photo', photoFile);
    return request<{ message: string; item: OrderItem }>(
      `/staff/items/${itemId}/photos/${photoId}`,
      { method: 'PUT', body: fd },
      getStaffToken()
    );
  },

  deletePhoto: (itemId: number, photoId: number) =>
    request<{ message: string; item: OrderItem }>(
      `/staff/items/${itemId}/photos/${photoId}`,
      { method: 'DELETE' },
      getStaffToken()
    ),
};

export const adminApi = {
  listOrders: (params?: { queue?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.queue) qs.set('queue', params.queue);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ orders: Order[]; counts: AdminQueueCounts }>(
      `/admin/orders${suffix}`,
      { method: 'GET' },
      getStaffToken()
    );
  },

  createOrder: (payload: {
    customer_name: string;
    customer_phone: string;
    items: Array<{
      shoe_brand_model: string;
      shoe_size: string;
      initial_color: string;
      services: ServiceCode[];
      special_notes: string;
    }>;
  }) =>
    request<{ message: string; order: Order }>(
      '/admin/orders',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      getStaffToken()
    ),

  updateOrder: (
    orderId: number,
    payload: {
      customer_name?: string;
      customer_phone?: string;
      status?: 'CANCELLED';
      cancel?: boolean;
      cancel_reason?: string;
    }
  ) =>
    request<{ message: string; order: Order }>(
      `/admin/orders/${orderId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      getStaffToken()
    ),

  updateOrderItem: (
    itemId: number,
    payload: {
      shoe_brand_model?: string;
      shoe_size?: string;
      initial_color?: string;
      special_notes?: string;
      services?: ServiceCode[];
    }
  ) =>
    request<{ message: string; item: OrderItem }>(
      `/admin/items/${itemId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      getStaffToken()
    ),

  pickupItem: (itemId: number) =>
    request<{ message: string; item: OrderItem }>(
      `/admin/items/${itemId}/pickup`,
      { method: 'POST' },
      getStaffToken()
    ),

  revertItemStage: (itemId: number, reason: string) =>
    request<{ message: string; item: OrderItem }>(
      `/admin/items/${itemId}/revert`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
      getStaffToken()
    ),

  pickupAllOrderItems: (orderId: number) =>
    request<{ message: string; updated_count: number; order: Order }>(
      `/admin/orders/${orderId}/pickup-all`,
      { method: 'POST' },
      getStaffToken()
    ),

  ackWA: (targetType: 'ORDER' | 'ITEM', targetId: number) =>
    request<{ message: string }>(
      '/admin/wa-notifications/ack',
      {
        method: 'POST',
        body: JSON.stringify({ target_type: targetType, target_id: targetId }),
      },
      getStaffToken()
    ),

  listUsers: () =>
    request<{ users: StaffUser[] }>('/admin/users', { method: 'GET' }, getStaffToken()),

  createUser: (payload: {
    username: string;
    full_name: string;
    password: string;
    role: Role;
  }) =>
    request<{ message: string; user: StaffUser }>(
      '/admin/users',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      getStaffToken()
    ),

  updateUser: (
    userId: number,
    payload: {
      full_name?: string;
      role?: Role;
      is_active?: boolean;
      password?: string;
    }
  ) =>
    request<{ message: string; user: StaffUser }>(
      `/admin/users/${userId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      getStaffToken()
    ),

  getOrderSequence: () =>
    request<{ next_number: number; next_order_code: string }>(
      '/admin/settings/order-sequence',
      { method: 'GET' },
      getStaffToken()
    ),

  setOrderSequence: (nextNumber: number) =>
    request<{ message: string; next_number: number; next_order_code: string }>(
      '/admin/settings/order-sequence',
      {
        method: 'POST',
        body: JSON.stringify({ next_number: nextNumber }),
      },
      getStaffToken()
    ),
};

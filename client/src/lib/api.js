import axios from 'axios';

/**
 * The access token lives in memory only (never localStorage) so an XSS payload
 * cannot lift it. The refresh token rides in an httpOnly cookie (ADR-07).
 */
let accessToken = null;
let onUnauthorized = () => {};

export const getAccessToken = () => accessToken;
export const setAccessToken = (token) => {
  accessToken = token || null;
};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = typeof fn === 'function' ? fn : () => {};
};

export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

let inflightRefresh = null;

/** Single-flight refresh: concurrent 401s share one refresh round trip. */
export function refreshSession() {
  if (!inflightRefresh) {
    inflightRefresh = axios
      .post('/api/auth/refresh', {}, { withCredentials: true })
      .then((res) => {
        const data = res.data?.data;
        setAccessToken(data?.accessToken);
        return data;
      })
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const isAuthRoute = typeof original?.url === 'string' && original.url.includes('/auth/');

    if (status === 401 && original && !original._retry && !isAuthRoute) {
      original._retry = true;
      try {
        const data = await refreshSession();
        original.headers = { ...original.headers, Authorization: `Bearer ${data.accessToken}` };
        return api(original);
      } catch {
        setAccessToken(null);
        onUnauthorized();
        return Promise.reject(error);
      }
    }
    return Promise.reject(error);
  }
);

export function apiError(error, fallback = 'Something went wrong') {
  const payload = error?.response?.data?.error;
  if (payload?.message) return payload.message;
  if (error?.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
  if (error?.message === 'Network Error') return 'Cannot reach the server. Is the API running?';
  return fallback;
}

export function apiCode(error) {
  return error?.response?.data?.error?.code || null;
}

export function apiDetails(error) {
  const details = error?.response?.data?.error?.details;
  if (Array.isArray(details)) return details;
  return [];
}

/** GET helper returning the `data` envelope. */
export async function get(url, params) {
  const res = await api.get(url, { params });
  return res.data?.data;
}

export async function getWithMeta(url, params) {
  const res = await api.get(url, { params });
  return { data: res.data?.data, meta: res.data?.meta };
}

export async function post(url, body) {
  const res = await api.post(url, body);
  return res.data?.data;
}

export async function patch(url, body) {
  const res = await api.patch(url, body);
  return res.data?.data;
}

export async function del(url) {
  const res = await api.delete(url);
  return res.data?.data;
}

/** Download a binary report (CSV/XLSX) respecting the server filename. */
export async function downloadReport(kind, params, format = 'xlsx') {
  const res = await api.get(`/reports/${kind}`, {
    params: { ...params, format },
    responseType: 'blob',
  });
  const disposition = res.headers['content-disposition'] || '';
  const match = disposition.match(/filename="?([^";]+)"?/);
  const filename = match ? match[1] : `${kind}-report.${format}`;
  const url = window.URL.createObjectURL(new Blob([res.data]));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
  return filename;
}

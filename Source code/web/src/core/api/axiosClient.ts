import axios from 'axios';

const API_BASE = process.env.REACT_APP_API_URL || '/api/v1';

const axiosClient = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
});

axiosClient.interceptors.request.use((config) => {
  const url = config.url || '';
  const isPublicEndpoint =
    url.startsWith('/public/') ||
    url.includes('/auth/login') ||
    url.includes('/auth/register') ||
    url.includes('/auth/forgot-password') ||
    url.includes('/auth/reset-password');
  const token = localStorage.getItem('token');
  if (token && config.headers && !isPublicEndpoint) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

axiosClient.interceptors.response.use(
  (res) => res,
  async (error) => {
    const requestUrl: string = error.config?.url || '';
    const isAuthRequest =
      requestUrl.includes('/auth/login') ||
      requestUrl.includes('/auth/register') ||
      requestUrl.includes('/auth/change-password');
    const isPublicRoute =
      window.location.pathname === '/login' ||
      window.location.pathname === '/trace' ||
      window.location.pathname.startsWith('/trace/');

    if (error.response?.status === 401 && !isAuthRequest && !isPublicRoute) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }

    let message = error.response?.data?.msg || error.response?.data?.message;
    if (!message && error.response?.data instanceof Blob) {
      try {
        const text = await error.response.data.text();
        const parsed = JSON.parse(text);
        message = parsed?.msg || parsed?.message;
      } catch {
        // Keep default axios error message if blob is not JSON.
      }
    }
    if (typeof message === 'string' && message.trim()) {
      error.message = message;
    }
    return Promise.reject(error);
  }
);

export default axiosClient;

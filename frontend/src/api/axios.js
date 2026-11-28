import axios from 'axios';

// Backend address. An EMPTY value means "same address as the website"
// (used by the Docker setup where nginx forwards /api to the backend).
export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000';

// withCredentials makes the browser send the httpOnly auth cookie cross-origin
const api = axios.create({
  baseURL: `${API_URL}/api`,
  withCredentials: true,
});

// If the session expires while using the app, tell AuthContext to log out
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url || '';
    if (err.response?.status === 401 && !url.startsWith('/auth/')) {
      window.dispatchEvent(new Event('auth:expired'));
    }
    return Promise.reject(err);
  }
);

// Turns an axios error into a message that is safe to show the user
export const getErrorMessage = (err, fallback = 'Something went wrong. Please try again.') => {
  if (err.response?.data?.message) return err.response.data.message;
  if (err.request) return 'Cannot reach the server. Check your connection.';
  return fallback;
};

export default api;

// The version and build time are stamped in at build time by vite.config.js.
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
export const BUILD_TIME = typeof __APP_BUILT__ !== 'undefined' ? __APP_BUILT__ : '';

// Clears whatever the browser saved for this site and loads it again, so a new
// build is picked up without hunting through browser settings.
export const reloadLatest = async () => {
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map((registration) => registration.update().catch(() => {}))
      );
    }
  } catch {
    /* the reload below is the part that matters */
  }
  if (typeof window !== 'undefined') window.location.reload();
};

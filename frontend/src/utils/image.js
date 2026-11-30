// Phones hand over pictures in whatever format the camera likes (HEIC on
// iPhone, WebP or even a typeless blob on Android). This turns anything the
// browser can decode into a normal JPEG, and shrinks pictures that are too big
// to upload. If decoding fails, the original file is returned and the server
// still accepts it.

const BROWSER_FRIENDLY = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_DIMENSION = 1600;
const MAX_BYTES = 4 * 1024 * 1024;

const loadBitmap = async (file) => {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      /* fall through to the <img> loader */
    }
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode-failed'));
    };
    image.src = url;
  });
};

export const formatDuration = (seconds) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

export const prepareImage = async (file) => {
  if (!file) return file;

  const friendly = BROWSER_FRIENDLY.includes(file.type);
  // A small, already-browser-friendly picture can go up untouched (this keeps
  // animated GIFs animated).
  if (friendly && file.size <= MAX_BYTES) return file;

  try {
    const bitmap = await loadBitmap(file);
    const width = bitmap.width || 0;
    const height = bitmap.height || 0;
    if (!width || !height) return file;

    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));

    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (typeof bitmap.close === 'function') bitmap.close();

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob) return file;

    const base = (file.name || 'photo').replace(/\.[^./\\]+$/, '') || 'photo';
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  }
};

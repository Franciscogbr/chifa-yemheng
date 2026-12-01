const raw = import.meta.env.VITE_API_URL?.trim();
const isProd = import.meta.env.PROD || import.meta.env.MODE === 'production';

if (!raw) {
  if (isProd) {
    console.warn('VITE_API_URL no definida. Usando el backend de producción configurado.');
  } else {
    console.warn('VITE_API_URL no definida. Usando http://localhost:3001/api/v1 (solo desarrollo).');
  }
}

export const API_URL = raw || (isProd
  ? 'https://chifa-yemheng.onrender.com/api/v1'
  : 'http://localhost:3001/api/v1');

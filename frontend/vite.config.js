import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'TERRALERT_'), ...process.env };
  const legacy = env.TERRALERT_API_URL;
  // The smoke-test variable can refer to Vite itself. Never use its standard
  // frontend ports as a proxy target.
  const devAddress = /^https?:\/\/(?:localhost|127\.0\.0\.1):(?:5173|4173)\/?$/;
  const target = env.TERRALERT_BACKEND_URL || (legacy && !devAddress.test(legacy) ? legacy : 'http://127.0.0.1:8000');
  const backend = new URL(target);
  if (!['http:', 'https:'].includes(backend.protocol) || backend.username || backend.password ||
      backend.pathname !== '/' || backend.search || backend.hash || devAddress.test(backend.href)) {
    throw new Error('TERRALERT_BACKEND_URL must be the FastAPI origin, for example http://127.0.0.1:8000.');
  }
  const proxy = { '/api': { target: backend.origin, changeOrigin: true } };
  return { esbuild: { jsx: 'automatic' }, server: { proxy }, preview: { proxy } };
});

import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const apiPort = Number(process.env.API_PORT || 4000);

export default defineConfig({
  plugins: [react()],
  // 견적 사이트의 *.test.mjs는 node:test로 돌립니다(rentcar에서 npm test).
  test: { exclude: [...configDefaults.exclude, 'rentcar/**'] },
  server: {
    host: '127.0.0.1',
    port: 5173,
    open: false,
    strictPort: false,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
});

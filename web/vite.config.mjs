import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/',
  server: { port: 5174, host: true },
  build: {
    // 直接构建到后端的静态目录:后端 service/index.js 会 serve ../build。
    // 这样 `npm run build` 后,打开 http://<后端IP>:8888 即是这份干净前端,
    // 且前端默认连当前 host:port,无需手填服务器地址。
    outDir: '../server/build',
    emptyOutDir: true,
    chunkSizeWarningLimit: 3000,
  },
});

import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  build: {
    target: 'esnext',
    outDir: 'dist',
  },
  resolve: {
    alias: {
      '@zombie-survivor/shared': path.resolve(__dirname, '../shared/src'),
    },
  },
  server: {
    proxy: {
      // Colyseus matchmaking HTTP + WebSocket
      '/matchmake': {
        target: 'http://localhost:2567',
        ws: true,
      },
      // Colyseus room connections (WebSocket upgrade)
      '/game': {
        target: 'http://localhost:2567',
        ws: true,
      },
    },
  },
  root: '.',
});

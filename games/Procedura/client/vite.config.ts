import { defineConfig } from 'vite';

// Both ports can be overridden so a second, separate test copy can run beside the usual one
const serverPort = process.env.PROCEDURA_SERVER_PORT ?? '3001';
const clientPort = Number(process.env.PROCEDURA_CLIENT_PORT ?? 5173);

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three';
          }
        },
      },
    },
  },
  server: {
    port: clientPort,
    host: true,
    proxy: {
      '/socket.io': {
        target: `http://localhost:${serverPort}`,
        ws: true,
        changeOrigin: true,
      },
      '/api': {
        target: `http://localhost:${serverPort}`,
        changeOrigin: true,
      },
    },
  },
});

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  base: './', // important for Electron file:// protocol
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            if (id.includes('/components/liquid-glass/') || id.includes('\\components\\liquid-glass\\')) {
              return 'vendor-liquid-glass';
            }
            return undefined;
          }
          if (id.includes('react-dom') || id.includes('react/')) return 'vendor-react';
          if (id.includes('/motion/') || id.includes('framer-motion')) return 'vendor-motion';
          if (id.includes('@astryxdesign') || id.includes('@stylexjs')) return 'vendor-astryx';
          if (id.includes('@ui-sdk')) return 'vendor-uisdk';
          if (id.includes('pulsoicon-react') || id.includes('lucide-react')) return 'vendor-icons';
          return undefined;
        }
      }
    }
  }
});

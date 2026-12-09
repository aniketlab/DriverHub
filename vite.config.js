import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  base: './', // important for Electron file:// protocol
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-dom') || id.includes('react/')) return 'vendor-react';
          if (id.includes('/motion/') || id.includes('framer-motion')) return 'vendor-motion';
          if (id.includes('@astryxdesign') || id.includes('@stylexjs')) return 'vendor-astryx';
          if (id.includes('pulsoicon-react') || id.includes('lucide-react')) return 'vendor-icons';
          return undefined;
        }
      }
    }
  }
});

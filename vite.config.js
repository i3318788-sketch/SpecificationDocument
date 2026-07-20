import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    watch: {
      // Docker Desktop's bind mounts (especially on Windows) don't reliably
      // propagate filesystem change events into the container, so chokidar's
      // default watcher silently never fires — confirmed directly (edited a
      // file with the dev container running, no HMR, no reload). Polling
      // works regardless of host OS or file-sharing backend, at the cost of
      // some CPU. Only turned on inside the Docker dev container (see
      // docker-compose.override.yml, which sets CHOKIDAR_USEPOLLING=true) so
      // bare-metal `npm run dev` keeps the cheaper native watcher.
      usePolling: process.env.CHOKIDAR_USEPOLLING === 'true',
    },
  },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2022',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'stellar', test: /node_modules[\\/]@stellar[\\/](stellar-sdk|js-xdr)/ },
            { name: 'crypto', test: /node_modules[\\/]@noble/ },
          ],
        },
      },
    },
  },
})

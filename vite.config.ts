import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `aws amplifygen3 local run` and every Amplify deployment set these two for the
// dev server and the build. Both are safe in browser code: the publishable key
// only ever grants the `anon` role, and row level security does the rest.
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '',
    ),
  },
  build: { target: 'es2022' },
})

/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  readonly VITE_GOOGLE_CLIENT_ID?: string
  readonly VITE_INTRO_VIDEO_URL?: string
  /** Set by the build (vite.config.ts), never in .env; absent in dev. */
  readonly VITE_APP_VERSION?: string
}

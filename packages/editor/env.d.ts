/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare const __APP_VERSION__: string

interface Window {
  /** Optional inline runtime config injected via a <script> tag before app boot. */
  __BC_CONFIG__?: {
    supabaseUrl?: string
    supabaseAnonKey?: string
    placeSearchUrl?: string
  }
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}

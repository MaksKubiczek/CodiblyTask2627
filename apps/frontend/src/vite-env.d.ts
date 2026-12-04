/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Backend origin, e.g. https://codibly-api.onrender.com. Empty = same origin (dev proxy). */
  readonly VITE_API_URL?: string;
}

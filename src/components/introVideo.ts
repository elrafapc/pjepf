/**
 * The 2-minute introduction video, from VITE_INTRO_VIDEO_URL. Empty (the default) hides its step
 * in "Primeiros passos". Only a web address is accepted.
 */
export function introVideoUrl(): string {
  const url = (import.meta.env.VITE_INTRO_VIDEO_URL ?? '').trim()
  return /^https?:\/\//i.test(url) ? url : ''
}

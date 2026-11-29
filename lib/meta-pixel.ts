/** Browser side of the Meta Pixel. Does nothing unless the pixel is on the page (US shop only). */

type Fbq = (...args: unknown[]) => void

export function pixelTrack(event: string, params: Record<string, unknown>, eventId?: string) {
  if (typeof window === 'undefined') return
  const fbq = (window as unknown as { fbq?: Fbq }).fbq
  if (!fbq) return
  if (eventId) fbq('track', event, params, { eventID: eventId })
  else fbq('track', event, params)
}

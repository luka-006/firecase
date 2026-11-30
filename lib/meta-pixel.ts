/**
 * Browser Meta Pixel for the EU shop (and the helpers the US shop pixel reuses).
 * Nothing here contacts Meta. The script is inserted only after marketing consent.
 */

export const CONSENT_KEY = 'fc_consent'
export const CONSENT_VERSION_KEY = 'fc_consent_v'
/** Bump when the cookie notice starts covering a new purpose, so an old choice is not reused. */
export const CONSENT_VERSION = '2'
export const CONSENT_GRANTED_EVENT = 'fc:consent-all'
export const PIXEL_READY_EVENT = 'fc:pixel-ready'

/** Official base-code URL. Not requested until the visitor accepts marketing cookies. */
export const META_PIXEL_SRC = 'https://connect.facebook.net/en_US/fbevents.js'

/**
 * EU shop pixel. Empty when `NEXT_PUBLIC_META_PIXEL_ID` is unset or blank,
 * so a build without the variable still succeeds and the pixel stays off.
 */
export function euMetaPixelId(): string {
  return (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim()
}

/** US shop pixel: META_PIXEL_ID if set, otherwise the same pixel as the HR/EU shop. */
export function usMetaPixelId(): string {
  return (process.env.META_PIXEL_ID ?? '').trim() || euMetaPixelId()
}

export function parseConsent(choice: string | null | undefined, version: string | null | undefined): 'all' | 'necessary' | null {
  if (version !== CONSENT_VERSION) return null
  if (choice === 'all' || choice === 'necessary') return choice
  return null
}

export function shouldLoadMetaPixel(choice: string | null | undefined, version: string | null | undefined, pixelId: string | null | undefined): boolean {
  return parseConsent(choice, version) === 'all' && !!pixelId?.trim()
}

export function viewContentParams(input: { id: number; name: string; value: number; currency: string }) {
  return {
    content_ids: [String(input.id)],
    content_name: input.name,
    content_type: 'product' as const,
    value: input.value,
    currency: input.currency.toUpperCase(),
  }
}

export function purchaseParams(input: { value: number; currency: string; contentIds: string[]; numItems: number }) {
  return {
    value: input.value,
    currency: input.currency.toUpperCase(),
    content_ids: input.contentIds,
    content_type: 'product' as const,
    num_items: input.numItems,
  }
}

export const purchaseDedupeKey = (eventId: string) => `fc_px_${eventId}`

/** True the first time `key` is stored. A later reload returns false. */
export function claimOnce(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string): boolean {
  try {
    if (storage.getItem(key)) return false
  } catch { /* private mode: still allow one send */ }
  try { storage.setItem(key, '1') } catch { /* ignore */ }
  return true
}

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void
  queue?: unknown[]
  loaded?: boolean
  version?: string
  push?: Fbq
}

type PixelWindow = Window & { fbq?: Fbq; _fbq?: Fbq }

/**
 * Meta's base snippet. Uses the `arguments` object the way fbevents.js expects,
 * and inserts the script next to an existing one so Firefox loads it.
 * No-ops when the stub is already on the page.
 */
export function installMetaPixel(pixelId: string, env?: { win?: PixelWindow; doc?: Document }): boolean {
  const win = (env?.win ?? window) as PixelWindow
  const doc = env?.doc ?? document
  if (win.fbq || !pixelId.trim()) return false
  const n = function (this: Fbq) {
    // fbevents.js replays `arguments` objects, not rest-parameter arrays.
    // eslint-disable-next-line prefer-rest-params
    const args = arguments
    if (n.callMethod) n.callMethod.apply(n, args as unknown as unknown[])
    else n.queue!.push(args)
  } as unknown as Fbq
  n.push = n
  n.loaded = true
  n.version = '2.0'
  n.queue = []
  win.fbq = n
  win._fbq = n
  const s = doc.createElement('script')
  s.async = true
  s.src = META_PIXEL_SRC
  const first = doc.getElementsByTagName('script')[0]
  if (first?.parentNode) first.parentNode.insertBefore(s, first)
  else (doc.head || doc.documentElement).appendChild(s)
  n('init', pixelId)
  n('track', 'PageView')
  win.dispatchEvent(new Event(PIXEL_READY_EVENT))
  return true
}

type TrackFn = (...args: unknown[]) => void

/** Sends an event only when the stub is already installed (after consent). */
export function pixelTrack(event: string, params?: Record<string, unknown>, eventId?: string) {
  if (typeof window === 'undefined') return
  const fbq = (window as unknown as { fbq?: TrackFn }).fbq
  if (!fbq) return
  if (eventId) fbq('track', event, params ?? {}, { eventID: eventId })
  else if (params && Object.keys(params).length) fbq('track', event, params)
  else fbq('track', event)
}

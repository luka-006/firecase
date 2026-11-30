'use client'
import { useEffect } from 'react'
import { PIXEL_READY_EVENT, claimOnce, pixelTrack, purchaseDedupeKey, purchaseParams } from '@/lib/meta-pixel'

/** Browser Purchase for a paid order, once per order. Waits until the pixel is allowed to load. */
export function PixelPurchase({ eventId, value, currency, contentIds, numItems }: { eventId: string; value: number; currency: string; contentIds: string[]; numItems: number }) {
  const ids = contentIds.join('\u0001')
  useEffect(() => {
    const key = purchaseDedupeKey(eventId)
    const list = ids ? ids.split('\u0001') : []
    let done = false
    const send = () => {
      if (done) return
      if (!(window as unknown as { fbq?: unknown }).fbq) return
      if (!claimOnce(sessionStorage, key)) { done = true; return }
      done = true
      pixelTrack('Purchase', purchaseParams({ value, currency, contentIds: list, numItems }), eventId)
    }
    send()
    window.addEventListener(PIXEL_READY_EVENT, send)
    return () => window.removeEventListener(PIXEL_READY_EVENT, send)
  }, [eventId, value, currency, ids, numItems])
  return null
}

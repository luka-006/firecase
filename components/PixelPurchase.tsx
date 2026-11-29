'use client'
import { useEffect } from 'react'
import { pixelTrack } from '@/lib/meta-pixel'

/** Browser Purchase for a paid US order, once per order. The server sends the same event_id. */
export function PixelPurchase({ eventId, value, currency, contentIds, numItems }: { eventId: string; value: number; currency: string; contentIds: string[]; numItems: number }) {
  useEffect(() => {
    const key = `fc_px_${eventId}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {}
    // The pixel script may still be loading; fbq queues calls until it is ready.
    const t = setTimeout(() => pixelTrack('Purchase', { value, currency, content_ids: contentIds, content_type: 'product', num_items: numItems }, eventId), 300)
    return () => clearTimeout(t)
  }, [eventId, value, currency, contentIds, numItems])
  return null
}

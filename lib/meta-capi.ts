import 'server-only'
import crypto from 'node:crypto'
import { after } from 'next/server'
import { sql } from './db'
import { SITE_URL } from './config'
import { href } from './routes'
import { metaPurchasePayload } from './meta-events'
import { usMetaPixelId } from './meta-pixel'
import type { Order } from './types'

/** Graph API version for the Conversions API. */
export const META_GRAPH_VERSION = 'v26.0'

const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex')

/**
 * Sends the Purchase of a paid US order to Meta from the server, once. The browser sends the
 * same event with the same event_id, so Meta counts it once. Skipped without a pixel id and
 * META_CAPI_TOKEN, for orders outside the US shop, and unless the buyer accepted cookies.
 */
export async function sendMetaPurchase(order: Order) {
  const pixel = usMetaPixelId()
  const token = process.env.META_CAPI_TOKEN?.trim()
  if (!pixel || !token || order.country !== 'US' || order.metaCapiSentAt) return
  // Only buyers who accepted cookies (the pixel is opt-in too).
  if (order.metaAttribution?.consent !== 'all') return
  // Claim the send first so a webhook and the thank-you page cannot both send it.
  const [claimed] = await sql<{ id: number }[]>`
    update orders set meta_capi_sent_at = now(), meta_capi_error = null
    where id = ${order.id} and meta_capi_sent_at is null returning id`
  if (!claimed) return
  const body = {
    data: [metaPurchasePayload(order, sha, `${SITE_URL}${href('en', 'order', order.publicId)}`)],
    ...(process.env.META_TEST_EVENT_CODE ? { test_event_code: process.env.META_TEST_EVENT_CODE } : {}),
  }
  try {
    const res = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`Meta ${res.status}: ${(await res.text()).slice(0, 300)}`)
  } catch (e) {
    const message = (e as Error).message.replaceAll(token, '***').slice(0, 500)
    console.error('[meta capi]', order.id, message)
    await sql`update orders set meta_capi_sent_at = null, meta_capi_error = ${message} where id = ${order.id}`
  }
}

export function scheduleMetaPurchase(order: Order) {
  if (order.country !== 'US') return
  after(async () => {
    try {
      await sendMetaPurchase(order)
    } catch (e) {
      console.error('[meta capi]', order.id, (e as Error).message)
    }
  })
}

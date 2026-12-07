import { handleBuckydropWebhook } from '@/lib/buckydrop-orders'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// BuckyDrop V2 webhooks: POST {notifyType, notifyBody}, signed with appCode, timestamp and sign in the query string.
// The URL to enter on BuckyDrop's "API Access" page: https://firecase.net/api/buckydrop/webhook
export async function POST(req: Request) {
  const raw = await req.text()
  const q = new URL(req.url).searchParams
  try {
    const r = await handleBuckydropWebhook(raw, {
      appCode: q.get('appCode') ?? '',
      timestamp: q.get('timestamp') ?? '',
      sign: q.get('sign') ?? '',
    })
    return new Response(r.body, { status: r.status })
  } catch (e) {
    // Not 200, so BuckyDrop retries later.
    console.error('[buckydrop webhook]', (e as Error).message)
    return new Response('error', { status: 500 })
  }
}

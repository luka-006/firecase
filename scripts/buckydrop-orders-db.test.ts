import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'

const hasDb = Boolean(process.env.DATABASE_URL)

// Test credentials only: the real ones live in Vercel and are never needed here.
process.env.BUCKYDROP_APP_CODE = 'qa-app-code'
process.env.BUCKYDROP_APP_SECRET = 'qa-app-secret'
delete process.env.BUCKYDROP_SANDBOX

type Call = { path: string; body: Record<string, unknown>; query: URLSearchParams }

function mockFetch(handlers: Record<string, (body: Record<string, unknown>) => unknown>) {
  const calls: Call[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    assert.equal(url.origin, 'https://bdopenapi.buckydrop.com')
    const body = JSON.parse(String(init?.body ?? '{}'))
    calls.push({ path: url.pathname, body, query: url.searchParams })
    const handler = Object.entries(handlers).find(([suffix]) => url.pathname.endsWith(suffix))
    if (!handler) throw new Error(`unexpected BuckyDrop call ${url.pathname}`)
    return new Response(JSON.stringify(handler[1](body)), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}

const ok = (data: unknown) => ({ success: true, code: 0, info: 'Success', data })

test('send, cancel, resend and webhooks update the order', { skip: hasDb ? false : 'DATABASE_URL unset' }, async () => {
  const { sql } = await import('../lib/db.ts')
  const { sendToBuckydrop, cancelInBuckydrop, handleBuckydropWebhook } = await import('../lib/buckydrop-orders.ts')
  const { buckydropSign } = await import('../lib/buckydrop-sign.ts')
  type O = import('../lib/types.ts').Order
  type P = import('../lib/types.ts').Product

  const stamp = Date.now()
  const product = { id: 990000 + (stamp % 9000), supplierUrl: 'https://detail.1688.com/offer/984301384287.html', variants: [{ hr: 'Zlatna', en: 'Gold', sup: 'gold' }], costCents: 87 } as unknown as P
  const items = [{ productId: product.id, slug: 'qa', name: 'QA futrola', variant: 'Zlatna', variantIndex: 0, qty: 2, unitCents: 799 }]
  let orderId = 0
  let orderNumber = 0
  for (let attempt = 0; attempt < 8 && !orderId; attempt++) {
    try {
      orderNumber = 200000 + Math.floor(Math.random() * 700000)
      const [row] = await sql<{ id: number }[]>`
        insert into orders (public_id, order_number, status, email, name, phone, address, city, postal, country, items, subtotal_cents, shipping_cents, total_cents, paid_at)
        values (${crypto.randomBytes(9).toString('hex')}, ${orderNumber}, 'paid', ${`qa-bd-${stamp}@example.com`}, 'QA Kupac', '091 123 4567', 'Ulica 1', 'Knin', '22300', 'HR', ${sql.json(items)}, 1598, 0, 1598, now())
        returning id`
      orderId = row.id
    } catch (e) {
      if (attempt === 7) throw e
    }
  }
  const load = async () => (await sql<O[]>`select * from orders where id = ${orderId}`)[0]

  const detail = {
    spuCode: '984301384287', platform: 'ALIBABA', productName: 'Case', picUrl: 'https://img/x.jpg', beginCount: 1,
    skuList: [
      { skuCode: 'SKU-GOLD', props: [{ propName: 'Color', valueName: 'gold' }], proPrice: { price: 6.3 }, quantity: 100 },
      { skuCode: 'SKU-SILVER', props: [{ propName: 'Color', valueName: 'silver' }], proPrice: { price: 6.3 }, quantity: 100 },
    ],
  }
  const channels = { records: [
    { serviceCode: 'LS-CHEAP', serviceName: 'EUB', totalPrice: 37.37, available: true, isTariffCover: 0 },
    { serviceCode: 'LS-DDP', serviceName: 'YunExpress Economy Air Cargo (General)', totalPrice: 38.54, available: true, isTariffCover: 1 },
  ] }
  let created = 0
  const m = mockFetch({
    '/openapi/product/detail': () => ok(detail),
    '/logistics/channel-carriage-list': () => ok(channels),
    '/openapi/account/balance': () => ok({ currency: 'CNY', availableBalance: 500 }),
    '/shop-order/create': () => ok({ shopOrderNo: `CO${++created}` }),
    '/shop-order/cancel': () => ok(null),
  })
  try {
    // Unknown channel is refused before anything is created.
    const wrong = await sendToBuckydrop(await load(), [product], { skus: ['SKU-GOLD'], channel: 'LS-NOPE' })
    assert.match(wrong.error ?? '', /linija/)
    assert.equal(created, 0)

    const first = await sendToBuckydrop(await load(), [product], { skus: ['SKU-GOLD'], channel: 'LS-DDP' })
    assert.ok(first.ok, first.error)
    const createCall = m.calls.find((c) => c.path.endsWith('/shop-order/create'))!
    assert.equal(createCall.body.partnerOrderNo, `FC${orderNumber}`)
    assert.equal(createCall.body.orderDeliveryLogistics, 'LS-DDP')
    assert.equal(createCall.body.contactPhone, '+385911234567')
    assert.equal(createCall.body.province, 'Šibensko-kninska')
    assert.deepEqual((createCall.body.productList as { skuCode: string; productCount: number; partnerSalePrice: number }[]).map((l) => [l.skuCode, l.productCount, l.partnerSalePrice]), [['SKU-GOLD', 2, 7.99]])
    // Signed exactly over the body that was sent.
    assert.equal(createCall.query.get('sign'), buckydropSign('qa-app-code', JSON.stringify(createCall.body), createCall.query.get('timestamp')!, 'qa-app-secret'))
    let o = await load()
    assert.equal(o.bdShopOrderNo, 'CO1')
    assert.equal(o.bdStatus, 'created')
    assert.equal(o.supplierOrder, 'CO1')
    assert.equal(o.bdEstimateFen, Math.round((6.3 * 2 + 38.54) * 100))

    const again = await sendToBuckydrop(o, [product], { skus: ['SKU-GOLD'], channel: 'LS-DDP' })
    assert.match(again.error ?? '', /već poslana/)
    assert.equal(created, 1)

    const cancelled = await cancelInBuckydrop(o)
    assert.ok(cancelled.ok, cancelled.error)
    o = await load()
    assert.equal(o.bdStatus, 'cancelled')
    assert.equal(o.supplierOrder, '')

    const resent = await sendToBuckydrop(o, [product], { skus: ['SKU-GOLD'], channel: 'LS-DDP' })
    assert.ok(resent.ok, resent.error)
    o = await load()
    assert.equal(o.bdPartnerNo, `FC${orderNumber}-2`)
    assert.equal(o.bdShopOrderNo, 'CO2')
  } finally {
    m.restore()
  }

  // Webhooks for the current partner number.
  const partner = `FC${orderNumber}-2`
  const post = async (payload: unknown, sign?: string) => {
    const raw = JSON.stringify(payload)
    const ts = String(Date.now())
    return handleBuckydropWebhook(raw, { appCode: 'qa-app-code', timestamp: ts, sign: sign ?? buckydropSign('qa-app-code', raw, ts, 'qa-app-secret') })
  }
  try {
    const paidEv = { notifyType: '10', notifyBody: { event: 'order.created', data: { partnerOrderNo: partner, orderInfoList: [{ orderCode: `P${stamp}`, orderStatus: 1, orderTime: '1' }] } } }
    assert.deepEqual(await post(paidEv, 'deadbeef'), { status: 401, body: 'bad sign' })
    assert.deepEqual(await post(paidEv), { status: 200, body: 'ok' })
    assert.equal((await load()).bdStatus, 'paid')
    assert.deepEqual(await post(paidEv), { status: 200, body: 'duplicate' })

    await post({ notifyType: '11', notifyBody: { event: 'logistics.forecast.success', data: { orderCode: `D${stamp}`, partnerOrderNoList: [partner], logisticsOrder: `YT${stamp}`, outboundType: 1 } } })
    let o = await load()
    assert.equal(o.tracking, `YT${stamp}`)
    assert.match(o.trackingUrl, /17track/)
    assert.equal(o.bdStatus, 'parcel')

    await post({ notifyType: '16', notifyBody: { event: 'package.status.update', data: { packageCode: `PK${stamp}`, partnerOrderNoList: [partner], status: 3, updateTime: 1, outboundType: 1 } } })
    o = await load()
    assert.equal(o.bdStatus, 'shipped')
    assert.equal(o.bdPackageCode, `PK${stamp}`)
    assert.equal(o.status, 'paid', 'customer shipped e-mail stays a manual click')

    // A late, older event does not move the order back.
    await post({ notifyType: '10', notifyBody: { event: 'order.updated', data: { partnerOrderNo: partner, orderInfoList: [{ orderCode: `P${stamp}`, orderStatus: 3, orderTime: '2' }] } } })
    assert.equal((await load()).bdStatus, 'shipped')

    // Events for the cancelled first attempt are logged but do not touch the order.
    await post({ notifyType: '18', notifyBody: { event: 'shopOrder.fulfillment.cancelled', data: { openOrderNo: 'CO1', thirdOrderNo: `FC${orderNumber}`, soOrderNo: 'S1', fulfillmentStatus: 4, eventTime: '1', operator: 'open-api', cancelReason: 'x' } } })
    assert.equal((await load()).bdStatus, 'shipped')
  } finally {
    await sql`delete from buckydrop_events where partner_order_no like ${`FC${orderNumber}%`} or dedup_key like ${`%${stamp}%`}`
    await sql`delete from orders where id = ${orderId}`
  }
})

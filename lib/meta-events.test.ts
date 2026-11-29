import assert from 'node:assert/strict'
import test from 'node:test'
import crypto from 'node:crypto'
import { metaPurchasePayload, normalizeForMeta, purchaseEventId } from './meta-events.ts'

const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex')
const order = {
  publicId: 'abc', email: ' John@Example.com ', phone: '(415) 555-0100', name: 'John  Smith', city: 'San Francisco', region: 'ca',
  postal: '94110-1234', country: 'US', totalCents: 2998, currency: 'usd', paidAt: new Date('2026-12-01T10:00:00Z'),
  items: [{ productId: 11, slug: 'tiger', qty: 2, unitCents: 899 }, { productId: 0, slug: '', qty: 1, unitCents: 1200 }],
  metaAttribution: { fbp: 'fb.1.1.2', ip: '1.2.3.4', ua: 'UA' },
}

test('Meta user data is normalised before hashing', () => {
  assert.deepEqual(normalizeForMeta(order), {
    em: 'john@example.com', ph: '14155550100', fn: 'john', ln: 'smith', ct: 'sanfrancisco', st: 'ca', zp: '94110', country: 'us',
  })
})

test('Purchase payload: same event id as the browser, hashed data, dollars', () => {
  const p = metaPurchasePayload(order, sha, 'https://firecase.net/en/order/abc')
  assert.equal(p.event_id, purchaseEventId('abc'))
  assert.equal(p.event_id, 'order-abc')
  assert.equal(p.event_time, Math.floor(new Date('2026-12-01T10:00:00Z').getTime() / 1000))
  assert.deepEqual(p.user_data.em, [sha('john@example.com')])
  assert.equal(p.user_data.fbp, 'fb.1.1.2')
  assert.equal(p.user_data.client_ip_address, '1.2.3.4')
  assert.equal('fbc' in p.user_data, false)
  assert.equal(p.custom_data.currency, 'USD')
  assert.equal(p.custom_data.value, 29.98)
  assert.equal(p.custom_data.num_items, 3)
  assert.deepEqual(p.custom_data.contents.map((c) => c.id), ['11', 'set-built'])
})

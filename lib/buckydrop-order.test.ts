import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildRemark,
  buildShopOrderBody,
  engravingRemark,
  REMARK_MAX,
  canCancel,
  defaultChannel,
  matchSku,
  nextStatus,
  orderProblems,
  parseWebhook,
  partnerOrderNo,
  skuPriceCny,
  statusFromDetail,
  trackingFromTrace,
  usableChannels,
  type BdProductLite,
  type ShopOrderInput,
} from './buckydrop-order.ts'

const marble: BdProductLite = {
  spuCode: '984301384287',
  platform: 'ALIBABA',
  proPrice: { price: 6.3 },
  skuList: [
    { skuCode: 'A1', props: [{ propName: 'Color', valueName: 'gold' }, { propName: 'specification', valueName: 'Movement not included' }], proPrice: { price: 6.3 } },
    { skuCode: 'A2', props: [{ propName: 'Color', valueName: 'silver' }, { propName: 'specification', valueName: 'Movement not included' }], proPrice: { price: 6.5 } },
    { skuCode: 'A3', props: [{ propName: 'Color', valueName: 'silver grey' }, { propName: 'specification', valueName: 'Movement not included' }] },
    { skuCode: 'A4', props: [{ propName: 'Color', valueName: 'green' }, { propName: 'specification', valueName: 'Movement not included' }] },
  ],
}

test('matchSku: stored BuckyDrop SKU wins', () => {
  assert.deepEqual(matchSku(marble, { option: 'whatever', sku: 'A4' }), { skuCode: 'A4', how: 'sku' })
})

test('matchSku: option text equal to the colour', () => {
  assert.deepEqual(matchSku(marble, { option: 'Gold', sku: '' }), { skuCode: 'A1', how: 'exact' })
  assert.deepEqual(matchSku(marble, { option: 'gold / Movement not included', sku: '' }), { skuCode: 'A1', how: 'exact' })
})

test('matchSku: longer option names the colour as whole words, longest colour wins', () => {
  assert.deepEqual(matchSku(marble, { option: 'No2 silver grey', sku: '' }), { skuCode: 'A3', how: 'tokens' })
  assert.deepEqual(matchSku(marble, { option: 'No1 green', sku: '' }), { skuCode: 'A4', how: 'tokens' })
})

test('matchSku: no option or unknown option is ambiguous, one SKU needs no option', () => {
  assert.equal(matchSku(marble, { option: '', sku: '' }).how, 'ambiguous')
  assert.equal(matchSku(marble, { option: 'purple', sku: '' }).how, 'ambiguous')
  assert.equal(matchSku({ skuList: [] }, { option: 'gold', sku: '' }).how, 'none')
  assert.deepEqual(matchSku({ skuList: [{ skuCode: 'X' }] }, { option: '', sku: '' }), { skuCode: 'X', how: 'only' })
})

test('skuPriceCny falls back from SKU offer to product price', () => {
  assert.equal(skuPriceCny(marble.skuList![1], marble), 6.5)
  assert.equal(skuPriceCny(marble.skuList![2], marble), 6.3)
  assert.equal(skuPriceCny({ priceCent: undefined, price: { priceCent: 420 } } as never, null), 4.2)
})

const channels = [
  { serviceCode: 'LS1', serviceName: '4PX clothing Registered Air Mail', totalPrice: 37.25, available: true, isTariffCover: 0 },
  { serviceCode: 'LS2', serviceName: 'EUB', totalPrice: 37.37, available: true, isTariffCover: 0 },
  { serviceCode: 'LS3', serviceName: 'YunExpress Economy Air Cargo (General)', totalPrice: 38.54, available: true, isTariffCover: 1 },
  { serviceCode: 'LS4', serviceName: 'Some line', totalPrice: 20, available: false },
  { serviceCode: 'LS5', serviceName: 'Cheap line', totalPrice: 30, available: true, restrictedGoods: 'Only ordinary clothing products are accepted' },
]

test('channels: clothing-only and unavailable lines are dropped, duty-covered line is the default', () => {
  assert.deepEqual(usableChannels(channels).map((c) => c.serviceCode), ['LS2', 'LS3'])
  assert.equal(defaultChannel(channels), 'LS3')
  assert.equal(defaultChannel(channels.filter((c) => c.serviceCode !== 'LS3')), 'LS2')
  assert.equal(defaultChannel([]), '')
})

test('partnerOrderNo gets a suffix on a resend', () => {
  assert.equal(partnerOrderNo(482913, 1), 'FC482913')
  assert.equal(partnerOrderNo(482913, 3), 'FC482913-3')
})

const input: ShopOrderInput = {
  partnerOrderNo: 'FC482913',
  orderNumber: 482913,
  orderTimeMs: 1796000000000,
  name: 'Ana Horvat',
  phone: '+385911234567',
  email: 'ana@example.com',
  street: 'Ilica 1',
  postal: '10000',
  city: 'Zagreb',
  province: 'Grad Zagreb / Zagrebačka',
  countryCode: 'hr',
  currency: 'eur',
  serviceCode: 'LS3',
  remark: 'No invoice in the parcel.',
  lines: [{ productName: 'Marble: Zlatna', productAttribute: 'gold', productCount: 2, skuCode: 'A1', spuCode: '984301384287', productPrice: 6.3, platform: 'ALIBABA', productLink: 'https://detail.1688.com/offer/984301384287.html', salePrice: 7.99 }],
}

test('buildShopOrderBody maps the order to the Create Shop Order fields', () => {
  const b = buildShopOrderBody(input)
  assert.equal(b.partnerOrderNo, 'FC482913')
  assert.equal(b.countryCode, 'HR')
  assert.equal(b.country, 'Croatia')
  assert.equal(b.province, 'Grad Zagreb / Zagrebačka')
  assert.equal(b.orderDeliveryLogistics, 'LS3')
  assert.equal(b.partnerSaleCurrency, 'EUR')
  assert.equal(b.orderTotalAmount, 15.98)
  assert.equal(b.productList[0].productPrice, 6.3)
  assert.equal(b.productList[0].partnerSalePrice, 7.99)
  assert.equal(b.productList[0].productCount, 2)
  assert.equal(buildShopOrderBody({ ...input, province: '' }).province, 'Zagreb')
})

test('orderProblems lists what blocks the send', () => {
  assert.deepEqual(orderProblems(input), [])
  const bad = orderProblems({ ...input, phone: ' ', serviceCode: '', lines: [{ ...input.lines[0], skuCode: '' }] })
  assert.equal(bad.length, 3)
})

test('nextStatus never moves back, cancel always wins', () => {
  assert.equal(nextStatus('', 'created'), 'created')
  assert.equal(nextStatus('shipped', 'paid'), 'shipped')
  assert.equal(nextStatus('paid', 'shipped'), 'shipped')
  assert.equal(nextStatus('shipped', 'cancelled'), 'cancelled')
  assert.equal(nextStatus('cancelled', 'fulfilled'), 'cancelled')
  assert.equal(nextStatus('created', 'failed'), 'failed')
  assert.equal(nextStatus('paid', 'failed'), 'paid')
  assert.equal(nextStatus('paid', ''), 'paid')
})

test('canCancel only before submission', () => {
  assert.equal(canCancel('created', 'CO1'), true)
  assert.equal(canCancel('failed', 'CO1'), true)
  assert.equal(canCancel('paid', 'CO1'), false)
  assert.equal(canCancel('created', ''), false)
})

test('parseWebhook: order created, failed and cancelled (notifyType 10)', () => {
  const created = parseWebhook(JSON.stringify({ notifyType: '10', notifyBody: { event: 'order.created', data: { partnerOrderNo: 'FC1', orderInfoList: [{ orderCode: 'P1', orderStatus: 0, orderTime: '1' }, { orderCode: 'P2', orderStatus: 1, orderTime: '1' }] } } }))!
  assert.equal(created.status, 'pending_payment')
  assert.deepEqual(created.partnerOrderNos, ['FC1'])
  assert.match(created.key, /^10:FC1:order\.created:P1:0,P2:1$/)
  const failed = parseWebhook(JSON.stringify({ notifyType: '10', notifyBody: { event: 'order.failed', data: { partnerOrderNo: 'FC1', orderInfoList: [], failedInfo: { failCode: 'E1', failMessage: 'Out of stock' } } } }))!
  assert.equal(failed.status, 'failed')
  assert.equal(failed.note, 'Out of stock')
  const cancelled = parseWebhook(JSON.stringify({ notifyType: '10', notifyBody: { event: 'order.updated', data: { partnerOrderNo: 'FC1', orderInfoList: [{ orderCode: 'P1', orderStatus: 8 }] } } }))!
  assert.equal(cancelled.status, 'cancelled')
})

test('parseWebhook: logistics forecast gives the tracking number (11)', () => {
  const w = parseWebhook(JSON.stringify({ notifyType: '11', notifyBody: { event: 'logistics.forecast.success', data: { orderCode: 'D1', partnerOrderNoList: ['FC1'], logisticsOrder: 'YT123', turnOrder: '', outboundType: 1 } } }))!
  assert.equal(w.tracking, 'YT123')
  assert.equal(w.status, 'parcel')
  const turn = parseWebhook(JSON.stringify({ notifyType: '11', notifyBody: { event: 'logistics.turnOrder.update', data: { orderCode: 'D1', partnerOrderNoList: ['FC1'], logisticsOrder: 'YT123', turnOrder: 'LV999', outboundType: 1 } } }))!
  assert.equal(turn.tracking, 'LV999')
  assert.notEqual(turn.key, w.key)
})

test('parseWebhook: parcel shipped (16) and fulfilment (18)', () => {
  const p = parseWebhook(JSON.stringify({ notifyType: '16', notifyBody: { event: 'package.status.update', data: { packageCode: 'PK1', partnerOrderNoList: ['FC1'], status: 3, updateTime: 1, outboundType: 1 } } }))!
  assert.equal(p.status, 'shipped')
  assert.equal(p.packageCode, 'PK1')
  const f = parseWebhook(JSON.stringify({ notifyType: '18', notifyBody: { event: 'shopOrder.fulfillment.cancelled', data: { openOrderNo: 'CO1', thirdOrderNo: 'FC1', soOrderNo: 'S1', fulfillmentStatus: 4, eventTime: '1', operator: 'seller', cancelReason: 'x' } } }))!
  assert.equal(f.status, 'cancelled')
  assert.deepEqual(f.partnerOrderNos, ['FC1'])
})

test('parseWebhook: other types are kept for the log, junk is null', () => {
  const pay = parseWebhook(JSON.stringify({ notifyType: '17', notifyBody: { tradeType: 1, orderType: 1, businessType: 101, orderNo: 'PO1', feeType: 1 } }))!
  assert.equal(pay.status, '')
  assert.match(pay.key, /^17:PO1:/)
  assert.equal(parseWebhook('not json'), null)
  assert.equal(parseWebhook(JSON.stringify({ notifyType: 1 })), null)
})

test('statusFromDetail: slowest purchase order decides, parcel and cancel win', () => {
  assert.deepEqual(statusFromDetail({ shopOrderInfo: { shopOrderNo: 'CO1' } }), { status: 'created', packageCode: '', note: '', shopOrderNo: 'CO1' })
  assert.equal(statusFromDetail({ shopOrderInfo: { shopOrderNo: 'CO1' }, poOrderList: [{ orderStatus: 0 }, { orderStatus: 9 }] }).status, 'pending_payment')
  assert.equal(statusFromDetail({ poOrderList: [{ orderStatus: 9 }, { orderStatus: 7 }] }).status, 'in_warehouse')
  assert.equal(statusFromDetail({ poOrderList: [{ orderStatus: 8 }] }).status, 'cancelled')
  assert.equal(statusFromDetail({ soOrderInfo: { orderStatus: 2 }, poOrderList: [{ orderStatus: 9 }] }).status, 'cancelled')
  const p = statusFromDetail({ poOrderList: [{ orderStatus: 9 }], orderPackageList: [{ packageInfo: { packageCode: 'PK1' } }] })
  assert.equal(p.status, 'parcel')
  assert.equal(p.packageCode, 'PK1')
  assert.equal(statusFromDetail({ poOrderList: [{ orderStatus: 11 }], orderPackageList: [{ packageInfo: { packageCode: 'PK1' } }] }).status, 'shipped')
  assert.equal(statusFromDetail({ soOrderInfo: { failureReasonList: [{ failureContent: 'Out of stock' }] } }).note, 'BuckyDrop: Out of stock')
})

test('trackingFromTrace prefers the carrier number', () => {
  assert.equal(trackingFromTrace({ traceNo: 'T1', providerTraceNo: 'P1', carrierTraceNo: 'C1' }), 'C1')
  assert.equal(trackingFromTrace({ traceNo: 'T1' }), 'T1')
  assert.equal(trackingFromTrace(null), '')
})

test('engravings go into the order remark in the format BuckyDrop asked for', () => {
  const e = engravingRemark([
    { skuCode: '123456', productName: 'Ornament', engraving: 'Lucas' },
    { skuCode: '789012', productName: 'Marble', engraving: '' },
    { skuCode: '345678', productName: 'Saddler', engraving: "Emma's" },
  ])
  assert.equal(e, "SKU 123456 / Ornament: Engrave 'Lucas'; SKU 345678 / Saddler: Engrave 'Emma’s'")
  const r = buildRemark('Dropshipping order.', e, ['Marble: note'])
  assert.ok(r?.startsWith(`ENGRAVING: ${e}.`))
  assert.ok(r?.endsWith('Marble: note'))
  assert.equal(buildRemark('Note.', '', []), 'Note.')
  assert.equal(buildRemark('Note.', 'x'.repeat(REMARK_MAX), []), null)
})

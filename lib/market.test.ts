import assert from 'node:assert/strict'
import test from 'node:test'
import { EU_MARKET, formatCents, formatWhole, marketCents, marketFor, pickMarket, toUsdCents, usMarket } from './market.ts'
import { priceOrder } from './commerce.ts'
import { pageLocale, toInternal, hrefFromInternal, switchLocale } from './routes.ts'
import { isUsState, isUsZip } from './us-states.ts'

test('dollar prices: euro × rate, up to the next .99', () => {
  assert.equal(toUsdCents(799, 1.1), 899)
  assert.equal(toUsdCents(849, 1.1), 999)
  assert.equal(toUsdCents(999, 1.1), 1099)
  assert.equal(toUsdCents(1999, 1.1), 2199)
  assert.equal(toUsdCents(900, 1.0), 999)
  assert.equal(toUsdCents(0, 1.1), 0)
  assert.equal(toUsdCents(-5, 1.1), 0)
  // never below the converted amount
  for (let e = 1; e < 20000; e += 37) {
    const usd = toUsdCents(e, 1.0936)
    assert.ok(usd >= e * 1.0936 - 0.5, `${e}`)
    assert.equal(usd % 100, 99, `${e}`)
  }
})

test('market follows the page segment and the admin switch', () => {
  assert.deepEqual(marketFor('us', { shipUs: true, usdRate: 1.2 }), usMarket(1.2))
  assert.deepEqual(marketFor('us', { shipUs: false, usdRate: 1.2 }), EU_MARKET)
  assert.deepEqual(marketFor('en', { shipUs: true, usdRate: 1.2 }), EU_MARKET)
  assert.deepEqual(marketFor('hr', { shipUs: true, usdRate: 1.2 }), EU_MARKET)
  assert.equal(marketCents(799, EU_MARKET), 799)
  assert.equal(marketCents(799, usMarket(1.1)), 899)
})

test('a remembered choice wins over the visitor country', () => {
  assert.equal(pickMarket(undefined, 'US'), 'us')
  assert.equal(pickMarket(undefined, 'us'), 'us')
  assert.equal(pickMarket(undefined, 'HR'), 'eu')
  assert.equal(pickMarket(undefined, null), 'eu')
  assert.equal(pickMarket('eu', 'US'), 'eu')
  assert.equal(pickMarket('us', 'DE'), 'us')
  assert.equal(pickMarket('junk', 'US'), 'us')
})

test('formats: euros as before, dollars US style', () => {
  assert.equal(formatCents(799, 'hr'), new Intl.NumberFormat('hr-HR', { style: 'currency', currency: 'EUR' }).format(7.99))
  assert.equal(formatCents(799, 'en'), '€7.99')
  assert.equal(formatCents(899, 'en', 'usd'), '$8.99')
  assert.equal(formatCents(899, 'hr', 'usd'), '$8.99')
  assert.equal(formatWhole(3500, 'en', 'usd'), '$35')
})

test('US delivery has its own price and free amount', () => {
  const s = { shippingCents: 499, freeThresholdCents: 4000, euShippingCents: 999, usShippingCents: 599, usFreeThresholdCents: 3500 }
  assert.equal(priceOrder(2697, 3, false, 'US', s).shippingCents, 599)
  assert.equal(priceOrder(3597, 4, false, 'US', s).shippingCents, 0)
  assert.equal(priceOrder(2697, 3, false, 'US', s, 0, true).shippingCents, 0)
  assert.equal(priceOrder(2697, 3, false, 'US', s, 5).promoDiscountCents, 135)
  assert.equal(priceOrder(2000, 3, false, 'HR', s).shippingCents, 499)
  assert.equal(priceOrder(2000, 3, false, 'DE', s).shippingCents, 999)
})

test('the internal us segment reads as English and never leaks into links', () => {
  assert.equal(pageLocale('us'), 'en')
  assert.equal(pageLocale('en'), 'en')
  assert.equal(pageLocale('hr'), 'hr')
  assert.equal(pageLocale('xx'), 'hr')
  assert.equal(toInternal('/us/product/tiger'), '/en/product/tiger')
  assert.equal(toInternal('/en/shop'), '/en/shop')
  assert.equal(hrefFromInternal('/us/product/tiger', 'en'), '/en/product/tiger')
  assert.equal(hrefFromInternal('/us/shop', 'hr'), '/trgovina')
  assert.equal(switchLocale('/us/shop', 'hr'), '/trgovina')
})

test('US address checks', () => {
  assert.equal(isUsState('CA'), true)
  assert.equal(isUsState('DC'), true)
  assert.equal(isUsState('XX'), false)
  assert.equal(isUsZip('90210'), true)
  assert.equal(isUsZip('90210-1234'), true)
  assert.equal(isUsZip('9021'), false)
  assert.equal(isUsZip('10000 Zagreb'), false)
})

test('US shop in euros: same prices as Europe, no rate', () => {
  const m = marketFor('us', { shipUs: true, usdRate: 1.1, usCurrency: 'eur' })
  assert.deepEqual(m, { id: 'us', currency: 'eur', usdRate: 1 })
  assert.equal(marketCents(799, m), 799)
  assert.deepEqual(marketFor('us', { shipUs: true, usdRate: 1.1, usCurrency: 'usd' }), usMarket(1.1))
})

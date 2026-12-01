import { test } from 'node:test'
import assert from 'node:assert/strict'
import { soloLanguage, soloNote } from './solo-note.ts'

test('English shop orders get an English Solo invoice', () => {
  assert.equal(soloLanguage('en'), '2')
  assert.equal(soloLanguage('hr'), '1')
  assert.equal(soloLanguage(null), '1')
})

test('note follows the invoice language', () => {
  const usd = { usdPerEur: 1.0936, date: '2026-12-01' }
  assert.equal(
    soloNote({ locale: 'en', orderNumber: 42, email: 'a@b.com', paypal: false, usd }),
    'Firecase order #42 · E-mail: a@b.com · Amounts in USD. Croatian National Bank (HNB) middle rate 2026-12-01: 1 EUR = 1.0936 USD',
  )
  assert.equal(
    soloNote({ locale: 'hr', orderNumber: 7, email: 'a@b.hr', paypal: true }),
    'Firecase narudžba #7 · E-mail: a@b.hr · PayPal',
  )
  assert.match(soloNote({ locale: 'hr', orderNumber: 7, email: 'a@b.hr', paypal: false, usd }), /1 EUR = 1,0936 USD$/)
})

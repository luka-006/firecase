import assert from 'node:assert/strict'
import test from 'node:test'
import { sendToEnglish } from './lang-redirect.ts'

const base = {
  method: 'GET', country: 'US', langCookie: undefined, nextInternal: false,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', referer: null, host: 'firecase.net',
}

test('foreign visitor from outside goes to English', () => {
  assert.equal(sendToEnglish(base), true)
  assert.equal(sendToEnglish({ ...base, country: 'de' }), true)
  assert.equal(sendToEnglish({ ...base, referer: 'https://www.tiktok.com/' }), true)
})

test('Croatian-speaking countries, a language pick, bots and site clicks stay', () => {
  for (const c of ['HR', 'BA', 'RS', 'ME']) assert.equal(sendToEnglish({ ...base, country: c }), false)
  assert.equal(sendToEnglish({ ...base, country: null }), false)
  assert.equal(sendToEnglish({ ...base, langCookie: 'hr' }), false)
  assert.equal(sendToEnglish({ ...base, userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }), false)
  assert.equal(sendToEnglish({ ...base, referer: 'https://firecase.net/trgovina' }), false)
  assert.equal(sendToEnglish({ ...base, method: 'POST' }), false)
  assert.equal(sendToEnglish({ ...base, nextInternal: true }), false)
})

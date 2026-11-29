import assert from 'node:assert/strict'
import test from 'node:test'
import { is1688Url, not1688, not1688En, not1688Hr, setPartsNot1688, SQL_1688_URL } from './only-1688.ts'

test('1688 links pass, AliExpress and others do not', () => {
  assert.equal(is1688Url('https://detail.1688.com/offer/1004121370618.html'), true)
  assert.equal(is1688Url('detail.1688.com/offer/1.html'), true)
  assert.equal(is1688Url('https://m.1688.com/offer/1.html?x=1'), true)
  assert.equal(is1688Url('https://1688.com/'), true)
  assert.equal(is1688Url('https://www.aliexpress.com/item/1.html'), false)
  assert.equal(is1688Url('https://item.taobao.com/item.htm?id=1'), false)
  assert.equal(is1688Url('https://fake1688.com/offer/1.html'), false)
  assert.equal(is1688Url('https://1688.com.evil.example/offer'), false)
  assert.equal(is1688Url(''), false)
  assert.equal(is1688Url(null), false)
})

test('a case needs a 1688 link and a 1688 option for every colour', () => {
  const link = 'https://detail.1688.com/offer/1.html'
  assert.equal(not1688({ supplierUrl: link, variants: [{ hr: 'Crna', sup: 'Black' }] }), null)
  assert.equal(not1688({ supplierUrl: link, variants: [] }), null)
  assert.deepEqual(not1688({ supplierUrl: 'https://www.aliexpress.com/item/1.html', variants: [{ hr: 'Crna', sup: 'Black' }] }), { kind: 'link' })
  assert.deepEqual(not1688({ supplierUrl: link, variants: [{ hr: 'Crna', sup: 'Black' }, { hr: 'Plava', sup: '  ' }, { hr: 'Rose' }] }), { kind: 'colours', colours: ['Plava', 'Rose'] })
  assert.match(not1688Hr({ supplierUrl: '', variants: [] }) ?? '', /1688/)
  assert.match(not1688Hr({ supplierUrl: link, variants: [{ hr: 'Plava' }] }) ?? '', /Plava/)
  assert.match(not1688En({ supplierUrl: link, variants: [{ hr: 'Plava' }] }) ?? '', /Plava/)
  assert.equal(not1688Hr({ supplierUrl: link, variants: [{ hr: 'Plava', sup: 'blue' }] }), null)
})

test('set parts without a 1688 link are named', () => {
  assert.deepEqual(setPartsNot1688([
    { nameHr: 'Tiger', supplierUrl: 'https://detail.1688.com/offer/1.html' },
    { nameHr: 'Barok', supplierUrl: 'https://www.aliexpress.com/item/2.html' },
    { slug: 'medaljon', supplierUrl: '' },
  ]), ['Barok', 'medaljon'])
})

test('the SQL pattern agrees with the JS check', () => {
  const re = new RegExp(SQL_1688_URL, 'i')
  for (const url of ['https://detail.1688.com/offer/1.html', 'http://1688.com', 'https://m.1688.com/x']) assert.equal(re.test(url), true, url)
  for (const url of ['https://www.aliexpress.com/item/1.html', 'https://fake1688.com/x', 'https://1688.com.evil.example/x', '']) assert.equal(re.test(url), false, url)
})

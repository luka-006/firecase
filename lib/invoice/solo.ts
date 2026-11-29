import 'server-only'
import { invoiceDiscountLines } from '../invoice-lines'
import type { InvoiceData, Order } from '../types'
import { SoloHourlyLimit, isSoloAuthError } from './retry-policy'

export type SoloCreateResult = {
  id: string
  brojRacuna: string
  jir: string
  zki: string
  pdf: string
  /** Merged into the invoice's stored data (the HNB rate of a USD invoice). */
  extra?: Partial<InvoiceData>
}

/** Solo currency ids (valuta_racuna): 14 is EUR, 12 is USD. */
const SOLO_CURRENCY = { eur: '14', usd: '12' } as const

/**
 * HNB middle rate for USD (dollars for 1 €) for today's list. A dollar invoice needs it:
 * Solo gets the euro value of one dollar, the note shows the HNB rate.
 */
export async function hnbUsdRate(): Promise<{ usdPerEur: number; date: string }> {
  const res = await fetch('https://api.hnb.hr/tecajn-eur/v3', { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`HNB tečajna lista nije dostupna (${res.status}).`)
  const rows = (await res.json()) as { valuta?: string; srednji_tecaj?: string; datum_primjene?: string }[]
  const row = rows.find((r) => r.valuta === 'USD')
  const rate = Number(String(row?.srednji_tecaj ?? '').replace(',', '.'))
  if (!row || !Number.isFinite(rate) || rate <= 0) throw new Error('HNB nije vratio tečaj za USD.')
  return { usdPerEur: rate, date: row.datum_primjene ?? '' }
}

type SoloJson = {
  status: number
  message?: string
  racun?: {
    id: string
    broj_racuna: string
    jir?: string
    zki?: string
    pdf?: string
  }
}

function soloToken() {
  const t = process.env.SOLO_API_TOKEN?.trim()
  if (!t) throw new Error('SOLO_API_TOKEN nije postavljen.')
  return t
}

function soloTipUsluge() {
  const id = process.env.SOLO_TIP_USLUGE?.trim()
  if (!id || !/^\d+$/.test(id)) {
    throw new Error('SOLO_TIP_USLUGE mora biti numerički ID tipa usluge iz Soloa (Usluge → Tipovi usluga).')
  }
  return id
}

function soloTipRacuna() {
  const v = process.env.SOLO_TIP_RACUNA?.trim() || '4'
  return v
}

/** HR format: 1234,56 */
export function formatSoloAmount(cents: number) {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const eur = (abs / 100).toFixed(2).replace('.', ',')
  return `${sign}${eur}`
}

function buyerType(country: string) {
  if (country === 'HR') return '1'
  const eu = new Set([
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
  ])
  if (eu.has(country)) return '4'
  return '5'
}

function paymentMethodCode(method: string | null) {
  return /paypal/i.test(method || '') ? '5' : '3'
}

function buildBuyerAddress(order: Order) {
  return `${order.address}, ${order.postal} ${order.city}${order.region ? `, ${order.region}` : ''}, ${order.country}`.slice(0, 255)
}

export function buildSoloInvoiceBody(order: Order, data: InvoiceData, usd?: { usdPerEur: number; date: string }) {
  const parts: string[] = []
  const push = (k: string, v: string) => {
    parts.push(`${k}=${encodeURIComponent(v)}`)
  }
  push('token', soloToken())
  push('tip_usluge', soloTipUsluge())
  push('tip_racuna', soloTipRacuna())
  push('tip_kupca', buyerType(order.country))

  if (order.name) push('kupac_naziv', order.name.slice(0, 100))
  push('kupac_adresa', buildBuyerAddress(order))

  const lines: { desc: string; qty: number; unitCents: number }[] = data.items.map((i) => ({
    desc: i.variant ? `${i.name} (${i.variant})` : i.name,
    qty: i.qty,
    unitCents: i.unitCents,
  }))
  if (data.shippingCents) {
    lines.push({
      desc: order.locale === 'en' ? 'Shipping' : 'Dostava',
      qty: 1,
      unitCents: data.shippingCents,
    })
  }
  for (const line of invoiceDiscountLines(data)) {
    lines.push({
      desc: order.locale === 'en' ? line.labelEn : line.labelHr,
      qty: 1,
      unitCents: line.unitCents,
    })
  }

  let n = 0
  for (const line of lines) {
    n++
    push('usluga', String(n))
    push(`opis_usluge_${n}`, line.desc.slice(0, 500))
    push(`jed_mjera_${n}`, '2') // kom — https://solo.com.hr/api-dokumentacija/jedinicne-mjere
    push(`cijena_${n}`, formatSoloAmount(line.unitCents))
    push(`kolicina_${n}`, String(line.qty))
    push(`popust_${n}`, '0')
    push(`porez_stopa_${n}`, '0')
  }
  push('ukupan_broj_usluga', String(n))
  push('nacin_placanja', paymentMethodCode(order.paymentMethod))
  if (usd) {
    // Dollar invoice: Solo takes the euro value of 1 USD at the HNB middle rate.
    push('valuta_racuna', SOLO_CURRENCY.usd)
    push('tecaj', (1 / usd.usdPerEur).toFixed(6).replace('.', ','))
  }
  const note = [
    `Firecase narudžba #${order.orderNumber}`,
    `E-mail: ${order.email}`,
    /paypal/i.test(order.paymentMethod || '') ? 'PayPal' : '',
    usd ? `Iznosi u USD. Srednji tečaj HNB ${usd.date}: 1 EUR = ${String(usd.usdPerEur).replace('.', ',')} USD` : '',
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 1000)
  push('napomene', note)
  return parts.join('&')
}

async function postSolo(path: string, body: string, noteRequest: () => Promise<void>): Promise<SoloJson> {
  let last: SoloJson = { status: -1, message: 'Nepoznata greška' }
  // One extra try only for Solo status 100 (the 10 s gap). 429 and auth are not retried here.
  const maxCalls = 2
  for (let attempt = 0; attempt < maxCalls; attempt++) {
    try {
      await noteRequest()
    } catch (e) {
      if (e instanceof SoloHourlyLimit && attempt > 0) {
        throw new Error('Solo 429: satni limit')
      }
      throw e
    }
    const res = await fetch(`https://api.solo.com.hr${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body,
    })
    if (res.status === 429) throw new Error('Solo 429: previše zahtjeva')
    let json: SoloJson
    try {
      json = (await res.json()) as SoloJson
    } catch {
      throw new Error(res.status === 429 ? 'Solo 429: previše zahtjeva' : `Solo API nije vratio JSON (${res.status})`)
    }
    last = json
    if (json.status === 0) return json
    const message = json.message || `Solo API greška (${json.status})`
    if (isSoloAuthError(message, json.status)) {
      throw new Error(/neispravan token/i.test(message) ? message : `Neispravan token: ${message}`)
    }
    if (json.status === 429 || res.status === 429) throw new Error(message.includes('429') ? message : `Solo 429: ${message}`)
    if (json.status === 100 && attempt + 1 < maxCalls) {
      await new Promise((r) => setTimeout(r, 11_000))
      continue
    }
    throw new Error(message)
  }
  throw new Error(last.message || 'Solo API nije odgovorio.')
}

export async function createSoloInvoice(order: Order, data: InvoiceData, noteRequest: () => Promise<void>): Promise<SoloCreateResult> {
  const usd = data.currency === 'usd' ? await hnbUsdRate() : undefined
  const body = buildSoloInvoiceBody(order, data, usd)
  const json = await postSolo('/racun', body, noteRequest)
  const r = json.racun
  if (!r?.id || !r.broj_racuna) throw new Error('Solo nije vratio ID računa.')
  return {
    id: r.id,
    brojRacuna: r.broj_racuna,
    jir: r.jir || '',
    zki: r.zki || '',
    pdf: r.pdf || '',
    ...(usd ? { extra: { hnbUsdPerEur: usd.usdPerEur, hnbDate: usd.date } } : {}),
  }
}

export async function stornoSoloInvoice(soloId: string, noteRequest: () => Promise<void>) {
  const body = `token=${encodeURIComponent(soloToken())}&id=${encodeURIComponent(soloId)}`
  const json = await postSolo('/storno', body, noteRequest)
  if (json.status !== 0) throw new Error(json.message || 'Storno nije uspio.')
}

export async function fetchSoloPdf(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`Preuzimanje PDF-a s Soloa nije uspjelo (${res.status}).`)
  return new Uint8Array(await res.arrayBuffer())
}

import 'server-only'
import { unstable_cache } from 'next/cache'
import { FREE_SHIPPING_THRESHOLD_CENTS, hrShippingCents } from './commerce'
import { sql } from './db'

export type Settings = {
  shippingCents: number
  freeThresholdCents: number
  shipEu: boolean
  euShippingCents: number
  deliveryHr: string
  deliveryEn: string
  /** Croatia, for cases in the Croatian warehouse. Shown only while some case has stock. */
  deliveryStockHr: string
  deliveryStockEn: string
  announcementHr: string
  announcementEn: string
  autoAcceptProposals: boolean
  /** US shop: dollars on the English site for US visitors, delivery to the US only. Off until switched on in admin. */
  shipUs: boolean
  /** Currency of the US shop. Euro: the same prices as in Europe. Dollar: euro price × usdRate. */
  usCurrency: 'eur' | 'usd'
  /** Dollars per euro for shop prices; each price is rounded up to the next .99. */
  usdRate: number
  /** US delivery in cents of the US shop's currency, and the subtotal (same currency) from which it is free. */
  usShippingCents: number
  usFreeThresholdCents: number
  deliveryUs: string
}

export const DEFAULT_SETTINGS: Settings = {
  shippingCents: 499,
  freeThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
  shipEu: false,
  euShippingCents: 999,
  deliveryHr: '8–16 dana',
  deliveryEn: '8–16 days',
  deliveryStockHr: '1 do 5 dana',
  deliveryStockEn: '1 to 5 days',
  announcementHr: '',
  announcementEn: '',
  autoAcceptProposals: false,
  shipUs: false,
  usCurrency: 'eur',
  usdRate: 1.1,
  usShippingCents: 599,
  usFreeThresholdCents: 3500,
  deliveryUs: '10–20 days',
}

async function load(): Promise<Settings> {
  try {
    const rows = await sql<{ value: Partial<Settings> }[]>`select value from settings where key = 'main'`
    return { ...DEFAULT_SETTINGS, ...(rows[0]?.value ?? {}) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export const getSettings = unstable_cache(load, ['settings'], { tags: ['settings'], revalidate: 300 })
export const getSettingsFresh = load

export async function saveSettings(s: Settings) {
  await sql`insert into settings (key, value) values ('main', ${sql.json(s)})
    on conflict (key) do update set value = excluded.value`
}

export function shippingFor(subtotalCents: number, country: string, s: Settings) {
  if (country === 'HR') return hrShippingCents(subtotalCents, s.shippingCents, s.freeThresholdCents)
  if (country === 'US') return hrShippingCents(subtotalCents, s.usShippingCents, s.usFreeThresholdCents)
  return s.euShippingCents
}

export function allowedCountries(s: Settings) {
  return s.shipEu ? null : ['HR']
}

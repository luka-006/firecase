/** Solo invoice language (jezik_racuna): 1 is Croatian, 2 is English. English-shop orders get English. */
export function soloLanguage(locale: string | null | undefined): '1' | '2' {
  return locale === 'en' ? '2' : '1'
}

/** The invoice note (napomene), in the invoice's language. */
export function soloNote(o: {
  locale: string | null | undefined
  orderNumber: string | number
  email: string
  paypal: boolean
  usd?: { usdPerEur: number; date: string }
}): string {
  const en = o.locale === 'en'
  const rate = o.usd ? (en ? String(o.usd.usdPerEur) : String(o.usd.usdPerEur).replace('.', ',')) : ''
  return [
    en ? `Firecase order #${o.orderNumber}` : `Firecase narudžba #${o.orderNumber}`,
    `E-mail: ${o.email}`,
    o.paypal ? 'PayPal' : '',
    o.usd
      ? en
        ? `Amounts in USD. Croatian National Bank (HNB) middle rate ${o.usd.date}: 1 EUR = ${rate} USD`
        : `Iznosi u USD. Srednji tečaj HNB ${o.usd.date}: 1 EUR = ${rate} USD`
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 1000)
}

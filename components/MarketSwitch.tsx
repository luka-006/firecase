'use client'
import { MARKET_COOKIE, type MarketId } from '@/lib/market'

/** English shop only: pick US delivery (dollars) or Europe (euros). Remembered for a year. */
export function MarketSwitch({ current }: { current: MarketId }) {
  const pick = (m: MarketId) => {
    if (m === current) return
    document.cookie = `${MARKET_COOKIE}=${m}; path=/; max-age=31536000; samesite=lax`
    window.location.reload()
  }
  const cls = (m: MarketId) => (m === current ? 'text-bone' : 'transition hover:text-bone')
  return (
    <span>
      Shipping to:{' '}
      <button type="button" className={cls('us')} aria-pressed={current === 'us'} onClick={() => pick('us')}>United States ($)</button>
      {' / '}
      <button type="button" className={cls('eu')} aria-pressed={current === 'eu'} onClick={() => pick('eu')}>Europe (€)</button>
    </span>
  )
}

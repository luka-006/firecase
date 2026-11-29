'use client'
import { useMarket } from './CartProvider'

/** A stored euro price shown in the visitor's market currency (dollars in the US shop). */
export function Price({ eur, locale }: { eur: number; locale: string }) {
  const { show } = useMarket()
  return <>{show(eur, locale)}</>
}

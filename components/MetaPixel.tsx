'use client'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

const CONSENT_KEY = 'fc_consent'
type Fbq = ((...a: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown }

function loadPixel(pixelId: string) {
  const w = window as unknown as { fbq?: Fbq; _fbq?: Fbq }
  if (w.fbq) return
  const n: Fbq = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args)
    else n.queue!.push(args)
  } as Fbq
  n.push = n
  n.loaded = true
  n.version = '2.0'
  n.queue = []
  w.fbq = n
  w._fbq = n
  const s = document.createElement('script')
  s.async = true
  s.src = 'https://connect.facebook.net/en_US/fbevents.js'
  document.head.appendChild(s)
  n('init', pixelId)
  n('track', 'PageView')
}

/**
 * Meta Pixel, US shop only, and only after the visitor accepts cookies in the cookie notice
 * (the same choice as Google Analytics). Accepting later loads it straight away.
 */
export function MetaPixel({ pixelId }: { pixelId: string }) {
  const pathname = usePathname()
  const seen = useRef<string | null>(null)
  useEffect(() => {
    const tryLoad = () => {
      let choice: string | null = null
      try { choice = localStorage.getItem(CONSENT_KEY) } catch {}
      if (choice === 'all') loadPixel(pixelId)
    }
    tryLoad()
    window.addEventListener('fc:consent-all', tryLoad)
    return () => window.removeEventListener('fc:consent-all', tryLoad)
  }, [pixelId])
  useEffect(() => {
    // The first PageView goes with init; later client-side page changes send their own.
    if (seen.current === null) {
      seen.current = pathname
      return
    }
    if (seen.current === pathname) return
    seen.current = pathname
    ;(window as unknown as { fbq?: Fbq }).fbq?.('track', 'PageView')
  }, [pathname])
  return null
}

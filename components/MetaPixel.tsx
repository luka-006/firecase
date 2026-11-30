'use client'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { CONSENT_GRANTED_EVENT, CONSENT_KEY, CONSENT_VERSION_KEY, installMetaPixel, pixelTrack, shouldLoadMetaPixel } from '@/lib/meta-pixel'

/**
 * Meta Pixel, only after the visitor accepts marketing cookies.
 * Both shops pass NEXT_PUBLIC_META_PIXEL_ID; the US shop uses META_PIXEL_ID instead when it is set.
 * Accepting later loads the script immediately. No request is made before that.
 */
export function MetaPixel({ pixelId }: { pixelId: string }) {
  const pathname = usePathname()
  const seen = useRef<string | null>(null)
  useEffect(() => {
    const tryLoad = () => {
      let choice: string | null = null
      let version: string | null = null
      try {
        choice = localStorage.getItem(CONSENT_KEY)
        version = localStorage.getItem(CONSENT_VERSION_KEY)
      } catch { /* private mode */ }
      if (shouldLoadMetaPixel(choice, version, pixelId)) installMetaPixel(pixelId)
    }
    tryLoad()
    window.addEventListener(CONSENT_GRANTED_EVENT, tryLoad)
    return () => window.removeEventListener(CONSENT_GRANTED_EVENT, tryLoad)
  }, [pixelId])
  useEffect(() => {
    // The first PageView goes with init; later client-side page changes send their own.
    if (seen.current === null) {
      seen.current = pathname
      return
    }
    if (seen.current === pathname) return
    seen.current = pathname
    pixelTrack('PageView')
  }, [pathname])
  return null
}

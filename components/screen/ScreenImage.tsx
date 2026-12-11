"use client"

import { useState } from "react"

/**
 * A wall screen picture (ad preview or news image). One that fails to load
 * is hidden, so the tile shows its plain ground instead of a broken image.
 */
export function ScreenImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element -- previews stream through the device link; news images come from the publisher's CDN
    <img src={src} alt={alt} className={className} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  )
}

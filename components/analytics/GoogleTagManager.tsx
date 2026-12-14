/**
 * Google's standard GTM container load: one inline script pushes the gtm.js
 * start event, then adds gtm.js carrying the same nonce (GTM passes it on to
 * the tags it adds). One script, so React has nothing to hoist ahead of the push.
 * Who gets it: lib/analytics/gtm.ts.
 */
import { GTM_ORIGIN } from "@/lib/config/endpoints"

export function GoogleTagManager({ containerId, nonce }: { containerId: string; nonce?: string }) {
  const src = JSON.stringify(`${GTM_ORIGIN}/gtm.js?id=${encodeURIComponent(containerId)}`)
  return (
    <script
      nonce={nonce}
      dangerouslySetInnerHTML={{
        __html:
          "(function(){window.dataLayer=window.dataLayer||[];window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});" +
          `var j=document.createElement('script');j.async=true;j.src=${src};` +
          "var n=document.currentScript&&document.currentScript.nonce;if(n)j.nonce=n;document.head.appendChild(j);})();",
      }}
    />
  )
}

import { useEffect, useRef } from "react"
import { registerAvaHostWindow } from "@/lib/assistantBridge"

/**
 * C-349: while `open`, a window (dialog, sheet, slide-over) that holds an
 * "open AVA" button is closed by `openAvaChat` before AVA opens, so AVA is
 * not hidden behind it.
 */
export function useCloseOnAvaOpen(open: boolean, close: () => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!open) return
    return registerAvaHostWindow(() => closeRef.current())
  }, [open])
}

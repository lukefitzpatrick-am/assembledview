"use client"

/**
 * How a refused request is shown (Q858-869): the caller's title ("Couldn't
 * save Humanforce"), the server's plain words with the reference, and for
 * admins a "Copy details" button (reference, time, error type; never data).
 */
import { Button } from "@/components/ui/button"
import { ToastAction } from "@/components/ui/toast"
import { copyToClipboard } from "@/lib/copyToClipboard"
import { failureText, type ApiFailure } from "@/lib/http/readApiError"

type Shown = Pick<ApiFailure, "message" | "ref" | "detail">

export function apiFailureToast(title: string, failure: Shown) {
  const detail = failure.detail
  return {
    variant: "destructive" as const,
    title,
    description: failureText(failure),
    ...(detail
      ? {
          action: (
            <ToastAction altText="Copy the error details" onClick={() => void copyToClipboard(detail)}>
              Copy details
            </ToastAction>
          ),
        }
      : {}),
  }
}

/** The same words for a notice or modal, with Copy details for admins. */
export function FailureDescription({ failure }: { failure: Shown }) {
  const detail = failure.detail
  return (
    <>
      {failureText(failure)}
      {detail ? (
        <>
          {" "}
          <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => void copyToClipboard(detail)}>
            Copy details
          </Button>
        </>
      ) : null}
    </>
  )
}

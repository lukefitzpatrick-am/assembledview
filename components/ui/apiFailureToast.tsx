"use client"

/**
 * The toast for a refused request (Q858-869): the caller's title ("Couldn't
 * save Humanforce"), the server's plain words with the reference, and for
 * admins a "Copy details" button (reference, time, error type; never data).
 */
import { ToastAction } from "@/components/ui/toast"
import { copyToClipboard } from "@/lib/copyToClipboard"
import { failureText, type ApiFailure } from "@/lib/http/readApiError"

export function apiFailureToast(title: string, failure: Pick<ApiFailure, "message" | "ref" | "detail">) {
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

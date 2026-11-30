"use client"

import { Button } from "@/components/ui/button"
import { openAvaChat } from "@/lib/assistantBridge"
import { useAuthContext } from "@/contexts/AuthContext"
import { cn } from "@/lib/utils"

type AvaSkillActionProps = {
  label: string
  message: string
  className?: string
  variant?: "outline" | "ghost" | "secondary"
  size?: "sm" | "default"
  /** When set, the control is disabled and the reason is shown under it (HELP2). */
  disabledReason?: string
  /** A sibling already shows the same reason: keep it as a hover title only. */
  reasonShownElsewhere?: boolean
  /** When set, runs instead of opening AVA chat. */
  onActivate?: () => void
}

/**
 * Small staff-only control that opens Ava with a visible prewired first message.
 * Same admin gate as ChatWidget — renders nothing for non-admins.
 */
export function AvaSkillAction({
  label,
  message,
  className,
  variant = "outline",
  size = "sm",
  disabledReason,
  reasonShownElsewhere = false,
  onActivate,
}: AvaSkillActionProps) {
  const { isAdmin, isLoading } = useAuthContext()
  if (isLoading || !isAdmin) return null

  const disabled = Boolean(disabledReason)

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={cn("text-xs", className)}
      disabled={disabled}
      disabledReason={reasonShownElsewhere ? undefined : disabledReason}
      title={reasonShownElsewhere ? disabledReason : undefined}
      onClick={() => {
        if (disabled) return
        if (onActivate) {
          onActivate()
          return
        }
        openAvaChat({ message })
      }}
    >
      {label}
    </Button>
  )
}

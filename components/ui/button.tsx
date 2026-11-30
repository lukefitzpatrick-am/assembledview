import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 max-[375px]:min-h-11 max-[375px]:min-w-11",
  {
    variants: {
      variant: {
        default: "bg-accent text-accent-foreground hover:bg-accent-hover",
        /** Ink/neutral primary CTA — use for Save / Open MBA / Edit timing (not brand green). */
        action: "bg-action text-action-foreground hover:bg-action-hover",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-background text-foreground hover:bg-muted",
        secondary: "border-2 border-secondary bg-transparent text-secondary hover:bg-secondary/10 dark:text-foreground",
        ghost: "text-foreground hover:bg-muted",
        link: "text-primary underline-offset-4 hover:underline",
        success: "bg-primary text-primary-foreground hover:bg-primary-hover",
        warning: "bg-tone-attention text-am-ink hover:bg-tone-attention/90",
      },
      size: {
        default: "h-10 px-5",
        sm: "h-9 px-4",
        lg: "h-11 px-7",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  /**
   * Why the button is disabled (HELP2). Shown as text under the button while it
   * is disabled, tied by aria-describedby, because a hover title never reaches
   * touch or keyboard users. Ignored with asChild.
   */
  disabledReason?: string
}

/** Classes that place a button in its row; the reason wrapper takes them so the row keeps its layout. */
const WRAPPER_LAYOUT = /^(?:[a-z]+:)*(?:w-full|w-auto|shrink-0|shrink|grow|flex-1|ml-auto|mr-auto|self-\S+)$/

function wrapperLayout(className: string | undefined): string {
  return (className ?? "").split(/\s+/).filter((c) => WRAPPER_LAYOUT.test(c)).join(" ")
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, disabledReason, ...props }, ref) => {
    const reasonId = React.useId()
    const Comp = asChild ? Slot : "button"
    const showReason = !asChild && Boolean(props.disabled) && Boolean(disabledReason)
    const button = (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
        aria-describedby={showReason ? [props["aria-describedby"], reasonId].filter(Boolean).join(" ") : props["aria-describedby"]}
      />
    )
    if (!showReason) return button
    return (
      <span className={cn("inline-flex max-w-full flex-col items-center gap-1", wrapperLayout(className))}>
        {button}
        <span id={reasonId} data-disabled-reason="" className="max-w-64 whitespace-normal text-center text-xs leading-snug text-muted-foreground">
          {disabledReason}
        </span>
      </span>
    )
  },
)
Button.displayName = "Button"

export { Button, buttonVariants }


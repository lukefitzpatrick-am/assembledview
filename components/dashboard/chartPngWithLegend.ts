"use client"

import { captureNodePng, triggerDownload } from "@/components/charts/system"
import { getChartTheme } from "@/lib/chart-theme"

/** `var(--x)` to its value on the page; anything else as given. */
function resolveColour(colour: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(colour.trim())
  return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]!).trim() || "gray" : colour
}

/**
 * The chart's plot (the first svg in `plotEl`, as every chart export does)
 * with its title above and a colour key below, as one PNG. The plain export
 * leaves the key out, and a stacked chart by client is unreadable without it.
 */
export async function downloadChartPngWithLegend(
  plotEl: HTMLElement | null,
  title: string,
  legend: ReadonlyArray<{ label: string; colour: string }>,
  filename: string,
): Promise<void> {
  const scale = 2
  const plot = await captureNodePng(plotEl, scale)
  if (!plot) return
  const img = new Image()
  img.src = plot.dataUrl
  await img.decode()

  const dark = document.documentElement.classList.contains("dark")
  const theme = getChartTheme(dark ? "dark" : "light")
  const pad = 16 * scale
  const font = getComputedStyle(document.body).fontFamily || "sans-serif"
  const canvas = document.createElement("canvas")
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  // Lay out the key in rows that fit the plot's width.
  ctx.font = `${12 * scale}px ${font}`
  const swatch = 10 * scale
  const gap = 16 * scale
  const rowH = 20 * scale
  const rows: Array<Array<{ label: string; colour: string; x: number }>> = [[]]
  let x = pad
  for (const item of legend) {
    const w = swatch + 6 * scale + ctx.measureText(item.label).width
    if (x + w > plot.width - pad && rows[rows.length - 1]!.length) {
      rows.push([])
      x = pad
    }
    rows[rows.length - 1]!.push({ ...item, x })
    x += w + gap
  }

  const titleH = 36 * scale
  canvas.width = plot.width
  canvas.height = titleH + plot.height + rows.length * rowH + pad
  ctx.fillStyle = theme.tooltip.background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const ink = resolveColour("var(--av-ink)")
  ctx.fillStyle = ink
  ctx.font = `600 ${15 * scale}px ${font}`
  ctx.textBaseline = "middle"
  ctx.fillText(title, pad, titleH / 2)
  ctx.drawImage(img, 0, titleH)
  ctx.font = `${12 * scale}px ${font}`
  rows.forEach((row, r) => {
    const y = titleH + plot.height + r * rowH + rowH / 2
    for (const item of row) {
      ctx.fillStyle = resolveColour(item.colour)
      ctx.fillRect(item.x, y - swatch / 2, swatch, swatch)
      ctx.fillStyle = ink
      ctx.fillText(item.label, item.x + swatch + 6 * scale, y)
    }
  })
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"))
  if (blob) triggerDownload(blob, filename)
}

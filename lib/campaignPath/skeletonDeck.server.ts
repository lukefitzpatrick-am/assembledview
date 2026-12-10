/**
 * The response skeleton as a PowerPoint on the Assembled brand template (the
 * same root and template files as the planner deck). Statement slide 16,
 * breakers 6, text slides 23 (heading and body), end slide 20. "To fill" lines
 * are red. Never starts from a blank presentation.
 */
import "server-only"

import os from "os"
import path from "path"
import { Automizer, ModifyTextHelper } from "pptx-automizer"

import type { SkeletonLine, SkeletonSlide } from "@/lib/campaignPath/skeleton"

const ASSETS = () => path.join(process.cwd(), "lib", "planning", "export", "assets")
const RED = { type: "srgbClr" as const, value: "C00000" }

type Slide = { modifyElement: (name: string, mods: unknown[]) => void }

function setLines(slide: Slide, name: string, lines: SkeletonLine[], size?: number) {
  slide.modifyElement(name, [
    ModifyTextHelper.setMultiText(
      (lines.length ? lines : [{ text: " " }]).map((l) => ({
        paragraph: {},
        textRuns: [{ text: l.text || " ", style: { ...(size ? { size } : {}), ...(l.toFill ? { color: RED } : {}) } }],
      })),
    ),
  ])
}

export async function buildSkeletonDeck(slides: SkeletonSlide[]): Promise<Buffer> {
  const automizer = new Automizer({
    templateDir: ASSETS(),
    outputDir: os.tmpdir(),
    removeExistingSlides: false,
    autoImportSlideMasters: true,
    cleanup: false,
    verbosity: 0,
    cleanupPlaceholders: false,
    compression: 6,
  })
  // The root holds the cover as slide 1.
  const pres = automizer.loadRoot("assembled-root.pptx").load("assembled-template.pptx", "tpl")
  const text = (t: string) => t.split("\n").map((line) => ({ text: line }))
  for (const s of slides) {
    if (s.kind === "statement") pres.addSlide("tpl", 16, (slide) => setLines(slide as unknown as Slide, "Text Placeholder 1", text(s.text)))
    else if (s.kind === "breaker")
      pres.addSlide("tpl", 6, (slide) => {
        setLines(slide as unknown as Slide, "Text Placeholder 1", text(s.number))
        setLines(slide as unknown as Slide, "Text Placeholder 2", text(s.title))
      })
    else
      pres.addSlide("tpl", 23, (slide) => {
        setLines(slide as unknown as Slide, "Text Placeholder 1", text(s.title))
        // 14 pt body: the placeholder's own size is meant for a line or two.
        setLines(slide as unknown as Slide, "Text Placeholder 2", s.lines, 1400)
      })
  }
  pres.addSlide("tpl", 20)
  const zip = await pres.getJSZip()
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } })
}

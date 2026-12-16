import "server-only"

import { contractEndings, type EndingItem } from "./contracts.server"
import { endingRef } from "./contracts/ending"

/**
 * Every client term in its 90-day alert window on `today` (Melbourne), as bell notice refs
 * (Q746 to Q749). Sources: the contract card's dates. Another end date (the media retainer's)
 * joins by adding a reader that returns the same `EndingItem` shape to SOURCES.
 */
const SOURCES: ReadonlyArray<(today: string) => Promise<EndingItem[]>> = [contractEndings]

export async function endingRefsDue(today: string): Promise<{ items: EndingItem[]; refs: string[] }> {
  const items = (await Promise.all(SOURCES.map((read) => read(today)))).flat()
  return { items, refs: items.map(endingRef) }
}

import "server-only"

import { retainerEndings } from "@/lib/finance/retainers/store.server"

import { contractEndings, type EndingItem } from "./contracts.server"
import { endingRef } from "./contracts/ending"

/**
 * Every client term in its 90-day alert window on `today` (Melbourne), as bell notice refs
 * (Q746 to Q749). Sources: the contract card's dates and each live media retainer's last month
 * (notice period, if any, sets the act-by date). Another end date joins by adding a reader to SOURCES.
 */
const SOURCES: ReadonlyArray<(today: string) => Promise<EndingItem[]>> = [contractEndings, retainerEndings]

export async function endingRefsDue(today: string): Promise<{ items: EndingItem[]; refs: string[] }> {
  const items = (await Promise.all(SOURCES.map((read) => read(today)))).flat()
  return { items, refs: items.map(endingRef) }
}

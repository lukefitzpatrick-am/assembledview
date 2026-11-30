import { AudioLines, Facebook, Gauge, MapPin, MessagesSquare, MonitorPlay, Music2, Pin, Radio, Search, Tv, Video } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import type { ChannelKey } from "./types"

export function getChannelIcon(key: ChannelKey): LucideIcon {
  switch (key) {
    case "social-meta":
      return Facebook
    case "social-tiktok":
      return Music2
    case "social-reddit":
      return MessagesSquare
    case "social-pinterest":
      return Pin
    case "search":
      return Search
    case "programmatic-display":
      return Gauge
    case "programmatic-video":
      return MonitorPlay
    case "programmatic-ooh":
      return MapPin
    case "programmatic-bvod":
      return Tv
    case "programmatic-audio":
      return AudioLines
    case "digital-display":
      return MonitorPlay
    case "digital-video":
      return Video
    case "digital-audio":
      return AudioLines
    case "bvod":
      return Tv
    case "assumed-spend":
      return Radio
    case "plan-only":
      return Gauge
  }
}

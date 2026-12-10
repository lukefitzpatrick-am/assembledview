import { pageMetadata } from "@/lib/nav/routeManifest"

export const metadata = pageMetadata("/mediaplans/new")

export default function NewCampaignLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

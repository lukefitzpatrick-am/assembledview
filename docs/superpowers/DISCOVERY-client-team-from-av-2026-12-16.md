# Make a new client's Team from AssembledView (discovery)

Status: Luke answered Q690-Q693 on 16 Dec 2026 (private by default; the creator picks who is added and can choose public to all staff; Entra step yes; grant line kept). Built; runs live after his Entra step.

## What Luke asked for (15 Dec)

The new client's Team in Microsoft Teams should be made by AssembledView. It should not be made by hand and then linked.

## Who builds what

- **The client set-up thread** builds the Onboarding tab's Teams card: the buttons "Make the Team" and "Copy pitch files", its route, and the checklist ticks.
- **This thread (Microsoft 365)** builds the Microsoft side in `lib/m365/links/clientTeam.server.ts`. It has two functions:
  - `createClientTeam`
  - `copyOpportunityFiles`

## How AV makes the Team (confidence about 85%)

1. **Check first.** AV looks for a client link, or a Microsoft 365 group named `cli-<code>`. If either exists, AV reuses it, so pressing the button twice never makes two Teams.
2. **Make the group** with the address `cli-<code>`. Microsoft names the SharePoint site from this, so it becomes `/sites/cli-<code>`, like the clients you have today.
   - Teams made directly by an app can't choose their address. They would get `/sites/KrustyKrab-krusty`. That is why AV makes the group first.
   - The owners are set at creation. Microsoft says a group an app makes with no owner is locked and may never get its site.
3. **Turn the group into a Team.** Microsoft says this can take up to 15 minutes after the group is made, so AV retries for about a minute. After that, the card says "Microsoft is still making it, press again in a few minutes".
4. **Add members**, one second apart, as Microsoft advises.
5. **Save the link** on the client (`m365_links`), the same as linking by hand does today.
6. **Wait for your grant.** The card shows "Needs your grant line" until AV can write on the new site. Then the General folders are added by the existing "Add missing folders" button. The 8-folder General template is unchanged.

## Pitch files from a won opportunity

These are copied, never moved (Q330, Q540):
- The opportunity's New Business channel folder is copied into General > 02. Pitch > "<opportunity name>".
- Its "06. Contracts & NDA" folder is copied into 03. Contracts.

Microsoft copies in the background, so the card shows "copying" until it finishes. An NDA private channel can't be read by AV, so it is listed as "copy by hand" (C-650).

## Your one-off Entra step

On the app "AssembledView Provisioning", add these three **application** permissions, then press "Grant admin consent":
- **Group.Create** makes the group. It is narrower than Group.ReadWrite.All, which can change every group.
- **Team.Create** turns the group into a Team.
- **User.Read.All** lets AV name people as owners when it makes the group. Microsoft requires it for that.

## The grant for each new site

AV still can't give itself write on a new site. Your existing script already covers every `/sites/cli-*` site, so after a new Team is made you run the same line again. The card shows the line and a "Check access" button.

The only way to skip this is Sites.FullControl.All. That would let AV control every SharePoint site in the company, so I recommend keeping the line. New clients are rare.

## Questions for Luke

Q690. **Privacy.** Should a client Team be private (only the people added can see it)? Recommended: yes, private.
Q691. **Owners.** Recommended: you plus the client lead as owners, and the client team from Tasks > Team as members.
Q692. **Entra step.** Add Group.Create, Team.Create and User.Read.All as above. Recommended: yes.
Q693. **Grant.** Keep one PowerShell line per new client, rather than giving AV Sites.FullControl.All. Recommended: keep the line.

## Known-issue numbers

C-746 to C-749 are reserved. No SQL is needed: it uses the existing `m365_links` and `m365_provisioning_log`.

## Sources

- [Create teams and manage members (Microsoft Learn)](https://learn.microsoft.com/graph/teams-create-group-and-team)
- [Create group (Microsoft Learn)](https://learn.microsoft.com/en-my/graph/api/group-post-groups?view=graph-rest-1.0)

import type { ApproverGroup, VendorApproval } from '@/lib/queries/vendorApprovals'

// "Justin, Kyle & Ernest"
export const joinNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`

// What the search box looks through.
export const approversText = (groups: ApproverGroup[]) =>
  groups.map((g) => [g.for, joinNames(g.names)].filter(Boolean).join(' ')).join('; ')

// Names typed into the add box: one, or several with commas or "&" between them.
export const splitNames = (text: string) => text.split(/[,;&]/).map((n) => n.trim()).filter(Boolean)

export function addNames(names: string[], more: string[]): string[] {
  const out = [...names]
  for (const n of more) if (!out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n)
  return out
}

// Everyone already on the guide, offered while typing so a name is spelled one way.
export const knownNames = (vendors: VendorApproval[]) =>
  addNames([], ['Regional', ...vendors.flatMap((v) => v.approvers.flatMap((g) => g.names))])
    .sort((a, b) => a.localeCompare(b))

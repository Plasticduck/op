import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, FileText, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Modal } from '@/components/ui/Modal'
import { useAuth } from '@/lib/auth'
import { isSuperAdmin } from '@/lib/pageAccessLogic'
import { vendorApprovals, type Regional, type VendorApproval } from '@/lib/queries/vendorApprovals'
import { approversText, joinNames, knownNames } from './approvers'
import { ProcessTable } from './ProcessTable'
import { RegionalsEditor } from './RegionalsEditor'
import { VendorEditor } from './VendorEditor'

type Dialog = { kind: 'add' } | { kind: 'edit' | 'remove'; vendor: VendorApproval } | { kind: 'regionals' }

// The Vendor Approval Guide's lists. Anyone with the page reads them; the super admin and
// Admins can change them, which is also the database's rule (migration 0288).
export function VendorApprovals() {
  const { profile } = useAuth()
  const canEdit = isSuperAdmin(profile?.email) || profile?.role === 'owner'
  const [data, setData] = useState<{ vendors: VendorApproval[]; regionals: Regional[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const closeDialog = useCallback(() => setDialog(null), [])

  const load = useCallback(async () => {
    try {
      const [vendors, regionals] = await Promise.all([vendorApprovals.list(), vendorApprovals.regionals()])
      setData({ vendors, regionals })
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const names = useMemo(() => knownNames(data?.vendors ?? []), [data])
  const saved = (message: string) => {
    setDialog(null)
    setNotice(message)
    void load()
  }
  const open = (d: Dialog) => { setNotice(null); setDialog(d) }

  if (!data) {
    return failed
      ? <EmptyState icon={FileText} title="The vendor list couldn't be loaded." action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />
      : <p className="flex items-center gap-2 text-sm text-ink-muted" role="status"><Loader2 className="size-4 animate-spin" /> Loading</p>
  }
  const { vendors, regionals } = data

  return (
    <div className="flex flex-col gap-6">
      {notice && <p className="flex w-fit items-center gap-2 rounded-md bg-ok-soft px-3 py-2 text-sm text-ok" role="status"><CheckCircle2 className="size-4" /> {notice}</p>}
      {failed && <p className="w-fit rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">The list couldn't be refreshed. Reload the page to see the latest.</p>}
      <section className="flex flex-col gap-3">
        <div className="flex max-w-lg items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">Regionals</h2>
          {canEdit && <Button variant="secondary" size="sm" onClick={() => open({ kind: 'regionals' })}><Pencil className="size-3.5" /> Edit</Button>}
        </div>
        <ProcessTable columns={['Region', 'Regional']} rows={regionals.map((r) => [r.region, r.name])} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-ink">Vendors</h2>
        <ProcessTable
          columns={['Vendor', 'Approver(s)', 'Notes']}
          rows={vendors.map((v) => [v.vendor, approversText(v.approvers) || 'None', v.notes])}
          search="Find a vendor or approver"
          toolbar={canEdit && <Button onClick={() => open({ kind: 'add' })}><Plus className="size-4" /> Add vendor</Button>}
          cell={(row, column) => (column === 1 ? <Approvers vendor={vendors[row]} /> : undefined)}
          actions={canEdit ? (row) => {
            const vendor = vendors[row]
            return (
              <>
                <Button variant="ghost" size="icon" aria-label={`Edit ${vendor.vendor}`} title="Edit" onClick={() => open({ kind: 'edit', vendor })}><Pencil className="size-4" /></Button>
                <Button variant="ghost" size="icon" aria-label={`Remove ${vendor.vendor}`} title="Remove" onClick={() => open({ kind: 'remove', vendor })}><Trash2 className="size-4" /></Button>
              </>
            )
          } : undefined}
        />
      </section>

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <VendorEditor vendor={dialog.kind === 'edit' ? dialog.vendor : null} names={names} onClose={closeDialog} onSaved={saved} />
      )}
      {dialog?.kind === 'regionals' && <RegionalsEditor regionals={regionals} onClose={closeDialog} onSaved={saved} />}
      {dialog?.kind === 'remove' && <RemoveVendor vendor={dialog.vendor} onClose={closeDialog} onRemoved={saved} />}
    </div>
  )
}

function Approvers({ vendor }: { vendor: VendorApproval }) {
  if (!vendor.approvers.length) return <span className="text-ink-muted">None</span>
  return (
    <ul className="space-y-0.5">
      {vendor.approvers.map((g, i) => (
        <li key={i}>{g.for && <span className="text-ink-muted">{g.for}: </span>}{joinNames(g.names)}</li>
      ))}
    </ul>
  )
}

function RemoveVendor({ vendor, onClose, onRemoved }: { vendor: VendorApproval; onClose: () => void; onRemoved: (message: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await vendorApprovals.remove(vendor.id)
      onRemoved(`Removed ${vendor.vendor}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "That couldn't be removed. Try again.")
      setBusy(false)
    }
  }
  return (
    <Modal open onClose={onClose} title={`Remove ${vendor.vendor}?`} size="sm">
      <p className="text-sm text-ink">It comes off the approval guide, along with its approvers and notes. This can't be undone.</p>
      {error && <p className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="danger" onClick={() => void remove()} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Remove</Button>
      </div>
    </Modal>
  )
}

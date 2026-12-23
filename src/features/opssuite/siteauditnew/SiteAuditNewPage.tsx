import { NEW_FORM } from './form'
import { SiteAudits } from './SiteAuditsNewPage'

// Site Audit NEW (/app/site-audit-new): the Site Audits page on the GM bonus
// program's form (form 2 in ./form).
export default function SiteAuditNewPage() {
  return <SiteAudits form={NEW_FORM} />
}

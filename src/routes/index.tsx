/* eslint-disable react-refresh/only-export-components -- route config: lazy() refs + router export, not an HMR component module */
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, useParams, useRouteError } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { RouteProgress } from '@/components/feedback/TopLoadingBar'
import { RequireAuth, RequireRole, RequirePermRole, RequireGmBonus, RequireSitePerformance, RequireMightyWash, RequireSuperAdmin, RequireEmails, RequireEmailsOrRoles, RedirectIfAuthed } from '@/routes/guards'
import { RouteStub } from '@/routes/RouteStub'
import { BillingGate } from '@/features/settings/billing/BillingGate'
import { IT_INVENTORY_EMAILS } from '@/features/it/inventory/access'
import { FPA_PAGE_EMAILS } from '@/features/fpa/access'
import { DEVELOPMENT_EMAILS } from '@/features/development/access'
import { PURCHASE_REQUEST_EMAILS } from '@/features/purchasing/access'
import { MI_EMAILS } from '@/features/maintenance/inventory/access'
import { SECRET_SHOPPER_EMAILS } from '@/features/secretshoppers/access'
import { SERVICE_BOARD_VISIBLE } from '@/features/facilities/access'
import { COMMAND_CENTER_EMAILS } from '@/features/commandcenter/access'
import { BONUS_NEW_EMAILS } from '@/features/opssuite/bonusnew/access'

// Lazily load a route chunk, but if the fetch fails because the chunk no longer
// exists at that URL (a new deploy rotated the hashed filenames, or the dev
// server re-optimized) reload the page once to pull the fresh build instead of
// throwing "Failed to fetch dynamically imported module". Guarded so it can't
// loop on a genuinely missing chunk.
function retryImport<T>(factory: () => Promise<T>): Promise<T> {
  return factory().catch((err) => {
    const KEY = 'chunk-reloaded-at'
    const last = Number(sessionStorage.getItem(KEY) || '0')
    if (Date.now() - last > 10_000) {
      sessionStorage.setItem(KEY, String(Date.now()))
      window.location.reload()
      return new Promise<T>(() => {}) // stay pending until the reload lands
    }
    throw err
  })
}
function lz<T extends ComponentType<unknown>>(factory: () => Promise<{ default: T }>) {
  return lazy(() => retryImport(factory))
}

// Friendly fallback if a route still errors after the reload guard. Surfaces the
// underlying error text so a crash is diagnosable instead of a blank wall.
// An audit link from before Site Audit NEW became Site Audits.
function SiteAuditNewRedirect() {
  const { id } = useParams<{ id: string }>()
  return <Navigate to={`/app/site-audits/${id ?? ''}`} replace />
}

function RouteError() {
  const err = useRouteError()
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  const stack = err instanceof Error ? err.stack : undefined
  return (
    <div className="min-h-dvh bg-content px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <p className="text-base font-medium text-ink">Something went wrong loading this page.</p>
        <p className="mt-1 text-sm text-ink-muted">
          Reloading usually fixes it. If it keeps happening, send this detail to support.
        </p>
        <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-card p-3 text-left text-xs text-danger">
          {message}
          {stack ? `\n\n${stack}` : ''}
        </pre>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
        >
          Reload
        </button>
      </div>
    </div>
  )
}

// Code-splitting: every page is lazy-loaded so visitors only download the
// chunk for the route they're on. The app shell, guards, and stub stay eager.
const LandingPage = lz(() => import('@/features/marketing/LandingPage'))
const PricingPage = lz(() => import('@/features/marketing/PricingPage'))
const DemoLauncher = lz(() => import('@/features/marketing/DemoLauncher'))
const DemoAccess = lz(() => import('@/features/marketing/DemoAccess'))
const TermsPage = lz(() => import('@/features/marketing/Legal').then((m) => ({ default: m.TermsPage })))
const PrivacyPage = lz(() => import('@/features/marketing/Legal').then((m) => ({ default: m.PrivacyPage })))
const MwSmsPrivacy = lz(() => import('@/features/marketing/MightyWashSms').then((m) => ({ default: m.SmsPrivacyPage })))
const MwSmsTerms = lz(() => import('@/features/marketing/MightyWashSms').then((m) => ({ default: m.SmsTermsPage })))
const TextAlertsPage = lz(() => import('@/features/marketing/TextAlertsPage'))
const LoginPage = lz(() => import('@/features/auth/LoginPage'))
const SignupPage = lz(() => import('@/features/auth/SignupPage'))
const ForgotPasswordPage = lz(() => import('@/features/auth/ForgotPasswordPage'))
const ResetPasswordPage = lz(() => import('@/features/auth/ResetPasswordPage'))
const AcceptInvitePage = lz(() => import('@/features/auth/AcceptInvitePage'))
const ConnectAppPage = lz(() => import('@/features/auth/ConnectAppPage'))
const DashboardPage = lz(() => import('@/features/dashboard/DashboardPage'))
const CommandCenterPage = lz(() => import('@/features/commandcenter/CommandCenterPage'))
const SettingsLayout = lz(() => import('@/features/settings/SettingsLayout').then((m) => ({ default: m.SettingsLayout })))
const CompanySettingsPage = lz(() => import('@/features/settings/company/CompanySettingsPage').then((m) => ({ default: m.CompanySettingsPage })))
const TeamPage = lz(() => import('@/features/settings/team/TeamPage').then((m) => ({ default: m.TeamPage })))
const LocationsPage = lz(() => import('@/features/settings/locations/LocationsPage').then((m) => ({ default: m.LocationsPage })))
const BillingPage = lz(() => import('@/features/settings/billing/BillingPage').then((m) => ({ default: m.BillingPage })))
const AssetsPage = lz(() => import('@/features/ops/assets/AssetsPage'))
const PartsPage = lz(() => import('@/features/ops/parts/PartsPage'))
const WorkOrdersPage = lz(() => import('@/features/ops/work-orders/WorkOrdersPage'))
const WorkOrdersNewPage = lz(() => import('@/features/ops/work-orders/WorkOrdersNewPage'))
const MaintenanceOrdersPage = lz(() => import('@/features/maintenance/MaintenanceOrdersPage'))
const MaintenanceInventoryPage = lz(() => import('@/features/maintenance/inventory/MaintenanceInventoryPage'))
const MaintenanceLogPage = lz(() => import('@/features/maintenance/log/MaintenanceLogPage'))
const TunnelConfigurationPage = lz(() => import('@/features/maintenance/tunnelconfig/TunnelConfigurationPage'))
const SecretShoppersPage = lz(() => import('@/features/secretshoppers/SecretShoppersPage'))
const ChemicalsPage = lz(() => import('@/features/maintenance/ChemicalsPage'))
const CategoriesPage = lz(() => import('@/features/ops/categories/CategoriesPage'))
const VendorsPage = lz(() => import('@/features/ops/vendors/VendorsPage'))
const DowntimePage = lz(() => import('@/features/ops/downtime/DowntimePage'))
const ChecklistsPage = lz(() => import('@/features/ops/checklists/ChecklistsPage'))
const ChecklistsTemplatesPage = lz(() => import('@/features/ops/checklists/ChecklistsTemplatesPage'))
const ChecklistDetailPage = lz(() => import('@/features/ops/checklists/ChecklistDetailPage'))
const ChecklistRunPage = lz(() => import('@/features/ops/checklists/ChecklistRunPage'))
const DocumentsPage = lz(() => import('@/features/ops/documents/DocumentsPage'))
const ContactsPage = lz(() => import('@/features/ops/contacts/ContactsPage'))
const SuppliesPage = lz(() => import('@/features/ops/supplies/SuppliesPage'))
const EmployeesPage = lz(() => import('@/features/people/employees/EmployeesPage'))
const EmployeeDetailPage = lz(() => import('@/features/people/employees/EmployeeDetailPage'))
const SchedulePage = lz(() => import('@/features/people/schedule/SchedulePage'))
const TimeClockPage = lz(() => import('@/features/people/timeclock/TimeClockPage'))
const KioskPage = lz(() => import('@/features/people/timeclock/KioskPage'))
const TimesheetsPage = lz(() => import('@/features/people/timesheets/TimesheetsPage'))
const ReviewsPage = lz(() => import('@/features/people/reviews/ReviewsPage'))
const TrainingPage = lz(() => import('@/features/people/training/TrainingPage'))
const CounselingPage = lz(() => import('@/features/people/counseling/CounselingPage'))
const InjuriesPage = lz(() => import('@/features/people/injuries/InjuriesPage'))
const UniformsPage = lz(() => import('@/features/people/uniforms/UniformsPage'))
const TimeOffPage = lz(() => import('@/features/people/timeoff/TimeOffPage'))
const CalendarPage = lz(() => import('@/features/people/calendar/CalendarPage'))
const BreaksPage = lz(() => import('@/features/people/breaks/BreaksPage'))
const SiteReviewsPage = lz(() => import('@/features/opssuite/SiteReviewsPage'))
const SiteAuditsNewPage = lz(() => import('@/features/opssuite/siteauditnew/SiteAuditsNewPage'))
const OldSiteAuditsPage = lz(() => import('@/features/opssuite/OldSiteAuditsPage'))
const InvoicesPage = lz(() => import('@/features/opssuite/InvoicesPage'))
const PerDiemPage = lz(() => import('@/features/opssuite/PerDiemPage'))
const PurchaseRequestsPage = lz(() => import('@/features/purchasing/PurchaseRequestsPage'))
const MileagePage = lz(() => import('@/features/opssuite/MileagePage'))
const InventoryPage = lz(() => import('@/features/opssuite/InventoryPage'))
const MarketResearchPage = lz(() => import('@/features/opssuite/MarketResearchPage'))
const MarketResearchDetailPage = lz(() => import('@/features/opssuite/MarketResearchDetailPage'))
const SiteViolationsPage = lz(() => import('@/features/opssuite/SiteViolationsPage'))
const SignagePage = lz(() => import('@/features/opssuite/SignagePage'))
const SitePerformancePage = lz(() => import('@/features/opssuite/SitePerformancePage'))
const InteriorDetailsPage = lz(() => import('@/features/opssuite/InteriorDetailsPage'))
const MsaPerformancePage = lz(() => import('@/features/opssuite/MsaPerformancePage'))
const MsaSaleAuditPage = lz(() => import('@/features/opssuite/MsaSaleAuditPage'))
const FlexwashSalesPage = lz(() => import('@/features/opssuite/FlexwashSalesPage'))
const InteriorReportingPage = lz(() => import('@/features/opssuite/InteriorReportingPage'))
const CamerasPage = lz(() => import('@/features/cameras/CamerasPage'))
const BonusesPage = lz(() => import('@/features/opssuite/BonusesPage'))
const BonusNewPage = lz(() => import('@/features/opssuite/bonusnew/BonusNewPage'))
const CommissionsPage = lz(() => import('@/features/opssuite/CommissionsPage'))
const MsaTranscriptsPage = lz(() => import('@/features/opssuite/msaTranscripts/MsaTranscriptsPage'))
const UtilityAccrualsPage = lz(() => import('@/features/utilityaccruals/UtilityAccrualsPage'))
const AccountingProcessesPage = lz(() => import('@/features/accountingprocesses/AccountingProcessesPage'))
const AccountingProcessPage = lz(() => import('@/features/accountingprocesses/ProcessPage'))
const QuickBooksPage = lz(() => import('@/features/quickbooks/QuickBooksPage'))
const FpaPage = lz(() => import('@/features/fpa/FpaPage'))
const AcquisitionsPage = lz(() => import('@/features/acquisitions/AcquisitionsPage'))
const DevelopmentPage = lz(() => import('@/features/development/DevelopmentPage'))
const EventPayPage = lz(() => import('@/features/opssuite/EventPayPage'))
const GoalTrackerPage = lz(() => import('@/features/opssuite/GoalTrackerPage'))
const RechargeTimingPage = lz(() => import('@/features/opssuite/RechargeTimingPage'))
const ReportingPage = lz(() => import('@/features/reports/ReportingPage'))
const PreBuiltReportPage = lz(() => import('@/features/reports/PreBuiltReportPage'))
const InsightsPage = lz(() => import('@/features/insights/InsightsPage'))
const AskOperatorPage = lz(() => import('@/features/ask/AskOperatorPage'))
const ConnectorCallback = lz(() => import('@/features/ask/ConnectorCallback'))
const IssuetrakPage = lz(() => import('@/features/it/IssuetrakPage'))
const ItFieldChecklistPage = lz(() => import('@/features/it/ItFieldChecklistPage'))
const ItInventoryPage = lz(() => import('@/features/it/inventory/ItInventoryPage'))
const TagLandingPage = lz(() => import('@/features/it/inventory/TagLandingPage'))
const SuperMightyMaxxPage = lz(() => import('@/features/it/maxx/SuperMightyMaxxPage'))
const MightyFriendsPage = lz(() => import('@/features/it/mightyfriends/MightyFriendsPage'))
const MightyCartPage = lz(() => import('@/features/it/cart/MightyCartPage'))
const SubscriptionsPage = lz(() => import('@/features/it/subscriptions/SubscriptionsPage'))
const SubscriptionsGmailPage = lz(() => import('@/features/it/subscriptions/GmailCallbackPage'))
const VehicleScanPage = lz(() => import('@/features/opssuite/VehicleScanPage'))
const LaborDashboardPage = lz(() => import('@/features/ops/labor/LaborDashboardPage'))
const RequestPortalPage = lz(() => import('@/features/ops/requests/RequestPortalPage'))
const SchedulePortalPage = lz(() => import('@/features/people/schedule/SchedulePortalPage'))
const SocialCalendarPage = lz(() => import('@/features/social/SocialCalendarPage'))
const MarketingDashboardPage = lz(() => import('@/features/opssuite/MarketingDashboardPage'))
const MarketExplorerPage = lz(() => import('@/features/opssuite/MarketExplorerPage'))
const CoreNavMapPage = lz(() => import('@/features/opssuite/CoreNavMapPage'))
const FleetMapPage = lz(() => import('@/features/opssuite/FleetMapPage'))
const FleetManagementPage = lz(() => import('@/features/opssuite/FleetManagementPage'))
const SiteVisitsPage = lz(() => import('@/features/opssuite/SiteVisitsPage'))
const LaborDataPage = lz(() => import('@/features/hr/LaborDataPage'))
const OnTheClockPage = lz(() => import('@/features/hr/OnTheClockPage'))
const SalariedLaborPage = lz(() => import('@/features/hr/SalariedLaborPage'))
const TipsImportPage = lz(() => import('@/features/hr/TipsImportPage'))
const ServiceBoardPage = lz(() => import('@/features/facilities/ServiceBoardPage'))
const OrderTrackerPage = lz(() => import('@/features/ordertracker/OrderTrackerPage'))
const HouseholdFinderPage = lz(() => import('@/features/opssuite/HouseholdFinderPage'))
const LubeShopPage = lz(() => import('@/features/opssuite/LubeShopPage'))
const LubeLeaderboardPage = lz(() => import('@/features/opssuite/LubeLeaderboardPage'))
const MemberLookupPage = lz(() => import('@/features/opssuite/MemberLookupPage'))
const HouseAccountsPage = lz(() => import('@/features/opssuite/HouseAccountsPage'))
const MessagesPage = lz(() => import('@/features/messages/MessagesPage'))
const TipPage = lz(() => import('@/features/tips/TipPage'))
const TipThanksPage = lz(() => import('@/features/tips/TipPage').then((m) => ({ default: m.TipThanksPage })))
const TipsAdminPage = lz(() => import('@/features/tips/TipsAdminPage'))
const TipsNewPage = lz(() => import('@/features/tips/TipsNewPage'))

const s = (el: ReactNode) => <Suspense fallback={<RouteProgress />}>{el}</Suspense>
// Site Audits: Regional Managers (who acknowledge them) and Executives, never plain Managers
// or store logins (Kevan, 2026-12-28; the database agrees, 0319).
const audits = (el: ReactNode) => (
  <RequirePermRole allow={['owner', 'regional_manager', 'executive']}>{s(el)}</RequirePermRole>
)
const mgr = (el: ReactNode) => (
  <RequireRole allow={['owner', 'manager']}>{s(el)}</RequireRole>
)
// Routes a technician can reach alongside managers (maintenance + the handful of
// operations/people pages the role is scoped to).
const tech = (el: ReactNode) => (
  <RequireRole allow={['owner', 'manager', 'technician']}>{s(el)}</RequireRole>
)
// Open-to-staff pages that technicians are deliberately kept out of (checklists,
// schedule, uniforms). Same reach as the old bare s() minus technician.
const emp = (el: ReactNode) => (
  <RequireRole allow={['owner', 'manager', 'employee']}>{s(el)}</RequireRole>
)

export const router = createBrowserRouter([
  // Public marketing
  { path: '/', element: s(<LandingPage />) },
  { path: '/pricing', element: s(<PricingPage />) },
  { path: '/demo', element: s(<DemoLauncher />) },
  { path: '/demo/access', element: s(<DemoAccess />) },
  { path: '/terms', element: s(<TermsPage />) },
  { path: '/privacy', element: s(<PrivacyPage />) },

  // Mighty Wash SMS program (A2P 10DLC) — public Privacy Policy + Terms URLs
  { path: '/mighty-wash/sms-privacy', element: s(<MwSmsPrivacy />) },
  { path: '/mighty-wash/sms-terms', element: s(<MwSmsTerms />) },
  // Personal opt-in link from the "Turn on text alerts" email (no login).
  { path: '/text-alerts/:token', element: s(<TextAlertsPage />) },

  // Public per-site tip pages (reached by QR code — no login)
  { path: '/request/:token', element: s(<RequestPortalPage />) },
  { path: '/schedule/:token', element: s(<SchedulePortalPage />) },
  // IT Inventory sticker QR codes (public: signed-out scans can report a problem).
  { path: '/t/:short/:tag', element: s(<TagLandingPage />) },
  { path: '/v/:code', element: s(<VehicleScanPage />) },
  { path: '/tip/:locationId', element: s(<TipPage />) },
  { path: '/tip/:locationId/thanks', element: s(<TipThanksPage />) },

  // Auth — bounce signed-in users away from these
  {
    element: <RedirectIfAuthed />,
    children: [
      { path: '/login', element: s(<LoginPage />) },
      { path: '/signup', element: s(<SignupPage />) },
      { path: '/forgot-password', element: s(<ForgotPasswordPage />) },
    ],
  },
  { path: '/reset-password', element: s(<ResetPasswordPage />) },
  { path: '/invite/:token', element: s(<AcceptInvitePage />) },
  // Claude connector: where someone approves Claude reading Operator as them.
  { path: '/oauth/consent', element: s(<ConnectAppPage />) },

  // Authenticated app
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/app',
        element: <AppShell />,
        errorElement: <RouteError />,
        children: [
          { index: true, element: <Navigate to="/app/dashboard" replace /> },
          { path: 'dashboard', element: s(<DashboardPage />) },
          { path: 'dashboard-new', element: <RequireEmails allow={COMMAND_CENTER_EMAILS}>{s(<CommandCenterPage />)}</RequireEmails> },

          { path: 'ask', element: s(<AskOperatorPage />) },
          // CoreNav and FlexWash send people back here after they sign in (Operator AI > Connections).
          { path: 'corenav/callback', element: s(<ConnectorCallback />) },
          { path: 'flexwash/callback', element: s(<ConnectorCallback />) },
          { path: 'issuetrak', element: tech(<IssuetrakPage />) },
          { path: 'it-field-checklist', element: tech(<ItFieldChecklistPage />) },
          { path: 'it-field-checklist/:id', element: tech(<ItFieldChecklistPage />) },
          { path: 'super-mighty-maxx', element: tech(<RequireMightyWash><SuperMightyMaxxPage /></RequireMightyWash>) },
          { path: 'mighty-friends', element: tech(<RequireMightyWash><MightyFriendsPage /></RequireMightyWash>) },
          { path: 'mighty-kart', element: tech(<RequireMightyWash><MightyCartPage /></RequireMightyWash>) },
          { path: 'subscriptions', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<SubscriptionsPage />)}</RequireEmails> },
          { path: 'subscriptions/gmail', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<SubscriptionsGmailPage />)}</RequireEmails> },
          { path: 'it-inventory', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/stickers', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/import', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/settings', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/overview', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/subscriptions', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/supplies', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/repairs', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/audits', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/audits/:runId', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'it-inventory/:id', element: <RequireEmails allow={IT_INVENTORY_EMAILS}>{tech(<ItInventoryPage />)}</RequireEmails> },
          { path: 'insights', element: tech(<InsightsPage />) },
          { path: 'reports', element: tech(<ReportingPage />) },
          { path: 'reports/:reportKey', element: tech(<PreBuiltReportPage />) },

          { path: 'checklists', element: emp(<ChecklistsPage />) },
          { path: 'checklists/templates', element: mgr(<ChecklistsTemplatesPage />) },
          { path: 'checklists/templates/:id', element: mgr(<ChecklistDetailPage />) },
          { path: 'checklists/review/:id', element: emp(<ChecklistRunPage />) },
          { path: 'work-orders', element: tech(<WorkOrdersPage />) },
          { path: 'work-orders/:id', element: tech(<WorkOrdersPage />) },
          // Open to all staff: anyone can submit and track their own tickets;
          // reviewer queues are gated by role inside the page and by RLS.
          { path: 'work-orders-new', element: s(<WorkOrdersNewPage />) },
          { path: 'work-orders-new/:id', element: s(<WorkOrdersNewPage />) },
          { path: 'maintenance-orders', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<MaintenanceOrdersPage />)}</RequireEmails> },
          { path: 'maintenance-inventory/*', element: <RequireEmails allow={MI_EMAILS}>{s(<MaintenanceInventoryPage />)}</RequireEmails> },
          { path: 'maintenance-log/*', element: <RequireEmails allow={MI_EMAILS}>{s(<MaintenanceLogPage />)}</RequireEmails> },
          { path: 'tunnel-configuration', element: tech(<TunnelConfigurationPage />) },
          { path: 'secret-shoppers', element: <RequireEmails allow={SECRET_SHOPPER_EMAILS}>{s(<SecretShoppersPage />)}</RequireEmails> },
          { path: 'chemicals', element: mgr(<ChemicalsPage />) },
          { path: 'categories', element: tech(<CategoriesPage />) },
          { path: 'vendors', element: mgr(<VendorsPage />) },
          { path: 'assets', element: tech(<AssetsPage />) },
          { path: 'assets/:id', element: tech(<AssetsPage />) },
          // Legacy equipment URLs redirect to /assets so old bookmarks keep working.
          { path: 'equipment', element: <Navigate to="/app/assets" replace /> },
          { path: 'equipment/:id', element: <Navigate to="/app/assets" replace /> },
          { path: 'downtime', element: tech(<DowntimePage />) },
          { path: 'parts', element: tech(<PartsPage />) },
          { path: 'parts/:id', element: tech(<PartsPage />) },
          { path: 'documents', element: s(<DocumentsPage />) },
          { path: 'contacts', element: tech(<ContactsPage />) },
          { path: 'supplies', element: s(<SuppliesPage />) },

          { path: 'site-reviews', element: <RequirePermRole allow={['owner', 'regional_manager', 'executive']}>{s(<SiteReviewsPage />)}</RequirePermRole> },
          // Audits from before the grading changed on 2026-12-28 are under /old.
          { path: 'site-audits', element: audits(<SiteAuditsNewPage />) },
          { path: 'site-audits/old', element: audits(<OldSiteAuditsPage />) },
          { path: 'site-audits/older', element: <Navigate to="/app/site-audits/old?view=earlier" replace /> },
          { path: 'site-audits/:id', element: audits(<SiteAuditsNewPage />) },
          // Site Audits' addresses before each form went live, still in earlier emails.
          { path: 'site-audit-new', element: <Navigate to="/app/site-audits" replace /> },
          { path: 'site-audit-new/:id', element: <SiteAuditNewRedirect /> },
          { path: 'site-audits-new', element: <Navigate to="/app/site-audits" replace /> },
          { path: 'site-audits-new/:id', element: <SiteAuditNewRedirect /> },
          { path: 'invoices', element: tech(<InvoicesPage />) },
          { path: 'purchase-requests', element: PURCHASE_REQUEST_EMAILS ? <RequireEmails allow={PURCHASE_REQUEST_EMAILS}>{tech(<PurchaseRequestsPage />)}</RequireEmails> : tech(<PurchaseRequestsPage />) },
          { path: 'per-diem', element: <RequirePermRole allow={['owner', 'regional_manager', 'executive', 'finance']}>{s(<PerDiemPage />)}</RequirePermRole> },
          { path: 'mileage', element: <RequirePermRole allow={['owner', 'regional_manager', 'executive', 'finance']}>{s(<MileagePage />)}</RequirePermRole> },
          { path: 'labor', element: mgr(<LaborDashboardPage />) },
          { path: 'inventory', element: tech(<InventoryPage />) },
          { path: 'market-research', element: mgr(<MarketResearchPage />) },
          { path: 'market-research/:id', element: mgr(<MarketResearchDetailPage />) },
          { path: 'violations', element: <RequirePermRole allow={['owner', 'regional_manager', 'executive', 'finance']}>{s(<SiteViolationsPage />)}</RequirePermRole> },
          { path: 'signage', element: emp(<SignagePage />) },
          { path: 'site-performance', element: mgr(<SitePerformancePage />) },
          // Shared files for five named people; the files load only for dev_reader() (0294).
          { path: 'development', element: <RequireEmails allow={DEVELOPMENT_EMAILS}>{s(<DevelopmentPage />)}</RequireEmails> },
          { path: 'acquisitions', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<AcquisitionsPage />)}</RequireEmails> },
          { path: 'market-explorer', element: <RequirePermRole allow={['owner', 'regional_manager', 'executive', 'finance', 'corporate_display']}>{s(<MarketExplorerPage />)}</RequirePermRole> },
          { path: 'corenav-map', element: <RequirePermRole allow={['owner', 'regional_manager', 'executive']}><RequireSitePerformance>{s(<CoreNavMapPage />)}</RequireSitePerformance></RequirePermRole> },
          { path: 'fleet-map', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<FleetMapPage />)}</RequireEmails> },
          { path: 'fleet-management', element: <RequireRole allow={['owner']}><RequireSitePerformance>{s(<FleetManagementPage />)}</RequireSitePerformance></RequireRole> },
          { path: 'site-visits', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<SiteVisitsPage />)}</RequireEmails> },
          { path: 'hr/payroll-labor', element: <RequireMightyWash><RequireEmailsOrRoles allow={['kevan@washlyfe.com', 'lkeith@mighty-wash.com']} roles={['regional_manager', 'manager']}>{s(<LaborDataPage />)}</RequireEmailsOrRoles></RequireMightyWash> },
          { path: 'hr/on-the-clock', element: <RequireMightyWash><RequireEmailsOrRoles allow={['kevan@washlyfe.com', 'lkeith@mighty-wash.com', 'kellyspiller@mighty-wash.com', 'kspiller@mighty-wash.com', 'zachary@mighty-wash.com', 'mcanales@mighty-wash.com', 'isabel@mighty-wash.com', 'rbreed@mighty-wash.com', 'djones@mighty-wash.com']} roles={['manager']}>{s(<OnTheClockPage />)}</RequireEmailsOrRoles></RequireMightyWash> },
          { path: 'hr/salaried-labor', element: <RequireSuperAdmin>{s(<SalariedLaborPage />)}</RequireSuperAdmin> },
          { path: 'hr/tips-import', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<TipsImportPage />)}</RequireEmails> },
          { path: 'facilities', element: SERVICE_BOARD_VISIBLE ? s(<ServiceBoardPage />) : <Navigate to="/app/dashboard" replace /> },
          { path: 'order-tracker', element: <RequireRole allow={['owner']}>{s(<OrderTrackerPage />)}</RequireRole> },
          { path: 'details', element: mgr(<InteriorDetailsPage />) },
          { path: 'msa-performance', element: mgr(<MsaPerformancePage />) },
          { path: 'msa-sale-audit', element: mgr(<MsaSaleAuditPage />) },
          { path: 'flexwash-sales', element: mgr(<FlexwashSalesPage />) },
          { path: 'interior-reporting', element: mgr(<InteriorReportingPage />) },
          { path: 'cameras', element: mgr(<CamerasPage />) },
          { path: 'bonuses', element: mgr(<RequireGmBonus><BonusesPage /></RequireGmBonus>) },
          { path: 'bonus-new', element: <RequireEmails allow={BONUS_NEW_EMAILS}><RequireGmBonus>{s(<BonusNewPage />)}</RequireGmBonus></RequireEmails> },
          { path: 'commissions', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<CommissionsPage />)}</RequireEmails> },
          { path: 'msa-transcripts', element: <RequireRole allow={['owner']}><RequireSitePerformance>{s(<MsaTranscriptsPage />)}</RequireSitePerformance></RequireRole> },
          { path: 'utility-accruals', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<UtilityAccrualsPage />)}</RequireEmails> },
          { path: 'accounting-processes', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<AccountingProcessesPage />)}</RequireEmails> },
          { path: 'accounting-processes/:slug', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<AccountingProcessPage />)}</RequireEmails> },
          { path: 'quickbooks', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<QuickBooksPage />)}</RequireEmails> },
          // Kevan's page. The model's data is kept to the fpa_readers list in the database.
          { path: 'fpa', element: <RequireEmails allow={FPA_PAGE_EMAILS}>{s(<FpaPage />)}</RequireEmails> },
          { path: 'event-pay', element: <RequirePermRole allow={['owner', 'regional_manager']}>{s(<EventPayPage />)}</RequirePermRole> },
          // Kevan enters every exec's goals, so it's his page for now.
          { path: 'goal-tracker', element: <RequireEmails allow={['kevan@washlyfe.com']}>{s(<GoalTrackerPage />)}</RequireEmails> },
          { path: 'recharge-timing', element: <RequireRole allow={['owner']}><RequireSitePerformance>{s(<RechargeTimingPage />)}</RequireSitePerformance></RequireRole> },

          { path: 'employees', element: mgr(<EmployeesPage />) },
          { path: 'employees/:id', element: mgr(<EmployeeDetailPage />) },
          { path: 'schedule', element: emp(<SchedulePage />) },
          { path: 'timeclock', element: tech(<TimeClockPage />) },
          { path: 'timeclock/kiosk', element: mgr(<KioskPage />) },
          { path: 'timesheets', element: mgr(<TimesheetsPage />) },
          { path: 'reviews', element: mgr(<ReviewsPage />) },
          { path: 'training/*', element: emp(<TrainingPage />) },
          { path: 'counseling', element: mgr(<CounselingPage />) },
          { path: 'injuries', element: mgr(<InjuriesPage />) },
          { path: 'uniforms', element: emp(<UniformsPage />) },
          { path: 'time-off', element: s(<TimeOffPage />) },
          { path: 'calendar', element: s(<CalendarPage />) },
          { path: 'social-calendar', element: mgr(<SocialCalendarPage />) },
          { path: 'marketing-dashboard', element: mgr(<MarketingDashboardPage />) },
          { path: 'households', element: <RequireRole allow={['owner']}>{s(<HouseholdFinderPage />)}</RequireRole> },
          { path: 'lube-shop', element: mgr(<LubeShopPage />) },
          { path: 'lube-leaderboard', element: mgr(<LubeLeaderboardPage />) },
          { path: 'lube-member-lookup', element: mgr(<MemberLookupPage />) },
          { path: 'lube-house-accounts', element: mgr(<HouseAccountsPage />) },
          { path: 'messages', element: s(<MessagesPage />) },
          { path: 'tips', element: mgr(<TipsAdminPage />) },
          { path: 'tips-new', element: mgr(<TipsNewPage />) },
          { path: 'messages/:conversationId', element: s(<MessagesPage />) },
          { path: 'breaks', element: tech(<BreaksPage />) },

          {
            path: 'settings',
            element: (
              <RequireRole allow={['owner', 'technician']}>
                {s(<SettingsLayout />)}
              </RequireRole>
            ),
            children: [
              { index: true, element: <Navigate to="/app/settings/team" replace /> },
              {
                path: 'company',
                element: <RequireRole allow={['owner']}>{s(<CompanySettingsPage />)}</RequireRole>,
              },
              { path: 'team', element: s(<TeamPage />) },
              { path: 'locations', element: s(<LocationsPage />) },
              {
                path: 'billing',
                element: <RequireRole allow={['owner']}><BillingGate>{s(<BillingPage />)}</BillingGate></RequireRole>,
              },
            ],
          },
        ],
      },
    ],
  },

  { path: '*', element: <RouteStub title="Not found" phase="—" /> },
])

/* eslint-disable react-refresh/only-export-components -- NAV_GROUPS is shared with CommandPalette as the single source of truth for nav */
import { useCallback, useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import {
  Clapperboard,
  FolderOpen,
  Landmark,
  Activity,
  FileSignature,
  Armchair,
  BookOpenCheck,
  BookText,
  Boxes,
  Cctv,
  PlugZap,
  ReceiptText,
  AlarmClockOff,
  AlertTriangle,
  Award,
  BadgeDollarSign,
  Bandage,
  Bolt,
  BookUser,
  Banknote,
  HandCoins,
  Handshake,
  BrainCircuit,
  GraduationCap,
  LifeBuoy,
  UserCheck,
  Trophy,
  Sparkles,
  CalendarClock,
  CalendarHeart,
  Car,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Coffee,
  Cog,
  CreditCard,
  FileClock,
  Folders,
  Gauge,
  Globe,
  Compass,
  Hammer,
  ListChecks,
  Building2,
  Map,
  MapPinCheck,
  Megaphone,
  Tags as TagsIcon,
  MessageCircle,
  MessageSquareWarning,
  MonitorSmartphone,
  NotebookPen,
  DraftingCompass,
  Droplets,
  PackageCheck,
  PackageOpen,
  ShoppingCart,
  Palmtree,
  PanelLeftClose,
  PanelLeftOpen,
  PartyPopper,
  Percent,
  Search,
  SearchCheck,
  Settings,
  Shirt,
  Signpost,
  Stamp,
  Target,
  Telescope,
  Timer,
  Truck,
  UserPlus,
  UsersRound,
  Wallet,
  Warehouse,
  Wrench,
  X,
  Gamepad2,
  AudioLines,
  LayoutDashboard,
  Flag,
} from 'lucide-react'
import { Logo } from '@/components/ui/Logo'
import { useAuth } from '@/lib/auth'
import { useCompany } from '@/lib/company'
import { isBillingHidden } from '@/lib/accountFlags'
import { pageAllowed, permRoleInList } from '@/lib/permissions'
import { permRole, type PermRole } from '@/lib/rbac'
import { usePageAccess } from '@/lib/pageAccess'
import { SECRET_SHOPPER_EMAILS } from '@/features/secretshoppers/access'
import { cn } from '@/lib/utils'
import { IT_INVENTORY_EMAILS } from '@/features/it/inventory/access'
import { FPA_PAGE_EMAILS } from '@/features/fpa/access'
import { PURCHASE_REQUEST_EMAILS } from '@/features/purchasing/access'
import { MI_EMAILS } from '@/features/maintenance/inventory/access'
import { SERVICE_BOARD_VISIBLE } from '@/features/facilities/access'
import { COMMAND_CENTER_EMAILS } from '@/features/commandcenter/access'
import { BONUS_NEW_EMAILS } from '@/features/opssuite/bonusnew/access'
import { DEVELOPMENT_EMAILS } from '@/features/development/access'

type NavItem = {
  to: string
  label: string
  icon: LucideIcon
  roles: PermRole[]
  // Item only shows when the account has this feature flag enabled.
  flag?: NavFlag
  // Roles that can be granted this page but default to OFF (admin opts them in).
  optIn?: PermRole[]
  // Item only shows for these emails (super-admin HR pages, gated outside the
  // role system since owners can't be restricted). Lowercase.
  emails?: string[]
  // With `emails`: these perm roles also pass the email gate (e.g. every
  // Regional Manager, alongside a few named admins).
  orRoles?: PermRole[]
}

// Account-level feature flags a nav item can require. site_performance = the
// account is wired to the SiteWatch dashboard / FlexWash (Mighty Wash).
// mighty_wash = built for Mighty Wash itself (Super Mighty Maxx is set in its sites).
type NavFlag = 'gm_bonus' | 'site_performance' | 'mighty_wash'
export const MIGHTY_WASH_ACCOUNT_ID = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
export function navFlagOn(
  flag: NavFlag | undefined,
  profile: { account_id?: string; gm_bonus_enabled?: boolean; site_performance_enabled?: boolean } | null | undefined,
): boolean {
  if (!flag) return true
  if (flag === 'gm_bonus') return !!profile?.gm_bonus_enabled
  if (flag === 'mighty_wash') return profile?.account_id === MIGHTY_WASH_ACCOUNT_ID
  return !!profile?.site_performance_enabled
}

// The per-item email gate: no list, a listed email, or one of `orRoles`.
export function navEmailOk(
  item: { emails?: string[]; orRoles?: PermRole[] },
  email: string | null | undefined,
  role: PermRole,
): boolean {
  if (!item.emails) return true
  if (item.emails.includes((email ?? '').toLowerCase())) return true
  // Exact, unlike `roles`: listing 'manager' here doesn't bring the categories along.
  return !!item.orRoles && item.orRoles.includes(role)
}

type NavGroup = {
  label: string
  items: NavItem[]
  roles?: PermRole[]
}

// Per-account display-name overrides for specific nav items. The label stored in
// NAV_GROUPS is the default for every other account.
const ACADEMY_ACCOUNT_ID = '54f3e299-1f61-4ed2-9921-3d02160b72e6' // Mighty Wash
export function navItemLabel(item: Pick<NavItem, 'to' | 'label'>, accountId: string | null | undefined): string {
  if (item.to === '/app/training' && accountId === ACADEMY_ACCOUNT_ID) return 'Mighty Wash Academy'
  return item.label
}

// Off for every account for now (features/facilities/access.ts).
const FACILITIES_GROUP: NavGroup = {
  label: 'Facilities',
  roles: ['owner', 'manager', 'employee', 'technician'],
  items: [
    {
      to: '/app/facilities',
      label: 'Service Board',
      icon: Hammer,
      roles: ['owner', 'manager', 'employee', 'technician'],
    },
  ],
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        to: '/app/dashboard',
        label: 'Dashboard',
        icon: Gauge,
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
      {
        to: '/app/dashboard-new',
        label: 'Dashboard - NEW',
        icon: LayoutDashboard,
        roles: ['owner'],
        emails: COMMAND_CENTER_EMAILS, // pre-launch: visible to Kevan only
      },
      {
        to: '/app/messages',
        label: 'Messages',
        icon: MessageCircle,
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
      {
        to: '/app/ask',
        label: 'Operator AI',
        icon: Sparkles,
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
      {
        to: '/app/insights',
        label: 'AI Insights',
        icon: BrainCircuit,
        roles: ['owner', 'manager', 'technician'],
      },
    ],
  },
  {
    // Never Manager level, store logins included (Kevan, 2026-12-28). The database keeps
    // Violations, Site Audits and bonus records to the same people (0319, 0320).
    label: 'Operations - Admin',
    roles: ['owner', 'regional_manager', 'executive', 'finance', 'corporate_display'],
    items: [
      {
        // Shared files, like OneDrive (migration 0294). Top of the section, Kevan 2026-12-16.
        to: '/app/development',
        label: 'Development',
        icon: FolderOpen,
        roles: ['owner', 'regional_manager', 'executive', 'finance'],
        emails: DEVELOPMENT_EMAILS, // features/development/access.ts; the files load only for dev_reader()
      },
      {
        to: '/app/acquisitions',
        label: 'Acquisitions',
        icon: Handshake,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // being built: Kevan only for now; RLS lets in whoever he grants it to (0321)
      },
      {
        to: '/app/market-explorer',
        label: 'Market Explorer',
        icon: Globe,
        roles: ['owner', 'regional_manager', 'executive', 'finance', 'corporate_display'],
      },
      {
        // CoreNav's expansion map (Mighty Wash). Each person signs in to CoreNav.
        to: '/app/corenav-map',
        label: 'CoreNav Map',
        icon: Compass,
        roles: ['owner', 'regional_manager', 'executive'],
        flag: 'site_performance',
      },
      {
        to: '/app/site-visits',
        label: 'Site Visits',
        icon: MapPinCheck,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // pre-launch: visible to Kevan only
      },
      {
        to: '/app/bonuses',
        label: 'Bonuses',
        icon: BadgeDollarSign,
        roles: ['owner', 'regional_manager', 'executive'],
        flag: 'gm_bonus',
      },
      {
        to: '/app/bonus-new',
        label: 'Bonus NEW',
        icon: BadgeDollarSign,
        roles: ['owner'],
        emails: BONUS_NEW_EMAILS, // being built: visible to Kevan only
        flag: 'gm_bonus',
      },
      {
        to: '/app/commissions',
        label: 'Commissions',
        icon: Percent,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'],
      },
      {
        // FlexWash's recorded orders + transcripts (customer names, staff side talk):
        // every Admin, and anyone else only by a super admin grant (migration 0272).
        to: '/app/msa-transcripts',
        label: 'MSA Transcripts',
        icon: AudioLines,
        roles: ['owner'],
        flag: 'site_performance',
      },
      {
        to: '/app/event-pay',
        label: 'Event Pay Requests',
        icon: PartyPopper,
        // Admins and Regional Managers (plain managers and executives excluded).
        roles: ['owner', 'regional_manager'],
      },
      {
        to: '/app/goal-tracker',
        label: 'Quarterly Goal Tracker',
        icon: Target,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // Kevan enters every exec's goals
      },
      {
        to: '/app/recharge-timing',
        label: 'Recharge Timing',
        icon: CalendarClock,
        roles: ['owner'],
        flag: 'site_performance',
      },
      {
        to: '/app/violations',
        label: 'Violations',
        icon: AlertTriangle,
        roles: ['owner', 'regional_manager', 'executive', 'finance'],
      },
      {
        to: '/app/site-reviews',
        label: 'RM Site Reviews',
        icon: Stamp,
        roles: ['owner', 'regional_manager', 'executive'],
      },
      {
        to: '/app/site-audits',
        label: 'Site Audits',
        icon: SearchCheck,
        roles: ['owner', 'regional_manager', 'executive'],
      },
    ],
  },
  {
    label: 'Operations',
    roles: ['owner', 'manager', 'employee', 'technician'],
    items: [
      {
        to: '/app/site-performance',
        label: 'Site Performance',
        icon: Activity,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/details',
        label: 'Detail Performance',
        icon: Trophy,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/msa-performance',
        label: 'MSA Performance',
        icon: UserCheck,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/msa-sale-audit',
        label: 'MSA Sale Audit',
        icon: SearchCheck,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/flexwash-sales',
        label: 'FlexWash Sales Reports',
        icon: ReceiptText,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/interior-reporting',
        label: 'Interior Reporting',
        icon: Armchair,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/cameras',
        label: 'Cameras',
        icon: Cctv,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/labor',
        label: 'Labor Dashboard',
        icon: Gauge,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/checklists',
        label: 'Checklists',
        icon: ListChecks,
        roles: ['owner', 'manager', 'employee'],
      },
      {
        to: '/app/inventory',
        label: 'Inventory',
        icon: Warehouse,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/documents',
        label: 'Documents',
        icon: Folders,
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
    ],
  },
  // Secret Shoppers is deliberately not in the nav: shoppers use the /ss
  // phone app, and Kevan and Joshua manage it at /app/secret-shoppers by URL.
  {
    label: 'Site Essentials',
    roles: ['owner', 'manager', 'employee', 'technician'],
    items: [
      {
        to: '/app/signage',
        label: 'Signage',
        icon: Signpost,
        roles: ['owner', 'manager', 'employee'],
      },
      {
        to: '/app/uniforms',
        label: 'Uniforms',
        icon: Shirt,
        roles: ['owner', 'manager', 'employee'],
      },
      {
        to: '/app/supplies',
        label: 'Supplies',
        icon: PackageOpen,
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
    ],
  },
  {
    // Group roles include 'manager' for Purchase Request; managers see no other
    // item here, and the empty-group filter hides the group if none apply.
    label: 'Finance',
    roles: ['owner', 'manager', 'regional_manager', 'executive', 'technician', 'finance'],
    items: [
      {
        to: '/app/invoices',
        label: 'Invoice Approval',
        icon: Wallet,
        roles: ['owner', 'regional_manager', 'executive', 'technician'],
        optIn: ['technician'],
      },
      {
        to: '/app/purchase-requests',
        label: 'Purchase Request',
        icon: FileSignature,
        roles: ['owner', 'manager', 'technician'],
        emails: PURCHASE_REQUEST_EMAILS ?? undefined, // pre-launch list in features/purchasing/access.ts
      },
      {
        to: '/app/order-tracker',
        label: 'Order Tracker',
        icon: PackageCheck,
        roles: ['owner'], // every Admin (Kevan, 2026-12-03); RLS is the same (migration 0275)
      },
      {
        to: '/app/per-diem',
        label: 'Per Diem',
        icon: BadgeDollarSign,
        roles: ['owner', 'regional_manager', 'executive', 'finance'],
      },
      {
        to: '/app/mileage',
        label: 'Mileage',
        icon: Car,
        roles: ['owner', 'regional_manager', 'executive', 'finance'],
      },
      {
        to: '/app/utility-accruals',
        label: 'Utility Accruals',
        icon: PlugZap,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // being built: visible to Kevan only
      },
      {
        to: '/app/accounting-processes',
        label: 'Accounting Processes & Procedures',
        icon: BookText,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // Kevan only for now; RLS lets in whoever he grants it to (0287)
      },
      {
        to: '/app/quickbooks',
        label: 'QuickBooks',
        icon: BookOpenCheck,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // pre-launch: visible to Kevan only
      },
      {
        to: '/app/fpa',
        label: 'FP&A Model',
        icon: Landmark,
        roles: ['owner'],
        emails: FPA_PAGE_EMAILS, // features/fpa/access.ts; the data loads only for the fpa_readers list
      },
      // Chargebacks page hidden pending a real Adyen dispute feed (the FlexWash
      // partner API doesn't expose disputes). Route + page kept in the repo.
    ],
  },
  {
    // Managers get Labor Data and On the Clock for their own site. The other items are
    // email-gated, and the empty-group filter hides the group for anyone with none.
    label: 'Human Resources',
    roles: ['owner', 'manager'],
    items: [
      {
        to: '/app/hr/payroll-labor',
        label: 'Labor Data',
        icon: Clock,
        // Admins on the list see every site; Regional Managers see their region, and
        // managers their own site (what each gets is decided in isolved-labor).
        roles: ['owner', 'manager'],
        emails: ['kevan@washlyfe.com', 'lkeith@mighty-wash.com'],
        orRoles: ['regional_manager', 'manager'],
        flag: 'mighty_wash',
      },
      {
        to: '/app/hr/on-the-clock',
        label: 'On the Clock',
        icon: Timer,
        roles: ['owner', 'manager'],
        emails: [
          'kevan@washlyfe.com',
          'lkeith@mighty-wash.com',
          'kellyspiller@mighty-wash.com',
          'kspiller@mighty-wash.com',
          'zachary@mighty-wash.com',
          'mcanales@mighty-wash.com',
          'isabel@mighty-wash.com',
          'rbreed@mighty-wash.com',
          'djones@mighty-wash.com',
        ],
        orRoles: ['manager'],
        flag: 'mighty_wash',
      },
      {
        to: '/app/hr/salaried-labor',
        label: 'Salaried Labor',
        icon: Wallet,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'],
      },
      {
        to: '/app/hr/tips-import',
        label: 'Tips Import',
        icon: HandCoins,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // being built: visible to Kevan only
      },
    ],
  },
  {
    label: 'IT',
    roles: ['owner', 'manager', 'technician'],
    items: [
      {
        to: '/app/issuetrak',
        label: 'Issuetrak',
        icon: LifeBuoy,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/it-field-checklist',
        label: 'IT Field Checklist',
        icon: ClipboardCheck,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/it-inventory',
        label: 'IT Inventory',
        icon: MonitorSmartphone,
        roles: ['owner', 'manager', 'technician'],
        emails: IT_INVENTORY_EMAILS, // rollout list in features/it/inventory/access.ts
      },
      {
        to: '/app/subscriptions',
        label: 'Subscriptions',
        icon: CalendarClock,
        roles: ['owner', 'manager', 'technician'],
        emails: ['kevan@washlyfe.com'], // Kevan only for now; RLS lets in whoever he grants it to (0291)
      },
      {
        to: '/app/super-mighty-maxx',
        label: 'Super Mighty Maxx',
        icon: Gamepad2,
        roles: ['owner', 'manager', 'technician'],
        flag: 'mighty_wash',
      },
      {
        // The Mighty Wash cartoon's episodes (migration 0298), Kevan 2026-12-16.
        to: '/app/mighty-friends',
        label: 'Mighty Friends',
        icon: Clapperboard,
        roles: ['owner', 'manager', 'technician'],
        flag: 'mighty_wash',
      },
      {
        // The kart racer with the cartoon's characters on Mighty Wash sites (Kevan 2026-12-17).
        to: '/app/mighty-kart',
        label: 'Mighty Kart',
        icon: Flag,
        roles: ['owner', 'manager', 'technician'],
        flag: 'mighty_wash',
      },
    ],
  },
  {
    label: 'Marketing',
    roles: ['owner', 'manager'],
    items: [
      {
        to: '/app/marketing-dashboard',
        label: 'Marketing Dashboard',
        icon: Gauge,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/social-calendar',
        label: 'Social Calendar',
        icon: Megaphone,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/market-research',
        label: 'Market Research',
        icon: Telescope,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/households',
        label: 'Household Finder',
        icon: UsersRound,
        roles: ['owner'],
      },
    ],
  },
  {
    label: 'Lube Shop',
    roles: ['owner', 'manager'],
    items: [
      {
        to: '/app/lube-shop',
        label: 'Overview',
        icon: Wrench,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/lube-leaderboard',
        label: 'Add-on Leaderboard',
        icon: Trophy,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/lube-member-lookup',
        label: 'Active Member Lookup',
        icon: SearchCheck,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/lube-house-accounts',
        label: 'House Accounts',
        icon: Building2,
        roles: ['owner', 'manager'],
      },
    ],
  },
  {
    label: 'Maintenance',
    roles: ['owner', 'manager', 'employee', 'technician'],
    items: [
      {
        to: '/app/work-orders',
        label: 'Work Orders',
        icon: Wrench,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/work-orders-new',
        label: 'Work Orders NEW',
        icon: ListChecks,
        // Everyone can submit tickets and see their own; reviewers get the queues.
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
      {
        to: '/app/maintenance-orders',
        label: 'Maintenance Orders',
        icon: ShoppingCart,
        roles: ['owner', 'manager', 'employee', 'technician'],
        emails: ['kevan@washlyfe.com'], // pre-launch: visible to Kevan only
      },
      {
        to: '/app/maintenance-inventory',
        label: 'Maintenance Inventory',
        icon: Boxes,
        roles: ['owner', 'manager', 'employee', 'technician'],
        emails: MI_EMAILS, // rollout list in features/maintenance/inventory/access.ts
      },
      {
        to: '/app/maintenance-log',
        label: 'Maintenance Log',
        icon: NotebookPen,
        roles: ['owner', 'manager', 'employee', 'technician'],
        emails: MI_EMAILS, // same rollout list and roles as Maintenance Inventory
      },
      {
        to: '/app/tunnel-configuration',
        label: 'Tunnel Configuration',
        icon: DraftingCompass,
        // Anyone at a site can view; owner/manager/technician build it (RLS, migration 0284).
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/chemicals',
        label: 'Chemicals',
        icon: Droplets,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/reports',
        label: 'Maintenance Reports',
        icon: ChartNoAxesCombined,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/downtime',
        label: 'Downtime',
        icon: AlarmClockOff,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/assets',
        label: 'Assets',
        icon: Cog,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/parts',
        label: 'Parts',
        icon: Bolt,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/vendors',
        label: 'Vendors',
        icon: Building2,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/categories',
        label: 'Maintenance Categories',
        icon: TagsIcon,
        roles: ['owner', 'manager', 'technician'],
      },
    ],
  },
  {
    label: 'Fleet',
    roles: ['owner', 'manager', 'employee', 'technician'],
    items: [
      {
        to: '/app/fleet-map',
        label: 'Fleet Map',
        icon: Truck,
        roles: ['owner'],
        emails: ['kevan@washlyfe.com'], // pre-launch: visible to Kevan only
      },
      {
        to: '/app/fleet-management',
        label: 'Fleet Management',
        icon: Car,
        roles: ['owner'],
        flag: 'site_performance', // Verizon Connect is wired up for Mighty Wash only
      },
    ],
  },
  ...(SERVICE_BOARD_VISIBLE ? [FACILITIES_GROUP] : []),
  {
    label: 'People',
    items: [
      {
        to: '/app/employees',
        label: 'Employees',
        icon: UsersRound,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/tips',
        label: 'Tips',
        icon: Banknote,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/tips-new',
        label: 'Tips NEW',
        icon: Banknote,
        roles: ['owner', 'manager'],
        emails: ['kevan@washlyfe.com'],
      },
      {
        to: '/app/contacts',
        label: 'Contacts',
        icon: BookUser,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/schedule',
        label: 'Schedule',
        icon: CalendarClock,
        roles: ['owner', 'manager', 'employee'],
      },
      {
        to: '/app/timeclock',
        label: 'Time Clock',
        icon: Clock,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/timesheets',
        label: 'Timesheets',
        icon: FileClock,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/reviews',
        label: 'Performance Reviews',
        icon: Award,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/training',
        label: 'Training',
        icon: GraduationCap,
        roles: ['owner', 'manager', 'employee'],
      },
      {
        to: '/app/counseling',
        label: 'Counseling',
        icon: MessageSquareWarning,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/injuries',
        label: 'Injuries',
        icon: Bandage,
        roles: ['owner', 'manager'],
      },
      {
        to: '/app/time-off',
        label: 'Time Off',
        icon: Palmtree,
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
      {
        to: '/app/breaks',
        label: 'Breaks',
        icon: Coffee,
        roles: ['owner', 'manager', 'technician'],
      },
      {
        to: '/app/calendar',
        label: 'Calendar',
        icon: CalendarHeart,
        roles: ['owner', 'manager', 'employee', 'technician'],
      },
    ],
  },
  {
    label: 'Account',
    roles: ['owner', 'technician'],
    items: [
      {
        to: '/app/settings/team',
        label: 'Team',
        icon: UserPlus,
        roles: ['owner', 'technician'],
      },
      {
        to: '/app/settings/locations',
        label: 'Locations',
        icon: Map,
        roles: ['owner', 'technician'],
      },
      {
        to: '/app/settings/billing',
        label: 'Billing',
        icon: CreditCard,
        roles: ['owner'],
      },
      {
        to: '/app/settings',
        label: 'Settings',
        icon: Settings,
        roles: ['owner'],
      },
    ],
  },
]

// A page that can be granted or blocked on the Team page.
export type PageDef = Pick<NavItem, 'to' | 'label' | 'roles' | 'optIn' | 'emails' | 'orRoles' | 'flag'> & { group: string }

// Pages that aren't in the menu (reached by link or from inside another page) but
// can still be granted or blocked. `roles` / `emails` mirror their route guards.
const EXTRA_PAGES: PageDef[] = [
  { to: '/app/secret-shoppers', label: 'Secret Shoppers', group: 'Operations - Admin', roles: ['owner'], emails: SECRET_SHOPPER_EMAILS },
  { to: '/app/checklists/templates', label: 'Checklist Templates', group: 'Operations', roles: ['owner', 'manager'] },
  { to: '/app/timeclock/kiosk', label: 'Time Clock Kiosk', group: 'People', roles: ['owner', 'manager'] },
]

// Every page in Operator that can be granted or blocked: the menu, then EXTRA_PAGES.
// The Dashboard is always open (blocked pages send people there).
export const ALL_PAGES: PageDef[] = [
  ...NAV_GROUPS.flatMap((g) =>
    g.items.map((i) => ({ to: i.to, label: i.label, roles: i.roles, optIn: i.optIn, emails: i.emails, orRoles: i.orRoles, flag: i.flag, group: g.label })),
  ),
  ...EXTRA_PAGES,
]
export const NAV_GROUP_LABELS = NAV_GROUPS.map((g) => g.label)

// The page a path belongs to: the longest page path it starts with, so
// /app/settings/company is Settings and /app/timeclock/kiosk is the kiosk.
export function pageForPath(pathname: string): PageDef | null {
  let best: PageDef | null = null
  for (const p of ALL_PAGES) {
    if ((pathname === p.to || pathname.startsWith(p.to + '/')) && (!best || p.to.length > best.to.length)) best = p
  }
  return best
}

// Whether the signed-in person can open a page (and see it in the menus). The
// super admin's grant or block (page_access) decides first; otherwise the role's
// pages, the Team page permissions, and any named-people list.
export function usePageVisible() {
  const { profile } = useAuth()
  const { settings } = useCompany()
  const { mine } = usePageAccess()
  return useCallback(
    (p: Pick<PageDef, 'to' | 'roles' | 'optIn' | 'emails' | 'orRoles' | 'flag'>, opts?: { inMenu?: boolean }): boolean => {
      if (!profile) return false
      if (p.to === '/app/dashboard') return true
      if (!navFlagOn(p.flag, profile)) return false
      if (opts?.inMenu && p.to === '/app/settings/billing' && isBillingHidden(profile.account_id)) return false
      const over = mine(p.to)
      if (over !== undefined) return over
      const role = permRole(profile.role, profile.role_category)
      return (
        pageAllowed(role, p.to, p.roles, {
          rolePerms: settings.pagePermissions,
          userId: profile.id,
          userPerms: settings.userPermissions,
          optInRoles: p.optIn,
        }) && navEmailOk(p, profile.email, role)
      )
    },
    [profile, settings.pagePermissions, settings.userPermissions, mine],
  )
}

// The menu groups and items the signed-in person sees. A group kept from a role
// (e.g. Finance for employees) still shows the items granted to that person.
export function useVisibleNavGroups(role: PermRole): NavGroup[] {
  const visible = usePageVisible()
  const { mine } = usePageAccess()
  return NAV_GROUPS.map((g) => {
    const groupOpen = permRoleInList(role, g.roles)
    return { ...g, items: g.items.filter((i) => visible(i, { inMenu: true }) && (groupOpen || mine(i.to) === true)) }
  }).filter((g) => g.items.length > 0)
}

const STORAGE_KEY = 'tunnelsync.navGroups'

// The grouped, collapsible nav body — shared by the desktop sidebar and the
// mobile drawer. `onNavigate` lets the drawer close itself when a link is tapped.
export function SidebarNav({
  role,
  onNavigate,
  collapsed,
}: {
  role: PermRole
  onNavigate?: () => void
  collapsed?: boolean
}) {
  const location = useLocation()
  const { profile } = useAuth()
  const [query, setQuery] = useState('')

  // Only the groups + items this person (and account) can see.
  const baseGroups = useVisibleNavGroups(role)

  // Apply search filter. Match against group label OR item label. A group
  // matching its own label keeps all its items.
  const q = query.trim().toLowerCase()
  const visibleGroups = q
    ? baseGroups
        .map((g) => {
          const groupHit = g.label.toLowerCase().includes(q)
          const filteredItems = groupHit
            ? g.items
            : g.items.filter((i) => navItemLabel(i, profile?.account_id).toLowerCase().includes(q))
          return { ...g, items: filteredItems }
        })
        .filter((g) => g.items.length > 0)
    : baseGroups

  // Collapsible sections, remembered across visits. Default: everything open.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) return JSON.parse(saved) as Record<string, boolean>
    } catch {
      /* ignore malformed storage */
    }
    return Object.fromEntries(NAV_GROUPS.map((g) => [g.label, true]))
  })

  // Whatever section you're currently in stays open so you never lose your place.
  useEffect(() => {
    const active = visibleGroups.find((g) =>
      g.items.some((i) => location.pathname.startsWith(i.to)),
    )
    if (active && !openGroups[active.label]) {
      setOpenGroups((prev) => ({ ...prev, [active.label]: true }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  const toggle = (label: string) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [label]: !(prev[label] ?? true) }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* ignore storage failures */
      }
      return next
    })
  }

  // Collapsed rail: icons only, no search or group headers. Every visible item
  // gets a tooltip so it stays navigable. Filtering (role + account flags) is the
  // same baseGroups the expanded nav uses.
  if (collapsed) {
    return (
      <nav className="scrollbar-hover min-h-0 flex-1 overflow-y-auto px-2 py-4">
        <ul className="flex flex-col items-center gap-1">
          {baseGroups.flatMap((g) => g.items).map((item) => (
            <li key={item.to} className="w-full">
              <NavLink
                to={item.to}
                end={item.to === '/app/dashboard'}
                onClick={onNavigate}
                title={navItemLabel(item, profile?.account_id)}
                aria-label={navItemLabel(item, profile?.account_id)}
              >
                {({ isActive }) => (
                  <span
                    className={cn(
                      'mx-auto grid size-10 place-items-center rounded-lg transition',
                      isActive
                        ? 'bg-accent text-white'
                        : 'text-ink-invert-muted ring-1 ring-inset ring-white/10 hover:bg-white/[0.06] hover:text-white',
                    )}
                  >
                    <item.icon className="size-[18px]" strokeWidth={2.25} />
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    )
  }

  return (
    <nav className="scrollbar-hover min-h-0 flex-1 overflow-y-auto px-3 py-4">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-invert-muted/60" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search nav..."
          className="h-9 w-full rounded-md border border-white/10 bg-white/[0.04] pl-8 pr-7 text-sm text-white placeholder:text-ink-invert-muted/60 focus:outline-none focus:ring-2 focus:ring-accent/60"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink-invert-muted/70 hover:text-white"
          >
            <X className="size-3" />
          </button>
        )}
      </div>
      {visibleGroups.length === 0 && (
        <p className="px-2 py-4 text-center text-xs text-ink-invert-muted/60">No matches</p>
      )}
      {visibleGroups.map((group) => {
        const isOpen = q.length > 0 || (openGroups[group.label] ?? true)
        return (
          <div key={group.label} className="mb-3">
            <button
              type="button"
              onClick={() => toggle(group.label)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-invert-muted/70 transition hover:text-white/90"
            >
              {group.label}
              <ChevronDown
                className={cn(
                  'size-3.5 shrink-0 transition-transform duration-200',
                  isOpen ? 'rotate-0' : '-rotate-90',
                )}
              />
            </button>
            {isOpen && (
              <ul className="mt-2 flex flex-col gap-1">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/app/dashboard'}
                      onClick={onNavigate}
                    >
                      {({ isActive }) => (
                        <span
                          className={cn(
                            'group flex items-center gap-3 rounded-lg px-2 py-1.5 text-[15px] font-medium transition',
                            isActive
                              ? 'bg-white/[0.07] text-white'
                              : 'text-ink-invert-muted hover:bg-white/[0.04] hover:text-white',
                          )}
                        >
                          <span
                            className={cn(
                              'grid size-9 shrink-0 place-items-center rounded-lg transition duration-150',
                              isActive
                                ? 'bg-accent text-white'
                                : 'bg-white/[0.06] text-white/75 ring-1 ring-inset ring-white/10 group-hover:bg-accent/15 group-hover:text-white group-hover:ring-accent/40',
                            )}
                          >
                            <item.icon className="size-[18px]" strokeWidth={2.25} />
                          </span>
                          {navItemLabel(item, profile?.account_id)}
                        </span>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
      <div className="mt-1 flex flex-col border-t border-white/5 px-2 pb-1 pt-3">
        <a
          href="/terms"
          target="_blank"
          rel="noopener noreferrer"
          onClick={onNavigate}
          className="rounded-md px-2 py-1 text-xs text-ink-invert-muted/70 transition hover:text-white"
        >
          Terms of Service
        </a>
        <a
          href="/privacy"
          target="_blank"
          rel="noopener noreferrer"
          onClick={onNavigate}
          className="rounded-md px-2 py-1 text-xs text-ink-invert-muted/70 transition hover:text-white"
        >
          Privacy Policy
        </a>
      </div>
    </nav>
  )
}

export type VisibleNavItem = { to: string; label: string; icon: LucideIcon; group: string }

// Flat list of every nav destination the given role/account/user can see — used
// by the mobile bottom bar (its shortcuts + the "customize" picker). Same
// groups and items as SidebarNav (useVisibleNavGroups).
export function useVisibleNavItems(role: PermRole): VisibleNavItem[] {
  const { profile } = useAuth()
  return useVisibleNavGroups(role).flatMap((g) =>
    g.items.map((i) => ({ to: i.to, label: navItemLabel(i, profile?.account_id), icon: i.icon, group: g.label })),
  )
}

const COLLAPSE_KEY = 'tunnelsync.sidebarCollapsed'

export function Sidebar({ role }: { role: PermRole }) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggle = () =>
    setCollapsed((c) => {
      const next = !c
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0')
      } catch {
        /* ignore storage failures */
      }
      return next
    })

  return (
    <aside
      className={cn(
        'relative hidden h-dvh shrink-0 flex-col bg-shell text-ink-invert lg:flex',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-white/[0.04] to-transparent" />
      <div
        className={cn(
          'relative flex h-16 items-center border-b border-white/5',
          collapsed ? 'justify-center px-2' : 'px-5',
        )}
      >
        {!collapsed && <Logo invert size="lg" />}
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          className={cn(
            'rounded-md p-1.5 text-ink-invert-muted/70 transition hover:bg-white/[0.06] hover:text-white',
            !collapsed && 'ml-auto',
          )}
        >
          {collapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
        </button>
      </div>
      <SidebarNav role={role} collapsed={collapsed} />
      {!collapsed && (
        <div className="relative border-t border-white/5 p-3 text-[11px] uppercase tracking-wider text-ink-invert-muted/60">
          v0.0.0 · {role}
        </div>
      )}
    </aside>
  )
}

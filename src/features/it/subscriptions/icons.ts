import {
  AppWindow, Camera, Car, Cloud, CreditCard, Database, Droplets, Globe, KeyRound, Lock, Mail, Monitor, Phone, Printer, Receipt,
  Server, Shield, Store, Tag, Truck, Wifi, Wrench, type LucideIcon,
} from 'lucide-react'

// The icons a category can have, by the key saved on it (subs_categories.icon).
export const ICONS: Record<string, LucideIcon> = {
  camera: Camera, shield: Shield, wifi: Wifi, phone: Phone, store: Store, 'credit-card': CreditCard, 'app-window': AppWindow,
  lock: Lock, globe: Globe, monitor: Monitor, truck: Truck, wrench: Wrench, tag: Tag, cloud: Cloud, server: Server,
  printer: Printer, mail: Mail, key: KeyRound, database: Database, car: Car, droplets: Droplets, receipt: Receipt,
}
export const iconOf = (k: string | null | undefined) => ICONS[k ?? ''] ?? Tag

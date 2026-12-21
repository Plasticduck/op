import { fileLibrary } from './fileLibrary'

// Documents (Operations, migration 0301): the company's shared files, one set of folders for
// every site. Everyone in the company can read them; Admins, managers and technicians change
// them (RLS). Nobody is emailed or texted about changes (Kevan, 2026-12-21).
export const documentLibrary = fileLibrary({ prefix: 'doc', bucket: 'documents' })

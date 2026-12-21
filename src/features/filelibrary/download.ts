import type { FileLibrary } from '@/lib/queries/fileLibrary'

// Saves a stored copy under its name, through a short-lived link that tells the browser to
// download it rather than show it.
export async function downloadStored(api: FileLibrary, path: string, name: string): Promise<boolean> {
  const url = await api.link(path, { download: name, seconds: 120 })
  if (!url) return false
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  return true
}

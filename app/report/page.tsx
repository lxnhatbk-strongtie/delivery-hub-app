import { ReportClient, Mode } from './_components/report-client'

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ projects?: string; start?: string; mode?: string; version?: string; rel?: string | string[] }> }) {
  const sp = await searchParams
  const initialProjects = (sp?.projects ?? '').split(',').map((k: string) => k.trim().toUpperCase()).filter(Boolean)
  const initialMode: Mode = sp?.mode === 'month' ? 'month' : sp?.mode === 'week' ? 'week' : 'release'
  const rels = (Array.isArray(sp?.rel) ? sp.rel : sp?.rel ? [sp.rel] : [])
    .map((r) => { const at = r.indexOf('::'); return at > 0 ? { project: r.slice(0, at).toUpperCase(), version: r.slice(at + 2) } : null })
    .filter((r): r is { project: string; version: string } => !!r)
  const initialReleases = rels.length > 0 ? rels : sp?.version && initialProjects.length === 1 ? [{ project: initialProjects[0], version: sp.version }] : []
  return <ReportClient initialProjects={initialProjects} initialStart={sp?.start ?? null} initialMode={initialMode} initialReleases={initialReleases} />
}

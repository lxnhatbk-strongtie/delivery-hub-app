'use client'

import { Dispatch, SetStateAction, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronsUpDown, Plus, Search, Tag, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Lang } from '@/components/language-provider'
import { fetchJson, Project } from '@/lib/api-client'
import { fmtVN } from '@/lib/week'

export type ReleasePair = { project: string; version: string }
type VersionStat = { name: string; released: boolean; releaseDate: string | null; total: number; activeDevQa: number }
type ProjectVersions = { defaultVersion: string; versions: VersionStat[] }

const EMPTY: ReleasePair = { project: '', version: '' }
const cache = new Map<string, Promise<ProjectVersions>>()

export function loadProjectVersions(key: string): Promise<ProjectVersions> {
  let p = cache.get(key)
  if (!p) {
    p = fetchJson<ProjectVersions>(`/api/jira/projects/${encodeURIComponent(key)}/stats`)
      .then((r) => ({ defaultVersion: r?.defaultVersion ?? 'all', versions: r?.versions ?? [] }))
      .catch((e) => { cache.delete(key); throw e })
    cache.set(key, p)
  }
  return p
}

export function pickDefault(pv: ProjectVersions): string {
  if (pv.defaultVersion && pv.defaultVersion !== 'all' && pv.versions.some((v) => v.name === pv.defaultVersion)) return pv.defaultVersion
  return pv.versions.find((v) => !v.released)?.name ?? pv.versions[0]?.name ?? ''
}

function ProjectSelect({ value, projects, exclude, onChange, lang }: { value: string; projects: Project[]; exclude: string[]; onChange: (k: string) => void; lang: Lang }) {
  const vi = lang === 'vi'
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return projects
      .filter((p) => p.key === value || !exclude.includes(p.key))
      .filter((p) => !q || p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
      .slice(0, 200)
  }, [projects, exclude, value, query])
  const current = projects.find((p) => p.key === value)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="w-full justify-between sm:w-72" aria-label={vi ? 'Chọn dự án' : 'Select project'}>
          <span className="truncate">
            {value ? (<><span className="font-mono text-xs text-muted-foreground">{value}</span> {current?.name ?? ''}</>) : (vi ? 'Chọn dự án...' : 'Select project...')}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <div className="relative border-b p-2">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} aria-label={vi ? 'Tìm dự án' : 'Search projects'} placeholder={vi ? 'Tìm dự án...' : 'Search projects...'} className="pl-8" autoFocus />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {list.length === 0 ? (
            <p className="p-3 text-xs text-muted-foreground">{vi ? 'Không có dự án phù hợp.' : 'No matching projects.'}</p>
          ) : list.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => { onChange(p.key); setOpen(false); setQuery('') }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
              <span className="truncate">{p.name}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function ReleaseRow({ pair, projects, exclude, lang, onChange, onRemove }: {
  pair: ReleasePair; projects: Project[]; exclude: string[]; lang: Lang
  onChange: (p: ReleasePair) => void; onRemove?: () => void
}) {
  const vi = lang === 'vi'
  const [pv, setPv] = useState<ProjectVersions | null>(null)
  const [loadingKey, setLoadingKey] = useState<string | null>(null)
  const latest = useRef({ pair, onChange })
  useEffect(() => { latest.current = { pair, onChange } })

  useEffect(() => {
    if (!pair.project) return
    let alive = true
    const key = pair.project
    queueMicrotask(() => alive && setLoadingKey(key))
    loadProjectVersions(key)
      .then((res) => {
        if (!alive) return
        setPv(res)
        const cur = latest.current.pair
        if (cur.project === key && !cur.version) {
          latest.current.onChange({ project: key, version: pickDefault(res) })
        }
      })
      .catch(() => alive && setPv({ defaultVersion: 'all', versions: [] }))
      .finally(() => alive && setLoadingKey(null))
    return () => { alive = false }
  }, [pair.project])

  const loading = loadingKey === pair.project
  const versions = pv?.versions ?? []

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <ProjectSelect value={pair.project} projects={projects} exclude={exclude} lang={lang} onChange={(k) => onChange({ project: k, version: '' })} />
      <div className="flex h-9 w-full items-center gap-1.5 rounded-md border bg-background px-2 text-sm sm:w-96">
        <Tag className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <select
          value={pair.version}
          onChange={(e) => onChange({ ...pair, version: e.target.value })}
          disabled={!pair.project || loading || versions.length === 0}
          aria-label={vi ? 'Chọn Fix Version' : 'Select Fix Version'}
          className="h-full min-w-0 flex-1 bg-transparent focus:outline-none"
        >
          {!pair.project && <option value="" className="bg-card text-foreground">{vi ? 'Chọn dự án trước' : 'Select a project first'}</option>}
          {pair.project && loading && <option value="" className="bg-card text-foreground">{vi ? 'Đang tải version...' : 'Loading versions...'}</option>}
          {pair.project && !loading && versions.length === 0 && <option value="" className="bg-card text-foreground">{vi ? 'Không có Fix Version' : 'No Fix Versions'}</option>}
          {!loading && pair.version && !versions.some((v) => v.name === pair.version) && <option value={pair.version} className="bg-card text-foreground">{pair.version} · {vi ? 'không có trong danh sách' : 'not in list'}</option>}
          {!loading && versions.map((v) => (
            <option key={v.name} value={v.name} className="bg-card text-foreground">
              {v.name}{v.name === pv?.defaultVersion ? (vi ? ' ★ active nhiều nhất' : ' ★ most active') : ''} · {v.activeDevQa} {vi ? 'đang làm' : 'active'}{v.releaseDate ? ` · ${fmtVN(v.releaseDate)}` : ''}{v.released ? (vi ? ' · đã phát hành' : ' · released') : ''}
            </option>
          ))}
        </select>
      </div>
      {onRemove && (
        <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={vi ? 'Xóa dòng' : 'Remove row'}>
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  )
}

export function ReleasePicker({ pairs, projects, lang, onChange }: { pairs: ReleasePair[]; projects: Project[]; lang: Lang; onChange: Dispatch<SetStateAction<ReleasePair[]>> }) {
  const vi = lang === 'vi'
  const rows = pairs.length > 0 ? pairs : [EMPTY]
  const used = rows.map((r) => r.project).filter(Boolean)
  const withRows = (f: (rs: ReleasePair[]) => ReleasePair[]) => onChange((cur) => f(cur.length > 0 ? cur : [EMPTY]))
  const update = (idx: number, p: ReleasePair) => withRows((rs) => rs.map((r, i) => (i === idx ? p : r)))
  return (
    <div className="flex flex-col gap-2">
      {rows.map((pair, idx) => (
        <ReleaseRow
          key={`${idx}-${pair.project}`}
          pair={pair}
          projects={projects}
          exclude={used.filter((k) => k !== pair.project)}
          lang={lang}
          onChange={(p) => update(idx, p)}
          onRemove={rows.length > 1 ? () => withRows((rs) => rs.filter((_, i) => i !== idx)) : undefined}
        />
      ))}
      <div>
        <Button variant="outline" size="sm" onClick={() => withRows((rs) => [...rs, EMPTY])} disabled={rows.some((r) => !r.project)}>
          <Plus className="mr-1.5 h-4 w-4" />{vi ? 'Thêm dự án' : 'Add project'}
        </Button>
      </div>
    </div>
  )
}

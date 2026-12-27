import { notFound } from 'next/navigation'
import { isValidProjectKey } from '@/lib/jira'
import { ProjectClient } from './_components/project-client'

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectKey: string }>
  searchParams: Promise<{ version?: string }>
}) {
  const { projectKey } = await params
  const sp = await searchParams
  let decoded = ''
  try {
    decoded = decodeURIComponent(projectKey ?? '').trim().toUpperCase()
  } catch {
    notFound()
  }
  if (!isValidProjectKey(decoded)) notFound()
  return (
    <ProjectClient
      projectKey={decoded}
      initialVersion={sp?.version ?? null}
    />
  )
}

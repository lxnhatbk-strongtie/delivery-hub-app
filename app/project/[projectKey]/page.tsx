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
  return (
    <ProjectClient
      projectKey={decodeURIComponent(projectKey ?? '').toUpperCase()}
      initialVersion={sp?.version ?? null}
    />
  )
}

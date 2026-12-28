import { redirect } from 'next/navigation';
import { getGoogleAuthConfig, isCloudAuthRequired } from '@/lib/google-auth';
import { LoginClient } from './_components/login-client';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (!isCloudAuthRequired()) {
    redirect('/');
  }
  const params = await searchParams;
  const configured = getGoogleAuthConfig().configured;
  return <LoginClient error={params?.error ?? null} configured={configured} />;
}

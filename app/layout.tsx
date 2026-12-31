import { Inter, JetBrains_Mono } from 'next/font/google'
import type { Metadata } from 'next'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { LanguageProvider } from '@/components/language-provider'
import { Toaster } from '@/components/ui/sonner'
import { ChunkLoadErrorHandler } from '@/components/chunk-load-error-handler'
import { AppFrame } from '@/components/app-frame'

export const dynamic = 'force-dynamic'

const interSans = Inter({ subsets: ['latin', 'latin-ext', 'vietnamese'], weight: ['400', '500', '600', '700'], variable: '--font-sans' })
const interDisplay = Inter({ subsets: ['latin', 'latin-ext', 'vietnamese'], weight: ['500', '600', '700'], variable: '--font-display' })
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' })

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(process.env.NEXTAUTH_URL ?? 'http://localhost:3000'),
    title: 'Delivery Hub — Product Delivery Progress',
    description: 'Project status overview, release tracking, customer feedback, and weekly reports from JIRA.',
    manifest: '/manifest.webmanifest',
    icons: {
      icon: '/favicon.svg',
      shortcut: '/favicon.svg',
      apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    },
    appleWebApp: { capable: true, title: 'Delivery Hub', statusBarStyle: 'default' },
    openGraph: {
      title: 'Delivery Hub',
      description: 'Project progress overview & weekly reports from JIRA',
      images: ['/og-image.png'],
    },
  }
}

export const viewport = {
  themeColor: '#1A5EE8',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${interSans.variable} ${interDisplay.variable} ${jetbrainsMono.variable} font-sans antialiased`}>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <LanguageProvider>
            <AppFrame>{children}</AppFrame>
          </LanguageProvider>
          <Toaster />
          {/* IMPORTANT: Do not remove — handles chunk loading race conditions in the dev server */}
          <ChunkLoadErrorHandler />
        </ThemeProvider>
      </body>
    </html>
  )
}

import { DM_Sans, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google'
import type { Metadata } from 'next'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { LanguageProvider } from '@/components/language-provider'
import { Toaster } from '@/components/ui/sonner'
import { ChunkLoadErrorHandler } from '@/components/chunk-load-error-handler'
import { AppFrame } from '@/components/app-frame'

export const dynamic = 'force-dynamic'

const dmSans = DM_Sans({ subsets: ['latin', 'latin-ext'], variable: '--font-sans' })
const jakartaSans = Plus_Jakarta_Sans({ subsets: ['latin', 'latin-ext', 'vietnamese'], variable: '--font-display' })
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' })

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(process.env.NEXTAUTH_URL ?? 'http://localhost:3000'),
    title: 'Delivery Hub — Theo dõi tiến độ giao sản phẩm',
    description: 'Tóm tắt trạng thái dự án, tiến độ, ngày release dự kiến và báo cáo tuần từ dữ liệu JIRA.',
    manifest: '/manifest.webmanifest',
    icons: { icon: '/favicon.svg', shortcut: '/favicon.svg', apple: '/icon-192.png' },
    appleWebApp: { capable: true, title: 'Delivery Hub' },
    openGraph: {
      title: 'Delivery Hub',
      description: 'Tóm tắt tiến độ dự án & báo cáo tuần từ JIRA',
      images: ['/og-image.png'],
    },
  }
}

export const viewport = { themeColor: '#F97316' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <script src="https://apps.abacus.ai/chatllm/appllm-lib.js"></script>
      </head>
      <body className={`${dmSans.variable} ${jakartaSans.variable} ${jetbrainsMono.variable} font-sans`}>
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

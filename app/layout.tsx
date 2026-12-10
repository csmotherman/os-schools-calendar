import type { Metadata } from 'next'
import Link from 'next/link'
import './globals.css'
import './offline.css'
export const metadata: Metadata = { title: 'Oakland Schools GSRP Calendar', description: 'Create and review program calendars' }
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><header className="offline-nav"><Link href="/">Oakland Schools | GSRP Calendars</Link><nav><Link href="/">Create calendar</Link><Link href="/admin">Review files</Link></nav></header>{children}</body></html>
}

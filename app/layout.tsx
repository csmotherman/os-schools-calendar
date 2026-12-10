import type { Metadata } from 'next'
import Link from 'next/link'
import './globals.css'
import './public-calendar.css'
export const metadata: Metadata = {title:'Oakland Schools GSRP Calendar',description:'Create and submit program calendars',referrer:'no-referrer'}
export default function Layout({children}:Readonly<{children:React.ReactNode}>){return <html lang="en"><body><header className="site-nav"><Link href="/">Oakland Schools | GSRP Calendars</Link><nav><Link href="/">Create calendar</Link><Link href="/admin">Administration</Link></nav></header>{children}</body></html>}

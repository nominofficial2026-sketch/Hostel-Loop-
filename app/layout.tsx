import { LOOK_CSS } from "@/lib/shared/look";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Devanagari, Noto_Sans_Kannada, Oswald } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";
import { ServiceWorkerRegister } from "@/components/shell/ServiceWorkerRegister";
import { BootSplash } from "@/components/shell/BootSplash";

// Oswald: condensed display for titles. Geist: interface text. Geist Mono: times, IDs and counts only.
const oswald = Oswald({ subsets: ["latin"], variable: "--font-oswald", display: "swap", weight: ["400", "500"] });
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const kannada = Noto_Sans_Kannada({ subsets: ["kannada"], variable: "--font-kannada", display: "swap", weight: ["400", "500", "600"] });
const devanagari = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari", display: "swap", weight: ["400", "500", "600"] });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap", weight: ["400", "500"] });

export const metadata: Metadata = {
  title: { default: "Hostel Loop", template: "%s · Hostel Loop" },
  description: "Laundry and parcel operations for Shree Swaminarayan Gurukul hostel staff.",
  applicationName: "Hostel Loop",
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Hostel Loop", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#e5e4e0",
};

// Applies the signed-in person's saved look before first paint (no flash). See lib/client/look.ts.
const themeBoot = `try{var d=document.documentElement.dataset,l=JSON.parse(localStorage.getItem('hl_look')||'null');if(l){if(l.mode==='dark'||(l.mode==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches))d.theme='dark';if(l.look!=='loop')d.look=l.look;if(l.titles!=='tall')d.titles=l.titles;if(l.motion!=='full')d.motion=l.motion}if(sessionStorage.getItem('hl_booted'))document.documentElement.dataset.booted='1';if(sessionStorage.getItem('hl_handoff'))document.documentElement.dataset.handoff='1'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${oswald.variable} ${geist.variable} ${kannada.variable} ${devanagari.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: LOOK_CSS }} />
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium">
          Skip to main content
        </a>
        <BootSplash />
        <ToastProvider position="top-center">{children}</ToastProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import "./globals.css";
import { APPEARANCE_BOOT } from "@/lib/appearance";

export const metadata: Metadata = {
  title: "BrnoGo – MHD asistent pro Brno",
  description: "Nejbližší zastávka, spoje do oblíbených cílů jedním klepnutím, noční rozjezd, parkování, WC, pítka a Šalinkarta.",
  manifest: "/manifest.json",
  applicationName: "BrnoGo",
  appleWebApp: { capable: true, title: "BrnoGo", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F3F4F7" },
    { media: "(prefers-color-scheme: dark)", color: "#0D0F13" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="cs" suppressHydrationWarning>
      <head>
        {/* vzhled z nastavení ještě před vykreslením (motiv, barva, písmo) */}
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOT }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}

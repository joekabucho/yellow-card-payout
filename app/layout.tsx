import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import layoutStyles from "./layout.module.css";
import { DashboardProvider } from "@/lib/contexts/DashboardContext";
import { Navigation } from "@/components/Navigation";

const bodyFont = IBM_Plex_Sans({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const monoFont = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Yellow Card Payout Prototype",
  description: "Prototype payout processing service built with Next.js, Node.js, and React.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${bodyFont.variable} ${monoFont.variable}`}>
      <body>
        <DashboardProvider>
          <div className={layoutStyles.appLayout}>
            <Navigation />
            <main className={layoutStyles.mainContent}>{children}</main>
          </div>
        </DashboardProvider>
      </body>
    </html>
  );
}

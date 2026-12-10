import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lifechart Dashboard — Gmail Lead Scraper & Order Dispatch",
  description:
    "Scrape Meta Lead Ads from Gmail, distribute to calling agents, confirm & dispatch orders, and track conversion analytics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}

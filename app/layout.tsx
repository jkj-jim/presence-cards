import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://presence-cards.surge.sh";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "当下卡 · 回到此刻",
  description: "抽一张当下卡，在精致而安静的卡片画廊中回到此刻。",
  alternates: { canonical: "/" },
  icons: { icon: "/favicon.png" },
  openGraph: {
    type: "website",
    locale: "zh_CN",
    url: "/",
    siteName: "当下卡 · Presence Cards",
    title: "当下卡 · 回到此刻",
    description: "抽一张当下卡，在精致而安静的卡片画廊中回到此刻。",
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "当下卡 · Presence Cards",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "当下卡 · 回到此刻",
    description: "抽一张当下卡，在精致而安静的卡片画廊中回到此刻。",
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        {children}
      </body>
    </html>
  );
}

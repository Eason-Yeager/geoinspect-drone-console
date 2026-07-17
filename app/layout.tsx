import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ||
    requestHeaders.get("host") ||
    "localhost:3000";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ||
    (host.startsWith("localhost") ? "http" : "https");
  const siteUrl = new URL(`${protocol}://${host}`);
  const description =
    "通过蓝牙遥测与 WebRTC 远程视频链路，在电脑端实时查看无人机影像、RTK 位置与市政设施识别事件。";

  return {
    metadataBase: siteUrl,
    title: "井智巡 GeoInspect｜无人机市政设施实时巡检平台",
    description,
    icons: {
      icon: "/favicon.svg",
      shortcut: "/favicon.svg",
    },
    openGraph: {
      title: "井智巡 GeoInspect",
      description,
      type: "website",
      images: [
        {
          url: new URL("/og.png", siteUrl).toString(),
          width: 1744,
          height: 909,
          alt: "井智巡无人机市政设施实时巡检平台",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "井智巡 GeoInspect",
      description,
      images: [new URL("/og.png", siteUrl).toString()],
    },
  };
}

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

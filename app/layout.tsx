import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { BRAND_COLORS, PRODUCT_NAME } from "@/lib/brand";
import PWAInstallPrompt from "@/components/PWAInstallPrompt";
import {
  buildRootStructuredDataGraph,
  getAppMetadataBase,
  SEO_DESCRIPTION,
  SEO_KEYWORDS,
  SEO_TITLE,
  serializeJsonLd,
} from "@/lib/seo";
import "./globals.css";

const plusJakarta = localFont({
  src: "./fonts/PlusJakartaSans-Variable.woff2",
  weight: "400 700",
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/JetBrainsMono-Variable.woff2",
  weight: "400 600",
  variable: "--font-mono",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: BRAND_COLORS.primary,
  width: "device-width",
  initialScale: 1,
};

export function generateMetadata(): Metadata {
  return {
    metadataBase: getAppMetadataBase(),
    title: {
      default: SEO_TITLE,
      template: `%s | ${PRODUCT_NAME}`,
    },
    description: SEO_DESCRIPTION,
    applicationName: PRODUCT_NAME,
    category: "Business Software",
    classification: "Hotel Property Management System (PMS)",
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "Imarisha",
    },
    keywords: SEO_KEYWORDS,
    authors: [{ name: PRODUCT_NAME }],
    creator: PRODUCT_NAME,
    publisher: PRODUCT_NAME,
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    openGraph: {
      type: "website",
      siteName: PRODUCT_NAME,
      title: SEO_TITLE,
      description: SEO_DESCRIPTION,
      url: "/",
      locale: "en_US",
      images: [
        {
          url: "/og-image.jpg?v=2",
          width: 1200,
          height: 630,
          type: "image/jpeg",
          alt: `${PRODUCT_NAME} hospitality management workspace`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: SEO_TITLE,
      description: SEO_DESCRIPTION,
      images: ["/og-image.jpg?v=2"],
    },
    icons: {
      icon: [
        { url: "/favicon.ico?v=2", sizes: "any" },
        { url: "/icon.png?v=2", type: "image/png", sizes: "64x64" },
        { url: "/icon-192.png?v=2", type: "image/png", sizes: "192x192" },
      ],
      shortcut: ["/favicon.ico?v=2"],
      apple: [{ url: "/apple-icon.png?v=2", sizes: "180x180", type: "image/png" }],
    },
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const structuredData = serializeJsonLd(buildRootStructuredDataGraph());

  return (
    <html lang="en" className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: structuredData }}
        />
        {children}
        <PWAInstallPrompt />
      </body>
    </html>
  );
}

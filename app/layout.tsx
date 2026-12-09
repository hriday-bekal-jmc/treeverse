import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { LangSync } from "@/lib/i18n";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const serif = Instrument_Serif({ variable: "--font-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "TreeVerse — a tree made of light and wishes",
  description: "Explore the office Christmas tree, hang a wish, and open a present each day.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#01040d",
  colorScheme: "dark",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className={`${geist.variable} ${geistMono.variable} ${serif.variable} antialiased`}>
      <body className="grain min-h-svh">
        <LangSync />
        {children}
      </body>
    </html>
  );
}

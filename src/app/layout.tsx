import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const lexend = localFont({
  src: "../assets/fonts/lexend.woff2",
  weight: "400 800",
  variable: "--font-lexend",
  display: "swap",
});
const source = localFont({
  src: "../assets/fonts/sourcesans3.woff2",
  weight: "400 700",
  variable: "--font-source",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Rodavía | Cobros y alquiler de vehículos", template: "%s | Rodavía" },
  description: "Control de cuotas, pagos y saldos del alquiler de vehículos.",
};

export const viewport: Viewport = {
  themeColor: "#f6f7f2",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CO" className={`${lexend.variable} ${source.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}

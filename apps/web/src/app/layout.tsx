import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ToastProvider } from "@/components/ToastContext";
import { WalletProvider } from "@/components/WalletContext";
import { TreasuryProvider } from "@/components/TreasuryContext";

export const metadata: Metadata = {
  title: "Trellis — One treasury. Infinite accounts.",
  description:
    "Give every customer and invoice a unique, memo-free deposit address on Stellar. Split incoming revenue automatically and accept USDC across chains.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("trellis-theme")||localStorage.getItem("muxpay-theme");if(t==="dark"){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <ToastProvider>
            <WalletProvider>
              <TreasuryProvider>{children}</TreasuryProvider>
            </WalletProvider>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

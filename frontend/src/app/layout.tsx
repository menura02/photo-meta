import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/400.css";
import "./styles.css";

export const metadata: Metadata = {
  title: "Fotoğraf Metadata İnceleyicisi",
  description: "JPEG, PNG ve WebP fotoğrafların teknik bilgilerini inceleyin ve doğrulanmış temiz kopyalarını indirin.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="tr"><body>{children}</body></html>;
}

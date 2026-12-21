import type { Metadata, Viewport } from "next";
import "../styles/styles.css";
import "../styles/landing.css";
import "../styles/glass.css";
import "../styles/gallery.css";
import "../styles/modern.css";
import "../styles/immersive.css";
import "../styles/motion.css";

export const metadata: Metadata = {
  title: "AirLab · Science with your hands",
  description:
    "A 3D science lab you control with your hands through the webcam. Hand tracking runs in your browser; no video is uploaded.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

import "./globals.css";
import type { ReactNode } from "react";
export const metadata = {
  title: "Evaluation Framework",
  description: "AI evaluation and experimentation platform",
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0 }}>
        {children}
      </body>
    </html>
  );
}

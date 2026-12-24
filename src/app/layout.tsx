import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Flipkart Minutes • 5-Minute Hyperfast Grocery Delivery',
  description:
    'Get groceries, fresh produce, snacks, and cold beverages delivered to your doorstep in 5 to 7 minutes with real-time GPS tracking and secure OTP verification.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        <link
          rel="stylesheet"
          href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
          integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="
          crossOrigin=""
        />
      </head>
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900 font-sans">
        {children}
      </body>
    </html>
  );
}

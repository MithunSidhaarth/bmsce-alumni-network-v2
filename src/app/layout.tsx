import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import {
  Bricolage_Grotesque,
  Caveat,
  DM_Mono,
  Fraunces,
  Hanken_Grotesk,
  Noto_Sans_Kannada,
} from "next/font/google";
import AuthProvider from "@/components/AuthProvider";
import AppChrome from "@/components/v2/AppChrome";
import Develop from "@/components/v2/Develop";
import ScrollTop from "@/components/v2/ScrollTop";
import { getMe } from "@/lib/me";
import { getBlogEnabled } from "@/lib/settings";
import { SiteFlagsProvider } from "@/components/SiteFlags";
import JsonLd, { organizationLd, websiteLd } from "@/lib/seo";
import "./v2.css";

// Display: a grotesque with a width axis, set tight and heavy for headlines.
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  axes: ["wdth", "opsz"],
  variable: "--font-bricolage",
  display: "swap",
});
const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
});
// Serif: italic accents inside headlines, and long-form article text.
const fraunces = Fraunces({
  subsets: ["latin"],
  axes: ["opsz"],
  style: ["normal", "italic"],
  variable: "--font-fraunces",
  display: "swap",
  preload: false,
});
// Handwriting for margin notes, mono for date stamps. Both are decoration,
// so neither blocks first paint.
const caveat = Caveat({
  subsets: ["latin"],
  variable: "--font-caveat",
  display: "swap",
  preload: false,
});
const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-dmmono",
  display: "swap",
  preload: false,
});
// Kannada text is set in Noto Sans Kannada (Brand Guidelines, p. 17). The file
// is only fetched by a page that actually has Kannada on it.
const kannada = Noto_Sans_Kannada({
  subsets: ["kannada"],
  variable: "--font-kannada",
  display: "swap",
  preload: false,
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const description =
  "BMSCE Alumni Network: where graduates and students of B.M.S. College of Engineering (BMSCE) find their class, their chapter, events and The Wall.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "BMSCE Alumni Network: Once BMSCE. Always BMSCE.",
    template: "%s",
  },
  description,
  // Search Console verification for the https://bmscealumni.org/ property.
  // Removing the tag un-verifies the property, so it stays put.
  verification: { google: "lbo3KpupTy8Nn0ABilA0jiqPnhnAtZoJBHBgZcIkbJ4" },
  applicationName: "BMSCE Alumni Network",
  // The favicon and touch icon are the BMSCE Alumni Network logo: app/icon.png and app/apple-icon.png.
  appleWebApp: { capable: true, title: "BMSCE Alumni", statusBarStyle: "default" },
  openGraph: {
    title: "BMSCE Alumni Network: Once BMSCE. Always BMSCE.",
    description,
    siteName: "BMSCE Alumni Network",
    type: "website",
    locale: "en_IN",
  },
  twitter: {
    card: "summary_large_image",
    title: "BMSCE Alumni Network: Once BMSCE. Always BMSCE.",
    description,
  },
};

// The browser bar takes the page colour: white by day, Ink at night. With no
// saved choice it follows the device (see THEME_SCRIPT below).
const DAY_BAR = "#ffffff";
const NIGHT_BAR = "#212529";

export async function generateViewport(): Promise<Viewport> {
  const theme = (await cookies()).get("theme")?.value;
  return {
    themeColor:
      theme === "night"
        ? NIGHT_BAR
        : theme === "day"
          ? DAY_BAR
          : [
              { media: "(prefers-color-scheme: light)", color: DAY_BAR },
              { media: "(prefers-color-scheme: dark)", color: NIGHT_BAR },
            ],
    width: "device-width",
    initialScale: 1,
  };
}

// Runs before the first paint. With no saved choice, a device set to dark
// gets the night theme straight away (and keeps following the device), so
// nothing flashes white first. A saved choice is already on <html> from the
// server and is left alone.
const THEME_SCRIPT = `(function(){try{if(/(?:^|; )theme=(day|night)/.test(document.cookie))return;var m=window.matchMedia("(prefers-color-scheme: dark)");var d=document.documentElement;var set=function(){if(/(?:^|; )theme=(day|night)/.test(document.cookie))return;if(m.matches)d.dataset.theme="night";else delete d.dataset.theme;};set();m.addEventListener("change",set);}catch(e){}})();`;

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [{ user, me }, blogEnabled] = await Promise.all([getMe(), getBlogEnabled()]);
  // The signed-in shell (rail, top bar, tab bar) only appears once a member
  // has finished onboarding; until then they see the public layout.
  const inApp = Boolean(user && me?.onboarded && !me.banned_at);
  // Day or night, as the visitor last chose (see components/v2/ThemeToggle).
  const night = (await cookies()).get("theme")?.value === "night";
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang="en"
      data-auth={inApp ? "in" : "out"}
      data-theme={night ? "night" : undefined}
      // The theme script may set data-theme before React loads.
      suppressHydrationWarning
      className={`${bricolage.variable} ${hanken.variable} ${fraunces.variable} ${caveat.variable} ${dmMono.variable} ${kannada.variable}`}
    >
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {/* One Organization and one WebSite, for every page in the site. */}
        <JsonLd data={[organizationLd(), websiteLd()]} />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded focus:bg-ink focus:px-4 focus:py-2 focus:text-ivory"
        >
          Skip to content
        </a>
        <AuthProvider
          initial={{
            user,
            inApp,
            profile: me
              ? {
                  full_name: me.full_name,
                  photo_url: me.photo_url,
                  role: me.role,
                  user_type: me.user_type,
                  verification_status: me.verification_status,
                }
              : null,
          }}
        >
          <SiteFlagsProvider value={{ blogEnabled }}>
            {inApp && me && <AppChrome me={me} />}
            <div id="main">{children}</div>
            <Develop />
            <ScrollTop />
          </SiteFlagsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

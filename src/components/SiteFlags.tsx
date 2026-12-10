"use client";

import { createContext, useContext, type ReactNode } from "react";

// Admin-controlled switches the client-side chrome (nav, footer, command
// palette, landing page) needs. Read once in the root layout.
type SiteFlags = { blogEnabled: boolean };

const SiteFlagsContext = createContext<SiteFlags>({ blogEnabled: true });

export function SiteFlagsProvider({ value, children }: { value: SiteFlags; children: ReactNode }) {
  return <SiteFlagsContext.Provider value={value}>{children}</SiteFlagsContext.Provider>;
}

export const useSiteFlags = () => useContext(SiteFlagsContext);

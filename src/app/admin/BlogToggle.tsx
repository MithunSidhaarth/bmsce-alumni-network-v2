"use client";

import { setBlogEnabled } from "./actions";
import SectionToggle from "./SectionToggle";

export default function BlogToggle({ enabled }: { enabled: boolean }) {
  return (
    <SectionToggle
      name="Blog & Insights"
      description="Turn this off to hide Blog & Insights everywhere until the first article is ready: the nav, footer, search, homepage and /blog all disappear for everyone. You can still write and publish in Admin while it is off."
      enabled={enabled}
      save={setBlogEnabled}
    />
  );
}

import type { Metadata } from "next";
import { AdminHeader, Panel } from "@/components/v2/admin/ui";
import { requireAdminPage } from "@/lib/staff";
import SectionToggle from "../SectionToggle";
import AdminAlertsPanel, { type AlertPrefs } from "../AdminAlertsPanel";
import { setBlogEnabled, setCareersEnabled, setVerificationStepRequired } from "../actions";

export const metadata: Metadata = { title: "Settings · Admin" };
export const dynamic = "force-dynamic";

type Settings = { careers_enabled: boolean | null; blog_enabled: boolean | null; verification_step_required: boolean | null };

export default async function SettingsAdmin() {
  const { supabase, me } = await requireAdminPage("/admin/settings");
  const [settingsRes, prefsRes] = await Promise.all([
    supabase.from("site_settings").select("careers_enabled, blog_enabled, verification_step_required").eq("id", 1).maybeSingle<Settings>(),
    supabase
      .from("admin_alert_prefs")
      .select("signups, verification, decisions, safety, events, system")
      .eq("admin_id", me.id)
      .maybeSingle(),
  ]);
  // A setting that cannot be read is shown as such, never guessed.
  const s = settingsRes.error ? null : settingsRes.data;
  const read = (v: boolean | null | undefined) => (typeof v === "boolean" ? v : null);
  // Before migration 0054 the prefs table does not exist: show the defaults.
  const alertPrefs: AlertPrefs = {
    signups: "email",
    verification: "email",
    decisions: "email",
    safety: "email",
    events: "email",
    system: "email",
    ...((prefsRes.data as AlertPrefs | null) ?? {}),
  };

  return (
    <>
      <AdminHeader
        title="Settings"
        lead="Site-wide switches take effect for everyone straight away, and every change is recorded in Activity."
      />

      <Panel title="Site sections">
        <div className="flex flex-col gap-4">
          <SectionToggle
            name="Verification step"
            label="Require the verification step"
            description="When on, new members must link LinkedIn or upload a supporting document before they finish signing up. Turn it off on a busy day (the Alumni Day gate, say): people get through with a “Do this later” button and are reminded on their home page. Admins still approve everyone either way."
            enabled={read(s?.verification_step_required)}
            save={setVerificationStepRequired}
            confirmOff="Let new members skip the verification step? They are reminded later, and you still approve everyone."
          />
          <SectionToggle
            name="Careers section"
            label="Show the Careers section"
            description="Jobs, internships and mentorship. When on, it appears in the navigation, on the home page and at its addresses, for everyone."
            enabled={read(s?.careers_enabled)}
            save={setCareersEnabled}
            confirmOff="Hide Careers for everyone? Its pages redirect until you turn it back on."
          />
          <SectionToggle
            name="Blog & Insights"
            label="Show Blog & Insights"
            description="Articles and the newsletter archive. When off, /blog and every article send visitors to the home page."
            enabled={read(s?.blog_enabled)}
            save={setBlogEnabled}
            confirmOff="Hide Blog & Insights for everyone? The newsletter archive is hidden with it."
          />
        </div>
      </Panel>

      <div id="admin-alerts" className="scroll-mt-24">
        <Panel title="Your admin alerts">
          <AdminAlertsPanel initial={alertPrefs} />
        </Panel>
      </div>
    </>
  );
}

// Reads the admin-controlled `careers_enabled` flag. Uses a plain REST fetch
// so it works in both server components and edge middleware, and defaults to
// `false` on any error (including before the migration has been run).
export async function getCareersEnabled(): Promise<boolean> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return false;

    const res = await fetch(
      `${url}/rest/v1/site_settings?select=careers_enabled&limit=1`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: "no-store",
      }
    );
    if (!res.ok) return false;
    const rows = (await res.json()) as { careers_enabled?: boolean }[];
    return rows?.[0]?.careers_enabled === true;
  } catch {
    return false;
  }
}

// Reads the admin-controlled `blog_enabled` flag for Blog & Insights. Unlike
// Careers this fails open: if the setting can't be read (or the migration has
// not run yet) the section stays visible rather than vanishing by accident.
export async function getBlogEnabled(): Promise<boolean> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return true;

    const res = await fetch(
      `${url}/rest/v1/site_settings?select=blog_enabled&limit=1`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: "no-store",
      }
    );
    if (!res.ok) return true;
    const rows = (await res.json()) as { blog_enabled?: boolean }[];
    return rows?.[0]?.blog_enabled !== false;
  } catch {
    return true;
  }
}

// Reads the admin-controlled `verification_step_required` flag (0053): whether
// members must link LinkedIn or upload a document before finishing onboarding.
// On by default, and on if the setting can't be read.
export async function getVerificationStepRequired(): Promise<boolean> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return true;

    const res = await fetch(
      `${url}/rest/v1/site_settings?select=verification_step_required&limit=1`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: "no-store",
      }
    );
    if (!res.ok) return true;
    const rows = (await res.json()) as { verification_step_required?: boolean }[];
    return rows?.[0]?.verification_step_required !== false;
  } catch {
    return true;
  }
}

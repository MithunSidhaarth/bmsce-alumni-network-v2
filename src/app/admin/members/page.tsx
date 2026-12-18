import type { Metadata } from "next";
import Link from "next/link";
import AdminForm, { Submit } from "@/components/v2/admin/AdminForm";
import { AdminHeader, Empty, Pill, table } from "@/components/v2/admin/ui";
import { setMemberBanned, setMemberRole, setMemberSuspended, setMemberVerifier, updateMemberDetails } from "../manage";
import { requireAdminPage } from "@/lib/staff";
import { searchMembers } from "./search";
import { BRANCHES } from "@/lib/constants";
import { shortDate } from "@/lib/format";

export const metadata: Metadata = { title: "Members · Admin" };
export const dynamic = "force-dynamic";
const PAGE = 40;


export default async function MembersAdmin({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; status?: string; batch?: string; chapter?: string; page?: string; edit?: string }>;
}) {
  const sp = await searchParams;
  const { supabase, me } = await requireAdminPage("/admin/members");
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));

  const [{ data: chapters }, { data: adminRows }, result] = await Promise.all([
    supabase.from("chapters").select("id, name").order("name"),
    supabase.from("profiles").select("id").eq("role", "admin").is("suspended_at", null),
    searchMembers(supabase, sp, (page - 1) * PAGE, PAGE),
  ]);
  const { rows, total, error } = result;
  const adminCount = (adminRows ?? []).length;
  const qs = (patch: Record<string, string | undefined>) => {
    const next = { ...sp, ...patch };
    const s = Object.entries(next)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
      .join("&");
    return s ? `/admin/members?${s}` : "/admin/members";
  };
  const csvHref = (() => {
    const s = (["q", "type", "status", "batch", "chapter"] as const)
      .filter((k) => sp[k])
      .map((k) => `${k}=${encodeURIComponent(sp[k]!)}`)
      .join("&");
    return `/admin/members/csv${s ? `?${s}` : ""}`;
  })();

  return (
    <>
      <AdminHeader title="Members" lead="Search and filter every account by name, company, email or USN. Every change made here is recorded in Activity.">
        <a href={csvHref} className="btn btn-ghost btn-sm" download>
          Download CSV
        </a>
      </AdminHeader>

      <form className="mb-5 flex flex-wrap items-end gap-3" action="/admin/members">
        <label className="min-w-[12rem] flex-1">
          <span className="field-label">Name, company, email or USN</span>
          <input name="q" defaultValue={sp.q ?? ""} className="field" placeholder="Search" maxLength={80} />
        </label>
        <label>
          <span className="field-label">Membership</span>
          <select name="type" defaultValue={sp.type ?? ""} className="field">
            <option value="">All</option>
            <option value="alumni">Alumni</option>
            <option value="student">Students</option>
          </select>
        </label>
        <label>
          <span className="field-label">Status</span>
          <select name="status" defaultValue={sp.status ?? ""} className="field">
            <option value="">Any</option>
            <option value="invited">Invited (not signed up)</option>
            <option value="verified">Verified</option>
            <option value="unverified">Pending</option>
            <option value="rejected">Rejected</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
            <option value="admin">Admins</option>
            <option value="verifier">Verifiers</option>
          </select>
        </label>
        <label className="w-28">
          <span className="field-label">Class</span>
          <input name="batch" defaultValue={sp.batch ?? ""} className="field" inputMode="numeric" placeholder="2019" />
        </label>
        <label>
          <span className="field-label">Chapter</span>
          <select name="chapter" defaultValue={sp.chapter ?? ""} className="field">
            <option value="">Any</option>
            {(chapters ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-sm h-11">Filter</button>
        <Link href="/admin/members" className="btn btn-ghost btn-sm h-11">
          Reset
        </Link>
      </form>

      <p className="mb-3 text-sm text-ink/75" role="status">
        {error ? `Could not load members: ${error.message}` : `${total} member${total === 1 ? "" : "s"}`}
      </p>

      {rows.length === 0 ? (
        <Empty>No members match these filters.</Empty>
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>Member</th>
                <th className={table.th}>Membership</th>
                <th className={table.th}>Status</th>
                <th className={table.th}>Joined / seen</th>
                <th className={table.th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} id={r.id}>
                  <td className={table.td}>
                    <Link href={`/directory/${r.id}`} className="font-semibold underline">
                      {r.full_name ?? "No name yet"}
                    </Link>
                    <p className="text-xs text-ink/70">{[r.job_title, r.company].filter(Boolean).join(" at ") || r.current_city || ""}</p>
                    {(r.email || r.usn) && (
                      <p className="break-all text-xs text-ink/75">{[r.email, r.usn ? `USN ${r.usn}` : null].filter(Boolean).join(" · ")}</p>
                    )}
                  </td>
                  <td className={table.td}>
                    {r.user_type === "student" ? "Student" : "Alumni"}
                    <p className="text-xs text-ink/70">{[r.graduation_year, r.branch].filter(Boolean).join(" · ")}</p>
                  </td>
                  <td className={table.td}>
                    <span className="flex flex-wrap gap-1">
                      {r.verification_status === "verified" ? (
                        <Pill tone="good">Verified</Pill>
                      ) : r.verification_status === "rejected" ? (
                        <Pill tone="bad">Rejected</Pill>
                      ) : r.verification_status === "invited" ? (
                        <Pill>Invited</Pill>
                      ) : (
                        <Pill tone="warn">Pending</Pill>
                      )}
                      {r.role === "admin" && <Pill>Admin</Pill>}
                      {r.verifier && <Pill>Verifier</Pill>}
                      {r.banned_at ? <Pill tone="bad">Banned</Pill> : r.suspended_at && <Pill tone="bad">Suspended</Pill>}
                    </span>
                    {r.suspended_reason && <p className="mt-1 text-xs text-ink/70">{r.suspended_reason}</p>}
                  </td>
                  <td className={table.td}>
                    {shortDate(r.created_at)}
                    <p className="text-xs text-ink/70">{r.last_seen_at ? `seen ${shortDate(r.last_seen_at)}` : "not seen yet"}</p>
                  </td>
                  <td className={table.td}>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold">
                      <Link href={`${qs({ edit: sp.edit === r.id ? undefined : r.id })}#${r.id}`} className="text-forest underline">
                        {sp.edit === r.id ? "Close" : "Edit"}
                      </Link>
                      <Link href={`/admin/lifecycle?member=${r.id}`} className="text-forest underline">
                        Lifecycle
                      </Link>
                    </div>
                    {sp.edit === r.id && (
                      <div className="mt-3 w-[22rem] max-w-full rounded border border-ink/15 bg-ivory p-3">
                        <AdminForm action={updateMemberDetails} hidden={{ id: r.id }} className="grid grid-cols-2 gap-2">
                          <label className="col-span-2">
                            <span className="field-label">Name</span>
                            <input name="full_name" defaultValue={r.full_name ?? ""} className="field" required />
                          </label>
                          <label>
                            <span className="field-label">Graduation year</span>
                            <input name="graduation_year" defaultValue={r.graduation_year ?? ""} className="field" inputMode="numeric" />
                          </label>
                          <label>
                            <span className="field-label">Branch</span>
                            <select name="branch" defaultValue={r.branch ?? ""} className="field">
                              <option value="">Not set</option>
                              {BRANCHES.map((b) => (
                                <option key={b}>{b}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span className="field-label">City</span>
                            <input name="current_city" defaultValue={r.current_city ?? ""} className="field" />
                          </label>
                          <label>
                            <span className="field-label">Company</span>
                            <input name="company" defaultValue={r.company ?? ""} className="field" />
                          </label>
                          <label className="col-span-2">
                            <span className="field-label">Role or title</span>
                            <input name="job_title" defaultValue={r.job_title ?? ""} className="field" />
                          </label>
                          <div className="col-span-2">
                            <Submit>Save details</Submit>
                          </div>
                        </AdminForm>
                        {r.id !== me.id && (
                          <>
                            <hr className="rule-dashed my-3" />
                            {r.role === "admin" && adminCount <= 1 ? (
                              <p className="text-xs text-ink/75">The only active admin. Make someone else an admin before removing this role.</p>
                            ) : (
                              <AdminForm action={setMemberRole} hidden={{ id: r.id, role: r.role === "admin" ? "member" : "admin" }}>
                                <Submit
                                  className={r.role === "admin" ? "btn btn-danger btn-sm" : "btn btn-ghost btn-sm"}
                                  confirm={
                                    r.role === "admin"
                                      ? `Remove ${r.full_name ?? "this member"}'s admin rights? They lose the admin console at once, and every admin is told.`
                                      : `Give ${r.full_name ?? "this member"} full admin rights? Every admin is told.`
                                  }
                                  confirmLabel={r.role === "admin" ? "Remove admin role" : "Make admin"}
                                >
                                  {r.role === "admin" ? "Remove admin role" : "Make admin"}
                                </Submit>
                              </AdminForm>
                            )}
                            {r.role !== "admin" && (
                              <AdminForm action={setMemberVerifier} hidden={{ id: r.id, on: r.verifier ? "0" : "1" }} className="mt-2">
                                <Submit
                                  className="btn btn-ghost btn-sm"
                                  confirm={
                                    r.verifier
                                      ? `Remove ${r.full_name ?? "this member"}'s verifier role?`
                                      : `Make ${r.full_name ?? "this member"} a verifier? They can review the verification queue (including proof documents) and view event attendance, nothing else.`
                                  }
                                  confirmLabel={r.verifier ? "Remove verifier role" : "Make verifier"}
                                >
                                  {r.verifier ? "Remove verifier role" : "Make verifier"}
                                </Submit>
                              </AdminForm>
                            )}
                            <hr className="rule-dashed my-3" />
                            {!r.banned_at && (
                            <AdminForm
                              action={setMemberSuspended}
                              hidden={{ id: r.id, suspend: r.suspended_at ? "0" : "1" }}
                              className="flex flex-wrap items-end gap-2"
                            >
                              {!r.suspended_at && (
                                <label className="min-w-0 flex-1">
                                  <span className="field-label">Reason (kept on record)</span>
                                  <input name="reason" className="field" />
                                </label>
                              )}
                              <Submit
                                className={r.suspended_at ? "btn btn-sm" : "btn btn-danger btn-sm"}
                                confirm={r.suspended_at ? undefined : "Suspend this account? Their content stays, but they cannot post or message."}
                                confirmLabel="Suspend"
                              >
                                {r.suspended_at ? "Restore account" : "Suspend"}
                              </Submit>
                            </AdminForm>
                            )}
                            <hr className="rule-dashed my-3" />
                            <AdminForm
                              action={setMemberBanned}
                              hidden={{ id: r.id, ban: r.banned_at ? "0" : "1" }}
                              className="flex flex-wrap items-end gap-2"
                            >
                              {!r.banned_at && (
                                <label className="min-w-0 flex-1">
                                  <span className="field-label">Ban reason (shown to them)</span>
                                  <input name="reason" className="field" />
                                </label>
                              )}
                              <Submit
                                className={r.banned_at ? "btn btn-sm" : "btn btn-danger btn-sm"}
                                confirm={
                                  r.banned_at
                                    ? undefined
                                    : "Ban this member? They are blocked from the app and cannot post or message. Their content stays, and you can unban them at any time."
                                }
                                confirmLabel="Ban"
                              >
                                {r.banned_at ? "Lift ban" : "Ban"}
                              </Submit>
                            </AdminForm>
                          </>
                        )}
                        <p className="mt-3 text-xs text-ink/70">
                          Admins suspend rather than delete, so posts and history are never lost by mistake. A member who wants
                          their account gone deletes it from their own profile.
                        </p>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > PAGE && (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-between text-sm">
          {page > 1 ? (
            <Link href={qs({ page: String(page - 1), edit: undefined })} className="btn btn-ghost btn-sm">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-ink/70">
            Page {page} of {Math.ceil(total / PAGE)}
          </span>
          {page * PAGE < total ? (
            <Link href={qs({ page: String(page + 1), edit: undefined })} className="btn btn-ghost btn-sm">
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}

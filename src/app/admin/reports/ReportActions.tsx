"use client";

import AdminForm, { Submit } from "@/components/v2/admin/AdminForm";
import { resolveReport } from "../manage";

/** One outcome per report, with an optional note (sent to them for a warning). */
export default function ReportActions({ id, canActOnMember }: { id: string; canActOnMember: boolean }) {
  return (
    <AdminForm action={resolveReport} hidden={{ id }} className="flex w-full flex-col gap-2 sm:w-72">
      <label>
        <span className="field-label">Note (a warning sends this to the member)</span>
        <textarea name="note" rows={2} maxLength={500} className="field" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Submit name="action" value="dismissed" className="btn btn-ghost btn-sm">
          Dismiss
        </Submit>
        <Submit name="action" value="no_action" className="btn btn-ghost btn-sm">
          Reviewed, no action
        </Submit>
        {canActOnMember && (
          <>
            <Submit name="action" value="warned" className="btn btn-sm" confirm="Send this note to the member as a warning?">
              Warn
            </Submit>
            <Submit name="action" value="suspended" className="btn btn-danger btn-sm" confirm="Suspend this member? They keep their content but cannot post or message.">
              Suspend
            </Submit>
            <Submit name="action" value="banned" className="btn btn-danger btn-sm" confirm="Ban this member? They are blocked from the app. You can lift a ban from Members.">
              Ban
            </Submit>
          </>
        )}
      </div>
    </AdminForm>
  );
}

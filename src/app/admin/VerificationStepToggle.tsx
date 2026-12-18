"use client";

import { setVerificationStepRequired } from "./actions";
import SectionToggle from "./SectionToggle";

export default function VerificationStepToggle({ enabled }: { enabled: boolean }) {
  return (
    <SectionToggle
      name="Verification step"
      description="When on, new members must link LinkedIn or upload a supporting document before they finish signing up. Turn it off on a busy day (the Alumni Day gate, say): people get straight through with a “Do this later” button and are reminded on their home page. Admins still approve everyone either way."
      enabled={enabled}
      save={setVerificationStepRequired}
    />
  );
}

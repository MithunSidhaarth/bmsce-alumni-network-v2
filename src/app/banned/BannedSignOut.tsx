"use client";

import { useRouter } from "next/navigation";
import { signOutThisDevice } from "@/lib/signOut";

export default function BannedSignOut() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn btn-ghost"
      onClick={async () => {
        await signOutThisDevice();
        router.push("/");
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}

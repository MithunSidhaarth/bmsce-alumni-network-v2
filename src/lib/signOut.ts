import { createClient } from "@/lib/supabase/client";

/** Resolve after `ms` whatever `p` does; never rejects. */
function within<T>(p: Promise<T>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    p.then(
      () => {
        clearTimeout(t);
        resolve();
      },
      () => {
        clearTimeout(t);
        resolve();
      },
    );
  });
}

/**
 * Sign out on this device, and stop push notifications to it first: the
 * endpoint is removed on the server (push_unsubscribe, while the session can
 * still prove whose it is) and the browser's subscription is dropped, so the
 * next person on a shared phone or laptop doesn't get this member's messages.
 * Each step is bounded, so a slow service worker never blocks signing out.
 */
export async function signOutThisDevice(): Promise<void> {
  const supabase = createClient();
  try {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.getRegistration(),
        new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500)),
      ]);
      const sub = reg ? await reg.pushManager?.getSubscription() : null;
      if (sub) {
        await within(Promise.resolve(supabase.rpc("push_unsubscribe", { p_endpoint: sub.endpoint })), 3000);
        await within(sub.unsubscribe(), 2000);
      }
    }
  } catch {
    // Signing out matters more than tidying up the device.
  }
  await supabase.auth.signOut();
}

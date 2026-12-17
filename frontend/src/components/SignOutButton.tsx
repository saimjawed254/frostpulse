"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/apiClient";

export default function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      await api.auth.logout();
    } catch {
      // The current tab is cleared even if Cognito cannot revoke the refresh token.
    } finally {
      router.replace("/");
    }
  }

  return (
    <button type="button" disabled={pending} onClick={signOut} className="px-2 text-xs text-slate-300 hover:text-white">
      Sign out
    </button>
  );
}

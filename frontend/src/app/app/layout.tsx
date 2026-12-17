import type { ReactNode } from "react";
import SessionGate from "@/components/SessionGate";

export default function MemberLayout({ children }: { children: ReactNode }) {
  return <SessionGate key="member" role="member">{children}</SessionGate>;
}

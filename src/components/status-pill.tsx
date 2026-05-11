import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";

import type { LiquidityStatus } from "@/lib/types";

type StatusPillProps = {
  status: LiquidityStatus;
};

export function StatusPill({ status }: StatusPillProps) {
  const Icon =
    status === "Safe" ? CheckCircle2 : status === "Watch" ? AlertTriangle : CircleAlert;

  return (
    <span className={`status-pill status-${status.toLowerCase()}`}>
      <Icon aria-hidden size={14} />
      {status}
    </span>
  );
}

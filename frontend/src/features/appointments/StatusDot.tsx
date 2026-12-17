import clsx from "clsx";
import type { AppointmentStatus } from "@/lib/types";
import { STATUS } from "./schedule";

/** Status as a small dot in the status's own colour. */
export function StatusDot({ status }: { status: AppointmentStatus }) {
  const s = STATUS[status];
  return (
    <span className={clsx("inline-flex shrink-0", s.text)}>
      <span className={clsx("h-[7px] w-[7px] shrink-0 rounded-full", s.dot)} />
    </span>
  );
}

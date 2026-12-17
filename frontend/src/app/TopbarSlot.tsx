// Lets a page put its own controls in the top bar, in place of the patient search
// (the schedule's doctor filter, the clinic profile's title).
import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface Slot {
  el: HTMLElement | null;
  setFilled: (filled: boolean) => void;
}

export const TopbarSlotContext = createContext<Slot>({ el: null, setFilled: () => {} });

export function TopbarSlot({ children }: { children: ReactNode }) {
  const { el, setFilled } = useContext(TopbarSlotContext);
  useLayoutEffect(() => {
    setFilled(true);
    return () => setFilled(false);
  }, [setFilled]);
  return el && createPortal(children, el);
}

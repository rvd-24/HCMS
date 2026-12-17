// Keeps a fixed-position panel (calendar, drop-down list) attached to its field while the
// page or a modal scrolls under it.
import { useLayoutEffect, useState, type RefObject } from "react";

export interface PopoverSpot {
  left: number;
  top: number;
  width: number;
}

/** size.width omitted: same width as the field. Opens below, or above when there's no room. */
export function usePopover(open: boolean, anchor: RefObject<HTMLElement>, size: { width?: number; height: number }): PopoverSpot | null {
  const [spot, setSpot] = useState<PopoverSpot | null>(null);
  const { width, height } = size;
  useLayoutEffect(() => {
    if (!open) return setSpot(null);
    const place = () => {
      const el = anchor.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const w = width ?? r.width;
      const below = r.bottom + 6;
      const above = r.top - height - 6;
      const top = below + height <= window.innerHeight - 8 ? below : above >= 8 ? above : Math.max(8, window.innerHeight - height - 8);
      setSpot({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top, width: w });
    };
    place();
    document.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, anchor, width, height]);
  return spot;
}

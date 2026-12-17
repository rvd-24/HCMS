// One tooltip for the whole app. Any element opts in with data-tip="text"; with several
// lines (\n) the first is the title.
//   data-tip-cut   only when the text is cut off
//   data-tip-mini  only while the side panel is folded to its icon rail
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const railFolded = () =>
  window.matchMedia("(min-width: 1024px)").matches && document.querySelector<HTMLElement>(".ps-app")?.dataset.nav === "mini";

export function Tooltips() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = ref.current!;
    const hide = () => box.removeAttribute("data-on");
    const show = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;
      const mini = railFolded();
      const text = el?.dataset.tip;
      if (!el || !text || (el.hasAttribute("data-tip-cut") && el.scrollWidth <= el.clientWidth) || (el.hasAttribute("data-tip-mini") && !mini)) return hide();
      const lines = text.split("\n");
      box.replaceChildren(
        ...lines.map((line, i) => {
          const node = document.createElement(i === 0 && lines.length > 1 ? "strong" : "span");
          node.textContent = line;
          return node;
        }),
      );
      const r = el.getBoundingClientRect();
      const w = box.offsetWidth;
      const h = box.offsetHeight;
      const beside = mini && !!el.closest("#side");
      const below = r.bottom + 8;
      const x = beside ? r.right + 10 : r.left + r.width / 2 - w / 2;
      const y = beside ? r.top + r.height / 2 - h / 2 : below + h > window.innerHeight - 8 ? r.top - h - 8 : below;
      box.style.left = `${Math.max(8, Math.min(x, window.innerWidth - w - 8))}px`;
      box.style.top = `${Math.max(8, y)}px`;
      box.dataset.on = "1";
    };
    const over = (e: Event) => show(e.target);
    const focus = (e: Event) => e.target instanceof Element && e.target.matches(":focus-visible") && show(e.target);

    document.addEventListener("mouseover", over);
    document.addEventListener("focusin", focus);
    const away = ["focusout", "mousedown", "wheel", "keydown"] as const;
    away.forEach((type) => document.addEventListener(type, hide, { passive: true }));
    document.documentElement.addEventListener("mouseleave", hide);
    return () => {
      document.removeEventListener("mouseover", over);
      document.removeEventListener("focusin", focus);
      away.forEach((type) => document.removeEventListener(type, hide));
      document.documentElement.removeEventListener("mouseleave", hide);
    };
  }, []);

  return createPortal(<div ref={ref} className="ps-tip" aria-hidden="true" />, document.body);
}

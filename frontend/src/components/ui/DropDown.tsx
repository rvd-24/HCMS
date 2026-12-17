// Single-choice drop-down in the app's own style. Arrow keys, Home/End, typing the first
// letters, Enter and Escape all work.
import clsx from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { inputBase } from "./primitives";
import { usePopover } from "./usePopover";

export interface DropOption {
  value: string;
  label: string;
}

export function DropDown({
  value,
  onChange,
  options,
  className,
  disabled,
  placeholder = "",
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: DropOption[];
  /** Replaces the standard form-field look. */
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const last = options.length - 1;
  const current = options.find((o) => o.value === value);
  const spot = usePopover(open, button, { height: Math.min(options.length * 38 + 10, 276) });

  const show = () => {
    setAt(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (i: number) => {
    if (options[i]) onChange(options[i].value);
    setOpen(false);
  };

  useEffect(() => {
    if (open && spot) list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [open, at, spot]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const go = (i: number) => {
      e.preventDefault();
      setAt(Math.max(0, Math.min(last, i)));
    };
    if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      typed.current = { text: now - typed.current.at > 700 ? e.key : typed.current.text + e.key, at: now };
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text.toLowerCase()));
      if (hit >= 0) open ? go(hit) : onChange(options[hit].value);
    } else if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
    } else if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(last);
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(at);
    } else if (e.key === "Escape") {
      // Closes the list only, not the modal around it.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${at}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className={clsx(className ?? clsx(inputBase, "h-11 pr-3"), "ps-select")}
      >
        <span className={clsx("min-w-0 truncate", !current && "text-ink-faint")}>{current?.label ?? placeholder}</span>
        <ChevronDown className="ps-chev h-4 w-4" strokeWidth={1.9} aria-hidden />
      </button>
      {open &&
        spot &&
        createPortal(
          // Pressing the list must not take focus from the button: losing focus closes it.
          <div ref={list} id={`${id}-list`} role="listbox" className="ps-drop" style={spot} onMouseDown={(e) => e.preventDefault()}>
            {options.map((o, i) => {
              const on = o.value === value;
              return (
                <button
                  key={o.value}
                  id={`${id}-${i}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={on}
                  className="ps-dropopt"
                  style={{ background: i === at ? "rgb(var(--sunk))" : "transparent", fontWeight: on ? 600 : 500 }}
                  onMouseEnter={() => setAt(i)}
                  onClick={(e) => {
                    e.stopPropagation();
                    pick(i);
                  }}
                >
                  <span className="min-w-0 truncate">{o.label}</span>
                  {on && <Check className="ps-droptick h-4 w-4" strokeWidth={1.9} aria-hidden />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}

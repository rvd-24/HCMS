// Light / dark theme for the signed-in workspace. The choice is remembered per browser;
// with nothing saved it follows the system setting. Landing and sign-in stay light.
import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark";
const KEY = "prescript.theme";

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* ignore */
  }
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Applies the theme to <html> while the calling component is mounted, and resets to light after. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0d1218" : "#eef1f6");
    return () => {
      root.dataset.theme = "light";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#eef1f6");
    };
  }, [theme]);

  const toggle = useCallback(
    () =>
      setTheme((t) => {
        const next = t === "dark" ? "light" : "dark";
        try {
          localStorage.setItem(KEY, next);
        } catch {
          /* ignore */
        }
        return next;
      }),
    [],
  );

  return { theme, toggle };
}

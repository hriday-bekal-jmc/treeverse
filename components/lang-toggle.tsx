"use client";

import { useLang, useT } from "@/lib/i18n";

/** 日本語 ⇄ EN. Shows the language you'd switch to. */
export function LangToggle() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  return (
    <button
      type="button"
      onClick={() => useLang.getState().setLang(lang === "ja" ? "en" : "ja")}
      aria-label={t.switchLabel}
      lang={lang === "ja" ? "en" : "ja"}
      className="glass inline-flex h-11 min-w-11 items-center justify-center rounded-full px-4 text-sm font-medium transition-colors hover:bg-snow/10"
    >
      {t.switchTo}
    </button>
  );
}

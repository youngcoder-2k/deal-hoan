"use client";

import { ArrowSquareOut, Palette } from "@phosphor-icons/react";
import {
  SITE_THEME_OPTIONS,
  type SiteThemeId,
  type SiteThemeSettings,
} from "@/lib/theme/site-theme-types";

const SHORT_THEME_LABELS: Record<SiteThemeId, string> = {
  default: "Mặc định",
  christmas: "Giáng Sinh",
};

export default function AdminThemeSettingsCard({
  siteTheme,
  saving,
  onSelectTheme,
}: {
  siteTheme: SiteThemeSettings;
  saving: boolean;
  onSelectTheme: (themeId: SiteThemeId) => void;
}) {
  return (
    <div className="bg-white border border-[#dfe5ed] rounded-xl px-5 py-3.5 mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <Palette size={18} weight="bold" className="text-[#ee4c23] shrink-0" />
        <span className="text-sm font-bold text-[#17212f]">Giao diện người dùng</span>
        {saving && (
          <span className="text-xs font-medium text-[#657084]">Đang áp dụng…</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-stone-100 border border-[#e5eaf0]"
          role="group"
          aria-label="Chọn giao diện người dùng"
        >
          {SITE_THEME_OPTIONS.map((option) => {
            const active = siteTheme.activeTheme === option.id;
            return (
              <button
                key={option.id}
                type="button"
                disabled={saving || active}
                aria-pressed={active}
                onClick={() => onSelectTheme(option.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-all ${
                  active
                    ? "bg-white text-[#17212f] font-bold shadow-xs ring-1 ring-black/5 cursor-default"
                    : "text-[#657084] hover:text-[#17212f] font-semibold cursor-pointer disabled:opacity-60"
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                  style={{ backgroundColor: option.previewColors[0] }}
                  aria-hidden="true"
                />
                <span>{SHORT_THEME_LABELS[option.id] ?? option.name}</span>
              </button>
            );
          })}
        </div>

        <a
          href={`/?theme=${siteTheme.activeTheme}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#657084] hover:text-[#ee4c23] transition-colors"
        >
          <span>Xem thử</span>
          <ArrowSquareOut size={13} weight="bold" />
        </a>
      </div>
    </div>
  );
}

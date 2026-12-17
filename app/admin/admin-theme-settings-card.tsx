"use client";

import { CheckCircle, ArrowSquareOut, Palette } from "@phosphor-icons/react";
import {
  SITE_THEME_OPTIONS,
  type SiteThemeId,
  type SiteThemeSettings,
} from "@/lib/theme/site-theme-types";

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
    <div className="bg-white border border-[#dfe5ed] rounded-xl p-6 mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <Palette size={19} weight="bold" className="text-[#ee4c23]" />
            <h2 className="text-base font-bold text-[#17212f] m-0">
              Giao diện theo mùa (Theme người dùng)
            </h2>
          </div>
          <p className="text-xs text-[#657084] mt-1 mb-0 leading-relaxed">
            Chuyển đổi nhanh giữa giao diện <strong>Mặc định</strong> và giao diện{" "}
            <strong>Giáng Sinh (Noel)</strong> trên 6 màn hình khách hàng (Trang chủ, Săn Deal 1K,
            Mã giảm giá, Đơn hoàn tiền, Giới thiệu, Rút tiền). Trang Quản trị luôn giữ giao diện chuẩn.
          </p>
        </div>
        {siteTheme.updatedAt && (
          <span className="text-[11px] font-medium text-[#657084] bg-stone-50 border border-[#e5eaf0] px-2.5 py-1 rounded-md">
            Cập nhật:{" "}
            {new Date(siteTheme.updatedAt).toLocaleString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {SITE_THEME_OPTIONS.map((option) => {
          const active = siteTheme.activeTheme === option.id;
          return (
            <div
              key={option.id}
              className={`rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                active
                  ? "border-[#ee4c23] bg-[#fffaf7] ring-1 ring-[#ee4c23]/25"
                  : "border-[#dfe5ed] bg-white hover:border-[#cbd5e1]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      {option.previewColors.map((hex) => (
                        <span
                          key={hex}
                          className="w-3.5 h-3.5 rounded-full border border-black/10"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                    <strong className="text-sm font-bold text-[#17212f]">{option.name}</strong>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      active
                        ? "bg-[#ee4c23] text-white"
                        : option.id === "christmas"
                          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                          : "bg-stone-100 text-stone-600"
                    }`}
                  >
                    {active ? "Đang bật" : option.badge}
                  </span>
                </div>
                <p className="text-xs text-[#525f72] leading-relaxed m-0">{option.description}</p>
                <p className="text-[11px] font-semibold text-[#7b8799] mt-2 mb-0">
                  {option.seasonNote}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#eef2f6]">
                <a
                  href={`/?theme=${option.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#525f72] hover:text-[#ee4c23] transition-colors"
                >
                  <span>Xem thử</span>
                  <ArrowSquareOut size={13} weight="bold" />
                </a>

                <button
                  type="button"
                  disabled={saving || active}
                  onClick={() => onSelectTheme(option.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                    active
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default"
                      : "bg-[#ee4c23] hover:bg-[#d83e18] text-white cursor-pointer disabled:opacity-60"
                  }`}
                >
                  {active ? (
                    <>
                      <CheckCircle size={15} weight="fill" />
                      <span>Đang sử dụng</span>
                    </>
                  ) : (
                    <span>{saving ? "Đang áp dụng…" : "Áp dụng ngay"}</span>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

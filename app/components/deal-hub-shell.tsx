import type { ComponentProps, ReactNode } from "react";
import { SiteHeader } from "@/app/components/site-header";
import { DealHubTabs } from "@/app/components/deal-hub-tabs";
import home from "../home-redesign.module.css";
import s from "./deal-hub-tabs.module.css";

type DealHubShellProps = ComponentProps<typeof SiteHeader> & {
  section: "deals" | "vouchers";
  children: ReactNode;
  mainClassName?: string;
};

// Keep the same chrome and content coordinates for both routes, including streaming.
export function DealHubShell({ children, mainClassName = "", ...header }: DealHubShellProps) {
  return (
    <div className={`${home.page} ${s.hub}`} aria-busy={header.loading}>
      <SiteHeader {...header} />
      <main className={`${s.main} ${mainClassName}`}>
        <DealHubTabs active={header.section} />
        {children}
      </main>
    </div>
  );
}

"use client";

import type { ComponentProps, ReactNode } from "react";
import { SiteHeader } from "@/app/components/site-header";
import { DealHubTabs } from "@/app/components/deal-hub-tabs";
import { ChristmasCornerBranches } from "@/app/components/christmas-accents";
import {
  useSiteHeaderBridge,
  useSiteHeaderContext,
} from "@/app/components/site-chrome";
import home from "../home-redesign.module.css";
import s from "./deal-hub-tabs.module.css";

type DealHubShellProps = ComponentProps<typeof SiteHeader> & {
  section: "deals" | "vouchers";
  children: ReactNode;
  mainClassName?: string;
};

// Keep the same chrome and content coordinates for both routes, including streaming.
export function DealHubShell({ children, mainClassName = "", ...header }: DealHubShellProps) {
  const { inPersistentShell } = useSiteHeaderContext();

  useSiteHeaderBridge({
    enabled: !header.loading,
    section: header.section,
    search: header.loading ? undefined : header.search,
    account: header.loading ? undefined : header.account,
  });

  return (
    <div className={`${home.page} ${s.hub}`} data-xmas-hub="true" aria-busy={header.loading}>
      {!inPersistentShell && <SiteHeader {...header} />}
      <ChristmasCornerBranches variant="hub" />
      <main className={`${s.main} ${mainClassName}`}>
        <DealHubTabs active={header.section} />
        {children}
      </main>
    </div>
  );
}

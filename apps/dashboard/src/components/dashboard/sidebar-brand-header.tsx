"use client";

import { KolariaMark } from "@/components/brand/KolariaMark";

import { SidebarLabel } from "./sidebar-label";

export function SidebarBrandHeader() {
  return (
    <div className="flex h-8 items-center gap-2 px-2 group-data-[collapsible=icon]:px-0">
      <KolariaMark className="size-7" size={28} />
      <SidebarLabel className="text-base font-semibold">Kolaria</SidebarLabel>
    </div>
  );
}

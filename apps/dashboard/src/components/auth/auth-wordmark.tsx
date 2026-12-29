import Link from "next/link";

import { KolariaMark } from "@/components/brand/KolariaMark";
import type { AuthWordmarkProps } from "@/types/auth/wordmark";

export function AuthWordmark({ href }: AuthWordmarkProps) {
  const mark = (
    <>
      <KolariaMark className="size-10" size={40} />
      <span className="text-foreground text-lg font-semibold tracking-tight">
        Kolaria
      </span>
    </>
  );

  if (!href) {
    return <div className="flex items-center gap-2 self-start">{mark}</div>;
  }

  return (
    <Link className="flex items-center gap-2 self-start" href={href}>
      {mark}
    </Link>
  );
}

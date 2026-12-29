import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { validateOrganizationAccess } from "@/lib/auth/actions";
import { resolveAiProductAccess } from "@/lib/billing/subscription";
import { redirectOrgRootToStoredMode } from "@/lib/nav/org-root-redirect";
import { getGreeting } from "@/utils/dashboard-greeting";

import PageClient from "./page-client";
import { DashboardPageSkeleton } from "./skeleton";

interface DashboardHomePageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function DashboardHomePage({
  params,
  searchParams,
}: DashboardHomePageProps) {
  const { slug } = await params;
  let user: Awaited<ReturnType<typeof validateOrganizationAccess>>["user"];
  let billing: Awaited<ReturnType<typeof resolveAiProductAccess>>;
  try {
    const accessPromise = validateOrganizationAccess(slug).then(
      async (access) => {
        const accessBilling = await resolveAiProductAccess(
          access.organization.id
        );
        return { ...access, billing: accessBilling };
      }
    );
    const requestHeadersPromise = headers();
    await redirectOrgRootToStoredMode(slug, searchParams);
    [{ user, billing }] = await Promise.all([
      accessPromise,
      requestHeadersPromise,
    ]);
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    if (
      !digest.startsWith("NEXT_REDIRECT") &&
      !digest.startsWith("NEXT_NOT_FOUND")
    ) {
      console.error(
        "[dashboard-home] Organization home dependencies failed",
        error
      );
    }
    throw error;
  }
  if (!billing.hasAccess) {
    redirect(`/${slug}/feedback`);
  }
  const greeting = getGreeting(new Date());
  const userName = user.name?.trim();
  const greetingText = userName ? `${greeting}, ${userName}!` : `${greeting}!`;

  return <PageClient greetingText={greetingText} organizationSlug={slug} />;
}

export function DashboardHomePageShell(props: DashboardHomePageProps) {
  return (
    <Suspense fallback={<DashboardPageSkeleton />}>
      <DashboardHomePage {...props} />
    </Suspense>
  );
}

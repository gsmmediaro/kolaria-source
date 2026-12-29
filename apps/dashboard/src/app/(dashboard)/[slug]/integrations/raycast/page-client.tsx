"use client";
import { PageContainer } from "@/components/layout/container";
interface PageClientProps {
  organizationSlug: string;
}
export default function PageClient(_props: PageClientProps) {
  return (
    <PageContainer className="p-6">
      <h1 className="text-xl font-semibold">Raycast setup unavailable</h1>
      <p>
        We are reviewing this integration. Do not enter Kolaria API keys into
        third-party extensions.
      </p>
    </PageContainer>
  );
}

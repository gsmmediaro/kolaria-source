import type { Metadata } from "next";
export const metadata: Metadata = { title: "Kolaria updates" };
export default function ChangelogHubPage() {
  return (
    <section className="mx-auto max-w-3xl px-6 py-24">
      <h1 className="text-3xl font-semibold">Kolaria updates</h1>
      <p className="text-muted-foreground mt-4">
        New, independently written product updates will appear here. For
        support, contact{" "}
        <a className="underline" href="mailto:gsmmedia.ro@gmail.com">
          gsmmedia.ro@gmail.com
        </a>
        .
      </p>
    </section>
  );
}

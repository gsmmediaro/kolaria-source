import type { Metadata } from "next";
import Link from "next/link";
export const metadata: Metadata = { title: "About Kolaria" };
export default function AboutPage() {
  return (
    <section className="mx-auto max-w-3xl px-6 py-24">
      <h1 className="text-3xl font-semibold">About Kolaria</h1>
      <p className="text-muted-foreground mt-4 leading-7">
        Kolaria is an AI visibility and content workflow product operated
        independently by GSM MEDIA S.R.L. in Romania. Its dashboard is intended
        to help teams review model answers, track competitors, and plan content.
      </p>
      <p className="text-muted-foreground mt-4 leading-7">
        The application includes modified open-source software from Notra. We
        are not affiliated with Notra. See the{" "}
        <Link className="underline" href="/legal/source">
          source and license notices
        </Link>{" "}
        for attribution and corresponding source.
      </p>
      <p className="mt-4">
        <Link className="underline" href="/contact">
          Contact Kolaria
        </Link>
      </p>
    </section>
  );
}

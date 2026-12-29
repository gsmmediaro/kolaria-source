import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Open-source license and corresponding source",
  description: "License notices and source code for Kolaria.",
};

export default function SourcePage() {
  const release = process.env.NEXT_PUBLIC_SOURCE_RELEASE_URL;
  const validRelease = release?.startsWith("https://") ? release : undefined;
  return (
    <>
      <h1>Open-source license and corresponding source</h1>
      <p>
        Kolaria includes a modified version of Notra by Dominik Koch and Notra
        contributors. Kolaria is independently operated by GSM MEDIA S.R.L. and
        is not affiliated with Notra.
      </p>
      <p>
        The covered program is licensed under the GNU Affero General Public
        License, version 3. You may copy, modify and redistribute it under the
        license terms. The software is provided without warranty, as set out in
        the license.
      </p>
      <p>
        <a href="/legal/agpl-3.0.txt">Read the AGPL-3.0 license</a>.
      </p>
      {validRelease ? (
        <p>
          <a href={validRelease}>
            Download the corresponding source for this release, free of charge.
          </a>
        </p>
      ) : (
        <p>
          A corresponding-source download has not been configured for this
          build. Contact{" "}
          <a href="mailto:gsmmedia.ro@gmail.com">gsmmedia.ro@gmail.com</a> for
          source requests.
        </p>
      )}
    </>
  );
}

import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const legal = ["legal", "privacy", "terms"];
for (const name of legal) {
  const content = read(`apps/web/src/content/legal/${name}.mdx`);
  assert.match(content, /GSM MEDIA S\.R\.L\./);
  assert.match(content, /51218213/);
  assert.match(content, /gsmmedia\.ro@gmail\.com/);
  assert.doesNotMatch(content, /98632|dominik@|Kolaria, Inc\./i);
}
const forbidden =
  /Dominik Koch|dominik@|dominikkoch|Jan Burzinski|98632|Kolaria, Inc\.|support@usenotra\.com|notra-prod-notra\.inth\.app|dominikdev\/notra/i;
const files = [
  "apps/web/next.config.ts",
  "apps/web/public/.well-known/security.txt",
  "apps/web/src/constants/blog-authors.ts",
  "apps/web/src/components/references-preview.tsx",
  "apps/web/src/constants/landing/testimonials.ts",
  "apps/dashboard/src/constants/auth-testimonials.ts",
  "apps/dashboard/src/components/dashboard/header.tsx",
  "apps/dashboard/src/utils/schedule-demo.ts",
  "apps/dashboard/src/components/integrations/raycast-setup-guide-dialog.tsx",
  "apps/dashboard/src/app/(dashboard)/[slug]/integrations/raycast/page-client.tsx",
  "apps/dashboard/src/lib/email/send.ts",
  "apps/dashboard/src/lib/email/actions.ts",
  "packages/email/src/emails/welcome.tsx",
  "packages/email/src/utils/config.ts",
];
for (const file of files) assert.doesNotMatch(read(file), forbidden, file);
for (const dir of [
  "apps/web/src/content/blog",
  "apps/web/src/content/notra-changelog",
  "apps/web/public/blog/authors",
]) {
  const path = new URL(dir + "/", root);
  assert.equal(existsSync(path) ? readdirSync(path).length : 0, 0, dir);
}
assert.match(
  read("apps/dashboard/src/lib/email/send.ts"),
  /from: EMAIL_CONFIG\.from,\s*replyTo: EMAIL_CONFIG\.replyTo/
);
assert.match(
  read("apps/web/src/components/consent-manager/provider.tsx"),
  /mode: "offline"/
);
assert.doesNotMatch(read("apps/web/next.config.ts"), /\/api\/c15t/);
assert.match(read("LICENSE"), /GNU AFFERO GENERAL PUBLIC LICENSE/);
console.log(
  "Identity-remediation source assertions passed; not a production or legal-compliance verification."
);

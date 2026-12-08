import { adminsOnly } from "@/lib/gate";
import Link from "next/link";
import { CsvImportForm } from "@/components/CsvImportForm";
import { ImportForm } from "@/components/ImportForm";
import { ImportTabs } from "@/components/ImportTabs";
import { ShortenerImportForm } from "@/components/ShortenerImportForm";
import { listDomains } from "@/lib/links";

export const dynamic = "force-dynamic";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const denied = await adminsOnly();
  if (denied) return denied;
  const domains = await listDomains();
  const { tab } = await searchParams;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-4xl font-extrabold tracking-tight">Import links</h1>
        <p className="mt-1 text-sm text-mute">
          Bring links in from Rebrandly or from a CSV file, which keep each link&apos;s domain and slug, so printed QR codes and shared
          links keep working once the domain&apos;s DNS points to this app. Run those before you switch a domain&apos;s DNS. Links from
          another shortener, such as Bitly, move onto one of your own domains instead.
        </p>
      </div>

      <section className="card p-5">
        <h2 className="text-lg font-extrabold">Before you start</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink/80">
          <li>
            Add each domain you are moving on the <Link href="/admin/domains" className="text-accent-deep underline">Domains</Link> page.
            Links on domains that are not added here are not imported, and the report tells you which.
            {domains.length > 0 && (
              <span className="text-mute"> Added so far: {domains.map((d) => d.host).join(", ")}.</span>
            )}
          </li>
          <li>Run a preview first, check the report, then untick &ldquo;Preview only&rdquo; and import.</li>
        </ol>
      </section>

      <ImportTabs
        initial={tab ?? ""}
        tabs={[
          {
            id: "rebrandly",
            label: "Rebrandly",
            content: (
              <>
                <p className="text-sm text-ink/80">
                  Get an API key from your Rebrandly account settings. A key covers one workspace, so repeat this for each workspace.
                </p>
                <ImportForm />
              </>
            ),
          },
          {
            id: "csv",
            label: "CSV file",
            content: (
              <>
                <p className="text-sm text-ink/80">
                  The first row names the columns. Save the file as CSV in UTF-8; commas and semicolons both work.
                </p>
                <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm text-ink/80 sm:grid-cols-[max-content_1fr]">
                  <dt className="font-mono text-xs leading-5">domain</dt>
                  <dd>Required. A domain already added on the Domains page, such as go.example.com.</dd>
                  <dt className="font-mono text-xs leading-5">slug</dt>
                  <dd>Required. Letters, numbers, hyphens and underscores, up to 64 characters.</dd>
                  <dt className="font-mono text-xs leading-5">destination</dt>
                  <dd>Required. A full http:// or https:// address.</dd>
                  <dt className="font-mono text-xs leading-5">title</dt>
                  <dd>Optional.</dd>
                  <dt className="font-mono text-xs leading-5">utm_source, utm_medium, utm_campaign, utm_term, utm_content</dt>
                  <dd>Optional. Saved as the link&apos;s campaign fields, in lower case.</dd>
                </dl>
                <CsvImportForm />
              </>
            ),
          },
          {
            id: "shortener",
            label: "Another shortener",
            content: (
              <>
                <p className="text-sm text-ink/80">
                  Export your links as a CSV (or copy them from a spreadsheet) from Bitly, Short.io, TinyURL or any shortener that can, and bring them
                  onto one of your own domains. Each link keeps its destination, title and creation date, and keeps its old back-half where that is free.
                  When it is done you can download a list of old and new short links, to replace them in documents and emails.
                </p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink/80">
                  <li>
                    The first row names the columns. Only the long address is required, under a name such as <code>long_url</code>, <code>destination</code> or{" "}
                    <code>url</code>. Optional: <code>short_url</code> (or <code>slug</code>, <code>domain</code>), <code>title</code>, <code>created</code>, <code>clicks</code>.
                    With no header, one address per line is read as a list.
                  </li>
                  <li>
                    <b>The old short links keep pointing where they do now.</b> You cannot make bit.ly/abc forward to your own domain, because bit.ly owns that
                    domain. Links printed or shared with the old address keep working for as long as the old account does; use the download to switch the ones you can.
                  </li>
                  <li>Safe to run again: links already brought over are skipped, never duplicated or changed.</li>
                </ul>
                {domains.length > 0 ? (
                  <ShortenerImportForm domains={domains.map((d) => ({ id: d.id, host: d.host }))} />
                ) : (
                  <p className="mt-4 text-sm text-mute">
                    Add a domain on the <Link href="/admin/domains" className="text-accent-deep underline">Domains</Link> page first.
                  </p>
                )}
              </>
            ),
          },
        ]}
      />

      <section className="card p-5 text-sm text-ink/80">
        <h2 className="text-lg font-extrabold">Good to know</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>It is safe to run again. Links that are already here are never changed or duplicated.</li>
          <li>A link that already exists with a different destination is listed and left as it is.</li>
          <li>Slugs are saved in lower case. Two entries that differ only by capital letters cannot both be kept.</li>
          <li>Slugs this app does not support (anything but letters, numbers, hyphens and underscores, or a reserved word) are listed as skipped, as are destinations that are not http or https and slugs a gallery already uses.</li>
          <li>Click history does not come across. Statistics here start from zero for imported links.</li>
          <li>From Rebrandly, the original creation date and title are kept. A note on each link records where it came from.</li>
        </ul>
      </section>
    </div>
  );
}

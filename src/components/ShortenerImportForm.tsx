"use client";

import { useState } from "react";
import { importShortenerAction } from "@/app/admin/actions";
import { ActionForm, SubmitButton } from "./forms";
import { inputClass, labelClass } from "./styles";

export function ShortenerImportForm({ domains }: { domains: { id: number; host: string }[] }) {
  const [preview, setPreview] = useState(true);
  return (
    <ActionForm action={importShortenerAction} className="mt-4 space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="file" className={labelClass}>CSV file</label>
          <input id="file" name="file" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className={inputClass} />
          <p className="mt-1 text-xs text-mute">Up to 800 KB or 20,000 links.</p>
        </div>
        <div>
          <label htmlFor="domain_id" className={labelClass}>Put the links on</label>
          <select id="domain_id" name="domain_id" required defaultValue="" className={inputClass}>
            <option value="" disabled>Choose a domain</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>{d.host}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-mute">Links whose old address is already on one of your domains stay on that domain.</p>
        </div>
      </div>

      <div>
        <label htmlFor="pasted" className={labelClass}>Or paste it here</label>
        <textarea
          id="pasted"
          name="pasted"
          rows={5}
          spellCheck={false}
          placeholder={"short_url,long_url,title\nbit.ly/3abcDe,https://example.com/spring-sale,Spring sale\n\nor one address per line:\nhttps://example.com/a\nhttps://example.com/b"}
          className={`${inputClass} font-mono text-xs`}
        />
        <p className="mt-1 text-xs text-mute">If a file is chosen, it is used and this box is ignored.</p>
      </div>

      <fieldset className="space-y-2 text-sm">
        <legend className={labelClass}>Back-halves</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name="back_halves" value="keep" defaultChecked className="mt-1" />
          <span>
            <span className="font-medium">Keep each old back-half when it is free</span> (bit.ly/<b>3abcDe</b> becomes your-domain/<b>3abcde</b>).
            Where it cannot be kept, the link gets a new one.
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="back_halves" value="new" className="mt-1" />
          <span>
            <span className="font-medium">Make a new random back-half for every link.</span>
          </span>
        </label>
      </fieldset>

      <div className="space-y-2 text-sm">
        <label className="flex items-start gap-2">
          <input type="checkbox" name="dry_run" checked={preview} onChange={(e) => setPreview(e.target.checked)} className="mt-1" />
          <span>
            <span className="font-medium">Preview only.</span> Shows what would be imported and changes nothing. Untick to import.
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="lift_utm" defaultChecked className="mt-1" />
          <span>
            <span className="font-medium">Move utm_ values into campaign tracking.</span> Values in a destination become campaign fields, saved in lower case.
          </span>
        </label>
      </div>

      <SubmitButton>{preview ? "Preview import" : "Import links"}</SubmitButton>
    </ActionForm>
  );
}

'use client';

import { switchOrg } from './actions';

export default function OrgSwitcher({ orgs, current }: { orgs: { id: string; name: string }[]; current: string }) {
  if (orgs.length <= 1) {
    return <span className="org-name">{orgs[0]?.name}</span>;
  }
  return (
    <form action={switchOrg}>
      <select name="org" className="select org-select" aria-label="Trocar de empresa" defaultValue={current} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </form>
  );
}

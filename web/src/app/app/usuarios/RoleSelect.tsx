'use client';

import { changeRole } from './actions';

export default function RoleSelect({ id, role }: { id: string; role: string }) {
  return (
    <form action={changeRole}>
      <input type="hidden" name="id" value={id} />
      <select name="role" className="select" defaultValue={role} aria-label="Papel" style={{ minHeight: 38, width: 'auto', minWidth: 140 }} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        <option value="admin">Administrador</option>
        <option value="manager">Gerente</option>
        <option value="hr">RH</option>
        <option value="employee">Funcionário</option>
      </select>
    </form>
  );
}

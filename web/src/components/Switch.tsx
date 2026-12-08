'use client';

// Interruptor estilo iOS. Funciona controlado (checked + onChange) ou solto dentro de um formulário (name + defaultChecked).
export function Switch({
  name,
  checked,
  defaultChecked,
  onChange,
  disabled,
  label,
}: {
  name?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  const controlled = checked !== undefined;
  return (
    <span className="switch">
      <input
        type="checkbox"
        name={name}
        aria-label={label}
        disabled={disabled}
        {...(controlled ? { checked, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange?.(e.target.checked) } : { defaultChecked })}
      />
      <span />
    </span>
  );
}

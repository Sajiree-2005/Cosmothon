import { useId } from 'react';
export default function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  const g = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-black/20 p-1">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} id={`${g}-${o.id}`} onClick={() => onChange(o.id)}
          className={`min-h-10 rounded-xl px-4 text-sm font-semibold transition ${value === o.id ? 'bg-gradient-to-r from-brand to-brand2 text-[#04101a] shadow' : 'text-muted hover:text-ink'}`}>{o.label}</button>
      ))}
    </div>
  );
}

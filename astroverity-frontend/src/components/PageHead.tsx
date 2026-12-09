import { useEffect, type ReactNode } from 'react';
export default function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  useEffect(() => { document.title = `${title} · AstroVerity`; }, [title]);
  return (
    <header className="mx-auto w-[min(100%-1.5rem,72rem)] pb-6 pt-10 sm:pt-14">
      <h1 className="h-display text-4xl font-bold sm:text-5xl">{title}</h1>
      {sub && <p className="mt-3 max-w-3xl text-lg text-muted">{sub}</p>}
      {children}
    </header>
  );
}

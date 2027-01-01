"use client";

import { useRef, useState } from "react";

/** Hamburger + dropdown panel for small screens. Closes when a link is tapped, Escape is pressed, or focus leaves it. */
export default function MobileMenu({ links, cta, ctaHref, current, label }: { links: string[][]; cta: string; ctaHref: string; current: string; label: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div
      className="lg:hidden"
      onKeyDown={(e) => {
        if (!open || e.key !== "Escape") return;
        setOpen(false);
        button.current?.focus();
      }}
      onBlur={(e) => {
        if (!open || !(e.relatedTarget instanceof Node) || e.currentTarget.contains(e.relatedTarget)) return;
        setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:outline-hidden"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-6 w-6" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {open && (
        <div id="mobile-menu" className="fade-up absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-slate-200 bg-white shadow-lg">
          <nav aria-label={label} className="mx-auto flex max-w-6xl flex-col px-4 py-3 sm:px-6">
            {links.map(([href, text]) => (
              <a key={href} href={href} aria-current={href === current ? "page" : undefined} onClick={() => setOpen(false)} className="rounded-lg px-3 py-3 text-base font-medium text-slate-800 hover:bg-slate-50 hover:text-brand-700">
                {text}
              </a>
            ))}
            <a href={ctaHref} aria-current={ctaHref === current ? "page" : undefined} onClick={() => setOpen(false)} className="mt-2 rounded-lg bg-brand-600 px-4 py-3 text-center font-semibold text-white hover:bg-brand-700">
              {cta}
            </a>
          </nav>
        </div>
      )}
    </div>
  );
}

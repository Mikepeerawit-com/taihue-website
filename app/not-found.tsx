import type { Metadata } from "next";
import { fontVariables } from "@/lib/fonts";
import { defaultLocale, getDictionary, htmlLang, locales } from "@/lib/i18n";
import "./globals.css";

export const metadata: Metadata = { title: `${getDictionary(defaultLocale).notFound.title} | Taihue` };

// One static page answers every missing address, so it speaks all three languages.
export default function NotFound() {
  return (
    <html lang={htmlLang[defaultLocale]} className={fontVariables}>
      <body className="bg-white antialiased">
        <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-4 py-12 text-center sm:px-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-red.png" alt="Taihue" width={640} height={390} className="h-14 w-auto" />
          <div className="mt-8 w-full divide-y divide-slate-200">
            {locales.map((lang) => {
              const t = getDictionary(lang).notFound;
              const Heading = lang === defaultLocale ? "h1" : "h2";
              return (
                <section key={lang} lang={htmlLang[lang]} className="py-8">
                  <Heading className="text-2xl leading-snug font-bold text-slate-900">{t.title}</Heading>
                  <p className="mt-2 text-slate-600">{t.body}</p>
                  <a href={`/${lang}`} className="mt-5 inline-block rounded-lg bg-brand-600 px-6 py-3 font-semibold text-white hover:bg-brand-700">
                    {t.home}
                  </a>
                </section>
              );
            })}
          </div>
        </main>
      </body>
    </html>
  );
}

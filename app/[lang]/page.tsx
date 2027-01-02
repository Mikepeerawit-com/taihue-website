import { notFound } from "next/navigation";
import Header, { Footer } from "@/components/Header";
import HeroScene from "@/components/HeroScene";
import { ARROW, Icon, keepWords } from "@/components/ui";
import { contactEmail, getDictionary, isLocale, siteUrl } from "@/lib/i18n";

const BUTTON = "inline-flex min-h-13 items-center justify-center gap-2.5 rounded-lg px-7 py-2 font-semibold transition-colors";

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Taihue International Medical Co., Ltd.",
    alternateName: ["Taihue", "ไทหือ อินเตอร์เนชั่นแนล เมดิเคิล"],
    url: siteUrl,
    logo: `${siteUrl}/logo-red.png`,
    email: contactEmail,
    description: t.meta.description,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Header lang={lang} t={t} />
      <main className="[&_dd]:text-pretty [&_p]:text-pretty">
        <section className="relative flex min-h-[max(33.75rem,calc(100svh-4rem))] items-end overflow-clip bg-slate-950 text-white md:items-center">
          <HeroScene alt={t.photos.hero} />
          <div className="mx-auto w-full max-w-6xl px-4 pt-20 pb-16 sm:px-6 md:pb-28">
            <div className="shade-text relative isolate max-w-[50rem]">
              <p className="text-sm font-semibold text-brand-200">{t.hero.eyebrow}</p>
              <h1 className="type-title mt-3 md:mt-4">{keepWords(t.hero.title)}</h1>
              <p className="mt-4 max-w-[33em] text-[1.0625rem] text-slate-200 md:mt-5 md:text-[clamp(1.0625rem,1.45vw,1.25rem)]">{keepWords(t.hero.lead)}</p>
              <a href={`/${lang}/quote#form`} className={`${BUTTON} group mt-6 w-full bg-brand-600 hover:bg-brand-700 md:mt-8 md:w-auto`}>
                {t.hero.primary}
                <Icon d={ARROW} className="h-5 w-5 transition-transform group-hover:translate-x-1" />
              </a>
            </div>
          </div>
        </section>

        <section id="services" className="py-20 md:py-[clamp(5rem,10vw,8.5rem)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="type-heading text-slate-900">{t.services.title}</h2>
            <p className="mt-3 text-[1.125rem] text-slate-600">{keepWords(t.services.lead)}</p>
            <dl className="mt-8 grid gap-6 md:mt-10 md:auto-rows-fr md:gap-0">
              {t.services.items.map((item) => (
                <div key={item.title} className="md:grid md:grid-cols-[minmax(0,1fr)_clamp(15rem,25vw,19rem)] md:items-center md:gap-x-6 lg:gap-x-10">
                  <dt className="light-up type-list text-slate-900">{keepWords(item.title)}</dt>
                  <dd className="mt-1 text-slate-600 md:mt-0">{keepWords(item.desc)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-10 text-[1.125rem] text-slate-600">{keepWords(t.services.note)}</p>
          </div>
        </section>

        <section id="why" className="bg-slate-50 py-20 md:py-[clamp(5rem,10vw,8.5rem)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="type-heading text-slate-900">{t.why.title}</h2>
            {[
              { src: "/images/delivery-container.webp", alt: t.photos.delivery, height: 898, from: 0 },
              { src: "/images/racking-installation.webp", alt: t.photos.install, height: 900, from: 2 },
            ].map((row, r) => (
              <div
                key={row.src}
                className={`grid items-center gap-7 md:gap-[clamp(1.75rem,5vw,4.5rem)] ${r % 2 ? "mt-16 md:mt-[clamp(3.5rem,7vw,6rem)] md:grid-cols-[1fr_1.15fr]" : "mt-8 md:mt-[clamp(2rem,4.6vw,3.75rem)] md:grid-cols-[1.15fr_1fr]"}`}
              >
                <div className={`drift h-[clamp(17rem,35vw,27.5rem)] rounded-lg ${r % 2 ? "md:order-2" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={row.src} alt={row.alt} width={1200} height={row.height} loading="lazy" decoding="async" className="w-full object-cover" />
                </div>
                <ul className="grid gap-8">
                  {t.why.items.slice(row.from, row.from + 2).map((item) => (
                    <li key={item.title} className="border-l-2 border-brand-600 pl-5">
                      <h3 className="text-xl font-semibold text-slate-900">{keepWords(item.title)}</h3>
                      <p className="mt-2 text-slate-600">{keepWords(item.desc)}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section id="how" className="bg-slate-900 py-20 text-white md:py-[clamp(5rem,10vw,8.5rem)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="type-heading">{t.how.title}</h2>
            <ol
              className="rail mt-9 grid gap-10 md:mt-[clamp(2.25rem,5vw,4rem)] md:auto-cols-fr md:gap-7"
              style={{ "--steps": t.how.steps.length } as React.CSSProperties}
            >
              <span className="rail-line bg-slate-700" aria-hidden="true" />
              {t.how.steps.map((step, i) => (
                <li key={step.title} className="rail-step relative flex gap-5 md:block" style={{ "--step": i + 1 } as React.CSSProperties}>
                  <span className="rail-number flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xl font-bold text-white ring-8 ring-slate-900">
                    {i + 1}
                  </span>
                  <div className="pt-3 md:pt-6">
                    <h3 className="text-xl font-semibold">{keepWords(step.title)}</h3>
                    <p className="mt-2 max-w-[22em] text-slate-300">{keepWords(step.desc)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Buyer-first call to action; suppliers get a small text link */}
        <section id="start" className="on-red bg-brand-700 py-20 text-center text-white md:py-[clamp(5rem,9vw,7.5rem)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="type-heading">{t.choose.title}</h2>
            <p className="mt-3.5 text-[1.125rem]">{keepWords(t.choose.desc)}</p>
            <a href={`/${lang}/quote#form`} className={`${BUTTON} mt-8 bg-white text-brand-700 hover:bg-brand-50`}>
              {t.choose.button}
            </a>
            <p className="mt-4 flex flex-wrap items-center justify-center gap-x-1.5">
              <span>{keepWords(t.choose.supplierPrompt)}</span>{" "}
              <a href={`/${lang}/suppliers`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 hover:no-underline">
                <span>{keepWords(t.choose.supplierLink)}</span>
              </a>
            </p>
          </div>
        </section>

        {/* White here, unlike on the other pages: it follows the red band above */}
        <section id="contact" className="py-20 md:py-[clamp(5rem,9vw,7.5rem)]">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 md:grid-cols-2 md:items-end md:gap-16">
            <div>
              <h2 className="type-heading text-slate-900">{t.contact.title}</h2>
              <p className="mt-3.5 text-[1.125rem] text-slate-600">{keepWords(t.contact.lead)}</p>
            </div>
            <div className="border-l-2 border-brand-600 pl-5">
              <p className="text-slate-600">{t.contact.emailLabel}</p>
              <a
                href={`mailto:${contactEmail}`}
                className="inline-flex min-h-11 items-center text-xl font-semibold break-all text-slate-900 underline-offset-4 hover:text-brand-700 hover:underline sm:text-2xl"
              >
                {contactEmail}
              </a>
            </div>
          </div>
        </section>
      </main>
      <Footer lang={lang} t={t} />
    </>
  );
}

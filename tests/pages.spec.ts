import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { getDictionary, localeLabel, type Dictionary, type Locale } from "@/lib/i18n";
import { CONTACT_EMAIL, expect, languages, LIVE_SITE, OUTSIDE_LINKS, pages, test } from "./fixtures";

const photoKeyBySrc = new Map<string, keyof Dictionary["photos"]>([
  ["/images/hero-warehouse.webp", "hero"],
  ["/images/delivery-container.webp", "delivery"],
  ["/images/racking-installation.webp", "install"],
  ["/images/racking-materials.webp", "materials"],
]);

// Written out here, not imported from lib/, so an accidental change on the site is caught.
const expectedOgLocale: Record<Locale, string> = { en: "en_US", th: "th_TH", zh: "zh_CN" };

/** Checks that an address opens and, if it has an #anchor, that the anchor is on that page. */
async function expectTargetExists(page: Page, request: APIRequestContext, url: URL) {
  const response = await request.get(url.pathname + url.search);
  expect.soft(response.status(), `link to ${url.href}`).toBe(200);
  if (!url.hash) return;
  const found = await page.evaluate(
    ([html, id]) => new DOMParser().parseFromString(html, "text/html").getElementById(id) !== null,
    [await response.text(), decodeURIComponent(url.hash.slice(1))],
  );
  expect.soft(found, `anchor in link to ${url.href}`).toBe(true);
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Presses Tab until `target` has keyboard focus, triggering `:focus-visible`. */
async function tabTo(page: Page, target: Locator, maxTabs = 30) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  await expect(target, "reached by keyboard Tab").toBeFocused();
}

/** What a visitor sees of each part: an animated part must end up looking like it does without animations. */
function looks(parts: Locator) {
  return parts.evaluateAll((elements) => {
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    // The same colour can be written in several ways, so compare what is painted.
    const paint = (color: string) => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data].join(" ");
    };
    return elements.map((el) => {
      const { color, backgroundColor, opacity } = getComputedStyle(el);
      return { text: paint(color), background: paint(backgroundColor), opacity };
    });
  });
}

for (const { lang, htmlLang } of languages) {
  const t = getDictionary(lang);

  for (const { path, public: isPublic, title, heading, description } of pages) {
    const address = `/${lang}${path}`;
    // The home page lights up its list and steps on scroll; the other pages fade their parts in.
    const animatedParts = path === "" ? ".light-up, .rail-number" : ".fade-up, .reveal";

    test(`${address} opens with its title, heading and images`, async ({ page }) => {
      const response = await page.goto(address);
      expect(response?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang", htmlLang);
      expect(title(t)).not.toBe("");
      await expect(page).toHaveTitle(title(t));
      expect(heading(t)).not.toBe("");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading(t));

      // The thanks page has only the header and footer logos.
      if (isPublic) expect(await page.locator("main img").count(), "images in the page content").toBeGreaterThan(0);
      const broken = await page.locator("img").evaluateAll(async (images) => {
        const results = await Promise.all(
          (images as HTMLImageElement[]).map((img) => {
            img.loading = "eager"; // also load the ones further down the page
            return img.decode().then(
              () => null,
              () => img.src,
            );
          }),
        );
        return results.filter((src) => src !== null);
      });
      expect(broken, "images that do not load").toEqual([]);
    });

    test(`${address} loads its browser tab and Apple home screen icons`, async ({ page, request }) => {
      await page.goto(address);
      for (const rel of ["icon", "apple-touch-icon"]) {
        const hrefs = await page.locator(`head link[rel="${rel}"]`).evaluateAll((links) => links.map((l) => l.getAttribute("href") ?? ""));
        expect(hrefs, `<link rel="${rel}"> in the head`).toHaveLength(1);
        const url = new URL(hrefs[0], page.url());
        expect(url.origin, `the ${rel}'s site`).toBe(new URL(page.url()).origin);
        const response = await request.get(url.href);
        expect(response.status(), `the ${rel} opens`).toBe(200);
        expect(response.headers()["content-type"], `the ${rel}'s type`).toBe("image/png");
        // The type comes from the file's name, so also check that the browser can draw it.
        const width = await page.evaluate(async (src) => {
          const image = new Image();
          image.src = src;
          return image.decode().then(
            () => image.naturalWidth,
            () => 0,
          );
        }, url.href);
        expect(width, `the ${rel} is a picture`).toBeGreaterThan(0);
      }
    });

    test(`${address} has no dead or wrong links`, async ({ page, request, baseURL }) => {
      await page.goto(address);
      const hrefs = await page.locator("a").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
      expect(hrefs.length).toBeGreaterThan(0);
      for (const href of new Set(hrefs)) {
        expect.soft(href, "a link without an address").not.toBe("");
        const url = new URL(href, page.url());
        if (url.origin === baseURL || url.origin === LIVE_SITE) await expectTargetExists(page, request, url);
        else expect.soft([`mailto:${CONTACT_EMAIL}`, ...OUTSIDE_LINKS], "allowed outside links").toContain(href);
      }
      const footerEmail = page.getByRole("contentinfo").locator(`a[href="mailto:${CONTACT_EMAIL}"]`);
      await expect(footerEmail, "the contact email in the footer").toBeVisible();
      await expect(footerEmail, "the contact email in the footer").toHaveText(CONTACT_EMAIL);
    });

    test(`${address} keeps visitors in their language`, async ({ page, baseURL }) => {
      await page.goto(address);
      // Only the language menus may lead to another language; their links have hreflang.
      const hrefs = await page.locator("a:not([hreflang])").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
      const paths = hrefs
        .map((href) => new URL(href, page.url()))
        .filter((url) => url.origin === baseURL || url.origin === LIVE_SITE)
        .map((url) => url.pathname);
      expect(paths.length, "links to this site").toBeGreaterThan(0);
      const elsewhere = paths.filter((path) => path !== `/${lang}` && !path.startsWith(`/${lang}/`));
      expect(elsewhere, "links that leave the visitor's language").toEqual([]);
    });

    test(`${address} marks its own language in both language menus`, async ({ page }) => {
      await page.goto(address);
      for (const area of ["banner", "contentinfo"] as const) {
        const menu = page.getByRole(area).getByRole("navigation", { name: t.ui.language, exact: true });
        await expect(menu.locator('a[aria-current="page"]'), `the marked language in the ${area}`).toHaveText([localeLabel[lang]]);
      }
    });

    test(`${address} tags each language link in both language menus`, async ({ page }) => {
      await page.goto(address);
      const expected = languages.map(({ lang: target, htmlLang: targetHtmlLang }) => ({
        text: localeLabel[target],
        href: `/${target}${path}`,
        lang: targetHtmlLang,
        hreflang: targetHtmlLang,
      }));
      for (const area of ["banner", "contentinfo"] as const) {
        const menu = page.getByRole(area).getByRole("navigation", { name: t.ui.language, exact: true });
        await expect(menu, `language menu in the ${area}`).toHaveCount(1);
        const links = await menu.getByRole("link").evaluateAll((anchors) =>
          anchors.map((a) => ({
            text: (a.textContent ?? "").trim(),
            href: a.getAttribute("href"),
            lang: a.getAttribute("lang"),
            hreflang: a.getAttribute("hreflang"),
          })),
        );
        expect(links, `language links in the ${area}`).toEqual(expected);
      }
    });

    test(`${address} gives search engines the right addresses`, async ({ page }) => {
      await page.goto(address);
      const canonical = await page.locator("link[rel=canonical]").evaluateAll((links) => links.map((l) => l.getAttribute("href")));
      expect(canonical, "the page's own address").toEqual([`${LIVE_SITE}/${lang}${path}`]);

      const robots = await page
        .locator("meta[name=robots], meta[name=googlebot]")
        .evaluateAll((tags) => tags.map((m) => m.getAttribute("content") ?? "").join(", "));
      if (!isPublic) {
        expect(robots, "the 'do not list' mark").toMatch(/\bnoindex\b/i);
        return;
      }
      expect(robots, "the 'do not list' mark").not.toMatch(/\b(noindex|none)\b/i); // "none" also means noindex

      const alternates = await page
        .locator("link[rel=alternate][hreflang]")
        .evaluateAll((links) => links.map((l) => `${l.getAttribute("hreflang")} ${l.getAttribute("href")}`));
      expect(alternates.sort(), "links to the other languages").toEqual([
        `en ${LIVE_SITE}/en${path}`,
        `th ${LIVE_SITE}/th${path}`,
        `x-default ${LIVE_SITE}/en${path}`,
        `zh-Hans ${LIVE_SITE}/zh${path}`,
      ]);
    });

    if (isPublic) {
      test(`${address} gives every content photo the right description in its language`, async ({ page }) => {
        await page.goto(address);
        const photos = await page.locator("main img").evaluateAll((images) =>
          images.map((img) => ({
            src: img.getAttribute("src") ?? "",
            alt: img.getAttribute("alt"),
          })),
        );
        expect(photos.length, "content photos inside <main>").toBeGreaterThan(0);
        for (const { src, alt } of photos) {
          const key = photoKeyBySrc.get(src);
          expect(key, `photo key for "${src}"`).toBeDefined();
          const expected = t.photos[key!];
          expect(expected, `dictionary description for "${src}"`).toMatch(/\S/);
          expect(alt, `alt attribute for "${src}"`).toBe(expected);
          for (const other of languages) {
            if (other.lang === lang) continue;
            expect(alt, `alt attribute for "${src}" differs from ${other.lang}`).not.toBe(getDictionary(other.lang).photos[key!]);
          }
        }
      });

      test(`${address} shows the contact section and footer email`, async ({ page }) => {
        await page.goto(address);
        const contact = page.locator("#contact");
        expect(t.contact.title, "the contact heading").toMatch(/\S/);
        await expect(contact.getByRole("heading", { name: t.contact.title, exact: true }), "the contact heading").toBeVisible();
        expect(t.contact.lead, "the contact lead").toMatch(/\S/);
        await expect(contact.getByText(t.contact.lead, { exact: true }), "the contact lead").toBeVisible();
        const contactEmail = contact.locator(`a[href="mailto:${CONTACT_EMAIL}"]`);
        await expect(contactEmail, "the contact email in #contact").toBeVisible();
        await expect(contactEmail, "the contact email in #contact").toHaveText(CONTACT_EMAIL);

        const footerEmail = page.getByRole("contentinfo").locator(`a[href="mailto:${CONTACT_EMAIL}"]`);
        await expect(footerEmail, "the contact email in the footer").toBeVisible();
        await expect(footerEmail, "the contact email in the footer").toHaveText(CONTACT_EMAIL);
      });

      test(`${address} shows its own description in search, and its title, text and picture when shared`, async ({ page, request }) => {
        await page.goto(address);
        const content = (tag: string) => page.locator(`meta[${tag}]`).evaluateAll((tags) => tags.map((m) => m.getAttribute("content") ?? ""));

        const pageTitle = await page.title();
        expect(pageTitle, "this page's title").toMatch(/\S/);
        expect(await content('property="og:title"'), "the shared title").toEqual([pageTitle]);
        const text = description?.(t) ?? "";
        expect(text, "this page's description in tests/fixtures.ts").toMatch(/\S/);
        expect(await content('name="description"'), "the text for search engines").toEqual([text]);
        expect(await content('property="og:description"'), "the shared text").toEqual([text]);
        expect(await content('property="og:url"'), "the shared address").toEqual([`${LIVE_SITE}${address}`]);
        expect(await content('property="og:locale"'), "the shared language").toEqual([expectedOgLocale[lang]]);
        const otherLocales = languages
          .filter((other) => other.lang !== lang)
          .map((other) => expectedOgLocale[other.lang])
          .sort();
        expect((await content('property="og:locale:alternate"')).sort(), "the other shared languages").toEqual(otherLocales);

        expect(await content('name="twitter:card"'), "the X card style").toEqual(["summary_large_image"]);
        expect(await content('name="twitter:title"'), "the shared title on X").toEqual([pageTitle]);
        expect(await content('name="twitter:description"'), "the shared text on X").toEqual([text]);

        const picture = `${LIVE_SITE}/og.png`;
        expect(await content('property="og:image"'), "the shared picture").toEqual([picture]);
        expect(await content('property="og:image:width"'), "the shared picture's width").toEqual(["1200"]);
        expect(await content('property="og:image:height"'), "the shared picture's height").toEqual(["630"]);
        expect(await content('name="twitter:image"'), "the shared picture on X").toEqual([picture]);
        const picturePath = new URL(picture).pathname;
        const response = await request.get(picturePath);
        expect(response.status(), "the picture opens").toBe(200);
        expect(response.headers()["content-type"], "the picture's type").toBe("image/png");
        // The type comes from the file's name, so also check that the browser decodes it at 1200x630.
        const size = await page.evaluate(async (src) => {
          const image = new Image();
          image.src = src;
          return image.decode().then(
            () => ({ width: image.naturalWidth, height: image.naturalHeight }),
            () => null,
          );
        }, picturePath);
        expect(size, "the picture's decoded size").toEqual({ width: 1200, height: 630 });
      });

      test(`${address} shows its content with animations on`, async ({ page }) => {
        await page.goto(address);
        const animated = page.locator(animatedParts);
        const finished = await looks(animated);
        expect(finished.length, "animated parts of the page").toBeGreaterThan(0);
        await page.emulateMedia({ reducedMotion: "no-preference" }); // the other tests run with animations off
        for (const [i, part] of (await animated.all()).entries()) {
          await part.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
          expect(await part.evaluate((el) => getComputedStyle(el).animationName), `animation of part ${i + 1}`).not.toBe("none");
          await expect.poll(() => looks(part), { message: `animated part ${i + 1}` }).toEqual([finished[i]]);
          await expect(part, `animated part ${i + 1}`).toHaveCSS("opacity", "1");
        }
      });

      test(`${address} stops motion when reduced motion is requested`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto(address);
        await expect(page.locator("html"), "scroll behavior").toHaveCSS("scroll-behavior", "auto");
        for (const selector of animatedParts.split(", ")) {
          expect(await page.locator(selector).count(), `parts with ${selector}`).toBeGreaterThan(0);
        }
        const parts = page.locator(`${animatedParts}, .drift img`);
        for (const [i, part] of (await parts.all()).entries()) {
          await expect(part, `animation of part ${i + 1}`).toHaveCSS("animation-name", "none");
          await expect(part, `opacity of part ${i + 1}`).toHaveCSS("opacity", "1");
        }
        if (path === "") await expect(page.locator("main canvas"), "the camera walk over the top photo").toBeHidden();
      });

      test(`${address} prints every part without scrolling first`, async ({ page }) => {
        await page.goto(address);
        const parts = page.locator(path === "" ? animatedParts : ".reveal");
        const finished = await looks(parts);
        expect(finished.length, "parts that change on scroll").toBeGreaterThan(0);
        await page.emulateMedia({ reducedMotion: "no-preference", media: "print" }); // the other tests run with animations off
        await expect.poll(() => looks(parts), { message: "printed parts", timeout: 2_000 }).toEqual(finished);
        if (path !== "") return;
        // The moving picture can come out black on paper, so the photo under it is printed instead.
        const walk = page.locator("main canvas");
        await page.emulateMedia({ media: "screen" });
        await expect(walk, "the camera walk on screen").toBeVisible();
        await page.emulateMedia({ media: "print" });
        await expect(walk, "the camera walk on paper").toBeHidden();
      });

      test(`${address} keeps the header pinned and on top while scrolling`, async ({ page }) => {
        await page.goto(address);
        await page.evaluate(() => document.fonts.ready);

        const header = page.locator("header");
        const contact = page.locator("#contact");

        for (const [label, viewport] of [
          ["desktop", { width: 1280, height: 720 }],
          ["phone", { width: 390, height: 844 }],
        ] as const) {
          await page.setViewportSize(viewport);
          await expect(header, `header on ${label}`).toHaveCount(1);

          // Align #contact with the top of the viewport (ignoring scroll-padding-top)
          // so this relative isolate section sits directly behind the sticky header.
          await contact.evaluate((el) => {
            const top = el.getBoundingClientRect().top + window.scrollY;
            window.scrollTo({ top, behavior: "instant" });
          });

          expect(await page.evaluate(() => window.scrollY), `scroll position on ${label}`).toBeGreaterThan(0);

          const headerBox = await header.boundingBox();
          const contactBox = await contact.boundingBox();
          expect(headerBox, `header box on ${label}`).not.toBeNull();
          expect(contactBox, `contact box on ${label}`).not.toBeNull();
          expect(headerBox!.y, `header top on ${label}`).toBeCloseTo(0, 1);

          const controls =
            label === "desktop"
              ? [
                  header.getByRole("link", { name: "Taihue", exact: true }),
                  header.getByRole("link", { name: t.nav.quote, exact: true }),
                ]
              : [
                  header.getByRole("link", { name: "Taihue", exact: true }),
                  header.getByRole("button", { name: t.ui.menu, exact: true }),
                ];

          for (const control of controls) {
            await expect(control, `header control on ${label}`).toBeVisible();
            const controlBox = await control.boundingBox();
            expect(controlBox, `header control box on ${label}`).not.toBeNull();
            const x = controlBox!.x + controlBox!.width / 2;
            const y = controlBox!.y + controlBox!.height / 2;

            expect(contactBox!.y, `#contact top overlaps header control on ${label}`).toBeLessThanOrEqual(y);
            expect(contactBox!.y + contactBox!.height, `#contact bottom overlaps header control on ${label}`).toBeGreaterThanOrEqual(y);

            const hitInsideHeader = await header.evaluate(
              (el, [px, py]) => {
                const hit = document.elementFromPoint(px, py);
                return hit !== null && el.contains(hit);
              },
              [x, y] as const,
            );
            expect(hitInsideHeader, `elementFromPoint over header control resolves inside <header> on ${label}`).toBe(true);
          }
        }
      });
    }
  }

  test(`/${lang} loads and applies its language font`, async ({ page }) => {
    await page.goto(`/${lang}`);
    await expect(page.locator("html")).toHaveAttribute("lang", htmlLang);
    const fonts = await page.evaluate(async () => {
      document.body.getBoundingClientRect();
      await document.fonts.ready;
      const parseFamilies = (value: string) =>
        value
          .split(",")
          .map((part) => part.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      const htmlStyle = getComputedStyle(document.documentElement);
      const bodyStyle = getComputedStyle(document.body);
      return {
        thai: parseFamilies(htmlStyle.getPropertyValue("--font-thai")),
        sc: parseFamilies(htmlStyle.getPropertyValue("--font-sc")),
        applied: parseFamilies(htmlStyle.fontFamily),
        loaded: [
          ...new Set(
            [...document.fonts]
              .filter((face) => face.status === "loaded")
              .map((face) => face.family.trim().replace(/^["']|["']$/g, "")),
          ),
        ],
        bodyFontSize: parseFloat(bodyStyle.fontSize),
        bodyLineHeight: parseFloat(bodyStyle.lineHeight),
      };
    });

    expect(fonts.thai.length, "--font-thai on html").toBeGreaterThan(0);
    expect(fonts.sc.length, "--font-sc on html").toBeGreaterThan(0);
    expect(fonts.thai[0], "--font-thai and --font-sc are different fonts").not.toBe(fonts.sc[0]);

    const expected = lang === "zh" ? fonts.sc : fonts.thai;
    expect(fonts.applied.slice(0, expected.length), `html font-family starts with ${lang === "zh" ? "--font-sc" : "--font-thai"}`).toEqual(
      expected,
    );
    expect(fonts.loaded, `loaded faces in document.fonts include ${expected[0]}`).toContain(expected[0]);

    if (lang === "th") {
      expect(fonts.bodyFontSize, "body font-size on /th").toBeGreaterThan(0);
      expect(fonts.bodyLineHeight / fonts.bodyFontSize, "body line-height ratio on /th").toBeCloseTo(1.75, 2);
    }
  });

  test(`/${lang} pages show the current year in the footer, not the year of the build`, async ({ page }) => {
    // Two years, so at least one is not the year of the build, whenever that was.
    for (const year of [2027, 2028]) {
      await page.clock.setFixedTime(new Date(`${year}-06-01T12:00:00Z`));
      for (const { path } of pages) {
        await page.goto(`/${lang}${path}`);
        await expect(page.getByRole("contentinfo")).toContainText(`© ${year} ${t.companyName}`);
      }
    }
  });

  test.describe(`/${lang} without scripts`, () => {
    test.use({ javaScriptEnabled: false });

    test(`pages show the footer copyright year, company name and rights text`, async ({ page }) => {
      expect(t.companyName, "company name").toMatch(/\S/);
      expect(t.footer.rights, "footer rights text").toMatch(/\S/);
      const copyright = new RegExp(`© \\d{4} ${escapeRegExp(t.companyName)} ${escapeRegExp(t.footer.rights)}`);

      for (const { path } of pages) {
        const response = await page.goto(`/${lang}${path}`);
        expect(response?.status(), `/${lang}${path} opens`).toBe(200);
        const footer = page.getByRole("contentinfo");
        await expect(footer, `footer on /${lang}${path}`).toBeVisible();
        await expect(footer, `footer copyright on /${lang}${path}`).toContainText(copyright, { useInnerText: true });
      }
    });
  });

  test(`/${lang} pages name both language menus in their own language`, async ({ page }) => {
    for (const { path } of pages) {
      await page.goto(`/${lang}${path}`);
      await expect(page.getByRole("navigation", { name: t.ui.language, exact: true })).toHaveCount(2);
    }
  });

  test(`/${lang} names the main menu in its own language on computer and phone`, async ({ page }) => {
    await page.goto(`/${lang}`);
    const banner = page.getByRole("banner");
    const mainMenu = banner.getByRole("navigation", { name: t.ui.menu, exact: true });
    await expect(mainMenu, "the computer main menu").toHaveCount(1);

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(mainMenu, "the closed phone main menu").toHaveCount(0);
    const button = banner.getByRole("button", { name: t.ui.menu, exact: true });
    const panel = page.locator("#mobile-menu");
    // The button only reacts once the page's script has started, so press until it does.
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
      await expect(panel).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 5_000 });
    await expect(mainMenu, "the opened phone main menu").toHaveCount(1);
  });

  test(`/${lang} gives search engines the right company details`, async ({ page, request }) => {
    await page.goto(`/${lang}`);
    const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(scripts, "blocks of company details").toHaveLength(1);
    const company = JSON.parse(scripts[0]);
    expect(company["@type"]).toBe("Organization");
    expect(company.name, "the company name").toMatch(/\S/);
    expect(company.url, "the web address").toBe(LIVE_SITE);
    expect(company.email, "the contact email").toBe(CONTACT_EMAIL);
    expect(t.meta.description).toMatch(/\S/);
    expect(company.description, "the description").toBe(t.meta.description);

    const logo = new URL(company.logo);
    expect(logo.origin, "the logo's site").toBe(LIVE_SITE);
    // Only the path, so the logo comes from the local test server and not the live site.
    const response = await request.get(logo.pathname);
    expect(response.status(), "the logo opens").toBe(200);
    expect(response.headers()["content-type"], "the logo's type").toMatch(/^image\//);
  });

  test(`/${lang} leads to the quote and supplier pages`, async ({ page }) => {
    for (const target of [`/${lang}/quote`, `/${lang}/suppliers`]) {
      await page.goto(`/${lang}`);
      const link = page.locator(`a[href="${target}"]`).filter({ visible: true }).first();
      await expect(link, `a link to ${target}`).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(target);
    }
  });

  test(`/${lang} shows every service, reason and step`, async ({ page }) => {
    await page.goto(`/${lang}`);
    for (const [id, items] of [
      ["services", t.services.items],
      ["why", t.why.items],
      ["how", t.how.steps],
    ] as const) {
      expect(items.length, `texts for #${id}`).toBeGreaterThan(0);
      const section = page.locator(`#${id}`);
      const titles = section.locator("dt, h3");
      const descriptions = section.locator("dd, h3 + p");
      // A list of texts must match in number and order, so a missing or repeated item fails.
      await expect(titles, `titles in #${id}`).toHaveText(items.map((item) => item.title));
      await expect(descriptions, `descriptions in #${id}`).toHaveText(items.map((item) => item.desc));
      for (const part of [...(await titles.all()), ...(await descriptions.all())]) await expect(part).toBeVisible();
    }
  });

  test(`/${lang}/suppliers shows how we work with suppliers and what we need`, async ({ page }) => {
    await page.goto(`/${lang}/suppliers`);
    const p = t.supplierPage;
    for (const [name, heading, items] of [
      ["why", p.whyTitle, p.why],
      ["needs", p.needTitle, p.needs],
    ] as const) {
      expect(heading, `heading for ${name}`).toMatch(/\S/);
      expect(items.length, `texts for ${name}`).toBeGreaterThan(0);
      const section = page
        .getByRole("main")
        .locator("section", { has: page.getByRole("heading", { level: 2, name: heading, exact: true }) });
      await expect(section, `${name} section`).toHaveCount(1);
      await expect(section.getByRole("heading", { level: 2, name: heading, exact: true }), `${name} heading`).toBeVisible();
      const titles = section.locator("dt, h3");
      const descriptions = section.locator("dd, h3 + p");
      // A list of texts must match in number and order, so a missing or repeated item fails.
      await expect(titles, `titles in ${name}`).toHaveText(items.map((item) => item.title));
      await expect(descriptions, `descriptions in ${name}`).toHaveText(items.map((item) => item.desc));
      for (const part of [...(await titles.all()), ...(await descriptions.all())]) await expect(part).toBeVisible();
    }
  });

  test(`/${lang}/quote shows every step and the text beside the form`, async ({ page }) => {
    await page.goto(`/${lang}/quote`);
    expect(t.how.steps.length, "steps").toBeGreaterThan(0);
    expect(t.quote.points.length, "points beside the form").toBeGreaterThan(0);
    for (const [id, selector, texts] of [
      ["how", "h2, h3, h3 + p", [t.quotePage.howTitle, ...t.how.steps.flatMap((step) => [step.title, step.desc])]],
      ["form", "h2, h2 + p, li", [t.quote.title, t.quote.lead, ...t.quote.points]],
    ] as const) {
      for (const text of texts) expect(text, `text for #${id}`).toMatch(/\S/);
      const parts = page.getByRole("main").locator(`#${id}`).locator(selector);
      // A list of texts must match in number and order, so a missing or repeated item fails.
      await expect(parts, `texts in #${id}`).toHaveText(texts);
      for (const part of await parts.all()) await expect(part).toBeVisible();
    }
  });

  for (const path of ["", "/quote"]) {
    test(`/${lang}${path} stops the step connector line at the final step on phones`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${lang}${path}`);
      await page.evaluate(() => document.fonts.ready);

      const list = page.locator("#how ol");
      const circles = list.locator(':scope > li > span:not([aria-hidden="true"])');
      await expect(circles, "numbered step circles").toHaveText(t.how.steps.map((_, i) => String(i + 1)));

      const measure = () =>
        list.evaluate((ol) => {
          const circleRects = [...ol.querySelectorAll(':scope > li > span:not([aria-hidden="true"])')].map((el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
          });
          const connectors = [...ol.querySelectorAll('[aria-hidden="true"]')]
            .filter((el) => {
              const style = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return style.display !== "none" && style.visibility !== "hidden" && r.width > 0 && r.height > 0;
            })
            .map((el) => {
              const r = el.getBoundingClientRect();
              return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
            });
          return { circleRects, connectors };
        });

      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 800 });
        const { circleRects, connectors } = await measure();
        const lastCircle = circleRects[circleRects.length - 1];

        expect(connectors.length, `visible step connectors at ${width}px`).toBeGreaterThan(0);
        for (const [i, connector] of connectors.entries()) {
          expect(
            connector.bottom,
            `connector ${i + 1} bottom does not extend below the last step circle at ${width}px`,
          ).toBeLessThanOrEqual(lastCircle.bottom + 0.5);
        }

        for (let i = 0; i < circleRects.length - 1; i++) {
          const from = circleRects[i];
          const to = circleRects[i + 1];
          const bridges = connectors.some((c) => c.top <= from.bottom + 0.5 && c.bottom >= to.top - 0.5);
          expect(bridges, `a connector links step ${i + 1} to step ${i + 2} at ${width}px`).toBe(true);
        }
      }

      await page.setViewportSize({ width: 1280, height: 800 });
      const desktop = await measure();
      const firstCircle = desktop.circleRects[0];
      const lastCircle = desktop.circleRects[desktop.circleRects.length - 1];
      expect(desktop.connectors, "desktop shows only the single horizontal step connector").toHaveLength(1);
      expect(desktop.connectors[0].height, "desktop connector is a horizontal line").toBeLessThanOrEqual(2);
      expect(desktop.connectors[0].left, "desktop connector starts inside the first circle").toBeGreaterThanOrEqual(firstCircle.left);
      expect(desktop.connectors[0].left, "desktop connector starts inside the first circle").toBeLessThanOrEqual(firstCircle.right);
      expect(desktop.connectors[0].right, "desktop connector ends inside the last circle").toBeGreaterThanOrEqual(lastCircle.left);
      expect(desktop.connectors[0].right, "desktop connector ends inside the last circle").toBeLessThanOrEqual(lastCircle.right);
    });
  }

  test(`/${lang} main buttons open the right form`, async ({ page }) => {
    await page.goto(`/${lang}`);
    const main = page.getByRole("main");
    const footer = page.getByRole("contentinfo");
    const named = (area: typeof main, name: string) => area.getByRole("link", { name, exact: true });

    // The top button and the one further down may share a label, so check them together.
    const quoteButtons = named(main, t.hero.primary).or(named(main, t.choose.button));
    await expect(quoteButtons).toHaveCount(2);
    for (const button of await quoteButtons.all()) await expect(button).toHaveAttribute("href", `/${lang}/quote#form`);
    await expect(named(main, t.choose.supplierLink)).toHaveAttribute("href", `/${lang}/suppliers`);

    // The footer menu can use the same labels, so look only at the buttons outside it.
    const footerButtons = footer.locator("a:not(nav a)");
    await expect(footerButtons.and(named(footer, t.hero.primary))).toHaveAttribute("href", `/${lang}/quote`);
    await expect(footerButtons.and(named(footer, t.hero.secondary))).toHaveAttribute("href", `/${lang}/suppliers`);
  });

  test(`/${lang} supplier link in #start is easy to tap on phones`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`/${lang}`);
    await page.evaluate(() => document.fonts.ready);

    const link = page.locator("#start").getByRole("link", { name: t.choose.supplierLink, exact: true });

    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(link, `supplier link at ${width}px`).toBeVisible();
      await expect(link, `supplier link address at ${width}px`).toHaveAttribute("href", `/${lang}/suppliers`);
      await link.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

      const box = await link.boundingBox();
      expect(box, `supplier link box at ${width}px`).not.toBeNull();
      expect(box!.width, `supplier link width at ${width}px`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `supplier link height at ${width}px`).toBeGreaterThanOrEqual(44);
      expect(box!.x, `supplier link left edge at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `supplier link right edge at ${width}px`).toBeLessThanOrEqual(width);
      expect(box!.y, `supplier link top edge at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, `supplier link bottom edge at ${width}px`).toBeLessThanOrEqual(800);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width at ${width}px`).toBeLessThanOrEqual(width);
    }
  });

  test(`/${lang} top button lands on the quote form`, async ({ page }) => {
    await page.goto(`/${lang}`);
    await page.getByRole("main").getByRole("link", { name: t.hero.primary, exact: true }).first().click();
    await expect(page).toHaveURL(`/${lang}/quote#form`);
    const section = page.locator("#form");
    await expect(section).toBeInViewport();
    await expect(section.getByRole("heading", { name: t.quote.title, exact: true })).toBeInViewport();
    await expect(section.locator("form")).toBeVisible();
  });

  for (const [path, label] of [
    ["/quote", t.quotePage.toForm],
    ["/suppliers", t.supplierPage.toForm],
  ]) {
    test(`/${lang}${path} top button jumps to the form`, async ({ page }) => {
      await page.goto(`/${lang}${path}`);
      await page.getByRole("main").getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(`/${lang}${path}#form`);
      const section = page.locator("#form");
      await expect(section).toBeInViewport();
      await expect(section.locator("form")).toBeVisible();
    });
  }

  for (const [path, submit] of [
    ["/quote", t.quote.submit],
    ["/suppliers", t.supplier.submit],
  ] as const) {
    test(`/${lang}${path} shows keyboard focus outlines in high contrast mode`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.emulateMedia({ forcedColors: "active" });
      await page.goto(`/${lang}${path}`);

      const controls: [string, Locator][] = [
        ["phone menu button", page.getByRole("banner").getByRole("button", { name: t.ui.menu, exact: true })],
        ["company field", page.locator("form [name=company]")],
        ["message field", page.locator("form textarea").first()],
        ["send button", page.getByRole("button", { name: submit, exact: true })],
      ];

      for (const [name, control] of controls) {
        await tabTo(page, control);
        await expect(control, `${name} is focused`).toBeFocused();

        await page.emulateMedia({ forcedColors: "active" });
        const forced = await control.evaluate((el) => {
          const style = getComputedStyle(el);
          return { outlineStyle: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth) };
        });
        expect(forced.outlineStyle, `${name} outline style in forced-colors mode`).not.toBe("none");
        expect(forced.outlineWidth, `${name} outline width in forced-colors mode`).toBeGreaterThan(0);

        await page.emulateMedia({ forcedColors: "none" });
        const normalStyle = await control.evaluate((el) => getComputedStyle(el).outlineStyle);
        expect(normalStyle, `${name} outline style outside forced-colors mode`).toBe("none");
      }
    });
  }

  test(`/${lang} jumped sections clear the sticky header`, async ({ page }) => {
    const jumps = [
      { path: "", trigger: () => page.getByRole("banner").getByRole("link", { name: t.nav.services, exact: true }), anchor: "services" },
      { path: "/quote", trigger: () => page.getByRole("main").getByRole("link", { name: t.quotePage.toForm, exact: true }), anchor: "form" },
      { path: "/suppliers", trigger: () => page.getByRole("main").getByRole("link", { name: t.supplierPage.toForm, exact: true }), anchor: "form" },
    ];

    for (const { path, trigger, anchor } of jumps) {
      await page.goto(`/${lang}${path}`);
      await page.evaluate(() => document.fonts.ready);
      await trigger().click();
      await expect(page).toHaveURL(`/${lang}${path}#${anchor}`);
      await expect.poll(() => page.evaluate(() => window.scrollY), { message: `page scrolled to #${anchor} on /${lang}${path}` }).toBeGreaterThan(0);

      const rects = await page.evaluate((id) => {
        const header = document.querySelector("header");
        const target = document.getElementById(id);
        if (!header || !target) return null;
        return {
          headerBottom: header.getBoundingClientRect().bottom,
          targetTop: target.getBoundingClientRect().top,
        };
      }, anchor);
      expect(rects, `header and #${anchor} on /${lang}${path}`).not.toBeNull();
      expect(rects!.headerBottom, `<header> bottom on /${lang}${path}`).toBeGreaterThan(0);
      expect(rects!.targetTop, `#${anchor} top clears <header> bottom on /${lang}${path}`).toBeGreaterThanOrEqual(rects!.headerBottom);
    }
  });

  test(`/${lang}/thanks shows the confirmation text, email link and links back home`, async ({ page }) => {
    await page.goto(`/${lang}/thanks`);
    const main = page.getByRole("main");

    expect(t.thanks.body, "the confirmation text").toMatch(/\S/);
    const body = main.getByText(t.thanks.body);
    await expect(body, "the confirmation text").toBeVisible();
    await expect(body, "the confirmation text").toContainText(t.thanks.body);

    const email = main.locator(`a[href="mailto:${CONTACT_EMAIL}"]`);
    await expect(email, "the urgent contact email in main").toBeVisible();
    await expect(email, "the urgent contact email in main").toHaveText(CONTACT_EMAIL);

    expect(t.thanks.back, "the back to home link label").toMatch(/\S/);
    const back = main.getByRole("link", { name: t.thanks.back, exact: true });
    await expect(back, "the back to home link").toBeVisible();
    await expect(back, "the back to home link").toHaveAttribute("href", `/${lang}`);
    await back.click();
    await expect(page).toHaveURL(`/${lang}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.hero.title);
  });

  test(`/${lang}/thanks email link is easy to tap on phones`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`/${lang}/thanks`);
    await page.evaluate(() => document.fonts.ready);

    const email = page.getByRole("main").locator(`a[href="mailto:${CONTACT_EMAIL}"]`);

    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(email, `thank-you email link at ${width}px`).toBeVisible();
      await expect(email, `thank-you email link text at ${width}px`).toHaveText(CONTACT_EMAIL);
      await email.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

      const box = await email.boundingBox();
      expect(box, `thank-you email link box at ${width}px`).not.toBeNull();
      expect(box!.width, `thank-you email link width at ${width}px`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `thank-you email link height at ${width}px`).toBeGreaterThanOrEqual(44);
      expect(box!.x, `thank-you email link left edge at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `thank-you email link right edge at ${width}px`).toBeLessThanOrEqual(width);
      expect(box!.y, `thank-you email link top edge at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, `thank-you email link bottom edge at ${width}px`).toBeLessThanOrEqual(800);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width at ${width}px`).toBeLessThanOrEqual(width);
    }
  });

  test(`/${lang}/thanks uses the simple header at desktop, tablet and phone widths`, async ({ page }) => {
    await page.goto(`/${lang}/thanks`);
    const header = page.getByRole("banner");
    const logo = header.getByRole("link", { name: "Taihue", exact: true });
    const langSwitcher = header.getByRole("navigation", { name: t.ui.language, exact: true });
    const mainMenu = header.getByRole("navigation", { name: t.ui.menu, exact: true });
    const quoteCta = header.getByRole("link", { name: t.nav.quote, exact: true });
    const menuButton = header.getByRole("button", { name: t.ui.menu, exact: true });

    for (const [label, viewport] of [
      ["desktop", { width: 1280, height: 720 }],
      ["tablet", { width: 768, height: 1024 }],
      ["phone", { width: 390, height: 844 }],
    ] as const) {
      await page.setViewportSize(viewport);
      await expect(header, `header on ${label}`).toHaveCount(1);
      await expect(logo, `logo link on ${label}`).toBeVisible();
      await expect(logo, `logo link address on ${label}`).toHaveAttribute("href", `/${lang}`);
      await expect(langSwitcher, `language switcher on ${label}`).toBeVisible();
      await expect(langSwitcher.getByRole("link"), `language switcher links on ${label}`).toHaveCount(languages.length);

      await expect(mainMenu, `main menu navigation on ${label}`).toHaveCount(0);
      await expect(header.locator("nav"), `navigation landmarks in header on ${label}`).toHaveCount(1);
      await expect(quoteCta, `tablet quote CTA on ${label}`).toHaveCount(0);
      await expect(header.locator(`a[href="/${lang}/quote"]`), `quote links in header on ${label}`).toHaveCount(0);
      await expect(menuButton, `phone menu button on ${label}`).toHaveCount(0);
      await expect(header.locator("button"), `buttons in header on ${label}`).toHaveCount(0);
      await expect(header.locator("a"), `links in header on ${label}`).toHaveCount(1 + languages.length);
    }
  });

  for (const { path, name } of [
    { path: "", name: t.nav.home },
    { path: "/quote", name: t.nav.quote },
    { path: "/suppliers", name: t.nav.suppliers },
  ]) {
    test(`/${lang}${path} computer menu has the right links and marks the page that is open`, async ({ page }) => {
      await page.goto(`/${lang}${path}`);
      const banner = page.getByRole("banner");
      // Finding links by role skips hidden ones, such as the quote button for tablets.
      for (const [label, href] of [
        [t.nav.home, `/${lang}`],
        [t.nav.services, `/${lang}#services`],
        [t.nav.quote, `/${lang}/quote`],
        [t.nav.suppliers, `/${lang}/suppliers`],
        [t.nav.contact, `/${lang}${path}#contact`],
      ]) {
        await expect(banner.getByRole("link", { name: label, exact: true }), `the menu link "${label}"`).toHaveAttribute("href", href);
      }

      // The language menu marks its own link; its links have hreflang.
      const current = banner.locator('a[aria-current="page"]:not([hreflang])').filter({ visible: true });
      await expect(current).toHaveCount(1);
      await expect(current).toHaveText(name);
    });
  }

  for (const path of ["/quote", "/suppliers", "/thanks"]) {
    test(`/${lang}${path} header logo returns visitors home`, async ({ page }) => {
      await page.goto(`/${lang}${path}`);
      const logo = page.getByRole("banner").getByRole("link", { name: "Taihue", exact: true });
      await expect(logo, "the header logo link").toBeVisible();
      await expect(logo, "the header logo link").toHaveAttribute("href", `/${lang}`);
      await logo.click();
      await expect(page).toHaveURL(`/${lang}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.hero.title);
    });
  }

  for (const { path } of pages) {
    test(`/${lang}${path} footer menu has the right links`, async ({ page }) => {
      await page.goto(`/${lang}${path}`);
      const menu = page.getByRole("contentinfo").getByRole("navigation", { name: t.ui.explore, exact: true });
      const links = [
        [t.nav.home, `/${lang}`],
        [t.nav.services, `/${lang}#services`],
        [t.nav.quote, `/${lang}/quote`],
        [t.nav.suppliers, `/${lang}/suppliers`],
        // The thanks page has no contact section, so its link leads to the one on the home page.
        [t.nav.contact, `/${lang}${path === "/thanks" ? "" : path}#contact`],
      ];
      await expect(menu.getByRole("link")).toHaveCount(links.length);
      for (const [label, href] of links) {
        await expect(menu.getByRole("link", { name: label, exact: true }), `the footer menu link "${label}"`).toHaveAttribute("href", href);
      }
    });

    test(`/${lang}${path} header logo link is easy to tap on phones`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${lang}${path}`);
      await page.evaluate(() => document.fonts.ready);

      const banner = page.getByRole("banner");
      const headerRow = banner.locator(":scope > div");
      const logo = banner.getByRole("link", { name: "Taihue", exact: true });

      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(logo, `header logo link at ${width}px`).toBeVisible();

        const box = await logo.boundingBox();
        const contentArea = await headerRow.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            left: rect.left + parseFloat(style.paddingLeft),
            right: rect.right - parseFloat(style.paddingRight),
            top: rect.top + parseFloat(style.paddingTop),
            bottom: rect.bottom - parseFloat(style.paddingBottom),
          };
        });

        expect(box, `header logo link box at ${width}px`).not.toBeNull();
        expect(box!.width, `header logo link width at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box!.height, `header logo link height at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box!.x, `header logo link left edge at ${width}px`).toBeGreaterThanOrEqual(contentArea.left - 0.5);
        expect(box!.x + box!.width, `header logo link right edge at ${width}px`).toBeLessThanOrEqual(contentArea.right + 0.5);
        expect(box!.y, `header logo link top edge at ${width}px`).toBeGreaterThanOrEqual(contentArea.top);
        expect(box!.y + box!.height, `header logo link bottom edge at ${width}px`).toBeLessThanOrEqual(contentArea.bottom);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width at ${width}px`).toBeLessThanOrEqual(width);
      }
    });

    test(`/${lang}${path} footer links are easy to tap on phones`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${lang}${path}`);
      await page.evaluate(() => document.fonts.ready);

      const footer = page.getByRole("contentinfo");
      const navLinks = footer.getByRole("navigation", { name: t.ui.explore, exact: true }).getByRole("link");
      const emailLink = footer.locator(`a[href="mailto:${CONTACT_EMAIL}"]`);
      const actionLinks = footer.locator('a:not(nav a):not([href^="mailto:"])');

      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(navLinks, `footer menu links at ${width}px`).toHaveCount(5);
        await expect(emailLink, `footer email link at ${width}px`).toHaveCount(1);
        await expect(actionLinks, `footer action links at ${width}px`).toHaveCount(2);

        for (const link of [...(await navLinks.all()), emailLink, ...(await actionLinks.all())]) {
          const label = ((await link.textContent()) ?? "").trim();
          const box = await link.boundingBox();
          expect(box, `footer link "${label}" box at ${width}px`).not.toBeNull();
          expect(box!.width, `footer link "${label}" width at ${width}px`).toBeGreaterThanOrEqual(44);
          expect(box!.height, `footer link "${label}" height at ${width}px`).toBeGreaterThanOrEqual(44);
          expect(box!.x, `footer link "${label}" left edge at ${width}px`).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width, `footer link "${label}" right edge at ${width}px`).toBeLessThanOrEqual(width);
        }
      }
    });
  }

  for (const { path } of pages.filter((p) => p.public)) {
    test(`/${lang}${path} laptop header shows the desktop menu on one row and hides the phone menu`, async ({ page }) => {
      await page.setViewportSize({ width: 1024, height: 768 });
      await page.goto(`/${lang}${path}`);
      await page.evaluate(() => document.fonts.ready);

      const banner = page.getByRole("banner");
      const mainMenu = banner.getByRole("navigation", { name: t.ui.menu, exact: true });
      const langMenu = banner.getByRole("navigation", { name: t.ui.language, exact: true });
      const logo = banner.getByRole("link", { name: "Taihue", exact: true });
      const menuButton = banner.getByRole("button", { name: t.ui.menu, exact: true });
      const tabletQuoteCta = banner.locator(`a[href="/${lang}/quote"]:not(nav a)`);
      const expectedLinks = [
        [t.nav.home, `/${lang}`],
        [t.nav.services, `/${lang}#services`],
        [t.nav.quote, `/${lang}/quote`],
        [t.nav.suppliers, `/${lang}/suppliers`],
        [t.nav.contact, `/${lang}${path}#contact`],
      ] as const;

      for (const [width, height] of [
        [1024, 768],
        [1280, 720],
      ] as const) {
        await page.setViewportSize({ width, height });

        await expect(mainMenu, `desktop menu at ${width}x${height}`).toBeVisible();
        await expect(menuButton, `phone menu button at ${width}x${height}`).toBeHidden();
        await expect(tabletQuoteCta, `tablet quote CTA at ${width}x${height}`).toBeHidden();
        await expect(banner.getByRole("link", { name: t.nav.quote, exact: true }), `visible quote links by role at ${width}x${height}`).toHaveCount(1);
        await expect(
          banner.locator(`a[href="/${lang}/quote"]:not([hreflang])`).filter({ visible: true }),
          `visible quote links in banner at ${width}x${height}`,
        ).toHaveCount(1);

        const navLinks = mainMenu.getByRole("link");
        await expect(navLinks, `desktop menu links at ${width}x${height}`).toHaveCount(expectedLinks.length);
        for (const [label, href] of expectedLinks) {
          const link = mainMenu.getByRole("link", { name: label, exact: true });
          await expect(link, `desktop menu link "${label}" at ${width}x${height}`).toBeVisible();
          await expect(link, `desktop menu link "${label}" address at ${width}x${height}`).toHaveAttribute("href", href);
        }

        const bannerBox = await banner.boundingBox();
        const logoBox = await logo.boundingBox();
        const navBox = await mainMenu.boundingBox();
        const langBox = await langMenu.boundingBox();
        expect(bannerBox && logoBox && navBox && langBox, `visible header parts at ${width}x${height}`).toBeTruthy();

        for (const [name, box] of [
          ["logo", logoBox!],
          ["desktop menu", navBox!],
          ["language menu", langBox!],
        ] as const) {
          expect(box.x, `${name} left edge at ${width}x${height}`).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, `${name} right edge at ${width}x${height}`).toBeLessThanOrEqual(width);
          expect(box.y, `${name} top edge at ${width}x${height}`).toBeGreaterThanOrEqual(bannerBox!.y);
          expect(box.y + box.height, `${name} bottom edge at ${width}x${height}`).toBeLessThanOrEqual(bannerBox!.y + bannerBox!.height);
        }
        expect(logoBox!.x + logoBox!.width, `logo sits left of desktop menu at ${width}x${height}`).toBeLessThanOrEqual(navBox!.x);
        expect(navBox!.x + navBox!.width, `desktop menu sits left of language menu at ${width}x${height}`).toBeLessThanOrEqual(langBox!.x);

        const linkMetrics = await navLinks.evaluateAll((anchors) =>
          anchors.map((a) => {
            const rect = a.getBoundingClientRect();
            const style = getComputedStyle(a);
            const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
            const contentHeight =
              rect.height -
              parseFloat(style.paddingTop) -
              parseFloat(style.paddingBottom) -
              parseFloat(style.borderTopWidth) -
              parseFloat(style.borderBottomWidth);
            return {
              label: (a.textContent ?? "").trim(),
              left: rect.left,
              right: rect.right,
              top: rect.top,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
              centerY: rect.top + rect.height / 2,
              lines: contentHeight / lineHeight,
            };
          }),
        );

        expect(linkMetrics, `desktop nav link count at ${width}x${height}`).toHaveLength(expectedLinks.length);
        const centers = linkMetrics.map((link) => link.centerY);
        expect(Math.max(...centers) - Math.min(...centers), `desktop nav links share one row at ${width}x${height}`).toBeLessThanOrEqual(2);

        for (const link of linkMetrics) {
          expect(link.width, `desktop nav link "${link.label}" width at ${width}x${height}`).toBeGreaterThan(0);
          expect(link.height, `desktop nav link "${link.label}" height at ${width}x${height}`).toBeGreaterThan(0);
          expect(link.lines, `desktop nav link "${link.label}" stays on one line at ${width}x${height}`).toBeLessThan(1.5);
          expect(link.left, `desktop nav link "${link.label}" left edge at ${width}x${height}`).toBeGreaterThanOrEqual(0);
          expect(link.right, `desktop nav link "${link.label}" right edge at ${width}x${height}`).toBeLessThanOrEqual(width);
          expect(link.top, `desktop nav link "${link.label}" top edge fits inside header at ${width}x${height}`).toBeGreaterThanOrEqual(bannerBox!.y);
          expect(link.bottom, `desktop nav link "${link.label}" bottom edge fits inside header at ${width}x${height}`).toBeLessThanOrEqual(
            bannerBox!.y + bannerBox!.height,
          );
        }

        for (let i = 0; i < linkMetrics.length - 1; i++) {
          const current = linkMetrics[i];
          const next = linkMetrics[i + 1];
          expect(current.left, `"${current.label}" sits left of "${next.label}" at ${width}x${height}`).toBeLessThan(next.left);
          expect(current.right, `"${current.label}" does not overlap "${next.label}" at ${width}x${height}`).toBeLessThanOrEqual(next.left);
        }

        expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width at ${width}x${height}`).toBeLessThanOrEqual(width);
      }
    });
  }

  for (const [width, height] of [
    [640, 900],
    [768, 1024],
  ] as const) {
    test(`/${lang} tablet header shows the quote button on one row and opens the quote page at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/${lang}`);
      await page.evaluate(() => document.fonts.ready);

      const banner = page.getByRole("banner");
      const menuButton = banner.getByRole("button", { name: t.ui.menu, exact: true });
      await expect(menuButton, "the menu button at tablet width").toBeVisible();
      await expect(banner.getByRole("link", { name: t.nav.services, exact: true }), "the desktop menu is hidden on tablets").toHaveCount(0);

      const quoteButton = banner.getByRole("link", { name: t.nav.quote, exact: true });
      await expect(quoteButton, "the tablet quote button").toHaveCount(1);
      await expect(quoteButton, "the tablet quote button").toBeVisible();
      await expect(quoteButton, "the tablet quote button address").toHaveAttribute("href", `/${lang}/quote`);

      const bannerBox = await banner.boundingBox();
      const logoBox = await banner.getByRole("link", { name: "Taihue", exact: true }).boundingBox();
      const langBox = await banner.getByRole("navigation", { name: t.ui.language, exact: true }).boundingBox();
      const quoteBox = await quoteButton.boundingBox();
      const menuBox = await menuButton.boundingBox();
      expect(bannerBox && logoBox && langBox && quoteBox && menuBox, "visible header parts").toBeTruthy();

      for (const [name, box] of [
        ["logo", logoBox!],
        ["language menu", langBox!],
        ["tablet quote button", quoteBox!],
        ["menu button", menuBox!],
      ] as const) {
        expect(box.x, `${name} left edge`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${name} right edge`).toBeLessThanOrEqual(width);
        expect(box.y, `${name} top edge`).toBeGreaterThanOrEqual(bannerBox!.y);
        expect(box.y + box.height, `${name} bottom edge`).toBeLessThanOrEqual(bannerBox!.y + bannerBox!.height);
      }
      expect(logoBox!.x + logoBox!.width, "logo sits left of language menu").toBeLessThanOrEqual(langBox!.x);
      expect(langBox!.x + langBox!.width, "language menu sits left of quote button").toBeLessThanOrEqual(quoteBox!.x);
      expect(quoteBox!.x + quoteBox!.width, "quote button sits left of menu button").toBeLessThanOrEqual(menuBox!.x);

      const quoteLines = await quoteButton.evaluate((el) => {
        const style = getComputedStyle(el);
        const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
        const contentHeight =
          el.getBoundingClientRect().height -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom) -
          parseFloat(style.borderTopWidth) -
          parseFloat(style.borderBottomWidth);
        return contentHeight / lineHeight;
      });
      expect(quoteLines, "tablet quote button stays on one line").toBeLessThan(1.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), "page width").toBeLessThanOrEqual(width);

      await quoteButton.click();
      await expect(page).toHaveURL(`/${lang}/quote`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.quotePage.title);
    });
  }

  for (const width of [320, 344]) {
    test(`/${lang} language menu stays on one line on a ${width}px wide phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(`/${lang}`);
      await page.evaluate(() => document.fonts.ready);

      const banner = page.getByRole("banner");
      const links = banner.locator("a[hreflang]");
      await expect(links).toHaveCount(3);

      const layout = await banner.evaluate((header) => {
        const headerRect = header.getBoundingClientRect();
        const linkMetrics = [...header.querySelectorAll("a[hreflang]")].map((a) => {
          const rect = a.getBoundingClientRect();
          const style = getComputedStyle(a);
          const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
          const contentHeight =
            rect.height -
            parseFloat(style.paddingTop) -
            parseFloat(style.paddingBottom) -
            parseFloat(style.borderTopWidth) -
            parseFloat(style.borderBottomWidth);
          const range = document.createRange();
          range.selectNodeContents(a);
          const textRects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
          const textTopSpread =
            textRects.length > 0 ? Math.max(...textRects.map((r) => r.top)) - Math.min(...textRects.map((r) => r.top)) : 0;
          return {
            label: (a.textContent ?? "").trim(),
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
            lines: contentHeight / lineHeight,
            textRectCount: textRects.length,
            textLineSpread: textTopSpread / lineHeight,
          };
        });
        return {
          header: {
            top: headerRect.top,
            bottom: headerRect.bottom,
            height: headerRect.height,
          },
          links: linkMetrics,
        };
      });

      expect(layout.links, "three header language links").toHaveLength(3);
      expect(layout.header.height, "header height").toBeGreaterThan(0);

      const tops = layout.links.map((link) => link.top);
      expect(Math.max(...tops) - Math.min(...tops), "language links share the same top coordinate").toBeLessThanOrEqual(1);

      for (const link of layout.links) {
        expect(link.width, `language link "${link.label}" width`).toBeGreaterThan(0);
        expect(link.height, `language link "${link.label}" height`).toBeGreaterThan(0);
        expect(link.lines, `language link "${link.label}" stays on one line`).toBeLessThan(1.5);
        expect(link.textRectCount, `language link "${link.label}" text is rendered`).toBeGreaterThan(0);
        expect(link.textLineSpread, `language link "${link.label}" text stays on one line`).toBeLessThan(0.5);
        expect(link.top, `language link "${link.label}" top edge fits inside header`).toBeGreaterThanOrEqual(layout.header.top);
        expect(link.bottom, `language link "${link.label}" bottom edge fits inside header`).toBeLessThanOrEqual(layout.header.bottom);
      }

      for (let i = 0; i < layout.links.length - 1; i++) {
        const current = layout.links[i];
        const next = layout.links[i + 1];
        expect(current.left, `"${current.label}" sits left of "${next.label}"`).toBeLessThan(next.left);
        expect(current.right, `"${current.label}" does not overlap "${next.label}"`).toBeLessThanOrEqual(next.left);
      }

      expect(await page.evaluate(() => document.documentElement.scrollWidth), "page width").toBeLessThanOrEqual(width);
    });
  }

  test(`/${lang} phone menu closes with the menu button`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/${lang}`);
    const button = page.getByRole("button", { name: t.ui.menu, exact: true });
    const menu = page.locator("#mobile-menu");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toHaveCount(0);
    // The button only reacts once the page's script has started, so press until it does.
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
      await expect(menu).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 5_000 });

    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(menu).toBeVisible();

    await button.click();
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-expanded", "false");
  });

  test(`/${lang} phone menu scrolls to its quote button on a phone held sideways`, async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 280 });
    await page.goto(`/${lang}`);
    const button = page.getByRole("button", { name: t.ui.menu, exact: true });
    const menu = page.locator("#mobile-menu");
    // The button only reacts once the page's script has started, so press until it does.
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
      await expect(menu).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 5_000 });

    // Scroll as a visitor does, over the menu; Playwright's own click would scroll in ways a finger can't.
    await page.mouse.move(284, 150);
    await page.mouse.wheel(0, 400);
    const quote = menu.getByRole("link", { name: t.nav.quote, exact: true });
    await expect(quote, "the whole quote button is on the screen").toBeInViewport({ ratio: 1 });
    await quote.click();
    await expect(page).toHaveURL(`/${lang}/quote`);
  });

  test(`/${lang}/quote phone menu closes with Escape`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/${lang}/quote`);
    const button = page.getByRole("button", { name: t.ui.menu, exact: true });
    const menu = page.locator("#mobile-menu");
    // The button only reacts once the page's script has started, so press until it does.
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
      await expect(menu).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 5_000 });

    await page.keyboard.press("Tab");
    await expect(menu.getByRole("link").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();
  });

  test(`/${lang} top bar is solid white on every page`, async ({ page }) => {
    for (const { path } of pages) {
      await page.goto(`/${lang}${path}`);
      await expect(page.getByRole("banner"), `the top bar on /${lang}${path}`).toHaveCSS("background-color", "rgb(255, 255, 255)");
    }
  });

  test(`/${lang} phone menu closes when Tab leaves it`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/${lang}`);
    const button = page.getByRole("button", { name: t.ui.menu, exact: true });
    const menu = page.locator("#mobile-menu");
    // The button only reacts once the page's script has started, so press until it does.
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
      await expect(menu).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 5_000 });

    const menuLinks = menu.getByRole("link");
    const count = await menuLinks.count();
    expect(count).toBeGreaterThan(0);

    for (let i = 0; i < count; i++) {
      await page.keyboard.press("Tab");
      await expect(menuLinks.nth(i)).toBeFocused();
      await expect(menu).toBeVisible();
    }

    await page.keyboard.press("Tab");
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("main").getByRole("link").first()).toBeFocused();

    // Opening again and pressing Shift+Tab from the menu button also closes the menu.
    await button.click();
    await expect(menu).toBeVisible();
    await expect(button).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("banner").locator("a[hreflang]").last()).toBeFocused();
  });

  for (const address of [`/${lang}`, `/${lang}/quote`, `/${lang}/suppliers`]) {
    test(`${address} phone menu marks the page that is open`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(address);
      const button = page.getByRole("button", { name: t.ui.menu, exact: true });
      const menu = page.locator("#mobile-menu");
      // The button only reacts once the page's script has started, so press until it does.
      await expect(async () => {
        if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
        await expect(menu).toBeVisible({ timeout: 500 });
      }).toPass({ timeout: 5_000 });

      const current = menu.locator('a[aria-current="page"]');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute("href", address);
    });
  }

  for (const { path } of pages.filter((p) => p.public)) {
    test(`/${lang}${path} phone menu button is easy to tap and fits inside the header`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${lang}${path}`);
      await page.evaluate(() => document.fonts.ready);

      const banner = page.getByRole("banner");
      const headerRow = banner.locator(":scope > div");
      const button = banner.getByRole("button", { name: t.ui.menu, exact: true });

      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(button, `phone menu button at ${width}px`).toBeVisible();

        const box = await button.boundingBox();
        const contentArea = await headerRow.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            left: rect.left + parseFloat(style.paddingLeft),
            right: rect.right - parseFloat(style.paddingRight),
            top: rect.top + parseFloat(style.paddingTop),
            bottom: rect.bottom - parseFloat(style.paddingBottom),
          };
        });

        expect(box, `phone menu button box at ${width}px`).not.toBeNull();
        expect(box!.width, `phone menu button width at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box!.height, `phone menu button height at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box!.x, `phone menu button left edge at ${width}px`).toBeGreaterThanOrEqual(contentArea.left);
        expect(box!.x + box!.width, `phone menu button right edge at ${width}px`).toBeLessThanOrEqual(contentArea.right + 0.5);
        expect(box!.y, `phone menu button top edge at ${width}px`).toBeGreaterThanOrEqual(contentArea.top);
        expect(box!.y + box!.height, `phone menu button bottom edge at ${width}px`).toBeLessThanOrEqual(contentArea.bottom);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width at ${width}px`).toBeLessThanOrEqual(width);
      }
    });

    test(`/${lang}${path} phone menu opens and its links work`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const button = page.getByRole("button", { name: t.ui.menu, exact: true });
      const menu = page.locator("#mobile-menu");
      const links = [
        { label: t.nav.home, href: `/${lang}`, heading: t.hero.title },
        { label: t.nav.services, href: `/${lang}#services`, heading: t.hero.title },
        { label: t.nav.suppliers, href: `/${lang}/suppliers`, heading: t.supplierPage.title },
        { label: t.nav.contact, href: `/${lang}${path}#contact` },
        { label: t.nav.quote, href: `/${lang}/quote`, heading: t.quotePage.title },
      ];

      for (const { label, href, heading } of links) {
        await page.goto(`/${lang}${path}`);
        await expect(menu).toBeHidden();
        // The button only reacts once the page's script has started, so press until it does.
        await expect(async () => {
          if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
          await expect(menu).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 5_000 });
        await expect(menu.getByRole("link")).toHaveCount(links.length);

        const samePage = href.split("#")[0] === `/${lang}${path}` && href.includes("#");
        const opened = samePage ? null : page.waitForResponse((r) => r.request().isNavigationRequest());
        await menu.getByRole("link", { name: label, exact: true }).click();
        if (opened) expect((await opened).status()).toBe(200);
        await expect(page).toHaveURL(href);
        await expect(menu).toBeHidden();
        if (heading) await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
        const anchor = href.split("#")[1];
        if (anchor) await expect(page.locator(`#${anchor}`)).toBeInViewport();
      }
    });

    test(`/${lang}${path} phone menu covers page text with an opaque background`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${lang}${path}`);

      const button = page.getByRole("button", { name: t.ui.menu, exact: true });
      const menu = page.locator("#mobile-menu");
      const parseAlpha = (color: string) => {
        const normalized = color.trim().toLowerCase();
        if (!normalized || normalized === "transparent") return 0;
        const parsePart = (value: string) => (value.endsWith("%") ? parseFloat(value) / 100 : parseFloat(value));
        const slash = normalized.match(/\/\s*([^)\s]+)\s*\)$/);
        if (slash) return parsePart(slash[1]);
        const legacyAlpha = normalized.match(/^(?:rgba|hsla)\([^,]+,[^,]+,[^,]+,\s*([^)\s]+)\s*\)$/);
        if (legacyAlpha) return parsePart(legacyAlpha[1]);
        if (/^(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)\([^()/]+\)$/.test(normalized)) return 1;
        return NaN;
      };

      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 800 });
        // The button only reacts once the page's script has started, so press until it does.
        await expect(async () => {
          if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
          await expect(menu).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 5_000 });

        const backgroundColor = await menu.evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(parseAlpha(backgroundColor), `phone menu backgroundColor (${backgroundColor}) at ${width}px`).toBe(1);
        await expect(menu, `phone menu opacity at ${width}px`).toHaveCSS("opacity", "1");

        await button.click();
        await expect(menu).toHaveCount(0);
      }
    });
  }
}

test("the top photo of the home page moves again after reduced motion is turned on and off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" }); // the other tests run with animations off
  await page.goto("/en");
  await page.addStyleTag({ content: "main section:first-child :not(.scene, canvas) { visibility: hidden }" }); // only the moving picture
  const walk = page.locator("main canvas");
  /** Difference between the darkest and the lightest spot: almost nothing when the picture is one flat colour. */
  const contrast = async () => {
    const picture = `data:image/png;base64,${(await walk.screenshot()).toString("base64")}`;
    return page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const pen = canvas.getContext("2d")!;
      pen.drawImage(image, 0, 0, 64, 64);
      const reds = pen.getImageData(0, 0, 64, 48).data.filter((_, i) => i % 4 === 0);
      return Math.max(...reds) - Math.min(...reds);
    }, picture);
  };
  await expect(walk, "the walk at first").toBeVisible();
  expect(await contrast(), "contrast of the picture at first").toBeGreaterThan(60);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(walk, "the walk with reduced motion").toBeHidden();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(walk, "the walk after turning motion back on").toBeVisible();
  expect(await contrast(), "contrast of the picture after turning motion back on").toBeGreaterThan(60);
});

for (const { path } of pages) {
  test(`language switchers stay on ${path || "the home page"}`, async ({ page }) => {
    await page.goto(`/en${path}`);
    let current = languages[0].lang; // the menu is named in the language of the page it is on
    for (const area of ["banner", "contentinfo"] as const) {
      for (const { lang, htmlLang } of [languages[1], languages[2], languages[0]]) {
        await page
          .getByRole(area)
          .getByRole("navigation", { name: getDictionary(current).ui.language, exact: true })
          .getByRole("link", { name: localeLabel[lang], exact: true })
          .click();
        await expect(page).toHaveURL(`/${lang}${path}`);
        await expect(page.locator("html")).toHaveAttribute("lang", htmlLang);
        current = lang;
      }
    }
  });
}

for (const path of ["", "/quote", "/suppliers"]) {
  for (const width of [320, 360, 390, 430]) {
    test(`/th${path} keeps the Thai words for supplier and delivery on one line on a ${width}px wide phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/th${path}`);
      await page.evaluate(() => document.fonts.ready);
      const supplier = "ซัพพลายเออร์";
      const delivery = "ส่งมอบ";
      const found = await page.evaluate((words) => {
        // A word may sit in its own inline element, so look through the joined visible text of each block.
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const letters: ({ node: Node; offset: number } | null)[] = [];
        let text = "";
        let lastBlock: Element | null = null;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement;
          if (!parent || parent.closest("script, style, noscript, template")) continue;
          const style = getComputedStyle(parent);
          if (style.visibility === "hidden" || style.visibility === "collapse") continue;
          const data = node.textContent ?? "";
          if (!data) continue;
          const nodeRange = document.createRange();
          nodeRange.selectNodeContents(node);
          if ([...nodeRange.getClientRects()].every((rect) => rect.width === 0 || rect.height === 0)) continue;
          let block: Element | null = parent;
          while (block && getComputedStyle(block).display === "inline") block = block.parentElement;
          if (lastBlock && block !== lastBlock) {
            letters.push(null);
            text += "\n";
          }
          lastBlock = block;
          for (let offset = 0; offset < data.length; offset++) letters.push({ node, offset });
          text += data;
        }
        const uses: { word: string; text: string; lines: number; inSubmitButton: boolean }[] = [];
        for (const word of words) {
          for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
            const first = letters[at]!;
            const last = letters[at + word.length - 1]!;
            const range = document.createRange();
            range.setStart(first.node, first.offset);
            range.setEnd(last.node, last.offset + 1);
            const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
            const tops = new Set(rects.map((rect) => Math.round(rect.top)));
            uses.push({
              word,
              text: text.slice(Math.max(0, at - 20), at + word.length),
              lines: tops.size,
              inSubmitButton: Boolean(first.node.parentElement?.closest("form button[type=submit]")),
            });
          }
        }
        return uses;
      }, [supplier, delivery]);
      for (const word of [supplier, delivery]) {
        expect(found.filter((use) => use.word === word).length, `uses of ${word}`).toBeGreaterThan(0);
      }
      if (path === "/suppliers") {
        expect(found.some((use) => use.word === supplier && use.inSubmitButton), "use of the supplier word in the submit button").toBe(true);
      }
      expect(found.filter(({ lines }) => lines !== 1), "uses that are cut in two").toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), "page width").toBeLessThanOrEqual(width);
    });
  }
}

test("/th/quote keeps the document names beside the form on one line", async ({ page }) => {
  // Written out here, not imported from lib/, so an accidental change on the site is caught.
  const names = ["ใบเสนอราคา", "ใบกำกับภาษี", "ใบส่งของ", "ใบเสร็จรับเงิน"];
  for (const width of [320, 360, 390, 430, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/th/quote");
    await page.evaluate(() => document.fonts.ready);
    const lines = await page.locator("#form li", { hasText: names[0] }).evaluate((row, names) => {
      // A name may sit in its own inline element, so look through the joined text of the row.
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      const letters: { node: Node; offset: number }[] = [];
      let text = "";
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const data = node.textContent ?? "";
        for (let offset = 0; offset < data.length; offset++) letters.push({ node, offset });
        text += data;
      }
      return names.map((name) => {
        const at = text.indexOf(name);
        if (at < 0) return { name, lines: 0 };
        const first = letters[at]!;
        const last = letters[at + name.length - 1]!;
        const range = document.createRange();
        range.setStart(first.node, first.offset);
        range.setEnd(last.node, last.offset + 1);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
        return { name, lines: new Set(rects.map((rect) => Math.round(rect.top))).size };
      });
    }, names);
    expect.soft(lines, `lines per name at ${width}px`).toEqual(names.map((name) => ({ name, lines: 1 })));
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `page width at ${width}px`).toBeLessThanOrEqual(width);
  }
});

import { readdirSync, readFileSync } from "node:fs";
import type { Route } from "@playwright/test";
import { getDictionary } from "@/lib/i18n";
import { expect, languages, LIVE_SITE, pages, test } from "./fixtures";

test("every built page is tested", () => {
  const notTested = ["/index", "/404", "/_not-found"]; // the fallback for / and the "not found" pages
  const built = readdirSync("out", { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".html"))
    .map((file) => `/${file.replaceAll("\\", "/").replace(/\.html$/, "")}`)
    .filter((page) => !notTested.includes(page));
  const tested = languages.flatMap(({ lang }) => pages.map((p) => `/${lang}${p.path}`));
  expect(built.sort()).toEqual(tested.sort());
});

test("requests cannot leave the test server", async ({ request, page }) => {
  for (const api of [request, page.request]) {
    await expect(api.get("//outside.invalid/")).rejects.toThrow("outside request");
    await expect(api.post("https://outside.invalid/")).rejects.toThrow("outside request");
  }
});

test("unknown addresses give 404", async ({ request }) => {
  for (const address of ["/no-such-page", "/en/no-such-page", "/fr"]) {
    expect((await request.get(address)).status(), address).toBe(404);
  }
});

for (const { lang } of languages) {
  test(`a missing page below /${lang} helps visitors back in every language`, async ({ request, page }) => {
    const response = await request.get(`/${lang}/no-such-page`);
    expect(response.status()).toBe(404);
    // Shown with status 200 here: the browser logs a 404 as an error, and any console error fails the test.
    expect(await response.text()).toBe(readFileSync("out/404.html", "utf8"));
    await page.route(`**/${lang}/no-such-page`, async (route) => route.fulfill({ contentType: "text/html", body: await response.text() }));
    await page.goto(`/${lang}/no-such-page`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page).toHaveTitle("Page not found | Taihue");
    await expect(page.locator("meta[name=robots]").first()).toHaveAttribute("content", /noindex/);
    for (const { lang: to, htmlLang } of languages) {
      const t = getDictionary(to).notFound;
      const part = page.locator(`section[lang="${htmlLang}"]`);
      await expect(part.getByRole("heading", { name: t.title, exact: true })).toBeVisible();
      await expect(part.getByText(t.body, { exact: true })).toBeVisible();
      await expect(part.getByRole("link", { name: t.home, exact: true })).toHaveAttribute("href", `/${to}`);
    }
    await page.locator(`a[href="/${lang}"]`).click();
    await expect(page).toHaveURL(`/${lang}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(getDictionary(lang).hero.title);
  });
}

test("/ goes to /en", async ({ page }) => {
  const { redirects } = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(redirects).toContainEqual({ source: "/", destination: "/en", permanent: false });
  await page.goto("/");
  await expect(page).toHaveURL("/en");
});

test("the fallback home page redirects to /en and links to every language", async ({ page, baseURL }) => {
  const html = readFileSync("out/index.html", "utf8");
  const isRoot = (url: URL) => url.origin === baseURL && url.pathname === "/";
  const isEnglishHome = (url: URL) => url.origin === baseURL && url.pathname === "/en";

  // Serve out/index.html directly at / (bypassing vercel.json's 307 redirect in tests/serve.mjs).
  await page.route(isRoot, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));

  // First verify that the meta refresh actually redirects a browser to /en.
  await page.goto("/", { waitUntil: "commit" });
  await expect(page).toHaveURL("/en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(getDictionary("en").hero.title);

  // Then answer the meta-refresh navigation with 204 so the browser stays on out/index.html to inspect it.
  let finishRefresh!: () => void;
  const refreshHeld = new Promise<void>((resolve) => {
    finishRefresh = resolve;
  });
  const holdRefresh = async (route: Route) => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    await route.fulfill({ status: 204 });
    finishRefresh();
  };
  await page.route(isEnglishHome, holdRefresh);

  await page.goto("/");
  await expect(page).toHaveURL("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page).toHaveTitle("Taihue");
  await expect(page.locator('meta[http-equiv="refresh" i]')).toHaveAttribute("content", /^\s*0\s*;\s*url=\/en\s*$/i);
  await expect(page.locator("meta[name=robots]").first()).toHaveAttribute("content", /\bnoindex\b/i);
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", `${LIVE_SITE}/en`);

  for (const [href, label] of [
    ["/en", "English"],
    ["/th", "ไทย"],
    ["/zh", "中文"],
  ] as const) {
    const link = page.getByRole("link", { name: label, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", href);
  }

  // Wait for the held meta refresh before letting /en answer normally, then follow the fallback link.
  await refreshHeld;
  await page.unroute(isEnglishHome, holdRefresh);
  await page.locator('a[href="/en"]').click();
  await expect(page).toHaveURL("/en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(getDictionary("en").hero.title);
});

test("robots.txt blocks nothing and points at the sitemap", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  // Without comments, spaces and capitals, which mean nothing in robots.txt.
  const lines = (await response.text()).split("\n").map((line) => line.replace(/#.*|\s/g, "").toLowerCase());
  expect(lines).toContain(`sitemap:${LIVE_SITE}/sitemap.xml`);
  expect(lines.filter((line) => /^disallow:./.test(line)), "blocked addresses").toEqual([]);
});

test("sitemap.xml lists every public page in every language", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const xml = await response.text();
  const listed = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  const expected = languages.flatMap(({ lang }) => pages.filter((p) => p.public).map((p) => `${LIVE_SITE}/${lang}${p.path}`));
  expect(listed.sort()).toEqual(expected.sort());
  // Each address links the same page in all three languages, so search engines keep them together.
  for (const block of xml.split("<url>").slice(1)) {
    const address = block.match(/<loc>(.*?)<\/loc>/)![1];
    const path = address.slice(`${LIVE_SITE}/en`.length); // every language code in an address has two letters
    const links = [...block.matchAll(/<xhtml:link rel="alternate" hreflang="(.*?)" href="(.*?)"/g)].map((m) => [m[1], m[2]]);
    expect(links.sort(), `translations of ${address}`).toEqual([
      ["en", `${LIVE_SITE}/en${path}`],
      ["th", `${LIVE_SITE}/th${path}`],
      ["zh-Hans", `${LIVE_SITE}/zh${path}`],
    ]);
  }
  // The build time is not when a page changed, and no date is better than a wrong one.
  expect(xml, "change dates").not.toContain("<lastmod>");
});

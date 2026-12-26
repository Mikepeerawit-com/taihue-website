import { readdirSync, readFileSync } from "node:fs";
import { expect, languages, LIVE_SITE, pages, test } from "./fixtures";

test("every built page is tested", () => {
  const built = languages.flatMap(({ lang }) => [
    ...readdirSync("out").filter((f) => f === `${lang}.html`).map(() => `/${lang}`),
    ...readdirSync(`out/${lang}`, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".html"))
      .map((f) => `/${lang}/${f.replaceAll("\\", "/").replace(/\.html$/, "")}`),
  ]);
  const tested = languages.flatMap(({ lang }) => pages.map((p) => `/${lang}${p.path}`));
  expect(built.sort()).toEqual(tested.sort());
});

test("unknown addresses give 404", async ({ request }) => {
  for (const address of ["/no-such-page", "/en/no-such-page", "/fr"]) {
    expect((await request.get(address)).status(), address).toBe(404);
  }
});

test("/ goes to /en", async ({ page }) => {
  const { redirects } = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(redirects).toContainEqual({ source: "/", destination: "/en", permanent: false });
  await page.goto("/");
  await expect(page).toHaveURL("/en");
});

test("robots.txt allows the site and points at the sitemap", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  const lines = (await response.text()).split("\n").map((line) => line.trim());
  expect(lines).toContain(`Sitemap: ${LIVE_SITE}/sitemap.xml`);
  expect(lines).not.toContain("Disallow: /");
});

test("sitemap.xml lists every public page in every language", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const listed = [...(await response.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  const expected = languages.flatMap(({ lang }) => pages.filter((p) => p.public).map((p) => `${LIVE_SITE}/${lang}${p.path}`));
  expect(listed.sort()).toEqual(expected.sort());
});

import { readdirSync, readFileSync } from "node:fs";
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

test("/ goes to /en", async ({ page }) => {
  const { redirects } = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(redirects).toContainEqual({ source: "/", destination: "/en", permanent: false });
  await page.goto("/");
  await expect(page).toHaveURL("/en");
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
  // The build time is not when a page changed, and no date is better than a wrong one.
  expect(xml, "change dates").not.toContain("<lastmod>");
});

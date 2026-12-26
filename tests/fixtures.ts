import { test as base, expect, type Request } from "@playwright/test";
import { getDictionary, type Locale } from "@/lib/i18n";

// Written out here, not imported from lib/, so an accidental change on the site is caught.
export const FORM_ADDRESS = "https://formsubmit.co/contact@taihue.com";
export const LIVE_SITE = "https://taihue.com";

type Text = ReturnType<typeof getDictionary>;

/** Every page below /<lang>. A new page must be added here ("every built page is tested" fails until it is). */
export const pages: { path: string; public: boolean; title: (t: Text) => string; heading: (t: Text) => string }[] = [
  { path: "", public: true, title: (t) => t.meta.title, heading: (t) => t.hero.title },
  { path: "/quote", public: true, title: (t) => t.quotePage.metaTitle, heading: (t) => t.quotePage.title },
  { path: "/suppliers", public: true, title: (t) => t.supplierPage.metaTitle, heading: (t) => t.supplierPage.title },
  { path: "/thanks", public: false, title: (t) => t.thanks.title, heading: (t) => t.thanks.title },
];

export const languages: { lang: Locale; htmlLang: string }[] = [
  { lang: "en", htmlLang: "en" },
  { lang: "th", htmlLang: "th" },
  { lang: "zh", htmlLang: "zh-Hans" },
];

/**
 * Every test gets this guarded `context` (and so `page`): only the local test server can be reached.
 * Any other request is blocked and fails the test, as does any page error or console error.
 * `sent` swaps the form service for a local fake and lists what was sent to it. Without `sent`,
 * contacting the form service fails the test like any other outside address.
 */
export const test = base.extend<{ sent: Request[] }>({
  context: async ({ context, baseURL }, use) => {
    const problems: string[] = [];
    context.on("weberror", (e) => problems.push(`page error: ${e.error()}`));
    context.on("console", (m) => {
      if (m.type() === "error") problems.push(`console error: ${m.text()} (${m.location().url})`);
    });
    await context.route(
      () => true,
      (route) => {
        const request = route.request();
        if (new URL(request.url()).origin === baseURL) return route.continue();
        problems.push(`outside request: ${request.method()} ${request.url()}`);
        return route.abort();
      },
    );
    await context.routeWebSocket(/.*/, (ws) => {
      problems.push(`outside request: WebSocket ${ws.url()}`);
      return ws.close();
    });

    await use(context);
    expect(problems, "page errors, console errors and outside requests").toEqual([]);
  },

  sent: async ({ context }, use) => {
    const sent: Request[] = [];
    await context.route(
      (url) => url.href === FORM_ADDRESS,
      async (route) => {
        const request = route.request();
        sent.push(request);
        // Like the real service: a page of its own first, then on to `_next`.
        const next = (await readForm(request)).get("_next");
        await route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><title>Fake form service</title><script>location.replace(${JSON.stringify(next)})</script>`,
        });
      },
    );
    await use(sent);
  },
});

/** The fields of a sent multipart form. */
export async function readForm(request: Request): Promise<FormData> {
  const body = request.postDataBuffer();
  return new Response(body && new Uint8Array(body), {
    headers: { "content-type": request.headers()["content-type"] ?? "" },
  }).formData();
}

export { expect };

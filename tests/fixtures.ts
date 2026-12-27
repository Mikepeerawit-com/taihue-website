import { test as base, expect, type APIRequestContext, type Request } from "@playwright/test";
import { getDictionary, type Locale } from "@/lib/i18n";

// Written out here, not imported from lib/, so an accidental change on the site is caught.
export const FORM_ADDRESS = "https://formsubmit.co/contact@taihue.com";
export const LIVE_SITE = "https://taihue.com";
export const CONTACT_EMAIL = "contact@taihue.com";
/** Every address outside the site that a page may link to. There are none today. */
export const OUTSIDE_LINKS: string[] = [];

type Text = ReturnType<typeof getDictionary>;

/**
 * Every page below /<lang>. A new page must be added here ("every built page is tested" fails until it is).
 * Public pages need a description: the text search engines and shared links can show.
 */
export const pages: {
  path: string;
  public: boolean;
  title: (t: Text) => string;
  heading: (t: Text) => string;
  description?: (t: Text) => string;
}[] = [
  { path: "", public: true, title: (t) => t.meta.title, heading: (t) => t.hero.title, description: (t) => t.meta.description },
  {
    path: "/quote",
    public: true,
    title: (t) => t.quotePage.metaTitle,
    heading: (t) => t.quotePage.title,
    description: (t) => t.quotePage.metaDescription,
  },
  {
    path: "/suppliers",
    public: true,
    title: (t) => t.supplierPage.metaTitle,
    heading: (t) => t.supplierPage.title,
    description: (t) => t.supplierPage.metaDescription,
  },
  { path: "/thanks", public: false, title: (t) => t.thanks.title, heading: (t) => t.thanks.title },
];

export const languages: { lang: Locale; htmlLang: string }[] = [
  { lang: "en", htmlLang: "en" },
  { lang: "th", htmlLang: "th" },
  { lang: "zh", htmlLang: "zh-Hans" },
];

/**
 * Requests made by a test itself (`request`, `page.request`) do not pass the browser's blocking below.
 * This keeps them on the local server too, checking every redirect before it is followed.
 * get(), post() and the rest all go through fetch(); "requests cannot leave the test server" proves it.
 */
function keepLocal(api: APIRequestContext, baseURL: string) {
  const send = api.fetch.bind(api);
  api.fetch = async (target, options) => {
    let url = new URL(typeof target === "string" ? target : target.url(), baseURL);
    for (let hop = 0; hop < 5; hop++) {
      if (url.origin !== baseURL) throw new Error(`outside request: ${url.href}`);
      const response = await send(url.href, { ...options, maxRedirects: 0 });
      const location = response.headers()["location"];
      if (response.status() < 300 || response.status() > 399 || !location) return response;
      url = new URL(location, url);
    }
    throw new Error(`too many redirects: ${url.href}`);
  };
}

/**
 * Every test gets this guarded `context` (and so `page`): only the local test server can be reached.
 * Any other request is blocked and fails the test, as does any page error or console error.
 * `sent` swaps the form service for a local fake and lists what was sent to it. Without `sent`,
 * contacting the form service fails the test like any other outside address.
 */
export const test = base.extend<{ sent: Request[] }>({
  request: async ({ request, baseURL }, use) => {
    keepLocal(request, baseURL!);
    await use(request);
  },

  context: async ({ context, baseURL }, use) => {
    keepLocal(context.request, baseURL!);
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

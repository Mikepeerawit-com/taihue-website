import type { Page } from "@playwright/test";
import { getDictionary, type Locale } from "@/lib/i18n";
import { expect, languages, LIVE_SITE, readForm, test } from "./fixtures";

type Text = ReturnType<typeof getDictionary>;
type Field = { name: string; label: (t: Text) => string; value: string };

const shared: Field[] = [
  { name: "company", label: (t) => t.form.company, value: "Example Test Co." },
  { name: "contact_name", label: (t) => t.form.contact, value: "Test Person" },
  { name: "email", label: (t) => t.form.email, value: "test@example.com" },
  { name: "phone", label: (t) => t.form.phone, value: "000-000-0000" },
];

const contactAutofill = [
  { name: "company", autocomplete: "organization" },
  { name: "contact_name", autocomplete: "name" },
  { name: "email", autocomplete: "email" },
  { name: "phone", autocomplete: "tel" },
] as const;

const forms = [
  {
    path: "/quote",
    type: "Quote request",
    subject: (t: Text) => t.quote.subject,
    submit: (t: Text) => t.quote.submit,
    fileLabel: (t: Text) => t.quote.file,
    required: [...shared, { name: "items", label: (t: Text) => t.quote.items, value: "Test item, 1 piece\nทดสอบ 测试" }],
  },
  {
    path: "/suppliers",
    type: "Supplier sign-up",
    subject: (t: Text) => t.supplier.subject,
    submit: (t: Text) => t.supplier.submit,
    fileLabel: (t: Text) => t.supplier.file,
    required: [
      ...shared,
      { name: "product_categories", label: (t: Text) => t.supplier.categories, value: "Test category ทดสอบ 测试" },
      { name: "location", label: (t: Text) => t.supplier.location, value: "Test province" },
    ],
  },
];

const attachment = { name: "test-list.pdf", mimeType: "application/pdf", buffer: Buffer.from("made-up test file") };

// Written out here, so a missing translation is caught.
const tooBig: Record<Locale, string> = {
  en: "This file is over 5 MB. Please choose a smaller file.",
  th: "ไฟล์นี้มีขนาดเกิน 5 MB กรุณาเลือกไฟล์ที่เล็กกว่านี้",
  zh: "该文件超过 5 MB，请选择更小的文件。",
};

// What the form says it takes: Excel, PDF or image.
const promisedFiles = [
  [".xls", "application/vnd.ms-excel"],
  [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  [".pdf", "application/pdf"],
  [".jpg", "image/jpeg"],
  [".png", "image/png"],
];

/** Opens a form page and fills in every required field. */
async function openFilledForm(page: Page, baseURL: string, lang: Locale, form: (typeof forms)[number]) {
  await page.goto(`/${lang}${form.path}`);
  // Set by the page's script, so this also waits until the page is ready.
  await expect(page.locator("form [name=_next]")).toHaveValue(`${baseURL}/${lang}/thanks`);
  for (const { name, value } of form.required) await page.locator(`form [name=${name}]`).fill(value);
  return page.getByRole("button", { name: form.submit(getDictionary(lang)), exact: true });
}

for (const { lang } of languages) {
  const t = getDictionary(lang);

  for (const form of forms) {
    const address = `/${lang}${form.path}`;

    test(`${address} form keeps the spam trap away from people`, async ({ page }) => {
      await page.goto(address);
      // The form service drops any message with this field filled in, so no visitor or autofill may reach it.
      const trap = page.locator("form [name=_honey]");
      await expect(trap).toHaveCount(1);
      await expect(trap, "the spam trap must not be visible").toBeHidden();
      await expect(trap, "Tab must skip the spam trap").toHaveAttribute("tabindex", "-1");
      await expect(trap, "autofill must skip the spam trap").toHaveAttribute("autocomplete", "off");
    });

    test(`${address} form helps browsers autofill contact details`, async ({ page }) => {
      await page.goto(address);
      for (const { name, autocomplete } of contactAutofill) {
        const field = page.locator(`form [name=${name}]`);
        await expect(field, `${name} should declare autocomplete="${autocomplete}"`).toHaveAttribute(
          "autocomplete",
          autocomplete,
        );
      }
      await expect(page.locator("form [name=phone]"), 'phone should use type="tel" for numeric keypads').toHaveAttribute(
        "type",
        "tel",
      );
    });

    test(`${address} form needs every required field`, async ({ page, baseURL, sent }) => {
      const submit = await openFilledForm(page, baseURL!, lang, form);
      for (const { name, value } of form.required) {
        await test.step(`${name} left empty`, async () => {
          const field = page.locator(`form [name=${name}]`);
          await field.fill("");
          await submit.click();
          // When the browser refuses to send, it moves the cursor to the field that is wrong.
          await expect(field, `${name} left empty should block sending`).toBeFocused();
          expect(await field.evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
          expect(sent).toHaveLength(0);
          await field.fill(value);
        });
      }
      // With everything filled in again it does send, without a file.
      await submit.click();
      await expect(page).toHaveURL(`/${lang}/thanks`);
      expect(sent).toHaveLength(1);
    });

    test(`${address} form refuses a badly formed email`, async ({ page, baseURL, sent }) => {
      const submit = await openFilledForm(page, baseURL!, lang, form);
      const email = page.locator("form [name=email]");
      await email.fill("test-at-example.com");
      await submit.click();
      await expect(email, "a bad email should block sending").toBeFocused();
      expect(await email.evaluate((el: HTMLInputElement) => el.validity.typeMismatch)).toBe(true);
      expect(sent).toHaveLength(0);
    });

    test(`${address} form labels the file upload as optional with its format and 5 MB limit`, async ({ page }) => {
      await page.goto(address);
      const field = page.locator("form label", { has: page.locator("[name=attachment]") });
      const picker = field.locator("[name=attachment]");
      await expect(field).toBeVisible();
      await expect(picker).toBeVisible();
      await expect(picker).not.toHaveAttribute("required");
      await expect(field).toContainText(form.fileLabel(t), { useInnerText: true });
      await expect(field).toContainText(`(${t.form.optional})`, { useInnerText: true });
      await expect(field).toContainText(t.form.fileHint, { useInnerText: true });
      await expect(field).toContainText("5 MB", { useInnerText: true });
      await expect(field).not.toContainText("*", { useInnerText: true });
    });

    test(`${address} form refuses a file over 5 MB`, async ({ page, baseURL, sent }) => {
      const submit = await openFilledForm(page, baseURL!, lang, form);
      const picker = page.locator("form [name=attachment]");
      await picker.setInputFiles({ ...attachment, buffer: Buffer.alloc(6 * 1024 * 1024) });
      await submit.click();
      await expect(picker, "a file over 5 MB should block sending").toBeFocused();
      expect(await picker.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe(tooBig[lang]);
      expect(sent).toHaveLength(0);

      // A file of exactly 5 MB clears the warning, and the form sends.
      await picker.setInputFiles({ ...attachment, buffer: Buffer.alloc(5 * 1024 * 1024) });
      await submit.click();
      await expect(page).toHaveURL(`/${lang}/thanks`);
      expect(sent).toHaveLength(1);
    });

    test(`${address} form refuses a file over 5 MB chosen while loading, and sends once cleared`, async ({ page, baseURL, sent }) => {
      let released = false;
      let releaseScripts!: () => void;
      const scriptsReleased = new Promise<void>((resolve) => {
        releaseScripts = () => {
          released = true;
          resolve();
        };
      });
      let heldScripts = 0;
      await page.route(
        (url) => url.origin === baseURL && url.pathname.endsWith(".js"),
        async (route) => {
          if (!released) {
            heldScripts += 1;
            await scriptsReleased;
          }
          await route.fallback();
        },
      );

      try {
        await page.goto(address, { waitUntil: "commit" });
        const next = page.locator("form [name=_next]");
        await expect(next).toHaveValue(`${LIVE_SITE}/${lang}/thanks`);
        const picker = page.locator("form [name=attachment]");
        await expect(picker).toBeVisible();
        await expect.poll(() => heldScripts, "the page's scripts should be delayed while picking a file").toBeGreaterThan(0);

        // Pick a 6 MB file before the page's JavaScript chunks finish loading.
        await picker.setInputFiles({ ...attachment, buffer: Buffer.alloc(6 * 1024 * 1024) });
        await expect(next).toHaveValue(`${LIVE_SITE}/${lang}/thanks`);
        expect(await picker.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe("");

        releaseScripts();

        // Once the scripts run, the already-chosen file is checked and blocks submission.
        await expect(next).toHaveValue(`${baseURL}/${lang}/thanks`);
        for (const { name, value } of form.required) await page.locator(`form [name=${name}]`).fill(value);
        const submit = page.getByRole("button", { name: form.submit(t), exact: true });
        await submit.click();
        await expect(picker, "a file over 5 MB chosen while loading should block sending").toBeFocused();
        expect(await picker.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe(tooBig[lang]);
        expect(sent).toHaveLength(0);

        // Clearing the file picker drops the warning, and the form sends without an attachment.
        await picker.setInputFiles([]);
        expect(await picker.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe("");
        await submit.click();
        await expect(page).toHaveURL(`/${lang}/thanks`);
        expect(sent).toHaveLength(1);
        const uploaded = (await readForm(sent[0])).get("attachment");
        expect(uploaded).toBeInstanceOf(File);
        expect((uploaded as File).name).toBe("");
        expect((uploaded as File).size).toBe(0);
      } finally {
        releaseScripts();
      }
    });

    test(`${address} form sends everything and ends on the thanks page`, async ({ page, baseURL, sent }) => {
      const submit = await openFilledForm(page, baseURL!, lang, form);
      for (const { name, label } of form.required) {
        await expect(page.locator("label", { has: page.locator(`[name=${name}]`) })).toContainText(label(t));
      }
      const picker = page.locator("form [name=attachment]");
      await expect(picker).toBeVisible();
      const accept = ((await picker.getAttribute("accept")) ?? "").split(",").map((type) => type.trim().toLowerCase());
      for (const [extension, type] of promisedFiles) {
        const allowed = [extension, type, type.replace(/\/.*/, "/*")].some((option) => accept.includes(option));
        expect(allowed, `the file picker offers ${extension} files`).toBe(true);
      }
      await picker.setInputFiles(attachment);
      await submit.click();

      await expect(page).toHaveURL(`/${lang}/thanks`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.thanks.title);

      // `sent` only holds requests to the exact FORM_ADDRESS; any other address fails the test.
      expect(sent).toHaveLength(1);
      expect(sent[0].method()).toBe("POST");
      expect(sent[0].headers()["content-type"]).toMatch(/^multipart\/form-data; boundary=/);

      const entries = await Promise.all(
        [...(await readForm(sent[0]))].map(async ([name, value]) => [
          name,
          typeof value === "string" ? value : { name: value.name, type: value.type, text: await value.text() },
        ]),
      );
      // The complete list: a missing, renamed, repeated or extra field (such as a copy to someone else) fails.
      const expected = [
        ...form.required.map(({ name, value }) => [name, value.replaceAll("\n", "\r\n")]),
        ["_subject", form.subject(t)],
        ["_template", "table"],
        ["_next", `${baseURL}/${lang}/thanks`],
        ["_honey", ""],
        ["form", form.type],
        ["language", lang],
        ["attachment", { name: attachment.name, type: attachment.mimeType, text: attachment.buffer.toString() }],
      ];
      const byName = (a: unknown[], b: unknown[]) => String(a[0]).localeCompare(String(b[0]));
      expect(entries.sort(byName)).toEqual(expected.sort(byName));
    });

    test(`${address} file picker is easy to tap on phones`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(address);
      await page.evaluate(() => document.fonts.ready);

      const picker = page.locator('form input[name="attachment"]');

      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(picker, `file picker at ${width}px`).toBeVisible();
        await picker.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

        const box = await picker.boundingBox();
        expect(box, `file picker box at ${width}px`).not.toBeNull();
        expect(box!.height, `file picker height at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box!.x, `file picker left edge at ${width}px`).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, `file picker right edge at ${width}px`).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width at ${width}px`).toBeLessThanOrEqual(width);
      }
    });
  }
}

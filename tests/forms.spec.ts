import type { Page } from "@playwright/test";
import { getDictionary, type Locale } from "@/lib/i18n";
import { expect, languages, readForm, test } from "./fixtures";

type Text = ReturnType<typeof getDictionary>;
type Field = { name: string; label: (t: Text) => string; value: string };

const shared: Field[] = [
  { name: "company", label: (t) => t.form.company, value: "Example Test Co." },
  { name: "contact_name", label: (t) => t.form.contact, value: "Test Person" },
  { name: "email", label: (t) => t.form.email, value: "test@example.com" },
  { name: "phone", label: (t) => t.form.phone, value: "000-000-0000" },
];

const forms = [
  {
    path: "/quote",
    type: "Quote request",
    subject: (t: Text) => t.quote.subject,
    submit: (t: Text) => t.quote.submit,
    required: [...shared, { name: "items", label: (t: Text) => t.quote.items, value: "Test item, 1 piece\nทดสอบ 测试" }],
  },
  {
    path: "/suppliers",
    type: "Supplier sign-up",
    subject: (t: Text) => t.supplier.subject,
    submit: (t: Text) => t.supplier.submit,
    required: [
      ...shared,
      { name: "product_categories", label: (t: Text) => t.supplier.categories, value: "Test category ทดสอบ 测试" },
      { name: "location", label: (t: Text) => t.supplier.location, value: "Test province" },
    ],
  },
];

const attachment = { name: "test-list.pdf", mimeType: "application/pdf", buffer: Buffer.from("made-up test file") };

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

    test(`${address} form sends everything and ends on the thanks page`, async ({ page, baseURL, sent }) => {
      const submit = await openFilledForm(page, baseURL!, lang, form);
      for (const { name, label } of form.required) {
        await expect(page.locator("label", { has: page.locator(`[name=${name}]`) })).toContainText(label(t));
      }
      await page.locator("form [name=attachment]").setInputFiles(attachment);
      await submit.click();

      await expect(page).toHaveURL(`/${lang}/thanks`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.thanks.title);

      // `sent` only holds requests to the exact FORM_ADDRESS; any other address fails the test.
      expect(sent).toHaveLength(1);
      expect(sent[0].method()).toBe("POST");
      expect(sent[0].headers()["content-type"]).toMatch(/^multipart\/form-data; boundary=/);

      const { attachment: file, ...fields } = Object.fromEntries(await readForm(sent[0]));
      // The complete list: a missing, renamed or extra field (such as a copy to someone else) fails.
      expect(fields).toEqual({
        ...Object.fromEntries(form.required.map(({ name, value }) => [name, value.replaceAll("\n", "\r\n")])),
        _subject: form.subject(t),
        _template: "table",
        _next: `${baseURL}/${lang}/thanks`,
        _honey: "",
        form: form.type,
        language: lang,
      });
      expect(file).toBeInstanceOf(File);
      expect((file as File).name).toBe(attachment.name);
      expect((file as File).type).toBe(attachment.mimeType);
      expect(await (file as File).text()).toBe(attachment.buffer.toString());
    });
  }
}

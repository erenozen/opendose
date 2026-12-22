// The browser suites were written for Full view (every control on the
// page). New visitors get Simple view, so the suites take playwright from
// here: each new page starts in Full view, unless the suite or the page
// has chosen already. The app itself knows nothing of this.
import * as playwright from "playwright";

const start = () => {
  try {
    if (!localStorage.getItem("opendose-view")) localStorage.setItem("opendose-view", "full");
  } catch { /* no storage on this page */ }
};

function fullView(type) {
  const launch = type.launch.bind(type);
  return { ...type, launch: async (options) => {
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (o) => {
      const context = await newContext(o);
      await context.addInitScript(start);
      return context;
    };
    // a page of its own context, closed with it (as playwright does)
    browser.newPage = async (o) => {
      const context = await browser.newContext(o);
      const page = await context.newPage();
      page.once("close", () => { context.close().catch(() => {}); });
      return page;
    };
    return browser;
  } };
}

export const chromium = fullView(playwright.chromium);
export const firefox = fullView(playwright.firefox);

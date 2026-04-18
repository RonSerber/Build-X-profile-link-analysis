require('dotenv').config();
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const fs = require('fs');
const path = require('path');
const { delay, randomBetween } = require('../utils/delay');

puppeteer.use(StealthPlugin());

const COOKIES_PATH = path.join(__dirname, '../../session-cookies.json');

let browserInstance = null;
let loginPromise = null;
let sessionVerified = false;

async function getBrowser() {
  if (browserInstance && browserInstance.connected) return browserInstance;
  browserInstance = await puppeteer.launch({
    headless: process.env.HEADLESS !== 'false',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-infobars',
      '--window-size=1280,900',
    ],
    defaultViewport: { width: 1280, height: 900 },
  });
  return browserInstance;
}

async function getLoggedInPage() {
  const browser = await getBrowser();
  await ensureLoggedIn(browser);

  const page = await browser.newPage();
  await page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  );
  if (fs.existsSync(COOKIES_PATH)) {
    const cookies = JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf8'));
    await page.setCookie(...cookies);
  }
  return page;
}

async function ensureLoggedIn(browser) {
  if (loginPromise) return loginPromise;
  if (sessionVerified) return;

  loginPromise = (async () => {
    // ── Try restoring a saved session first ──────────────────────────────────
    if (fs.existsSync(COOKIES_PATH)) {
      const ok = await verifySavedSession(browser);
      if (ok) {
        sessionVerified = true;
        loginPromise = null;
        return;
      }
      console.log('[browser] Saved session is expired or invalid — will re-authenticate');
      fs.unlinkSync(COOKIES_PATH);
    }

    // ── Authenticate ─────────────────────────────────────────────────────────
    const page = await browser.newPage();
    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    );

    if (process.env.HEADLESS === 'false') {
      // Visible browser → let the user log in manually
      await manualLogin(page);
    } else {
      // Headless → attempt automated login
      await automatedLogin(page);
    }

    const cookies = await page.cookies();
    fs.writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
    console.log('[browser] Session cookies saved ✓');

    sessionVerified = true;
    await page.close();
    loginPromise = null;
  })();

  return loginPromise;
}

// ─────────────────────────────────────────────────────────────────────────────
// Session verification
// ─────────────────────────────────────────────────────────────────────────────

async function verifySavedSession(browser) {
  console.log('[browser] Checking saved session...');
  const page = await browser.newPage();
  await page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  );

  try {
    const cookies = JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf8'));
    await page.setCookie(...cookies);

    // Navigate to the home timeline
    await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded', timeout: 20000 });

    // Give the SPA up to 8 s to render the authenticated UI
    const loggedIn = await page.waitForFunction(
      () => {
        // Any of these indicate a logged-in state
        if (document.querySelector('[data-testid="primaryColumn"]')) return true;
        if (document.querySelector('[data-testid="AppTabBar_Home_Link"]')) return true;
        if (document.querySelector('[aria-label="Home timeline"]')) return true;
        // URL-based check: if we're still on /home (not redirected to login), we're in
        if (window.location.pathname === '/home') return true;
        return false;
      },
      { timeout: 8000 }
    ).then(() => true).catch(() => false);

    const finalUrl = page.url();
    console.log(`[browser] Session check result: ${loggedIn ? '✓ logged in' : '✗ not logged in'} (${finalUrl})`);

    return loggedIn;
  } catch (err) {
    console.log(`[browser] Session check error: ${err.message}`);
    return false;
  } finally {
    await page.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Manual login (HEADLESS=false)
// ─────────────────────────────────────────────────────────────────────────────

async function manualLogin(page) {
  console.log('\n══════════════════════════════════════════════════════');
  console.log('  MANUAL LOGIN REQUIRED');
  console.log('  A browser window has opened. Please log in to X.');
  console.log('  The server will continue automatically once you are');
  console.log('  logged in (up to 3 minutes).');
  console.log('══════════════════════════════════════════════════════\n');

  await page.goto('https://x.com/login', { waitUntil: 'domcontentloaded', timeout: 20000 });

  // Wait up to 3 minutes for the user to complete login manually
  try {
    await page.waitForFunction(
      () => {
        if (document.querySelector('[data-testid="primaryColumn"]')) return true;
        if (document.querySelector('[data-testid="AppTabBar_Home_Link"]')) return true;
        if (window.location.pathname === '/home') return true;
        return false;
      },
      { timeout: 180000, polling: 1000 }
    );
    console.log('[browser] Manual login detected ✓');
  } catch {
    throw new Error(
      'Manual login timed out after 3 minutes. Please restart the server and log in faster.'
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Automated login (HEADLESS=true)
// ─────────────────────────────────────────────────────────────────────────────

async function automatedLogin(page) {
  console.log('[browser] Starting automated X login...');
  await page.goto('https://x.com/i/flow/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await delay(randomBetween(1500, 2500));

  // Step 1: username
  console.log('[browser] Step 1: typing username...');
  await page.waitForSelector('input[autocomplete="username"]', { timeout: 15000 });
  await delay(600);
  await page.click('input[autocomplete="username"]', { clickCount: 3 });
  await delay(300);
  await page.type('input[autocomplete="username"]', process.env.X_USERNAME, {
    delay: randomBetween(80, 150),
  });
  await delay(randomBetween(600, 1000));

  const typedUsername = await page.$eval('input[autocomplete="username"]', el => el.value);
  console.log(`[browser] Username field: "${typedUsername}"`);
  if (!typedUsername) throw new Error('Username not registered — check X_USERNAME in .env');

  const nextClicked = await puppeteerClickByText(page, 'Next');
  console.log(`[browser] Next button clicked: ${nextClicked}`);
  if (!nextClicked) {
    await page.keyboard.press('Tab');
    await delay(300);
    await page.keyboard.press('Space');
  }

  // Wait for step 2 to appear
  const step2 = await waitForLoginStep(page, 15000);
  console.log(`[browser] Step 2: ${step2}`);

  if (step2 === 'none') {
    const { url, text } = await pageSnapshot(page);
    throw new Error(`Login did not advance past username.\nURL: ${url}\nPage:\n${text}`);
  }

  // Step 2: identity verification (optional)
  if (step2 === 'verify') {
    console.log('[browser] Entering email for identity check...');
    const vField = await page.$('input[data-testid="ocfEnterTextTextInput"]')
               || await page.$('input[type="tel"]')
               || await page.$('input[type="email"]');
    if (vField) {
      await vField.click({ clickCount: 3 });
      await delay(300);
      await vField.type(process.env.X_EMAIL, { delay: randomBetween(80, 150) });
      await delay(randomBetween(600, 900));
      const n2 = await puppeteerClickByText(page, 'Next');
      if (!n2) await page.keyboard.press('Enter');
      await waitForLoginStep(page, 12000);
    }
  }

  // Step 3: password
  console.log('[browser] Step 3: typing password...');
  try {
    await page.waitForSelector('input[name="password"]', { timeout: 15000 });
  } catch {
    const { url, text } = await pageSnapshot(page);
    throw new Error(`Password field not found.\nURL: ${url}\nPage:\n${text}`);
  }

  await page.click('input[name="password"]', { clickCount: 3 });
  await delay(300);
  await page.type('input[name="password"]', process.env.X_PASSWORD, {
    delay: randomBetween(80, 150),
  });
  const typedPw = await page.$eval('input[name="password"]', el => el.value);
  console.log(`[browser] Password field length: ${typedPw.length}`);
  if (!typedPw) throw new Error('Password not registered in the field.');

  await delay(randomBetween(600, 1000));
  const loginClicked = await puppeteerClickByText(page, 'Log in');
  if (!loginClicked) await page.keyboard.press('Enter');

  console.log('[browser] Waiting for home timeline...');
  try {
    await page.waitForFunction(
      () => document.querySelector('[data-testid="primaryColumn"]') ||
            document.querySelector('[data-testid="AppTabBar_Home_Link"]') ||
            window.location.pathname === '/home',
      { timeout: 25000 }
    );
    console.log('[browser] Automated login successful ✓');
  } catch {
    const { url, text } = await pageSnapshot(page);
    throw new Error(`Login failed.\nURL: ${url}\nPage:\n${text}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared helpers
// ─────────────────────────────────────────────────────────────────────────────

async function puppeteerClickByText(page, label) {
  const candidates = await page.$$('[role="button"], button');
  for (const el of candidates) {
    const text = await el.evaluate(node => node.innerText?.trim()).catch(() => '');
    if (text === label || text.startsWith(label)) {
      try {
        await el.evaluate(node => node.scrollIntoView({ block: 'center' }));
        await el.click();
        await delay(400);
        return true;
      } catch { /* stale element */ }
    }
  }
  return false;
}

async function waitForLoginStep(page, timeout = 12000) {
  try {
    const result = await page.waitForFunction(
      () => {
        if (document.querySelector('input[name="password"]')) return 'password';
        if (document.querySelector('input[data-testid="ocfEnterTextTextInput"]')) return 'verify';
        if (document.querySelector('input[type="tel"]')) return 'verify';
        return null;
      },
      { timeout, polling: 300 }
    );
    return await result.jsonValue();
  } catch {
    return 'none';
  }
}

async function pageSnapshot(page) {
  return {
    url: page.url(),
    text: await page.evaluate(
      () => document.body ? document.body.innerText.slice(0, 800) : '(no body)'
    ).catch(() => '(error reading page)'),
  };
}

async function closeBrowser() {
  if (browserInstance) {
    await browserInstance.close();
    browserInstance = null;
    loginPromise = null;
    sessionVerified = false;
  }
}

module.exports = { getLoggedInPage, closeBrowser };

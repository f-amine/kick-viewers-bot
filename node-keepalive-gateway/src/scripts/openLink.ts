import puppeteer, { Browser } from 'puppeteer';

// Simple script to open a page in a headless browser. Designed for short-lived jobs.
// Ensures compatibility on Linux (including containers) with no-sandbox flags.
(async () => {
    const url = 'https://kick.com/vaandrk';
    let browser: Browser | undefined;
    try {
        browser = await puppeteer.launch({
            headless: true,
            args: [
                // Helpful in many Linux/container environments
                '--no-sandbox',
                '--disable-setuid-sandbox',
            ],
        });

        const page = await browser.newPage();

        // Reasonable navigation timeout
        page.setDefaultNavigationTimeout(45_000);

        await page.goto(url, { waitUntil: 'networkidle2' });
        console.log(`Opened link: ${url}`);
    } catch (err) {
        console.error('Failed to open the link:', err);
        process.exitCode = 1;
    } finally {
        if (browser) {
            await browser.close().catch(() => {/* ignore close errors */});
        }
    }
})();
import puppeteer, { Browser, Page, HTTPRequest } from "puppeteer";
import { SessionStore } from "../sessions/sessionStore";
import * as fs from "fs";
import * as path from "path";

// Script to open many isolated browser instances, each keeping a page open.
// Launches multiple separate Puppeteer browsers for true isolation.
// Keeps pages alive until interrupted.

interface AccountCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
  expires?: number;
}

interface Account {
  username: string;
  cookies: AccountCookie[];
}

interface ProxyItem {
  ip: string;
  port: string;
  protocols: string[];
  country?: string;
  anonymityLevel?: string;
  username?: string;
  password?: string;
}

interface Options {
  count: number;
  url: string;
  headless: boolean;
  blockMedia: boolean;
  proxy?: string;
  sessionId?: string;
  batchSize: number;
  jobMode: boolean;
  jobDuration: number;
  jobInterval: number;
  maxConcurrent: number;
  useContexts: boolean; // NEW: Use browser contexts instead of separate processes
  browsersPerProcess: number; // NEW: How many contexts per browser process
  accountsFile?: string; // NEW: Path to accounts JSON file
  proxyListFile?: string; // NEW: Path to proxy list JSON file
  useProxyList: boolean; // NEW: Whether to use proxy list by default
}

const parseArgs = (): Options => {
  const args = process.argv.slice(2);
  const options: Options = {
    count: 50,
    url: "https://kick.com/vaandrk",
    headless: true,
    blockMedia: true, // Changed default to true for better RAM
    batchSize: 10,
    jobMode: false, // Changed default to false for concurrent viewers
    jobDuration: 300000, // 5 minutes per job
    jobInterval: 1800000, // 30 minutes between jobs
    maxConcurrent: 10, // Max concurrent browsers
    useContexts: true, // NEW: Use contexts by default (much lower RAM)
    browsersPerProcess: 50, // NEW: 50 contexts per browser process
    proxyListFile: "proxies.txt", // NEW: Default proxy list file (changed from proxy_list.json)
    useProxyList: true, // NEW: Use proxy list by default
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--count="))
      options.count = parseInt(arg.split("=")[1], 10);
    else if (arg.startsWith("--url=")) options.url = arg.split("=")[1];
    else if (arg.startsWith("--headless="))
      options.headless = arg.split("=")[1] === "true";
    else if (arg.startsWith("--block-media="))
      options.blockMedia = arg.split("=")[1] === "true";
    else if (arg.startsWith("--proxy=")) options.proxy = arg.split("=")[1];
    else if (arg.startsWith("--session-id="))
      options.sessionId = arg.split("=")[1];
    else if (arg.startsWith("--batch-size="))
      options.batchSize = parseInt(arg.split("=")[1], 10);
    else if (arg.startsWith("--job-mode="))
      options.jobMode = arg.split("=")[1] === "true";
    else if (arg.startsWith("--job-duration="))
      options.jobDuration = parseInt(arg.split("=")[1], 10);
    else if (arg.startsWith("--job-interval="))
      options.jobInterval = parseInt(arg.split("=")[1], 10);
    else if (arg.startsWith("--max-concurrent="))
      options.maxConcurrent = parseInt(arg.split("=")[1], 10);
    else if (arg.startsWith("--use-contexts="))
      options.useContexts = arg.split("=")[1] === "true";
    else if (arg.startsWith("--browsers-per-process="))
      options.browsersPerProcess = parseInt(arg.split("=")[1], 10);
    else if (arg.startsWith("--accounts-file="))
      options.accountsFile = arg.split("=")[1];
    else if (arg.startsWith("--proxy-list-file="))
      options.proxyListFile = arg.split("=")[1];
    else if (arg.startsWith("--use-proxy-list="))
      options.useProxyList = arg.split("=")[1] === "true";
  }

  return options;
};

// Load proxy list from JSON or TXT file
const loadProxyList = (filePath: string): ProxyItem[] => {
  try {
    const absolutePath = path.isAbsolute(filePath)
      ? filePath
      : path.join(process.cwd(), filePath);

    if (!fs.existsSync(absolutePath)) {
      console.error(`Proxy list file not found: ${absolutePath}`);
      return [];
    }

    const fileContent = fs.readFileSync(absolutePath, "utf-8");

    // Check if it's JSON or TXT format
    if (filePath.endsWith(".json")) {
      // JSON format: array of proxy objects
      const proxies = JSON.parse(fileContent) as any[];

      // Filter to only working proxies with socks4/socks5 protocols and good uptime
      const workingProxies = proxies
        .filter(
          (p) =>
            p.protocols &&
            (p.protocols.includes("socks4") ||
              p.protocols.includes("socks5")) &&
            (!p.upTime || p.upTime >= 80), // Only proxies with 80%+ uptime (or upTime not specified)
        )
        .map((p) => ({
          ip: p.ip,
          port: p.port,
          protocols: p.protocols,
          country: p.country,
          anonymityLevel: p.anonymityLevel,
          upTime: p.upTime,
        }))
        .sort((a, b) => (b.upTime || 0) - (a.upTime || 0)); // Sort by uptime descending

      console.log(
        `Loaded ${workingProxies.length} reliable SOCKS proxies from ${filePath} (80%+ uptime)`,
      );
      return workingProxies;
    } else {
      // TXT format: ip:port:username:password (one per line)
      const lines = fileContent.split("\n").filter((line) => line.trim());
      const proxies: ProxyItem[] = [];

      for (const line of lines) {
        const parts = line.trim().split(":");
        if (parts.length >= 2) {
          const proxy: ProxyItem = {
            ip: parts[0],
            port: parts[1],
            protocols: ["http", "https", "socks5"], // Assume these premium proxies support all
          };

          // Add authentication if provided
          if (parts.length >= 4) {
            proxy.username = parts[2];
            proxy.password = parts[3];
          }

          proxies.push(proxy);
        }
      }

      console.log(
        `Loaded ${proxies.length} authenticated proxies from ${filePath}`,
      );
      return proxies;
    }
  } catch (err) {
    console.error(`Failed to load proxy list file: ${err}`);
    return [];
  }
};

// Get proxy string for a given index (round-robin)
const getProxyForIndex = (
  index: number,
  proxies: ProxyItem[],
): string | undefined => {
  if (proxies.length === 0) return undefined;

  const proxy = proxies[index % proxies.length];

  // Use http/https for authenticated proxies (most common)
  // Auth will be handled separately via page.authenticate(), not in URL
  const protocol = proxy.username
    ? "http"
    : proxy.protocols.includes("socks5")
      ? "socks5"
      : "socks4";

  // Format: protocol://ip:port (auth handled via page.authenticate)
  return `${protocol}://${proxy.ip}:${proxy.port}`;
};

// Load accounts from JSON file
const loadAccounts = (filePath: string): Account[] => {
  try {
    const absolutePath = path.isAbsolute(filePath)
      ? filePath
      : path.join(process.cwd(), filePath);

    if (!fs.existsSync(absolutePath)) {
      console.error(`Accounts file not found: ${absolutePath}`);
      return [];
    }

    const fileContent = fs.readFileSync(absolutePath, "utf-8");
    const accounts = JSON.parse(fileContent) as Account[];

    console.log(`Loaded ${accounts.length} accounts from ${filePath}`);
    return accounts;
  } catch (err) {
    console.error(`Failed to load accounts file: ${err}`);
    return [];
  }
};

const getRandomUserAgent = () => {
  const userAgents = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/119.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:109.0) Gecko/20100101 Firefox/119.0",
    "Mozilla/5.0 (X11; Linux x86_64; rv:109.0) Gecko/20100101 Firefox/109.0",
    // Add more to vary
  ];
  return userAgents[Math.floor(Math.random() * userAgents.length)];
};

const simulateHumanBehavior = async (page: Page) => {
  // Random mouse movements
  const viewport = await page.viewport();
  if (viewport) {
    for (let i = 0; i < 5; i++) {
      await page.mouse.move(
        Math.random() * viewport.width,
        Math.random() * viewport.height,
      );
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 1000));
    }
  }

  // Random scrolls
  await page.evaluate(() => {
    window.scrollTo(0, Math.random() * 500);
  });

  // Simulate watching by occasional interactions
  setInterval(
    async () => {
      try {
        // Random scroll or click on non-interactive elements
        await page.evaluate(() => {
          const elements = document.querySelectorAll("div, span, p");
          if (elements.length > 0) {
            const el = elements[Math.floor(Math.random() * elements.length)];
            el.scrollIntoView({ behavior: "smooth" });
          }
        });
      } catch (err) {
        // Ignore if page detached
      }
    },
    60000 + Math.random() * 120000,
  ); // Every 1-3 minutes
};

(async () => {
  const options = parseArgs();
  const sessionStore = new SessionStore();

  console.log(
    `Mode: ${options.jobMode ? "Job-based (ephemeral browsers)" : "Persistent browsers"}`,
  );
  console.log(`Launching ${options.count} viewers for ${options.url}...`);

  if (options.jobMode) {
    // Job mode: Launch browsers in waves, save sessions, close browsers, repeat
    await runJobMode(options, sessionStore);
  } else {
    // Original mode: Keep browsers open indefinitely
    await runPersistentMode(options, sessionStore);
  }
})();

async function runJobMode(options: Options, sessionStore: SessionStore) {
  const viewerIds: string[] = [];

  // Load accounts if file provided
  const accounts = options.accountsFile
    ? loadAccounts(options.accountsFile)
    : [];

  // Initialize viewer sessions
  for (let i = 0; i < options.count; i++) {
    const viewerId = `viewer-${i + 1}`;
    viewerIds.push(viewerId);

    // Initialize with account cookies if available, otherwise empty session
    if (!sessionStore.getSession(viewerId)) {
      if (accounts.length > 0) {
        const accountIndex = i % accounts.length;
        const account = accounts[accountIndex];
        sessionStore.setSession(viewerId, {
          cookies: account.cookies || [],
          lastActive: Date.now(),
          account: account.username,
        });
        console.log(
          `Initialized ${viewerId} with account "${account.username}"`,
        );
      } else {
        sessionStore.setSession(viewerId, {
          cookies: [],
          lastActive: Date.now(),
        });
      }
    }
  }

  console.log(`Initialized ${options.count} viewer sessions.`);
  console.log(
    `Running continuous rotation: ${options.jobDuration / 1000}s per viewer, max ${options.maxConcurrent} concurrent`,
  );
  console.log(
    `Viewers will rotate continuously to maintain ${options.maxConcurrent} active at all times.`,
  );

  // Calculate stagger delay to maintain continuous coverage
  // If we have 100 viewers, 10 concurrent, each runs 5min:
  // Delay between starts = jobDuration / (count / maxConcurrent)
  // = 300s / (100/10) = 300s / 10 = 30s
  const staggerDelay = Math.max(
    1000,
    options.jobDuration / (options.count / options.maxConcurrent),
  );

  console.log(
    `Starting viewers every ${(staggerDelay / 1000).toFixed(1)}s to ensure continuous presence.`,
  );

  // Track active jobs to maintain concurrency limit
  const activeJobs = new Set<Promise<void>>();
  let viewerIndex = 0;

  // Continuously launch jobs with stagger
  const launchInterval = setInterval(async () => {
    // Remove completed jobs
    for (const job of activeJobs) {
      if ((job as any)._completed) {
        activeJobs.delete(job);
      }
    }

    // Launch new jobs if under limit
    while (
      activeJobs.size < options.maxConcurrent &&
      viewerIndex < options.count
    ) {
      const viewerId = viewerIds[viewerIndex];
      const job = runViewerJob(viewerId, options, sessionStore).then(() => {
        (job as any)._completed = true;
      });
      activeJobs.add(job);
      viewerIndex++;

      console.log(
        `[Queue] Started ${viewerId} (${activeJobs.size}/${options.maxConcurrent} active)`,
      );
    }

    // Reset index to rotate viewers indefinitely
    if (viewerIndex >= options.count) {
      viewerIndex = 0;
      console.log(
        `\n=== Completed full rotation, restarting from viewer-1 ===\n`,
      );
    }
  }, staggerDelay);

  // Keep running indefinitely
  await new Promise(() => {});
}

async function runViewerJob(
  viewerId: string,
  options: Options,
  sessionStore: SessionStore,
): Promise<void> {
  let browser: Browser | undefined;
  let page: Page | undefined;

  try {
    console.log(`[${viewerId}] Starting job...`);

    // Launch browser
    const launchArgs: string[] = [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--memory-pressure-off",
      "--disable-web-security",
      "--disable-features=VizDisplayCompositor",
      "--use-fake-ui-for-media-stream",
      "--enable-features=WebRTC",
      "--disable-blink-features=AutomationControlled",
    ];

    if (options.proxy) {
      launchArgs.push(`--proxy-server=${options.proxy}`);
    }

    browser = await puppeteer.launch({
      headless: options.headless,
      args: launchArgs,
    });

    page = await browser.newPage();

    // Set viewport
    const widths = [1280, 1366, 1440, 1600, 1920];
    const heights = [720, 768, 900, 1080];
    await page.setViewport({
      width: widths[Math.floor(Math.random() * widths.length)],
      height: heights[Math.floor(Math.random() * heights.length)],
    });

    // Load saved session
    const sessionData = sessionStore.getSession(viewerId);
    if (
      sessionData &&
      typeof sessionData === "object" &&
      "cookies" in sessionData
    ) {
      const cookies = (sessionData as any).cookies;
      if (Array.isArray(cookies) && cookies.length > 0) {
        for (const cookie of cookies) {
          try {
            await page.setCookie(cookie);
          } catch (e) {
            // Cookie may be invalid, skip
          }
        }
        console.log(
          `[${viewerId}] Loaded ${cookies.length} cookies from session`,
        );
      }
    }

    await page.setUserAgent(getRandomUserAgent());

    if (options.blockMedia) {
      await page.setRequestInterception(true);
      page.on("request", (req: HTTPRequest) => {
        const resourceType = req.resourceType();
        if (["image", "media", "font"].includes(resourceType)) {
          req.abort();
        } else {
          req.continue();
        }
      });
    }

    // Navigate to URL
    await page.goto(options.url, { waitUntil: "networkidle2", timeout: 45000 });
    console.log(`[${viewerId}] Page loaded`);

    // Try to play video
    try {
      await page.waitForSelector("video", { timeout: 10000 });
      await page.evaluate(() => {
        const video = document.querySelector("video") as HTMLVideoElement;
        if (video && video.paused) {
          video.play().catch(() => {});
        }
      });
      console.log(`[${viewerId}] Video playing`);
    } catch (err) {
      console.log(`[${viewerId}] No video found or play failed`);
    }

    // Simulate human behavior during job
    const viewport = await page.viewport();
    if (viewport) {
      for (let i = 0; i < 3; i++) {
        await page.mouse.move(
          Math.random() * viewport.width,
          Math.random() * viewport.height,
        );
        await new Promise((r) => setTimeout(r, 1000 + Math.random() * 2000));
      }
    }

    await page.evaluate(() => {
      window.scrollTo(0, Math.random() * 500);
    });

    // Keep watching for job duration
    const jobStart = Date.now();
    const keepAlive = setInterval(async () => {
      if (Date.now() - jobStart >= options.jobDuration) {
        clearInterval(keepAlive);
        return;
      }
      try {
        await page?.evaluate(() => window.scrollBy(0, 1));
      } catch (err) {
        clearInterval(keepAlive);
      }
    }, 30000);

    await new Promise((r) => setTimeout(r, options.jobDuration));
    clearInterval(keepAlive);

    // Save session before closing
    const cookies = await page.cookies();
    sessionStore.setSession(viewerId, {
      cookies,
      lastActive: Date.now(),
    });
    console.log(`[${viewerId}] Job complete. Saved ${cookies.length} cookies`);
  } catch (err: any) {
    console.error(`[${viewerId}] Job failed:`, err.message);
  } finally {
    // Always close browser to free RAM
    if (page) await page.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }
}

async function runPersistentMode(options: Options, sessionStore: SessionStore) {
  const browsers: Browser[] = [];
  const pages: Page[] = [];
  const contexts: any[] = []; // Browser contexts

  // Load accounts if file provided
  const accounts = options.accountsFile
    ? loadAccounts(options.accountsFile)
    : [];

  // Load proxy list if enabled
  const proxies =
    options.useProxyList && options.proxyListFile
      ? loadProxyList(options.proxyListFile)
      : [];

  try {
    if (options.useContexts) {
      // Use contexts mode: Launch few browsers, create many contexts
      // When using proxy list: launch one browser per unique proxy needed
      let numBrowsers: number;
      let contextsPerBrowser: number;

      if (proxies.length > 0) {
        // Each browser can only use one proxy, so we need browsers = min(count, proxies.length)
        // Then distribute contexts across those browsers
        numBrowsers = Math.min(options.count, proxies.length);
        contextsPerBrowser = Math.ceil(options.count / numBrowsers);
        console.log(
          `Launching ${numBrowsers} browser process(es) with ${proxies.length} available proxies for ${options.count} contexts (${contextsPerBrowser} contexts per browser)...`,
        );
      } else {
        // No proxies: use original logic
        numBrowsers = Math.ceil(options.count / options.browsersPerProcess);
        contextsPerBrowser = options.browsersPerProcess;
        console.log(
          `Launching ${numBrowsers} browser process(es) for ${options.count} contexts (${contextsPerBrowser} contexts per process)...`,
        );
      }

      // Launch browser processes (each with its own proxy if using proxy list)
      for (let b = 0; b < numBrowsers; b++) {
        const launchArgs: string[] = [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-web-security",
          "--disable-features=VizDisplayCompositor",
          "--use-fake-ui-for-media-stream",
          "--enable-features=WebRTC",
          "--disable-blink-features=AutomationControlled",
          "--disable-extensions",
          "--disable-plugins",
          "--disable-gpu",
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-background-networking",
          "--disable-background-timer-throttling",
          "--disable-backgrounding-occluded-windows",
          "--disable-renderer-backgrounding",
          "--disable-sync",
          "--metrics-recording-only",
          "--mute-audio",
        ];

        // Each browser gets its own proxy from the list
        let browserProxy: string | undefined;
        if (proxies.length > 0) {
          browserProxy = getProxyForIndex(b, proxies);
          const proxyInfo = proxies[b % proxies.length];
          const authInfo = proxyInfo.username ? ` [auth: ${proxyInfo.username}]` : '';
          const countryInfo = proxyInfo.country ? ` (${proxyInfo.country})` : '';
          console.log(
            `Browser ${b + 1}/${numBrowsers}: Using proxy ${proxyInfo.ip}:${proxyInfo.port}${countryInfo}${authInfo}`,
          );
        } else if (options.proxy) {
          browserProxy = options.proxy;
        }

        if (browserProxy) {
          launchArgs.push(`--proxy-server=${browserProxy}`);
        }

        const browser = await puppeteer.launch({
          headless: options.headless,
          args: launchArgs,
        });
        browsers.push(browser);
        console.log(`Browser process ${b + 1}/${numBrowsers} launched.`);
      }

      // Create contexts and pages - distribute across browsers
      for (let i = 0; i < options.count; i++) {
        const browserIndex = i % numBrowsers; // Round-robin across browsers
        const browser = browsers[browserIndex];

        // Create incognito context (isolated session)
        const context = await browser.createBrowserContext();
        contexts.push(context);

        const page = await context.newPage();
        
        // Set proxy authentication if needed
        if (proxies.length > 0) {
          const proxyInfo = proxies[browserIndex % proxies.length];
          if (proxyInfo.username && proxyInfo.password) {
            await page.authenticate({
              username: proxyInfo.username,
              password: proxyInfo.password,
            });
          }
        }
        
        await page.setViewport({ width: 1024, height: 768 });

        // Load cookies from accounts file (prioritized) or session store
        const viewerId = `viewer-${i + 1}`;
        let cookiesLoaded = false;

        // First, try to load from accounts file (round-robin if more viewers than accounts)
        if (accounts.length > 0) {
          const accountIndex = i % accounts.length;
          const account = accounts[accountIndex];
          console.log(
            `Context ${i + 1}: Using account "${account.username}" (${accountIndex + 1}/${accounts.length})`,
          );

          if (account.cookies && Array.isArray(account.cookies)) {
            for (const cookie of account.cookies) {
              try {
                await page.setCookie(cookie as any);
              } catch (e) {
                console.error(
                  `Failed to set cookie for account ${account.username}:`,
                  e,
                );
              }
            }
            cookiesLoaded = true;
            console.log(
              `Context ${i + 1}: Loaded ${account.cookies.length} cookies from account "${account.username}"`,
            );
          }
        }

        // Fallback to session store if no accounts file
        if (!cookiesLoaded) {
          const sessionData = sessionStore.getSession(viewerId);
          if (
            sessionData &&
            typeof sessionData === "object" &&
            "cookies" in sessionData
          ) {
            const cookies = (sessionData as any).cookies;
            if (Array.isArray(cookies) && cookies.length > 0) {
              for (const cookie of cookies) {
                try {
                  await page.setCookie(cookie);
                } catch (e) {
                  // Skip invalid cookies
                }
              }
              console.log(
                `Context ${i + 1}: Loaded cookies from session store`,
              );
            }
          }
        }

        await page.setUserAgent(getRandomUserAgent());

        if (options.blockMedia) {
          await page.setRequestInterception(true);
          page.on("request", (req: HTTPRequest) => {
            const resourceType = req.resourceType();
            if (["image", "media", "font"].includes(resourceType)) {
              req.abort();
            } else {
              req.continue();
            }
          });
        }

        try {
          await page.goto(options.url, {
            waitUntil: "networkidle2",
            timeout: 45000,
          });
          console.log(
            `Context ${i + 1}/${options.count} loaded ${options.url}`,
          );
        } catch (err: any) {
          const proxyInfo =
            proxies.length > 0 ? proxies[browserIndex % proxies.length] : null;
          console.error(
            `Context ${i + 1}: Failed to load page${proxyInfo ? ` (proxy ${proxyInfo.ip}:${proxyInfo.port} may be down)` : ""}: ${err.message}`,
          );
          // Close this context and continue
          await context.close().catch(() => {});
          contexts.pop();
          continue;
        }

        // Try to play video
        try {
          await page.waitForSelector("video", { timeout: 10000 });
          await page.evaluate(() => {
            const video = document.querySelector("video") as HTMLVideoElement;
            if (video && video.paused) {
              video.play().catch(() => {});
            }
          });
        } catch (err) {
          // Video not found or play failed
        }

        // Simulate human behavior
        await simulateHumanBehavior(page);

        // Keep alive
        const keepAlive = setInterval(async () => {
          try {
            await page.evaluate(() => window.scrollBy(0, 1));
          } catch (err: any) {
            if (err.message?.includes("detached Frame")) {
              clearInterval(keepAlive);
            }
          }
        }, 30000);

        pages.push(page);

        // Stagger context creation
        if (i < options.count - 1) {
          await new Promise((r) => setTimeout(r, 1000 + Math.random() * 2000));
        }
      }

      console.log(
        `All ${options.count} contexts created across ${numBrowsers} browser(es). Keeping them alive...`,
      );
    } else {
      // Original mode: Launch separate browser processes
      // Launch browsers in batches to manage memory
      const batches = Math.ceil(options.count / options.batchSize);
      for (let batch = 0; batch < batches; batch++) {
        const start = batch * options.batchSize;
        const end = Math.min(start + options.batchSize, options.count);
        console.log(
          `Launching batch ${batch + 1}/${batches} (${end - start} browsers)...`,
        );

        const launchPromises = Array.from(
          { length: end - start },
          async (_, i) => {
            const globalIndex = start + i;
            if (i > 0)
              await new Promise((r) =>
                setTimeout(r, 2000 + Math.random() * 5000),
              ); // Stagger within batch
            console.log(`Launching browser ${globalIndex + 1}...`);
            const launchArgs: string[] = [
              "--no-sandbox",
              "--disable-setuid-sandbox",
              "--disable-dev-shm-usage", // Use disk instead of /dev/shm
              "--disable-web-security",
              "--disable-features=VizDisplayCompositor",
              "--use-fake-ui-for-media-stream",
              "--enable-features=WebRTC",
              "--disable-blink-features=AutomationControlled",
              "--disable-extensions",
              "--disable-plugins",
              "--disable-gpu", // Reduce GPU memory
              "--no-first-run",
              "--no-default-browser-check",
              "--disable-background-networking",
              "--disable-background-timer-throttling",
              "--disable-backgrounding-occluded-windows",
              "--disable-renderer-backgrounding",
              "--disable-sync",
              "--metrics-recording-only",
              "--mute-audio",
            ];
            // Use proxy list if enabled, otherwise use single proxy
            const proxyForBrowser =
              proxies.length > 0
                ? getProxyForIndex(globalIndex, proxies)
                : options.proxy;

            if (proxyForBrowser) {
              launchArgs.push(`--proxy-server=${proxyForBrowser}`);
              if (proxies.length > 0) {
                const proxyInfo = proxies[globalIndex % proxies.length];
                console.log(
                  `Browser ${globalIndex + 1}: Using proxy ${proxyInfo.ip}:${proxyInfo.port} (${proxyInfo.country || "Unknown"})`,
                );
              }
            }
            const browser = await puppeteer.launch({
              headless: options.headless,
              args: launchArgs,
            });
            browsers.push(browser);
            console.log(`Browser ${globalIndex + 1} launched.`);
            return browser;
          },
        );

        await Promise.all(launchPromises);

        // Open pages in this batch
        for (let i = start; i < end; i++) {
          const browser = browsers[i];
          const page = await browser.newPage();
          // Use smaller, fixed viewport to reduce RAM
          await page.setViewport({
            width: 1024,
            height: 768,
          });

          // Load cookies from accounts file (prioritized) or session store
          let cookiesLoaded = false;

          // First, try to load from accounts file (round-robin if more viewers than accounts)
          if (accounts.length > 0) {
            const accountIndex = i % accounts.length;
            const account = accounts[accountIndex];
            console.log(
              `Browser ${i + 1}: Using account "${account.username}" (${accountIndex + 1}/${accounts.length})`,
            );

            if (account.cookies && Array.isArray(account.cookies)) {
              for (const cookie of account.cookies) {
                try {
                  await page.setCookie(cookie as any);
                } catch (e) {
                  console.error(
                    `Failed to set cookie for account ${account.username}:`,
                    e,
                  );
                }
              }
              cookiesLoaded = true;
              console.log(
                `Browser ${i + 1}: Loaded ${account.cookies.length} cookies from account "${account.username}"`,
              );
            }
          }

          // Fallback to session store if no accounts file
          if (!cookiesLoaded && options.sessionId) {
            const sessionStore = new SessionStore();
            const sessionData = sessionStore.getSession(options.sessionId);
            if (
              sessionData &&
              typeof sessionData === "object" &&
              "cookies" in sessionData
            ) {
              const cookies = (sessionData as any).cookies;
              if (Array.isArray(cookies)) {
                for (const cookie of cookies) {
                  await page.setCookie(cookie);
                }
                console.log(
                  `Browser ${i + 1}: Loaded cookies from session store`,
                );
              }
            }
          }

          await page.setUserAgent(getRandomUserAgent());

          if (options.blockMedia) {
            await page.setRequestInterception(true);
            page.on("request", (req: HTTPRequest) => {
              const resourceType = req.resourceType();
              if (["image", "media", "font"].includes(resourceType)) {
                req.abort();
              } else {
                req.continue();
              }
            });
          }

          await page.goto(options.url, {
            waitUntil: "networkidle2",
            timeout: 45000,
          });
          console.log(`Opened ${options.url} in browser ${i + 1}.`);

          // Try to play the video if paused
          try {
            await page.waitForSelector("video", { timeout: 10000 });
            await page.evaluate(() => {
              const video = document.querySelector("video") as HTMLVideoElement;
              if (video && video.paused) {
                video.play().catch(() => {});
              }
            });
            console.log("Attempted to play video in browser " + (i + 1));
          } catch (err) {
            console.log("No video or play failed in browser " + (i + 1));
          }

          // Simulate human behavior
          await simulateHumanBehavior(page);

          // Keep alive
          const keepAlive = setInterval(async () => {
            try {
              await page.evaluate(() => window.scrollBy(0, 1));
            } catch (err: any) {
              if (err.message?.includes("detached Frame")) {
                console.log(
                  "Page detached, stopping keepalive for browser " + (i + 1),
                );
                clearInterval(keepAlive);
              } else {
                console.error(
                  "Keepalive failed for browser " + (i + 1) + ":",
                  err,
                );
                clearInterval(keepAlive);
              }
            }
          }, 30000);

          pages.push(page);
        }
      }

      console.log(
        `All ${options.count} browsers launched and pages opened. Keeping them alive...`,
      );
    }

    console.log("Press Ctrl+C to close.");

    // Wait indefinitely
    await new Promise(() => {});
  } catch (err) {
    console.error("Error:", err);
    process.exitCode = 1;
  } finally {
    // Cleanup on exit
    process.on("SIGINT", async () => {
      console.log("Shutting down browsers and contexts...");
      for (const page of pages) {
        await page.close().catch(() => {});
      }
      for (const context of contexts) {
        await context.close().catch(() => {});
      }
      for (const browser of browsers) {
        await browser.close().catch(() => {});
      }
      process.exit(0);
    });
  }
}

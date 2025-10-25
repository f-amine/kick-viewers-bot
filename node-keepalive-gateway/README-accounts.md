# Kick.com Viewer Bot - Account Authentication Guide

## Overview
You can now use multiple Kick.com accounts to run viewers with authenticated sessions. This makes the viewers appear more legitimate and can help with viewer count recognition.

## How to Get Your Kick.com Cookies

### Method 1: Browser DevTools (Recommended)

1. **Open Kick.com in your browser** and log in to your account
2. **Open Developer Tools**:
   - Chrome/Edge: Press `F12` or `Ctrl+Shift+I` (Windows) / `Cmd+Option+I` (Mac)
   - Firefox: Press `F12` or `Ctrl+Shift+K`
3. **Go to the Application/Storage tab**:
   - Chrome/Edge: Click "Application" tab → "Cookies" → "https://kick.com"
   - Firefox: Click "Storage" tab → "Cookies" → "https://kick.com"
4. **Copy important cookies**:
   - Look for cookies named: `kick_session`, `XSRF-TOKEN`, `remember_web`, etc.
   - For each cookie, note down: `name`, `value`, `domain`, `path`, `httpOnly`, `secure`

### Method 2: Use EditThisCookie Extension (Easier)

1. Install "EditThisCookie" extension for your browser
2. Log in to Kick.com
3. Click the cookie icon in your toolbar
4. Click "Export" (bottom right)
5. Paste the exported JSON into your accounts file

## Creating Your Accounts File

Create a file named `accounts.json` in the project root:

```json
[
  {
    "username": "account1",
    "cookies": [
      {
        "name": "kick_session",
        "value": "eyJpdiI6InNvbWV0b2tlbiIsInZhbHVlIjoiYW5vdGhlcnRva2VuIn0%3D",
        "domain": ".kick.com",
        "path": "/",
        "httpOnly": true,
        "secure": true,
        "sameSite": "Lax"
      },
      {
        "name": "XSRF-TOKEN",
        "value": "some-xsrf-token-value",
        "domain": ".kick.com",
        "path": "/",
        "httpOnly": false,
        "secure": true,
        "sameSite": "Lax"
      }
    ]
  },
  {
    "username": "account2",
    "cookies": [
      {
        "name": "kick_session",
        "value": "another-session-token-here",
        "domain": ".kick.com",
        "path": "/",
        "httpOnly": true,
        "secure": true
      }
    ]
  }
]
```

### Important Cookie Fields:

- **name**: Cookie name (e.g., "kick_session")
- **value**: Cookie value (the long token string)
- **domain**: Usually ".kick.com" (note the leading dot)
- **path**: Usually "/"
- **httpOnly**: true for session cookies, false for XSRF tokens
- **secure**: Usually true for HTTPS sites like Kick
- **sameSite**: "Lax", "Strict", or "None" (optional)

## Using Accounts in the Script

### Run with accounts file:

```bash
# Context mode (recommended - low RAM)
pnpm exec ts-node src/scripts/openMany.ts \
  --count=100 \
  --accounts-file=accounts.json \
  --use-contexts=true \
  --browsers-per-process=50 \
  --headless=true \
  --block-media=true

# You can also use an absolute path
pnpm exec ts-node src/scripts/openMany.ts \
  --count=50 \
  --accounts-file=/home/user/my-kick-accounts.json \
  --use-contexts=true
```

## How Account Distribution Works

- **Round-robin assignment**: If you have 5 accounts and run 100 viewers, each account will be used 20 times
- **Account 1** → Viewers 1, 6, 11, 16, 21, ... (every 5th starting from 1)
- **Account 2** → Viewers 2, 7, 12, 17, 22, ... (every 5th starting from 2)
- **Account 3** → Viewers 3, 8, 13, 18, 23, ...
- And so on...

## Output Example

When running with accounts, you'll see:
```
Loaded 3 accounts from accounts.json
Launching 2 browser process(es) for 100 contexts (50 contexts per process)...
Browser process 1 launched.
Browser process 2 launched.
Context 1: Using account "account1" (1/3)
Context 1: Loaded 2 cookies from account "account1"
Context 2: Using account "account2" (2/3)
Context 2: Loaded 2 cookies from account "account2"
Context 3: Using account "account3" (3/3)
Context 3: Loaded 2 cookies from account "account3"
Context 4: Using account "account1" (1/3)
...
```

## Tips

1. **Use multiple accounts**: More accounts = more realistic distribution
2. **Keep cookies fresh**: Cookies expire. Update your accounts.json every few days
3. **Test first**: Try with `--count=5` to verify your cookies work before scaling to 100
4. **Privacy**: Keep your `accounts.json` file private! It contains your login sessions

## File Structure

```
node-keepalive-gateway/
├── accounts.json              # Your real accounts (DO NOT COMMIT)
├── accounts.example.json      # Example template
├── src/
│   └── scripts/
│       └── openMany.ts        # Updated with account support
└── README-accounts.md         # This file
```

## Troubleshooting

**"Failed to load accounts file"**
- Check the file path is correct
- Verify the JSON is valid (use jsonlint.com)
- Use absolute path if relative path doesn't work

**"Cookies not working"**
- Make sure `domain` is ".kick.com" (with leading dot)
- Check `httpOnly` and `secure` flags match the original cookies
- Verify cookies haven't expired
- Try re-exporting fresh cookies from your browser

**"Account still shows as logged out"**
- You may need additional cookies beyond just `kick_session`
- Export ALL cookies from Kick.com to be sure
- Some sites need localStorage/sessionStorage too (not currently supported)

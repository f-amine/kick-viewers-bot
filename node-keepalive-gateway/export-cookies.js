3333// Paste this script into the browser console while on kick.com to export cookies

(function exportKickCookies() {
  // Get all cookies for kick.com
  const cookies = document.cookie.split(';').map(c => c.trim());
  
  const cookieObjects = cookies.map(cookieString => {
    const [name, value] = cookieString.split('=');
    return {
      name: name.trim(),
      value: value,
      domain: '.kick.com',
      path: '/',
      httpOnly: false, // Can't detect this from JS, assume false
      secure: window.location.protocol === 'https:',
      sameSite: 'Lax'
    };
  });

  const account = {
    username: prompt('Enter account username/identifier:', 'account1'),
    cookies: cookieObjects
  };

  console.log('\n=== COPY THE JSON BELOW ===\n');
  console.log(JSON.stringify(account, null, 2));
  console.log('\n=== Paste this into your accounts.json file ===\n');
  
  // Try to copy to clipboard
  const jsonString = JSON.stringify(account, null, 2);
  navigator.clipboard.writeText(jsonString)
    .then(() => console.log('✅ Copied to clipboard!'))
    .catch(() => console.log('⚠️ Could not copy to clipboard, please copy manually'));
    
  return account;
})();

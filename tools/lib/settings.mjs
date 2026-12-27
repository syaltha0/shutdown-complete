/** Commit ordinary preference drafts before a persistence assertion or leaving Settings. */
export async function saveSettings(page) {
 await page.waitForTimeout(100);
 const bar = page.locator('.settings-draft-bar');
 if (!await bar.count()) return;
 // the page shows a change as saved at once and sends it a moment later: what reads the server next needs it there
 const arrived = page.waitForResponse(r => r.request().method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/'), {timeout: 3000}).catch(() => {});
 await bar.locator('button').last().click();
 await bar.waitFor({state:'hidden'});
 await arrived;
}

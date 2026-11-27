/** Commit ordinary preference drafts before a persistence assertion or leaving Settings. */
export async function saveSettings(page) {
 await page.waitForTimeout(100);
 const bar = page.locator('.settings-draft-bar');
 if (!await bar.count()) return;
 await bar.locator('button').last().click();
 await bar.waitFor({state:'hidden'});
}

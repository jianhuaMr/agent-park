// A picture of the window as it is now.
await page.screenshot({ path: OUT + '/shot.png' });
return { ok: errors.length === 0, picture: OUT + '/shot.png', errors };

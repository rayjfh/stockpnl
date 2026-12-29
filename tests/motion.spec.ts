import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 375, height: 812 } });

test("切換分頁時完整顯示數字，圓環展開時仍可選取", async ({ page }) => {
  await page.goto("./");
  const total = page.locator(".summary strong");
  await expect(total).toContainText(",");
  const amount = await total.innerText();
  // Inspect the actual CSS animation without racing its short duration.
  await page.addStyleTag({
    content: "main * { animation-play-state: paused !important; }",
  });
  const holdings = page.getByRole("button", { name: "我的持股" });
  await holdings.click();
  const number = page.locator(".valuation strong .number-roll");
  await expect(number).toHaveText(amount);
  await expect(number).toHaveCSS("animation-name", "number-roll");
  const ring = page.locator(".allocation-ring canvas");
  const angle = await ring.evaluate((element) => {
    const animation = element.getAnimations()[0];
    const duration = Number(animation.effect!.getTiming().duration);
    animation.currentTime = duration / 2;
    return getComputedStyle(element).getPropertyValue("--allocation-sweep");
  });
  expect(angle).toBe("180deg");
  await ring.click({ position: { x: 90, y: 28 } });
  await expect(page.locator(".allocation-ring b")).toContainText("%");
  await expect(page.locator('.weights [aria-pressed="true"]')).toHaveCount(1);
  await page.getByRole("button", { name: "損益歷史" }).click();
  await expect(page.locator("main .number-roll").first()).toHaveCSS(
    "animation-name",
    "number-roll",
  );
  await page.getByRole("button", { name: "投資總覽" }).click();
  await expect(total).toHaveText(amount);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await holdings.click();
  await expect(ring).toHaveCSS("animation-name", "none");
  await expect(number).toHaveCSS("animation-name", "none");
  await expect(number).toHaveText(amount);
});

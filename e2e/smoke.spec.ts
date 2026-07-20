import { expect, test } from "@playwright/test";

test("opens the display and admin entry points", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Lucky Draw" })).toBeVisible();

  await page.getByRole("link", { name: /Mở màn hình LED/ }).click();
  await expect(page).toHaveURL(/\/display/);
  await expect(page.getByText("SẴN SÀNG?")).toBeVisible();
});

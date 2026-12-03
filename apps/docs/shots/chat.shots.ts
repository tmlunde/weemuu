// Chat: a thread with Olli about a 502, its tool calls folded, an ask to Duuni and the Allow card.
import { fakeChat, T1 } from "./fakes-work.ts";
import { isPhone, shell, shoot, test } from "./shoot.ts";

test("chat", async ({ page }) => {
  await fakeChat(page, isPhone(page));
  await shell(page, { waiting: 1 });
  await page.goto(`/chat.html?thread=${T1}`);
  await page.locator(".chat-msg").first().waitFor();
  await shoot(page, "chat");
});

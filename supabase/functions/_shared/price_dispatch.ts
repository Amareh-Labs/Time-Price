import { createAppNotification, updateUser } from "./db.ts";
import { fetchMarketQuotesCached, MarketQuote } from "./prices.ts";
import {
  deleteMessage,
  editMessageTextStrict,
  sendMessage,
} from "./telegram.ts";
import { BotUser } from "./types.ts";
import { renderLivePricesView } from "./ui.ts";

function stripHtmlCompact(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

export async function dispatchUserPriceMessage(
  user: BotUser,
  preloadedQuotesMap?: Map<string, MarketQuote>,
  isScheduled = true,
): Promise<boolean> {
  if (!user.price_symbols || user.price_symbols.length === 0) return false;

  let quotes: MarketQuote[];
  if (preloadedQuotesMap) {
    quotes = user.price_symbols
      .map((id) => preloadedQuotesMap.get(id))
      .filter((q): q is MarketQuote => Boolean(q));
  } else {
    quotes = await fetchMarketQuotesCached(user.price_symbols);
  }
  if (quotes.length === 0) return false;

  const view = renderLivePricesView(user, quotes, isScheduled);
  let safeText = view.text;
  if (safeText.length > 3950) {
    const kept: string[] = [];
    let len = 0;
    for (const line of view.text.split("\n")) {
      if (len + line.length + 1 > 3850) break;
      kept.push(line);
      len += line.length + 1;
    }
    safeText = `${kept.join("\n")}\n\n<i>... ادامه فهرست در مینی‌اپ شیشه‌ای قابل مشاهده است</i>`;
  }
  const nowIso = new Date().toISOString();
  const channel = user.notify_channel ?? "bot";
  const sendToApp = !isScheduled ? false : (channel === "app" || channel === "both");
  const sendToBot = user.chat_id > 0 && (!isScheduled || channel === "bot" || channel === "both");

  if (sendToApp) {
    await createAppNotification(
      user.chat_id,
      "price",
      "💹 گزارش ساعتی قیمت بازار",
      stripHtmlCompact(safeText),
    ).catch((e) => console.warn("App price notification warning:", e));
  }

  if (!sendToBot) {
    if (sendToApp) {
      await updateUser(user.chat_id, { price_last_sent_at: nowIso });
      return true;
    }
    return false;
  }

  if (user.price_notify_mode === "edit" && user.price_last_message_id) {
    const edited = await editMessageTextStrict(
      user.chat_id,
      user.price_last_message_id,
      safeText,
      view.keyboard,
    );
    if (edited) {
      await updateUser(user.chat_id, { price_last_sent_at: nowIso });
      return true;
    }
  }

  const sent = await sendMessage(user.chat_id, safeText, view.keyboard);
  if (
    user.price_last_message_id &&
    sent.message_id &&
    user.price_last_message_id !== sent.message_id
  ) {
    await deleteMessage(user.chat_id, user.price_last_message_id);
  }
  await updateUser(user.chat_id, {
    price_last_sent_at: nowIso,
    price_last_message_id: sent.message_id ?? user.price_last_message_id,
  });
  return true;
}

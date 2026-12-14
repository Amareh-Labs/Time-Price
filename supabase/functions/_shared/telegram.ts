import { InlineButton } from "./types.ts";

function getBotToken(): string {
  const tok = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!tok) throw new Error("Missing TELEGRAM_BOT_TOKEN");
  return tok;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripStyles(keyboard: InlineButton[][]): InlineButton[][] {
  return keyboard.map((row) =>
    row.map(({ style: _s, ...rest }) => rest)
  );
}

function stripReplyStyles(
  keyboard: Array<Array<{ text: string; web_app?: { url: string }; style?: string }>>,
) {
  return keyboard.map((row) =>
    row.map(({ style: _s, ...rest }) => rest)
  );
}

async function tgCall(
  method: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const url = `https://api.telegram.org/bot${getBotToken()}/${method}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json() as {
    ok: boolean;
    result?: Record<string, unknown>;
    description?: string;
    error_code?: number;
  };

  if (!data.ok) {
    const desc = data.description ?? "Unknown Telegram error";
    // Fallback if style field is ever rejected
    if (
      desc.toLowerCase().includes("style") &&
      payload.reply_markup &&
      typeof payload.reply_markup === "object"
    ) {
      const rm = payload.reply_markup as {
        inline_keyboard?: InlineButton[][];
        keyboard?: Array<Array<{ text: string; web_app?: { url: string }; style?: string }>>;
      };
      if (Array.isArray(rm.inline_keyboard) || Array.isArray(rm.keyboard)) {
        const retryPayload = {
          ...payload,
          reply_markup: {
            ...rm,
            ...(rm.inline_keyboard ? { inline_keyboard: stripStyles(rm.inline_keyboard) } : {}),
            ...(rm.keyboard ? { keyboard: stripReplyStyles(rm.keyboard) } : {}),
          },
        };
        const retryRes = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(retryPayload),
        });
        const retryData = await retryRes.json();
        if (retryData.ok) return retryData.result;
      }
    }
    throw new Error(`Telegram ${method} failed (${data.error_code}): ${desc}`);
  }
  return data.result ?? {};
}

export async function sendMessage(
  chatId: number | string,
  text: string,
  inlineKeyboard?: InlineButton[][],
): Promise<{ message_id?: number }> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  return (await tgCall("sendMessage", payload)) as { message_id?: number };
}

export async function sendDocument(
  chatId: number | string,
  documentFileIdOrUrl: string,
  caption?: string,
  inlineKeyboard?: InlineButton[][],
): Promise<{ message_id?: number }> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    document: documentFileIdOrUrl,
    parse_mode: "HTML",
  };
  if (caption) payload.caption = caption;
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  return (await tgCall("sendDocument", payload)) as { message_id?: number };
}

export async function sendPersistentWebAppBar(
  chatId: number,
  text: string,
  buttonText: string,
  webAppUrl: string,
): Promise<void> {
  await tgCall("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: {
      keyboard: [
        [
          {
            text: buttonText,
            web_app: { url: webAppUrl },
            style: "success",
          },
        ],
      ],
      resize_keyboard: true,
      is_persistent: true,
    },
  });
}

export async function editMessageText(
  chatId: number,
  messageId: number,
  text: string,
  inlineKeyboard?: InlineButton[][],
): Promise<void> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  try {
    await tgCall("editMessageText", payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Ignore harmless "message is not modified" error when user clicks same tab
    if (msg.includes("message is not modified")) return;
    // If message is too old or deleted, send a fresh message instead
    if (
      msg.includes("message to edit not found") ||
      msg.includes("message can't be edited") ||
      msg.includes("there is no text in the message to edit")
    ) {
      await sendMessage(chatId, text, inlineKeyboard);
      return;
    }
    throw err;
  }
}

export async function deleteMessage(
  chatId: number | string,
  messageId: number,
): Promise<void> {
  try {
    await tgCall("deleteMessage", {
      chat_id: chatId,
      message_id: messageId,
    });
  } catch {
    // Message may already be deleted or older than 48 hours
  }
}

export async function editMessageTextStrict(
  chatId: number,
  messageId: number,
  text: string,
  inlineKeyboard?: InlineButton[][],
): Promise<boolean> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  try {
    await tgCall("editMessageText", payload);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("message is not modified")) return true;
    return false;
  }
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string,
  showAlert = false,
): Promise<void> {
  try {
    await tgCall("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      text,
      show_alert: showAlert,
    });
  } catch (err) {
    console.warn("answerCallbackQuery warning:", err);
  }
}

export async function approveChatJoinRequest(
  chatId: number | string,
  userId: number,
): Promise<void> {
  await tgCall("approveChatJoinRequest", {
    chat_id: chatId,
    user_id: userId,
  });
}

export async function isChannelMember(
  userId: number,
  channelId = "@TimePrice7",
): Promise<boolean> {
  try {
    const res = await tgCall("getChatMember", {
      chat_id: channelId,
      user_id: userId,
    });
    const status = String(res.status ?? "");
    if (status === "creator" || status === "administrator" || status === "member") {
      return true;
    }
    if (status === "restricted") {
      return res.is_member === true;
    }
    return false;
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (msg.includes("user not found") || msg.includes("participant") || msg.includes("400")) {
      return false;
    }
    console.warn("isChannelMember transient error (allowing):", err);
    return true;
  }
}

export async function answerInlineQuery(
  inlineQueryId: string,
  results: Array<Record<string, unknown>>,
  cacheTime = 15,
  options?: {
    isPersonal?: boolean;
    button?: { text: string; start_parameter?: string; web_app?: { url: string } };
  },
): Promise<void> {
  const payload: Record<string, unknown> = {
    inline_query_id: inlineQueryId,
    results,
    cache_time: cacheTime,
    is_personal: options?.isPersonal ?? false,
  };
  if (options?.button) {
    payload.button = options.button;
  }
  try {
    await tgCall("answerInlineQuery", payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("style")) {
      const stripped = results.map((r) => {
        const rm = r.reply_markup as { inline_keyboard?: InlineButton[][] } | undefined;
        if (rm?.inline_keyboard) {
          return {
            ...r,
            reply_markup: { inline_keyboard: stripStyles(rm.inline_keyboard) },
          };
        }
        return r;
      });
      await tgCall("answerInlineQuery", {
        ...payload,
        results: stripped,
      });
      return;
    }
    throw err;
  }
}

export async function sendLongMessage(
  chatId: number,
  blocks: string[],
  inlineKeyboard?: InlineButton[][],
): Promise<void> {
  const MAX_LEN = 3800;
  const chunks: string[] = [];
  let current = "";

  for (const block of blocks) {
    if (current.length + block.length + 2 > MAX_LEN) {
      if (current) chunks.push(current);
      if (block.length > MAX_LEN) {
        chunks.push(block.slice(0, MAX_LEN));
        current = "";
      } else {
        current = block;
      }
    } else {
      current = current ? `${current}\n\n${block}` : block;
    }
  }
  if (current) chunks.push(current);
  if (chunks.length === 0) return;

  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    await sendMessage(chatId, chunks[i], isLast ? inlineKeyboard : undefined);
  }
}

export async function getChatInfo(
  chatId: number | string,
): Promise<{
  id?: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  bio?: string;
} | null> {
  try {
    return (await tgCall("getChat", { chat_id: chatId })) as {
      id?: number;
      first_name?: string;
      last_name?: string;
      username?: string;
      bio?: string;
    };
  } catch {
    return null;
  }
}

export async function getUserProfilePhotoFileId(
  userId: number,
): Promise<string | null> {
  try {
    const res = (await tgCall("getUserProfilePhotos", {
      user_id: userId,
      limit: 1,
    })) as { photos?: Array<Array<{ file_id?: string }>> };
    const sizes = res?.photos?.[0];
    if (!sizes || sizes.length === 0) return null;
    return sizes[sizes.length - 1]?.file_id ?? null;
  } catch {
    return null;
  }
}

export async function sendPhoto(
  chatId: number | string,
  photo: string,
  caption: string,
  inlineKeyboard?: InlineButton[][],
): Promise<{ message_id?: number }> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    photo,
    caption,
    parse_mode: "HTML",
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  return (await tgCall("sendPhoto", payload)) as { message_id?: number };
}

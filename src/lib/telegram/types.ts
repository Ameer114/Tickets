import { z } from "zod";

export const telegramUserSchema = z.object({
  id: z.number().int().positive(),
  is_bot: z.boolean().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  username: z.string().optional(),
});

export const telegramChatSchema = z.object({
  id: z.number().int(),
  type: z.string(),
});

export const telegramMessageSchema = z.object({
  message_id: z.number().int(),
  from: telegramUserSchema.optional(),
  chat: telegramChatSchema,
  text: z.string().optional(),
});

export const telegramCallbackQuerySchema = z.object({
  id: z.string().min(1),
  from: telegramUserSchema,
  message: telegramMessageSchema.optional(),
  data: z.string().optional(),
});

export const telegramUpdateSchema = z.object({
  update_id: z.number().int().nonnegative(),
  message: telegramMessageSchema.optional(),
  callback_query: telegramCallbackQuerySchema.optional(),
});

export type TelegramUserPayload = z.infer<typeof telegramUserSchema>;
export type TelegramMessagePayload = z.infer<typeof telegramMessageSchema>;
export type TelegramCallbackQueryPayload = z.infer<typeof telegramCallbackQuerySchema>;
export type TelegramUpdatePayload = z.infer<typeof telegramUpdateSchema>;

export type TelegramInlineKeyboardButton =
  | {
      text: string;
      callback_data: string;
    }
  | {
      text: string;
      url: string;
    };

export type TelegramInlineKeyboardMarkup = {
  inline_keyboard: TelegramInlineKeyboardButton[][];
};

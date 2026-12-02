import { BotService } from '../bot/bot.service';

function fixture() {
  const commands = new Map<string, (ctx: any) => Promise<void>>();
  const app = { chatId: '123456789', text: 'Диалоги MyMuse', url: 'https://mymuseclub.com/support/operator' };
  const support = { handleOperatorStart: jest.fn(async () => 'Поддержка MyMuse подключена. Сообщения посетителей будут приходить сюда.'), operatorAppFor: jest.fn(async () => app as typeof app | null) };
  const telegram = { command: jest.fn((name, handler) => commands.set(name, handler)), on: jest.fn(), catch: jest.fn(), api: { setChatMenuButton: jest.fn(async () => true) } };
  const service = new BotService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any, support as any);
  (service as any).bot = telegram;
  (service as any).registerHandlers();
  return { service, telegram, support, app, start: commands.get('start')! };
}

describe('Support Mini App bot entry', () => {
  it('shows the fixed WebApp inline button and scoped menu only after confirmed binding', async () => {
    const f = fixture(); const ctx = { chat: { id: 123456789, type: 'private' }, from: { id: 123456789, username: 'love_manager_msk' }, message: { text: '/start support_' + 'a'.repeat(48) }, reply: jest.fn(async () => undefined) };
    await f.start(ctx);
    expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('Поддержка MyMuse подключена.'), { reply_markup: { inline_keyboard: [[{ text: f.app.text, web_app: { url: f.app.url } }]] } });
    expect(f.telegram.api.setChatMenuButton).toHaveBeenCalledWith({ chat_id: 123456789, menu_button: { type: 'web_app', text: f.app.text, web_app: { url: f.app.url } } });
    expect(f.support.operatorAppFor).toHaveBeenCalledWith({ telegramUserId: '123456789', chatId: '123456789', username: 'love_manager_msk' });
  });

  it('keeps failure replies and never changes menus for invalid binding or unbound restart', async () => {
    const f = fixture(); f.support.handleOperatorStart.mockResolvedValue('Ссылка устарела или уже использована.');
    const ctx = { chat: { id: 123456789 }, from: { id: 123456789 }, message: { text: '/start support_bad' }, reply: jest.fn(async () => undefined) };
    await f.start(ctx);
    expect(ctx.reply).toHaveBeenCalledWith('Ссылка устарела или уже использована.');
    expect(f.support.operatorAppFor).not.toHaveBeenCalled(); expect(f.telegram.api.setChatMenuButton).not.toHaveBeenCalled();
    f.support.operatorAppFor.mockResolvedValue(null);
    await (f.service as any).reconcileSupportMenu();
    expect(f.telegram.api.setChatMenuButton).not.toHaveBeenCalled();
  });
});

import { BotService } from './bot.service';

function fixture() {
  const support = { handleOperatorStart: jest.fn(), handleOperatorReply: jest.fn() };
  const wizard = { get: jest.fn(), clear: jest.fn() };
  const users = { findByTelegramId: jest.fn().mockResolvedValue(null) };
  const commands = new Map<string, (ctx: any) => Promise<void>>();
  const events = new Map<string, (ctx: any) => Promise<void>>();
  const service = new BotService(
    { get: () => '' } as any, users as any, wizard as any,
    {} as any, {} as any, {} as any, support as any,
  );
  (service as any).bot = {
    command: (name: string, handler: (ctx: any) => Promise<void>) => commands.set(name, handler),
    on: (name: string, handler: (ctx: any) => Promise<void>) => events.set(name, handler),
    catch: jest.fn(),
  };
  (service as any).registerHandlers();
  const relay = jest.spyOn(service as any, 'handleRelayText').mockResolvedValue(undefined);
  const ctx = {
    chat: { id: 123, type: 'private' }, from: { id: 123, username: 'love_manager_msk' },
    message: { text: 'Ответ посетителю', reply_to_message: { message_id: 77 } },
    update: { update_id: 88 }, reply: jest.fn().mockResolvedValue({}),
  };
  return { support, wizard, commands, events, ctx, relay };
}

describe('Support chat routing in the existing MyMuse bot', () => {
  it('uses the dedicated support binding without entering profile-link or wizard flows', async () => {
    const f = fixture(); f.ctx.message.text = '/start support_' + 'a'.repeat(48);
    f.support.handleOperatorStart.mockResolvedValue('Чат поддержки подключён.');
    await f.commands.get('start')!(f.ctx);
    expect(f.support.handleOperatorStart).toHaveBeenCalledWith('support_' + 'a'.repeat(48), {
      telegramUserId: '123', chatId: '123', username: 'love_manager_msk',
    });
    expect(f.ctx.reply).toHaveBeenCalledWith('Чат поддержки подключён.');
    expect(f.wizard.get).not.toHaveBeenCalled(); expect(f.relay).not.toHaveBeenCalled();
  });

  it('does not consume ordinary start commands as operator bindings', async () => {
    const f = fixture(); f.ctx.message.text = '/start';
    await f.commands.get('start')!(f.ctx);
    expect(f.support.handleOperatorStart).not.toHaveBeenCalled();
    expect(f.ctx.reply).toHaveBeenCalledTimes(1);
  });

  it('contains binding failures without exposing errors or entering another flow', async () => {
    const f = fixture(); f.ctx.message.text = '/start support_' + 'a'.repeat(48);
    f.support.handleOperatorStart.mockRejectedValue(new Error('private credential must never reach Telegram'));
    await f.commands.get('start')!(f.ctx);
    expect(f.ctx.reply).toHaveBeenCalledWith(expect.stringContaining('Не получилось подключить чат поддержки'));
    expect(JSON.stringify(f.ctx.reply.mock.calls)).not.toContain('private credential');
    expect(f.relay).not.toHaveBeenCalled();
  });

  it('routes a recognized support reply before model creation and profile relays', async () => {
    const f = fixture(); f.support.handleOperatorReply.mockResolvedValue(true);
    await f.events.get('message:text')!(f.ctx);
    expect(f.support.handleOperatorReply).toHaveBeenCalledWith({
      telegramUserId: '123', chatId: '123', replyToMessageId: 77,
      text: 'Ответ посетителю', updateId: 88,
    });
    expect(f.wizard.get).not.toHaveBeenCalled(); expect(f.relay).not.toHaveBeenCalled();
  });

  it('preserves profile relay routing for an unrelated reply', async () => {
    const f = fixture(); f.support.handleOperatorReply.mockResolvedValue(false);
    await f.events.get('message:text')!(f.ctx);
    expect(f.relay).toHaveBeenCalledWith(f.ctx);
  });

  it('does not forward group replies into guest support', async () => {
    const f = fixture(); f.ctx.chat.type = 'group'; f.ctx.chat.id = -100;
    await f.events.get('message:text')!(f.ctx);
    expect(f.support.handleOperatorReply).not.toHaveBeenCalled();
    expect(f.relay).toHaveBeenCalledWith(f.ctx);
  });

  it('does not forward normal Telegram messages into guest support', async () => {
    const f = fixture(); delete (f.ctx.message as any).reply_to_message;
    await f.events.get('message:text')!(f.ctx);
    expect(f.support.handleOperatorReply).not.toHaveBeenCalled(); expect(f.relay).toHaveBeenCalled();
  });

  it('does not leak a failed support reply into model or profile conversations', async () => {
    const f = fixture(); f.support.handleOperatorReply.mockRejectedValue(new Error('sensitive database error'));
    await f.events.get('message:text')!(f.ctx);
    expect(f.ctx.reply).toHaveBeenCalledWith('Не удалось подтвердить доставку ответа на сайт. Сообщите администратору.');
    expect(f.relay).not.toHaveBeenCalled(); expect(f.wizard.get).not.toHaveBeenCalled();
    expect(JSON.stringify(f.ctx.reply.mock.calls)).not.toContain('sensitive database');
  });
});

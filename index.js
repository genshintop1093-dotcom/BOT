import { Client, Events, Partials, AuditLogEvent } from "discord.js";
import { REST, Routes, ApplicationFlagsBitField } from "discord.js";
import { log, config, get, db, mention, row, btn } from "./core.js";
import { commands, route, queue } from "./commands.js";
import { landing } from "./tickets.js";
import { tick } from "./events.js";
import { message } from "./moderation.js";
import { safe } from "./panel.js";
if (
  !process.env.DISCORD_TOKEN?.trim() ||
  process.env.DISCORD_TOKEN === "your_key_here"
) {
  console.error("Задайте DISCORD_TOKEN и запустите npm start.");
  process.exit(1);
}
function loginError(e) {
  const reason =
    e.status === 401 || e.code === "TokenInvalid"
      ? "Discord отклонил токен. Проверьте .env."
      : e.message === "Used disallowed intents"
        ? "Discord запретил события. Проверьте Privileged Gateway Intents."
        : String(e.cause?.code || e.code || e.message || e.name).replaceAll(
            process.env.DISCORD_TOKEN,
            "***",
          );
  console.error("Ошибка подключения •", reason);
  process.exit(1);
}
const app = await new REST({ timeout: 30000, retries: 5 })
  .setToken(process.env.DISCORD_TOKEN)
  .get(Routes.currentApplication())
  .catch(loginError);
const flags = new ApplicationFlagsBitField(app.flags);
const members = flags.any([
  "GatewayGuildMembers",
  "GatewayGuildMembersLimited",
]);
const content = flags.any([
  "GatewayMessageContent",
  "GatewayMessageContentLimited",
]);
if (!members || !content) {
  console.warn(
    "Ограниченный режим. Включите Bot → Privileged Gateway Intents и перезапустите бота.",
  );
  console.warn(
    "https://discord.com/developers/applications/" + app.id + "/bot",
  );
  if (!members)
    console.warn(
      "Server Members Intent — приветствия, стартовые роли и список сотрудников.",
    );
  if (!content)
    console.warn(
      "Message Content Intent — фильтрация текста и история сообщений.",
    );
}
const client = new Client({
  rest: { timeout: 30000, retries: 5 },
  intents: [
    "Guilds",
    ...(members ? ["GuildMembers"] : []),
    "GuildModeration",
    "GuildMessages",
    "GuildVoiceStates",
    ...(content ? ["MessageContent"] : []),
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
  allowedMentions: { parse: [] },
});
const on = (event, fn) =>
  client.on(event, (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch((e) => console.error(event, e?.code || "APP", e?.message || e)),
  );
async function init(g) {
  const c = config(g.id);
  if (c.post)
    await g.channels.cache
      .get(c.post.channel)
      ?.messages.edit(c.post.id, landing(c))
      .catch((e) =>
        console.warn("Не удалось обновить панель вступления", e.code),
      );
  await g.commands.set(commands);
  if (members) await g.members.fetch();
  console.log("Готово •", g.name);
}
function timer() {
  db.prepare(
    "DELETE FROM data WHERE k IN ('draft','interaction') AND json_extract(v,'$.time')<?",
  ).run(Date.now() - 1800000);
  for (const g of client.guilds.cache.values()) queue(g.id, () => tick(g));
}
client.once(Events.ClientReady, () => {
  console.log(
    "Гнев Монолита подключён к Discord. Серверов •",
    client.guilds.cache.size,
  );
  for (const g of client.guilds.cache.values()) init(g).catch(console.error);
  timer();
  setInterval(timer, 30000);
});
on(Events.GuildCreate, async (g) => {
  await init(g);
  const c = config(g.id);
  if (c.logsConfirmed) return;
  const channel = g.systemChannel;
  if (!channel?.isTextBased?.()) return;
  await channel
    .send({
      content:
        "Гнев Монолита подключён. Высшая администрация должна подтвердить создание приватных каналов логов.",
      components: [row(btn("confirmLogs", "Подтвердить и создать логи", 1))],
    })
    .catch(() => {});
});
on(Events.VoiceStateUpdate, async (oldState, newState) => {
  if (newState.member?.user.bot) return;
  const g = newState.guild,
    c = config(g.id);
  if (
    newState.channelId === c.personalVoiceCreator &&
    oldState.channelId !== newState.channelId
  ) {
    const channel = await g.channels.create({
      name: "🔊 " + newState.member.displayName,
      type: c.personalVoiceType === 13 ? 13 : 2,
      parent: c.personalVoiceCategory || newState.channel.parentId || undefined,
      permissionOverwrites: [
        { id: g.roles.everyone.id, deny: ["Connect", "ViewChannel"] },
        ...(c.personalVoiceRoles || []).map((id) => ({
          id,
          allow: ["ViewChannel", "Connect", "Speak", "Stream"],
        })),
        {
          id: newState.member.id,
          allow: [
            "ViewChannel",
            "Connect",
            "Speak",
            "Stream",
            "MoveMembers",
            "ManageChannels",
          ],
        },
      ],
    });
    await newState.setChannel(channel);
    log(g, "server", newState.member.id, channel.id, "Создан личный ГС");
    return;
  }
  if (
    oldState.channelId &&
    oldState.channelId !== c.personalVoiceCreator &&
    oldState.channel?.name?.startsWith("🔊 ") &&
    oldState.channel.members.size === 0
  )
    await oldState.channel.delete("Пустой личный ГС").catch(() => {});
});
on(Events.InteractionCreate, route);
on(Events.MessageCreate, (m) => m.guild && queue(m.guild.id, () => message(m)));
function changed(m, text, actor) {
  if (!m.guild || m.author?.bot) return;
  const privateThread =
    m.channel.type === 12 || get(m.guild.id, "ticket", m.channelId);
  log(
    m.guild,
    privateThread ? "chat" : "messages",
    actor,
    privateThread ? m.channelId : m.id,
    new Date().toISOString() +
      " #" +
      m.channelId +
      " • " +
      (m.author?.id || "?") +
      " • " +
      text,
  );
}
on(Events.MessageDelete, (m) => changed(m, "Удалено • " + (m.content || m.id)));
on(Events.MessageBulkDelete, (ms) =>
  ms.forEach((m) => changed(m, "Массовое удаление • " + (m.content || m.id))),
);
on(Events.MessageUpdate, (old, m) => {
  if (m.author?.bot || old.content === m.content || m.content == null) return;
  changed(m, (old.content || "?") + " → " + m.content, m.author?.id);
  if (m.guild) return queue(m.guild.id, () => message(m, true));
});
on(Events.GuildMemberAdd, async (m) => {
  const c = config(m.guild.id);
  log(
    m.guild,
    "people",
    m.id,
    m.id,
    "Вход" +
      (Date.now() - m.user.createdTimestamp < c.age * 3600000
        ? " • новый аккаунт ⚠"
        : ""),
  );
  if (m.user.bot) return;
  if (c.start?.length)
    try {
      await m.roles.add(safe(m.guild, c, c.start[0]));
    } catch (e) {
      log(m.guild, "settings", client.user.id, m.id, e.message);
    }
  await m.guild.channels.cache.get(c.hello)?.send({
    content: c.welcome.replaceAll("{user}", mention(m.id)),
    allowedMentions: { users: [m.id] },
  });
});
on(Events.GuildMemberRemove, (m) =>
  log(m.guild, "people", null, m.id, "Выход или исключение"),
);
on(Events.GuildMemberUpdate, (a, b) => {
  if (a.nickname !== b.nickname)
    log(
      b.guild,
      "people",
      null,
      b.id,
      "Ник • " + a.nickname + " → " + b.nickname,
    );
  const diff = a.roles.cache.difference(b.roles.cache);
  if (diff.size)
    log(
      b.guild,
      "roles",
      null,
      b.id,
      diff
        .map((r) => (b.roles.cache.has(r.id) ? "+ " : "− ") + r.name)
        .join("\n"),
    );
  if (
    a.communicationDisabledUntilTimestamp !==
    b.communicationDisabledUntilTimestamp
  )
    log(
      b.guild,
      "settings",
      null,
      b.id,
      "Тайм-аут до " + (b.communicationDisabledUntil || "—"),
    );
});
on(Events.GuildAuditLogEntryCreate, (entry, g) => {
  const n = entry.action;
  if ([110, 111, 112].includes(n) && get(g.id, "ticket", entry.targetId))
    return;
  const k =
    [20, 22, 23].includes(n) ||
    (n === 24 &&
      entry.changes.some((x) => x.key === "communication_disabled_until"))
      ? "moderation"
      : n === 25 || (n >= 30 && n <= 32)
        ? "roles"
        : n === 24
          ? "people"
          : [72, 73].includes(n)
            ? "messages"
            : "server";
  const details =
    entry.changes
      ?.filter(
        (x) => !["vanity_url_code", "code", "avatar_hash"].includes(x.key),
      )
      .map(
        (x) =>
          x.key + " • " + JSON.stringify(x.old) + " → " + JSON.stringify(x.new),
      )
      .join("\n") || "";
  log(
    g,
    k,
    entry.executorId,
    entry.targetId || g.id,
    (AuditLogEvent[n] || n) + " • " + (entry.reason || "—") + "\n" + details,
  );
});
on(Events.Error, console.error);
await client.login(process.env.DISCORD_TOKEN).catch(loginError);

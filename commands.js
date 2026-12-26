import {
  db,
  list,
  file,
  check,
  can,
  root,
  stats,
  config,
  get,
  log,
  modules,
} from "./core.js";
import { panel, setup, show, roles } from "./panel.js";
import { submit, ticket, showForm, mayReview } from "./tickets.js";
import { modal, senior } from "./core.js";
import { eventAction, eventForm } from "./events.js";
import { moderate } from "./moderation.js";
import { backup } from "node:sqlite";
import { mkdirSync } from "node:fs";
const user = { name: "user", description: "Участник", type: 6, required: true };
const reason = {
  name: "reason",
  description: "Причина",
  type: 3,
  maxLength: 400,
};
const minutes = {
  name: "minutes",
  description: "Минут",
  type: 4,
  minValue: 1,
  maxValue: 40320,
  required: true,
};
const uid = { name: "id", description: "Discord ID", type: 3, required: true };
const descriptions = {
  reopen: "Повторно открыть тикет по номеру",
  panel: "Управление кланом",
  stats: "Статистика",
  event: "Создать сбор",
  warn: "Предупреждение",
  mute: "Временный мут",
  unmute: "Снять тайм-аут",
  timeout: "Тайм-аут",
  kick: "Исключить",
  ban: "Забанить",
  unban: "Снять бан",
  clear: "Очистить сообщения",
  history: "История наказаний",
  applications: "История заявок",
  staff: "Действия сотрудника",
};
export const commands = Object.entries(descriptions).map(
  ([name, description]) => ({
    name,
    description,
    options:
      name === "reopen"
        ? [
            {
              name: "number",
              description: "Номер тикета",
              type: 4,
              minValue: 1,
              required: true,
            },
          ]
        : ["panel", "event"].includes(name)
          ? []
          : name === "stats"
            ? [{ ...user, required: false }]
            : name === "clear"
              ? [
                  {
                    type: 4,
                    name: "count",
                    description: "Количество",
                    required: true,
                    minValue: 1,
                    maxValue: 100,
                  },
                  reason,
                ]
              : name === "unban"
                ? [uid, reason]
                : ["history", "staff", "applications"].includes(name)
                  ? [user]
                  : [
                      user,
                      ...(["mute", "timeout"].includes(name) ? [minutes] : []),
                      reason,
                    ],
  }),
);
const queues = new Map();
export function queue(g, fn) {
  const p = (queues.get(g) || Promise.resolve()).then(fn).catch(console.error);
  queues.set(g, p);
  return p;
}
export async function route(i) {
  if (
    !i.inCachedGuild() ||
    !(i.isChatInputCommand() || i.isMessageComponent() || i.isModalSubmit())
  )
    return;
  const g = i.guild,
    u = i.user.id;
  const [op, arg, id] = (i.commandName || i.customId)
    .replace(/^list_/, "")
    .split(":");
  const k = ["section", "choose", "question"].includes(op)
    ? (i.values?.[0] ?? arg)
    : arg;
  const reply = (body) =>
    i.editReply(typeof body === "string" ? { content: body } : body);
  const ctx = {
    i,
    g,
    u,
    c: config(g.id),
    reply,
    values: i.isModalSubmit()
      ? Array.from(i.fields.fields.values(), (f) => f.value.trim())
      : [],
  };
  async function failure(e) {
    if (!e.public) console.error(e.code, e.message);
    const networkTimeout =
      e?.code === "UND_ERR_CONNECT_TIMEOUT" ||
      e?.cause?.code === "UND_ERR_CONNECT_TIMEOUT" ||
      /connect_timeout|fetch failed/i.test(String(e?.message || ""));
    const discordDetails = e?.rawError?.errors
      ? Object.entries(e.rawError.errors)
          .map(([path, value]) => path + " • " + JSON.stringify(value))
          .join("\n")
          .slice(0, 1500)
      : "";
    const content = networkTimeout
      ? "Discord временно недоступен или соединение прервалось. Повторите действие через несколько секунд."
      : e.public
      ? e.message
      : "Не удалось выполнить действие. Проверьте доступ бота, иерархию ролей и параметры. Код " +
        (e.code || "API") +
        (discordDetails ? "\n" + discordDetails : "");
    if (i.replied) return i.followUp({ content, flags: 64 });
    return i.deferred ? reply(content) : i.reply({ content, flags: 64 });
  }
  try {
    if (op === "apply" || op === "next") {
      const d = id && get(g.id, "draft", id);
      check(!id || d, "Черновик истёк.");
      return await showForm(i, ctx.c, k, d);
    }
    if (op === "ticket" && arg === "botMessage") {
      check(senior(i.member, ctx.c));
      return modal(i, "botMessage", "Сообщение от имени бота", [
        ["Текст сообщения", "", 1800, true, 2],
      ]);
    }
    if (["form", "question", "editEvent", "createEvent", "event"].includes(op))
      return await show(ctx, op === "event" ? "createEvent" : op, k);
    if (["gate", "gateall"].includes(op))
      return await roles(ctx, op, k, id);
    await i.deferReply({ flags: 64 });
    return queue(g.id, async () => {
      try {
        const c = (ctx.c = config(g.id));
        if (
          !db
            .prepare("INSERT OR IGNORE INTO data VALUES(?,'interaction',?,?)")
            .run(g.id, i.id, JSON.stringify({ time: Date.now() })).changes
        )
          return await reply("Уже обработано.");
        if (op === "panel" || op === "section" || op === "rights")
          return await reply(panel(ctx, op === "rights" ? op : k));
        if (["publishVacation", "toggleRecruitment", "voiceType"].includes(op))
          return await reply(setup(ctx, op, k, id));
        if (op === "personal" || op === "stats") {
          const target = op === "personal" ? u : i.options.getUser("user")?.id;
          return await reply(stats(g, can(i.member, c, "stats") ? target : u));
        }
        if (op === "backup") {
          check(root(i.member));
          mkdirSync("backups", { recursive: true });
          const path = "backups/" + Date.now() + ".sqlite";
          await backup(db, path);
          log(g, "settings", u, path, "Резервное копирование");
          return await reply("Копия на хосте • " + path);
        }
        if (["history", "staff", "applications"].includes(op)) {
          const target = i.options.getUser("user").id;
          check(
            op === "staff"
              ? root(i.member)
              : can(i.member, c, op === "history" ? "mod" : "tickets"),
          );
          const filter = {
            staff: "actor=? AND k NOT IN ('messages','chat')",
            history: "target=? AND k IN ('mod','reversal','moderation')",
            applications:
              "k='tickets' AND target IN (SELECT id FROM data WHERE g=journal.g AND k='ticket' AND json_extract(v,'$.author')=?)",
          }[op];
          const rows = db
            .prepare(
              "SELECT * FROM journal WHERE g=? AND " +
                filter +
                " ORDER BY n DESC LIMIT 1000",
            )
            .all(g.id, target);
          return await reply({
            files: [
              file(
                op + ".txt",
                rows
                  .map((r) =>
                    [
                      new Date(r.time).toISOString(),
                      r.k,
                      r.actor,
                      r.target,
                      r.detail,
                    ].join(" | "),
                  )
                  .join("\n"),
              ),
            ],
          });
        }
        if (op === "submit") return await submit(ctx, k, id);
        if (op === "botMessage") {
          const currentTicket =
            i.channel?.isThread?.() && get(g.id, "ticket", i.channel.id);
          check(currentTicket, "Эта кнопка работает только внутри тикета.");
          check(
            currentTicket.kind === "join"
              ? mayReview(i.member, c)
              : can(i.member, c, "tickets"),
            "У тебя нет прав для этой кнопки",
          );
          check(currentTicket.author !== u || senior(i.member, c), "У тебя нет прав для этой кнопки");
          check(ctx.values[0], "Введите сообщение.");
          await i.channel.send({
            content: ctx.values[0],
            allowedMentions: { parse: [] },
          });
          log(
            g,
            "tickets",
            u,
            i.channel.id,
            "Сообщение отправлено от имени бота",
          );
          return await reply("Сообщение отправлено.");
        }
        if (op === "botBroadcast") {
          check(senior(i.member, c));
          const channel = await g.channels
            .fetch(c.botMessageChannel)
            .catch(() => null);
          check(channel?.isTextBased?.(), "Канал сообщений не найден.");
          check(ctx.values[0], "Введите сообщение.");
          await channel.send({
            content: ctx.values[0],
            allowedMentions: { parse: [] },
          });
          log(g, "server", u, channel.id, "Сообщение отправлено от имени бота");
          return await reply("Сообщение отправлено в <#" + channel.id + ">.");
        }
        if (op === "roleEmojis") return await roles(ctx, op, arg);
        if (op === "reopen") {
          check(mayReview(i.member, c) || can(i.member, c, "tickets"));
          const t = list(g.id, "ticket").find(
            (t) => t.num === i.options.getInteger("number"),
          );
          check(t, "Тикет не найден.");
          const channel = await g.channels.fetch(t.id);
          return await ticket(
            { ...ctx, i: { member: i.member, channel } },
            "open",
          );
        }
        if (op === "ticket") return await ticket(ctx, k);
        if (op === "ev" || op === "saveEvent")
          return await eventAction(
            ctx,
            op === "ev" ? k : "save",
            op === "ev" ? id : k,
          );
        if (["pick", "pool", "gate", "gateall", "place"].includes(op))
          return await roles(ctx, op, k, id);
        if (i.commandName) return await moderate(ctx, op);
        return await setup(ctx, op, k, id);
      } catch (e) {
        await failure(e);
      }
    });
  } catch (e) {
    await failure(e);
  }
}

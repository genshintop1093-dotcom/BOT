import {
  db,
  log,
  get,
  put,
  check,
  config,
  can,
  mention,
  has,
  root,
} from "./core.js";
export const punish = ["warn", "mute", "timeout", "kick", "ban"];
const recent = new Map();
export function rules(s) {
  const steps = s
    .trim()
    .split("\n")
    .map((line) => {
      const [n, action, mins, extra] = line.trim().split(/\s+/);
      check(
        !extra &&
          Number.isSafeInteger(+n) &&
          +n > 0 &&
          punish.includes(action) &&
          (["timeout", "mute"].includes(action)
            ? Number.isInteger(+mins) && +mins >= 1 && +mins <= 40320
            : !mins),
        "Пример правил по строкам • 1 warn, 2 timeout 10, 5 kick",
      );
      return { n: +n, action, mins: +mins || 0 };
    })
    .sort((a, b) => a.n - b.n);
  check(steps[0].n === 1, "Начните с 1 warn.");
  return steps;
}
export function detect(c, m, edit = false) {
  const text = m.content
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200b-\u200f]/g, "")
    .trim();
  const now = Date.now(),
    key = m.guild.id + ":" + m.author.id;
  const a = (recent.get(key) || []).filter(
    (x) => now - x.t < c.window * 1000 && x.id !== m.id,
  );
  a.push({ t: now, id: m.id, ch: m.channelId, text });
  recent.set(key, a.slice(-500));
  if (
    c.invites &&
    /(discord(?:app)?\s*\.\s*(?:gg|(?:com|net)\/invite|me|io|li)|discord\.com\/(?:channels|events)|disboard\.org\/server)\s*\//i.test(
      text,
    )
  )
    return "Ссылка Discord";
  if (
    c.words
      .split(/[\n,]/)
      .some((w) => w.trim() && text.includes(w.trim().toLowerCase()))
  )
    return "Запрещённое слово";
  if (
    m.mentions.everyone ||
    (text.match(/<@(?:!|&)?\d+>/g) || []).length >= c.mentions
  )
    return "Массовые упоминания";
  if (edit) return;
  if (new Set(a.map((x) => x.ch)).size >= c.cross) return "Рассылка по каналам";
  if (text && a.filter((x) => x.text === text).length >= c.flood) return "Флуд";
  if (a.length >= c.spam) return "Спам";
}
setInterval(() => {
  for (const [k, v] of recent)
    if (Date.now() - v.at(-1).t > 3600000) recent.delete(k);
}, 3600000).unref();
async function perform(g, m, actor, action, reason, mins) {
  const why = (actor + " • " + reason).slice(0, 500);
  if (["mute", "timeout", "unmute"].includes(action))
    await m.timeout(action === "unmute" ? null : mins * 60000, why);
  if (action === "kick") await m.kick(why);
  if (action === "ban") await m.ban({ reason: why });
  log(
    g,
    action === "unmute" ? "reversal" : "mod",
    actor,
    m.id,
    action + (mins ? " " + mins + " мин" : "") + " • " + reason,
  );
  if (action === "warn")
    await m.send("Предупреждение • " + g.name + "\n" + reason).catch(() => {});
}
export async function moderate({ i, g, c, u, reply }, op) {
  check(can(i.member, c, "mod"));
  const reason = i.options.getString("reason") || "Без причины";
  if (op === "clear") {
    const n = i.options.getInteger("count");
    const removed = await i.channel.bulkDelete(n, true);
    log(
      g,
      "cleanup",
      u,
      i.channelId,
      "Удалено " + removed.size + " • " + reason,
    );
    return reply("Удалено сообщений • " + removed.size);
  }
  if (op === "unban") {
    const id = i.options.getString("id");
    check(/^\d{16,21}$/.test(id), "Укажите ID.");
    await g.members.unban(id, u + " • " + reason);
    log(g, "reversal", u, id, "unban • " + reason);
    return reply("Бан снят.");
  }
  const m = await g.members.fetch(i.options.getUser("user").id);
  check(
    u === g.ownerId || !has(m, c, "main") || op === "unmute",
    "Высшая администрация защищена от наказаний.",
  );
  check(
    m.id !== u &&
      !m.user.bot &&
      m.id !== g.ownerId &&
      (u === g.ownerId ||
        (has(i.member, c, "main") && !root(m)) ||
        i.member.roles.highest.comparePositionTo(m.roles.highest) > 0),
    "Проверьте иерархию ролей.",
  );
  await perform(g, m, u, op, reason, i.options.getInteger("minutes"));
  return reply(op + " • " + mention(m.id));
}
export async function message(m, edit = false) {
  const g = m.guild;
  if (!g || !m.author || m.author.bot) return;
  const u = m.author.id,
    c = config(g.id);
  if (!edit) {
    const a = get(g.id, "activity", u) || { id: u, n: 0 };
    if (a.last && BigInt(a.last) >= BigInt(m.id)) return;
    a.last = m.id;
    a.n++;
    put(g.id, "activity", u, a);
  }
  if (get(g.id, "ticket", m.channelId))
    log(
      g,
      "chat",
      u,
      m.channelId,
      new Date().toISOString() +
        " " +
        u +
        (edit ? " (правка) " : " ") +
        m.content +
        " " +
        m.attachments.map((a) => a.url).join(" "),
    );
  if (!c.auto || !m.member || can(m.member, c, "mod")) return;
  const why = detect(c, m, edit);
  if (!why) return;
  await m
    .delete()
    .catch(() =>
      log(
        g,
        "settings",
        g.client.user.id,
        m.id,
        "Не удалось удалить нарушение",
      ),
    );
  const count =
    db
      .prepare(
        "SELECT count(*) n FROM journal WHERE g=? AND k='mod' AND target=? AND time>=?",
      )
      .get(g.id, u, Date.now() - c.days * 86400000).n + 1;
  const step = rules(c.steps)
    .filter((x) => x.n <= count)
    .at(-1);
  await perform(
    g,
    m.member,
    g.client.user.id,
    step.action,
    why + " №" + count,
    step.mins,
  );
  await m.channel.send(mention(u) + " • " + why + " • " + step.action);
}

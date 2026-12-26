import { DatabaseSync } from "node:sqlite";
export const db = new DatabaseSync(process.env.BOT_DB || "clan.sqlite");
db.exec(
  "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS data(g TEXT,k TEXT,id TEXT,v TEXT,PRIMARY KEY(g,k,id)); CREATE TABLE IF NOT EXISTS journal(n INTEGER PRIMARY KEY,g TEXT,time INTEGER,k TEXT,actor TEXT,target TEXT,detail TEXT); CREATE INDEX IF NOT EXISTS byGuild ON journal(g,k,target)",
);
export const get = (g, k, id = "0") =>
  JSON.parse(
    db.prepare("SELECT v FROM data WHERE g=? AND k=? AND id=?").get(g, k, id)
      ?.v ?? "null",
  );
export const put = (g, k, id, v) =>
  db
    .prepare("INSERT OR REPLACE INTO data VALUES(?,?,?,?)")
    .run(g, k, id, JSON.stringify(v));
export const list = (g, k) =>
  db
    .prepare("SELECT v FROM data WHERE g=? AND k=?")
    .all(g, k)
    .map((x) => JSON.parse(x.v));
export const check = (ok, msg = "Недостаточно прав.") => {
  if (!ok) throw Object.assign(new Error(msg), { public: true });
};
export const categories = {
  people: "Участники",
  roles: "Роли",
  messages: "Сообщения",
  server: "Сервер и доступ",
  tickets: "Тикеты",
  mod: "Модерация",
  events: "Сборы",
  settings: "Настройки",
};
export const modules = {
  tickets: "🎫 Тикеты",
  mod: "🛡 Модерация",
  events: "📢 Сборы",
  roles: "🎭 Роли",
  logs: "📋 Логирование",
  settings: "⚙️ Настройки",
  voice: "🔊 Личные ГС",
  stats: "📊 Статистика",
};
export const forms = {
  join: "Вступление",
  vacation: "Отпуск",
  report: "Жалоба",
  ask: "Вопрос",
  admin: "Администрация",
};
export const config = (g) => {
  const c = get(g, "config") || {
    join: "*Игровой ник\nСколько КВ в неделю?\nКД в сессионных боях\nВ каких кланах состояли?\nВаш возраст",
    report: "*На кого жалоба?\n*Что произошло?\nДоказательства",
    ask: "*Ваш вопрос",
    admin: "*Тема\n*Текст обращения",
    vacation: "С какого числа по какое?\nПричина отпуска",
    title: "Гнев Монолита • Вступление в клан",
    intro: "Выберите тип обращения. Ответим в приватной ветке.",
    color: "34c5a0",
    welcome: "Добро пожаловать, {user}!",
    personalVoiceCreator: "",
    personalVoiceCategory: "",
    personalVoiceType: 2,
    personalVoiceRoles: [],
    recruitmentOpen: true,
    botMessageChannel: "",
    logsConfirmed: false,
    logCategoryId: "",
    minutes: 30,
    window: 10,
    spam: 7,
    flood: 4,
    mentions: 6,
    cross: 4,
    age: 24,
    invites: true,
    words: "",
    steps: "1 warn\n2 timeout 10\n4 timeout 1440",
    days: 30,
  };
  if (!Object.hasOwn(c, "log_all")) {
    const previous = [
      ...new Set(
        Object.keys(categories)
          .map((key) => c["log_" + key])
          .filter(Boolean),
      ),
    ];
    if (previous.length === 1) c.log_all = previous[0];
  }
  if (c.title?.includes("Stalzone"))
    c.title = c.title.replaceAll("Stalzone", "Гнев Монолита");
  if (!c.vacation) c.vacation = "С какого числа по какое?\nПричина отпуска";
  if (c.vacation) c.vacation = c.vacation.replace(/^\*/gm, "");
  if (c.join?.endsWith("Ваш Discord"))
    c.join = c.join.replace("Ваш Discord", "Ваш возраст");
  if (c.intro === "Выберите тип обращения. Ответим в приватной ветке.")
    c.intro =
      "Нажмите «Вступление» и заполните анкету. Ответим в приватной ветке.";
  if (
    c.join === configDefaultJoin ||
    c.join ===
      "*Игровой ник\nСнаряжение\nСколько КВ в неделю?\nКД в сессионных боях\nВозраст и предыдущие кланы"
  )
    c.join =
      "*Игровой ник\nСколько КВ в неделю?\nКД в сессионных боях\nВ каких кланах состояли?\nВаш Discord";
  if (
    c.join ===
    "*Игровой ник\nСколько КВ в неделю?\nКД в сессионных боях\nВозраст\nВ каких кланах состояли?"
  )
    c.join =
      "*Игровой ник\nСколько КВ в неделю?\nКД в сессионных боях\nВ каких кланах состояли?\nВаш Discord";
  return c;
};
const configDefaultJoin =
  "*Игровой ник\nСнаряжение\nСколько КВ в неделю?\nКД в сессионных боях\nВозраст\nВ каких кланах состояли?";
export const owner = (m) => m.id === m.guild.ownerId;
export const root = (m) => owner(m) || m.permissions.has("Administrator");
export const has = (m, c, k) => !!c[k]?.some((id) => m.roles.cache.has(id));
export const senior = (m, c) => root(m) || has(m, c, "main");
export const can = (m, c, k) =>
  senior(m, c) ||
  has(m, c, "access_" + k) ||
  (has(m, c, "adminRoles") &&
    ["tickets", "events", "mod", "stats"].includes(k));
export const row = (...components) => ({ type: 1, components });
export const btn = (custom_id, label, style = 2, emoji) => ({
  type: 2,
  custom_id,
  label,
  style,
  ...(emoji && /^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+$/u.test(emoji)
    ? { emoji: { name: emoji } }
    : {}),
});
export const select = (
  custom_id,
  placeholder,
  items,
  type = 3,
  max_values = 1,
  min_values = 1,
) =>
  row({
    type,
    custom_id,
    placeholder,
    min_values,
    max_values,
    ...(items
      ? {
          options: Object.entries(items).map(([value, label]) => ({
            label,
            value,
          })),
        }
      : {}),
    ...(type === 8
      ? { channel_types: custom_id === "set:inbox" ? [0] : [0, 2, 5, 13] }
      : {}),
  });
export const card = (
  title,
  description,
  components = [],
  color = 0x34c5a0,
) => ({
  embeds: [{ title, description: description.slice(0, 4096) || "—", color }],
  components,
});
export const modal = (i, custom_id, title, fields) =>
  i.showModal({
    custom_id,
    title,
    components: fields.map(
      ([label, value = "", max_length = 100, required = true, style = 1], n) =>
        row({
          type: 4,
          custom_id: String(n),
          label,
          style,
          value: String(value),
          max_length,
          required,
        }),
    ),
  });
export const mention = (id) => "<@" + id + ">";
export const file = (name, s) => ({
  attachment: Buffer.from(s || "Нет записей"),
  name,
});
export function log(g, k, actor, target, detail, files = []) {
  const time = Date.now();
  db.prepare(
    "INSERT INTO journal(g,time,k,actor,target,detail) VALUES(?,?,?,?,?,?)",
  ).run(g.id, time, k, actor || "?", String(target), detail);
  const channelKey =
    { moderation: "mod", reversal: "mod", cleanup: "mod" }[k] || k;
  // Переписка тикета идёт в файл при закрытии, без дублирования каждой реплики.
  if (!Object.hasOwn(categories, channelKey)) return;
  const c = config(g.id);
  const destination =
    c["log_" + channelKey] ??
    (channelKey === "tickets" ? c.log_applications : undefined) ??
    c.log_all;
  if (channelKey === "tickets" && destination === c.inbox) return;
  const ch = g.channels.cache.get(destination);
  if (ch)
    ch.send({
      ...card(
        categories[channelKey],
        "<t:" +
          Math.floor(time / 1000) +
          "> • " +
          (actor ? mention(actor) : "неизвестно") +
          " → " +
          target +
          "\n" +
          detail,
      ),
      files,
    }).catch(console.error);
}
export function stats(g, user) {
  const id = g.id,
    t = list(id, "ticket").filter((x) => !user || x.author === user),
    e = list(id, "event").filter((x) => x.status === "Завершён");
  const count = (s) => t.filter((x) => x.status === s).length;
  const n = (k) =>
    db
      .prepare(
        "SELECT count(*) n FROM journal WHERE g=? AND k=? AND (? IS NULL OR target=?)",
      )
      .get(id, k, user || null, user || null).n;
  const active = list(id, "activity")
    .filter((a) => !user || a.id === user)
    .sort((a, b) => b.n - a.n);
  return card(
    user ? "Личная статистика" : "Гнев Монолита • Статистика",
    (user ? mention(user) : "Участников • " + g.memberCount) +
      "\nОткрыто • " +
      count("Открыт") +
      "   Обработано • " +
      (t.length - count("Открыт")) +
      "\nОдобрено • " +
      count("Принят") +
      "   Отклонено • " +
      count("Отклонён") +
      "\nНаказаний • " +
      n("mod") +
      "\nСборов завершено • " +
      e.length +
      "\nОбещали прийти / присутствовали • " +
      ["yes", "present"]
        .map((k) =>
          e.reduce(
            (a, x) =>
              a +
              Object.keys(x[k] || {}).filter((u) => !user || u === user).length,
            0,
          ),
        )
        .join(" / ") +
      "\n\n**Сообщения • топ 10**\n" +
      active
        .slice(0, 10)
        .map((a) => mention(a.id) + " · " + a.n)
        .join("\n"),
  );
}
export const safe = (g, c, id) => {
  const r = g.roles.cache.get(id);
  check(
    r?.editable &&
      r.id !== g.id &&
      !Object.keys(c).some(
        (k) =>
          (k.startsWith("access_") ||
            ["main", "adminRoles", "reviewRoles"].includes(k)) &&
          c[k]?.includes(id),
      ) &&
      !r.permissions.any([
        "Administrator",
        "ManageGuild",
        "ManageRoles",
        "ManageChannels",
        "ManageThreads",
        "ModerateMembers",
        "KickMembers",
        "BanMembers",
        "ManageWebhooks",
        "ManageMessages",
        "MentionEveryone",
        "ViewAuditLog",
      ]),
    "Роль защищена или выше бота.",
  );
  return r;
};

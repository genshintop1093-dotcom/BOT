import {
  get,
  put,
  list,
  config,
  can,
  root,
  safe,
  senior,
  check,
  log,
  modules,
  categories,
  forms,
  btn,
  row,
  select,
  card,
  modal,
  stats,
} from "./core.js";
import { questions, landing, vacationLanding } from "./tickets.js";
import { eventForm } from "./events.js";
import { rules } from "./moderation.js";
const keys = {
  inbox: "Канал подачи заявок",
  personalVoiceCreator: "Канал создания личного ГС",
  personalVoiceCategory: "Категория личных ГС",
  personalVoiceType: "Тип нового голосового канала",
  botMessageChannel: "Канал сообщений от имени бота",
  log_applications: "Канал логов заявок",
  announce: "Канал сборов",
  hello: "Канал приветствия",
  start: "Стартовая роль",
  main: "Высшая администрация",
  reviewRoles: "Кто рассматривает • роли",
  adminRoles: "Администраторы",
  ...Object.fromEntries(
    Object.entries(modules).map(([k, v]) => ["access_" + k, v]),
  ),
  log_all: "Общий канал логов",
};
const logChannelNames = Object.fromEntries(
  Object.entries(categories).map(([key, label]) => [
    key,
    "лог-" + label.toLowerCase().replaceAll(/[^а-яёa-z0-9]+/gi, "-").replace(/^-|-$/g, ""),
  ]),
);
export async function createLogChannels(g, c) {
  const me = g.members.me || (await g.members.fetchMe().catch(() => null));
  check(me?.permissions?.has("ManageChannels"), "Боту нужно право «Управление каналами».");
  const allowed = [...new Set([g.ownerId, ...(c.main || []), me.id])];
  const permissionOverwrites = [
    { id: g.roles.everyone.id, deny: ["ViewChannel"] },
    ...allowed.map((id) => ({
      id,
      allow: ["ViewChannel", "SendMessages", "ReadMessageHistory", "AttachFiles", "EmbedLinks"],
    })),
  ];
  let category = c.logCategoryId && g.channels.cache.get(c.logCategoryId);
  if (!category || category.type !== 4) {
    category = [...g.channels.cache.values()].find(
      (ch) => ch.type === 4 && ch.name === "Гнев Монолита • Логи",
    );
  }
  if (!category)
    category = await g.channels.create({
      name: "Гнев Монолита • Логи",
      type: 4,
      permissionOverwrites,
    });
  else await category.permissionOverwrites.set(permissionOverwrites);
  c.logCategoryId = category.id;
  for (const [key, name] of Object.entries(logChannelNames)) {
    let channel = c["log_" + key] && g.channels.cache.get(c["log_" + key]);
    if (!channel || channel.parentId !== category.id)
      channel = [...g.channels.cache.values()].find(
        (ch) => ch.type === 0 && ch.parentId === category.id && ch.name === name,
      );
    if (!channel)
      channel = await g.channels.create({
        name,
        type: 0,
        parent: category.id,
        permissionOverwrites,
      });
    else await channel.permissionOverwrites.set(permissionOverwrites);
    c["log_" + key] = channel.id;
  }
  c.logsConfirmed = true;
  c.log_all = undefined;
  c.log_applications = undefined;
  put(g.id, "config", "0", c);
  return category;
}
export function rolePage(g, c, k, page = 0) {
  const roles = [...g.roles.cache.values()]
    .filter((r) => r.id !== g.id)
    .sort((a, b) => b.position - a.position);
  const pages = Math.max(1, Math.ceil(roles.length / 25));
  page = Math.max(0, Math.min(page, pages - 1));
  const slice = roles.slice(page * 25, page * 25 + 25),
    selected = c[k] || [];
  const rows = [];
  if (slice.length)
    rows.push(
      row({
        type: 3,
        custom_id: "rolepage:" + k + ":" + page,
        placeholder: "Выбрать роли • " + (page + 1) + " из " + pages,
        min_values: 0,
        max_values: ["start"].includes(k)
          ? 1
          : Math.min(10, slice.length),
        options: slice.map((r) => ({
          label: r.name.slice(0, 100),
          value: r.id,
          description: (r.managed ? "Служебная • " : "") + "ID " + r.id,
          default: selected.includes(r.id),
        })),
      }),
    );
  const nav = [];
  if (page > 0) nav.push(btn("rolesList:" + k + ":" + (page - 1), "← Назад"));
  if (page + 1 < pages)
    nav.push(btn("rolesList:" + k + ":" + (page + 1), "Далее →"));
  if (nav.length) rows.push(row(...nav));
  return card(
    keys[k],
    "Ролей на сервере • " +
      roles.length +
      "\nВыбрано • " +
      (selected.map((id) => "<@&" + id + ">").join(" ") || "—") +
      "\n" +
      (k === "main" ? "Полный доступ к заявкам и модерации. " : "") +
      "Служебные роли нельзя назначать.",
    rows,
  );
}
const channelModules = {
  log_all: "logs",
  log_applications: "tickets",
  inbox: "tickets",
  personalVoiceCreator: "settings",
  personalVoiceCategory: "settings",
  botMessageChannel: "settings",
  announce: "events",
  hello: "settings",
  place: "roles",
};
function usable(ch, m, k) {
  if (
    !ch ||
    !(
      k === "inbox"
        ? [0]
        : k === "personalVoiceCreator"
          ? [2]
          : k === "personalVoiceCategory"
            ? [4]
            : [0, 2, 5, 13]
    ).includes(ch.type)
  )
    return false;
  const needed = ["ViewChannel", "SendMessages", "EmbedLinks"];
  if (k === "inbox")
    needed.push(
      "CreatePrivateThreads",
      "ManageThreads",
      "SendMessagesInThreads",
    );
  if (k.startsWith("log_")) needed.push("AttachFiles");
  return (
    ch.permissionsFor(m)?.has("ViewChannel") &&
    ch.permissionsFor(ch.guild.members.me)?.has(needed)
  );
}
export function channelPage(g, m, key, page = 0) {
  const k = key.startsWith("place-") ? "place" : key;
  const action = k === "place" ? "place:" + key.slice(6) : "set:" + k;
  const all = [...g.channels.cache.values()]
    .filter((ch) => usable(ch, m, k))
    .sort(
      (a, b) =>
        (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) ||
        a.rawPosition - b.rawPosition,
    );
  const pages = Math.max(1, Math.ceil(all.length / 25));
  page = Math.min(page, pages - 1);
  const slice = all.slice(page * 25, page * 25 + 25);
  const rows = [select(action, "Поиск по названию", null, 8)];
  if (slice.length)
    rows.push(
      row({
        type: 3,
        custom_id: "list_" + action,
        placeholder: "Каналы • " + (page + 1) + " из " + pages,
        options: slice.map((ch) => ({
          label: ch.name.slice(0, 100),
          value: ch.id,
          description: (
            { 0: "Текст", 2: "Голос", 5: "Объявления", 13: "Сцена" }[ch.type] +
            " • " +
            (ch.parent?.name || "Без категории")
          ).slice(0, 100),
        })),
      }),
    );
  const nav = [];
  if (page > 0) nav.push(btn("channels:" + key + ":" + (page - 1), "← Назад"));
  if (page + 1 < pages)
    nav.push(btn("channels:" + key + ":" + (page + 1), "Далее →"));
  if (k !== "place")
    nav.push(
      btn(
        "unset:" + key,
        k === "log_applications" ? "Вернуть в общий журнал" : "Отключить",
        4,
      ),
    );
  if (nav.length) rows.push(row(...nav));
  return card(
    keys[k] || "Канал публикации",
    "Доступно каналов • " +
      all.length +
      (k === "inbox"
        ? "\nДля приватных веток подходят только обычные текстовые каналы."
        : k.startsWith("log_")
          ? "\nВыберите закрытый канал для сотрудников. Журнал заявок содержит анкеты и переписку."
          : ""),
    rows,
  );
}
const fields = {
  design: (c) => [
    ["Заголовок", c.title],
    ["Приветствие", c.intro, 1500, true, 2],
    ["Цвет HEX без #", c.color, 6],
  ],
  welcome: (c) => [
    ["Приветствие • {user} для упоминания", c.welcome, 1000, true, 2],
  ],
  minutes: (c) => [["За сколько минут напомнить", c.minutes]],
  limits: (c) => [
    ["Интервал в секундах", c.window],
    ["Сообщений", c.spam],
    ["Повторов", c.flood],
    ["Упоминаний", c.mentions],
    ["Разных каналов", c.cross],
  ],
  policy: (c) => [
    ["Запрещённые слова через запятую", c.words, 2000, false, 2],
    ["Порог действие минуты • по строкам", c.steps, 1000, true, 2],
    ["Срок учёта нарушений в днях", c.days],
    ["Возраст нового аккаунта в часах", c.age],
  ],
  roleName: () => [
    ["Название панели"],
    ["Одна роль из группы? да / нет", "нет"],
  ],
};
const sections = {
  design: "tickets",
  welcome: "settings",
  minutes: "events",
  limits: "mod",
  policy: "mod",
  roleName: "roles",
};
function permitted(m, c, s) {
  return can(m, c, s);
}
export function panel({ g, i, c }, s) {
  if (!s)
    return card(
      "Гнев Монолита • Управление",
      "Выберите раздел. Настройки действуют сразу.",
      [select("section", "Раздел", modules)],
    );
  check(permitted(i.member, c, s) || (s === "rights" && root(i.member)));
  const rows = [],
    info = [];
  const setting = (k) => {
    const role =
      !["inbox", "hello", "announce"].includes(k) && !k.startsWith("log_");
    info.push(
      keys[k] +
        " • " +
        (c[k]?.length
          ? role
            ? c[k].map((r) => "<@&" + r + ">").join(" ")
            : "<#" + c[k] + ">"
          : "—"),
    );
    if (!role)
      return rows.push(row(btn("channels:" + k, keys[k] + " • выбрать", 1)));
    rows.push(row(btn("rolesList:" + k, keys[k] + " • выбрать", 1)));
  };
  if (s === "stats")
    return {
      ...stats(g),
      components: [row(btn("personal", "Мои показатели"))],
    };
  if (s === "tickets") {
    info.push("После одобрения игровой ник из первого поля анкеты устанавливается как ник участника.");
    const destination = c.log_applications ?? c.log_all ?? c.log_tickets;
    info.push(
      keys.inbox + " • " + (c.inbox ? "<#" + c.inbox + ">" : "не выбран"),
      keys.log_applications +
        " • " +
        (destination && destination !== c.inbox
          ? "<#" +
            destination +
            ">" +
            (c.log_applications ? "" : " (общий журнал)")
          : "не выбран"),
    );
    rows.push(
      row(
        btn("channels:inbox", keys.inbox, 1),
        btn("channels:log_applications", keys.log_applications, 1),
      ),
    );
    rows.push(
      row(
        btn("question:join", "Вопросы"),
        btn("form:design", "Оформление"),
        btn("publish", "Опубликовать", 1),
        btn("publishVacation", "Панель отпуска", 2),
      ),
    );
    if (senior(i.member, c)) {
      rows.push(
        row(
          btn("form:enterTicket", "Войти в открытый тикет"),
          btn(
            "toggleRecruitment",
            c.recruitmentOpen ? "Закрыть набор" : "Открыть набор",
            c.recruitmentOpen ? 4 : 3,
          ),
        ),
      );
      for (const [key, type, label] of [
        ["reviewUsers", 5, "Кто рассматривает • участники"],
        ["reviewRoles", 6, "Кто рассматривает • роли"],
      ]) {
        if (type === 6) {
          rows.push(row(btn("rolesList:" + key, label, 1)));
          continue;
        }
        const menu = select("set:" + key, label, null, type, 10, 0);
        menu.components[0].default_values = (c[key] || []).map((id) => ({
          id,
          type: type === 5 ? "user" : "role",
        }));
        rows.push(menu);
      }
      const selected = [
        ...(c.reviewUsers || []).map((id) => "<@" + id + ">"),
        ...(c.reviewRoles || []).map((id) => "<@&" + id + ">"),
      ];
      info.push(
        "Рассматривают • " +
          (selected.join(" ") || "сотрудники с доступом к тикетам"),
      );
      if (!g.client?.options?.intents?.has("GuildMembers"))
        info.push(
          "Для приглашения всей роли включите Server Members Intent или укажите людей поимённо.",
        );
    }
  }
  if (s === "events") {
    setting("announce");
    rows.push(
      row(
        btn("createEvent", "Сегодня в 20:00 МСК", 1),
        btn("form:minutes", "Напоминание • " + c.minutes + " мин"),
      ),
    );
  }
  if (s === "mod") {
    info.push(
      "AutoMod • " +
        (c.auto ? "включён" : "выключен") +
        "\nСсылки • " +
        (c.invites ? "запрещены" : "разрешены") +
        "\n" +
        c.steps,
    );
    rows.push(
      row(
        btn("toggle:auto", "Переключить AutoMod"),
        btn("toggle:invites", "Фильтр ссылок"),
        btn("form:limits", "Пороги"),
        btn("form:policy", "Правила"),
      ),
    );
  }
  if (s === "settings") {
    if (root(i.member)) {
      setting("main");
      setting("adminRoles");
    }
    setting("hello");
    setting("start");
    if (senior(i.member, c))
      rows.push(
        row(
          btn("channels:botMessageChannel", keys.botMessageChannel, 1),
          btn("form:botBroadcast", "Написать от имени бота", 3),
        ),
      );
    rows.push(
      row(
        btn("form:welcome", "Приветствие"),
        btn("rights", "Доступ к модулям"),
        btn("backup", "Резервная копия"),
      ),
    );
  }
  if (s === "voice") {
    check(senior(i.member, c));
    info.push("Выберите канал‑создатель и параметры новых личных ГС.");
    rows.push(
      row(btn("channels:personalVoiceCreator", keys.personalVoiceCreator, 1)),
    );
    rows.push(
      row(btn("channels:personalVoiceCategory", keys.personalVoiceCategory, 1)),
    );
    rows.push(
      row(
        btn(
          "voiceType",
          "Тип новых ГС: " + (c.personalVoiceType === 13 ? "Сцена" : "Голос"),
        ),
      ),
    );
    info.push("Роли с доступом • " + (c.personalVoiceRoles?.map((r) => "<@&" + r + ">").join(" ") || "только создатель"));
    rows.push(row(btn("rolesList:personalVoiceRoles", "Роли с доступом к личным ГС", 1)));
  }
  if (s === "logs") {
    info.push(
      c.logsConfirmed
        ? "Приватная категория логов • " +
          (c.logCategoryId ? "<#" + c.logCategoryId + ">" : "создана") +
          "\nКаналы доступны владельцу и выбранной высшей администрации."
        : "Логи ещё не настроены. После подтверждения бот создаст приватную категорию и отдельный канал для каждой категории.",
    );
    const channels = Object.keys(categories)
      .map((key) => c["log_" + key] && "• " + categories[key] + " • <#" + c["log_" + key] + ">")
      .filter(Boolean);
    if (channels.length) info.push(channels.join("\n"));
    if (senior(i.member, c))
      rows.push(
        row(
          btn(
            "confirmLogs",
            c.logsConfirmed ? "Проверить и восстановить каналы логов" : "Подтвердить и создать каналы логов",
            c.logsConfirmed ? 2 : 1,
          ),
        ),
      );
  }
  if (s === "rights") {
    check(s === "logs" ? can(i.member, c, "logs") : root(i.member));
    const prefix = "access_";
    rows.push(
      select(
        "choose",
        "Выберите категорию",
        Object.fromEntries(
          Object.entries(keys).filter(([k]) => k.startsWith(prefix)),
        ),
      ),
    );
  }
  if (s === "roles") rows.push(row(btn("form:roleName", "Новая панель", 1)));
  return card(
    modules[s] || "Доступ",
    info.join("\n") || "Выберите действие.",
    rows,
  );
}
export function show({ i, c, g }, op, k, id) {
  if (k === "botBroadcast") {
    check(senior(i.member, c));
    check(
      c.botMessageChannel,
      "Сначала выберите канал сообщений от имени бота.",
    );
    return modal(i, "botBroadcast", "Сообщение от имени бота", [
      ["Текст сообщения", "", 1800, true, 2],
    ]);
  }
  if (k === "enterTicket") {
    check(senior(i.member, c));
    return modal(i, "enterTicket", "Открытые заявки", [
      ["Номер заявки без #", "", 10],
    ]);
  }
  if (op === "question") {
    check(can(i.member, c, "tickets"));
    return modal(i, "save:questions:" + k, forms[k], [
      ["До 5 строк • * для обязательного поля", c[k], 460, true, 2],
    ]);
  }
  if (op === "createEvent" || op === "editEvent") {
    check(can(i.member, c, "events"));
    return eventForm(
      i,
      op === "editEvent" ? get(g.id, "event", i.message.id) : {},
    );
  }
  check(permitted(i.member, c, sections[k]));
  return modal(i, "save:" + k, "Настройка • Гнев Монолита", fields[k](c));
}

function checkAssignable(g, c, m, id) {
  const role = safe(g, c, id);
  check(
    m.id === g.ownerId || m.roles.highest.comparePositionTo(role) > 0,
    "Можно назначать только роли ниже своей.",
  );
  return role;
}
export async function roles({ g, i, u, c, reply, values }, op, id, choice) {
  const d = get(g.id, "roles", id);
  if (op === "pick") {
    check(d?.message === i.message.id && d.ids.includes(choice));
    const m = await g.members.fetch({ user: u, force: true });
    check(!d.gate || m.roles.cache.has(d.gate), "Нет необходимой роли.");
    let r;
    try {
      r = safe(g, c, choice);
      if (m.roles.cache.has(r.id)) {
        log(g, "roles", u, r.id, "Повторный выбор без изменения");
        return reply("У тебя уже выбрана роль «" + r.name + "»");
      }
      // Опубликованная панель ролей всегда взаимоисключающая.
      // Это также исправляет старые панели, сохранённые в режиме «нет».
      if (d.ids.length > 1)
        for (const other of d.ids)
          if (other !== r.id && m.roles.cache.has(other)) {
            const old = safe(g, c, other);
            await m.roles.remove(old);
            log(g, "roles", u, old.id, "Снята при выборе роли " + r.name);
          }
      await m.roles.add(r);
    } catch (e) {
      log(g, "roles", u, choice, "Ошибка выбора роли • " + (e.message || e.code || "Discord"));
      throw e;
    }
    log(g, "roles", u, r.id, "Выдана");
    return reply("Выдана • " + r.name);
  }
  check(can(i.member, c, "roles"));
  if (op === "roleName") {
    check(values[0], "Введите заголовок.");
    check(
      ["да", "нет"].includes(values[1].toLowerCase()),
      "Введите да или нет.",
    );
    id = i.id;
    put(g.id, "roles", id, {
      name: values[0],
      single: values[1].toLowerCase() === "да",
      author: u,
    });
    return reply({
      components: [select("pool:" + id, "Роли на выбор", null, 6, 25)],
    });
  }
  check(d, "Панель ролей не найдена или устарела.");
  check(d.author === u && !d.message);
  if (op === "pool") {
    i.values.forEach((r) => checkAssignable(g, c, i.member, r));
    d.ids = i.values;
    put(g.id, "roles", id, d);
    return reply({
      components: [
        select("gate:" + id, "Необходимая роль", null, 6),
        row(btn("gateall:" + id, "Доступно всем")),
      ],
    });
  }
  if (op === "gate" || op === "gateall") {
    d.gate = op === "gateall" ? undefined : i.values?.[0];
    put(g.id, "roles", id, d);
    return modal(
      i,
      "roleEmojis:" + id,
      "Эмодзи для ролей",
      [
        [
          "По одной строке: эмодзи | что означает",
          (d.emojis || [])
            .map((emoji, n) => emoji + " | " + (d.labels?.[n] || ""))
            .join("\n"),
          400,
          false,
          2,
        ],
      ],
    );
  }
  if (op === "roleEmojis") {
    const lines = String(values[0] || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, d.ids.length);
    d.emojis = lines
      .map((line) => line.split(/\s*(?:\||—|-)\s*/, 1)[0].trim())
      .map((emoji) => emoji.replace(/[\uFE0E\uFE0F]/g, ""));
    d.labels = lines.map((line, n) => {
      const parts = line.split(/\s*(?:\||—|-)\s*/);
      return (parts.slice(1).join(" — ").trim() || "Роль " + (n + 1)).slice(0, 80);
    });
    put(g.id, "roles", id, d);
    return reply(channelPage(g, i.member, "place-" + id));
  }
  const ch = g.channels.cache.get(i.values[0]);
  check(usable(ch, i.member, "place"), "Проверьте права на канал.");
  const buttons = d.ids.map((r) =>
    btn(
      "pick:" + id + ":" + r,
      d.labels?.[d.ids.indexOf(r)] || checkAssignable(g, c, i.member, r).name.slice(0, 80),
      1,
      d.emojis?.[d.ids.indexOf(r)],
    ),
  );
  const rows = [];
  while (buttons.length) rows.push(row(...buttons.splice(0, 5)));
  d.message = (
    await ch.send(
      card(
        d.name,
        (d.single ? "Одна роль из группы. " : "") +
          "Выберите роль повторно для снятия.",
        rows,
      ),
    )
  ).id;
  put(g.id, "roles", id, d);
  log(g, "settings", u, d.message, "Панель ролей");
  return reply("Панель опубликована.");
}
export async function setup(ctx, op, k, id) {
  const { i, g, c, u, values: v, reply } = ctx;
  if (op === "confirmLogs") {
    check(senior(i.member, c), "Подтвердить настройку логов может только высшая администрация.");
    const category = await createLogChannels(g, c);
    log(g, "settings", u, category.id, "Высшая администрация подтвердила приватные каналы логов");
    return reply(
      "Готово. Создана приватная категория <#" + category.id + "> и отдельные каналы логов по категориям.",
    );
  }
  if (op === "enterTicket") {
    check(senior(i.member, c));
    const t = list(g.id, "ticket").find(
      (t) => t.num === Number(v[0]) && t.status === "Открыт",
    );
    check(t, "Открытая заявка не найдена.");
    const ch = await g.channels.fetch(t.id);
    if (ch.archived) await ch.setArchived(false);
    await ch.members.add(u);
    log(g, "tickets", u, t.id, "Вход высшей администрации • #" + t.num);
    return reply("Открыть <#" + t.id + ">");
  }
  if (op === "channels") {
    const key = String(k || "").startsWith("place-") ? "place" : k;
    check(channelModules[key] && can(i.member, c, channelModules[key]));
    return reply(channelPage(g, i.member, k, Number(id || 0)));
  }
  if (op === "voiceType") {
    check(senior(i.member, c));
    c.personalVoiceType = c.personalVoiceType === 13 ? 2 : 13;
    put(g.id, "config", "0", c);
    return reply(
      "Тип новых личных ГС: " +
        (c.personalVoiceType === 13 ? "Сцена" : "Голос"),
    );
  }
  if (op === "toggleRecruitment") {
    check(senior(i.member, c));
    c.recruitmentOpen = !c.recruitmentOpen;
    put(g.id, "config", "0", c);
    if (c.post)
      await g.channels.cache
        .get(c.post.channel)
        ?.messages.edit(c.post.id, landing(c));
    return reply(c.recruitmentOpen ? "Набор открыт." : "Набор закрыт.");
  }
  if (op === "publishVacation") {
    check(senior(i.member, c));
    const ch = g.channels.cache.get(c.inbox);
    check(ch, "Сначала выберите канал подачи заявок.");
    if (c.vacationPost?.channel === ch.id)
      await ch.messages.edit(c.vacationPost.id, vacationLanding(c));
    else
      c.vacationPost = {
        channel: ch.id,
        id: (await ch.send(vacationLanding(c))).id,
      };
    put(g.id, "config", "0", c);
    return reply("Отдельная панель отпуска опубликована.");
  }
  if (["choose", "rolesList", "rolepage"].includes(op)) {
    check(
      ["adminRoles", "main", "reviewRoles", "start", "personalVoiceRoles"].includes(
        k,
      ) || String(k || "").startsWith("access_"),
    );
    check(
      root(i.member) ||
        (k === "reviewRoles" && senior(i.member, c)) ||
        (k === "start" && can(i.member, c, "settings")) ||
        (k === "personalVoiceRoles" && senior(i.member, c)),
    );
    if (op !== "rolepage") return reply(rolePage(g, c, k, Number(id || 0)));
    const visible = i.message.components[0].components[0].options.map(
      (o) => o.value,
    );
    const previous = ["start"].includes(k)
      ? []
      : (c[k] || []).filter(
          (r) => !visible.includes(r) && g.roles.cache.has(r),
        );
    const chosen = [...new Set([...previous, ...i.values])];
    check(
      chosen.length <= (["start"].includes(k) ? 1 : 10),
      "Можно выбрать до 10 ролей.",
    );
    return setup({ ...ctx, i: { member: i.member, values: chosen } }, "set", k);
  }
  if (op === "set" || op === "unset") {
    if (String(k || "").startsWith("log_"))
      check(
        ["log_all", "log_applications"].includes(k),
        "Откройте заново /panel → Логирование.",
      );
    if (op === "unset") check(channelModules[k] && k !== "place");
    check(
      root(i.member) ||
        (["reviewUsers", "reviewRoles"].includes(k) &&
          senior(i.member, c)) ||
        (k === "log_all" && can(i.member, c, "logs")) ||
        (k === "log_applications" && can(i.member, c, "tickets")) ||
        (["hello", "start"].includes(k) && can(i.member, c, "settings")) ||
        (k === "announce" && can(i.member, c, "events")) ||
        (k === "inbox" && can(i.member, c, "tickets")),
    );
    if (
      String(k || "").startsWith("access_") ||
      ["main", "adminRoles", "reviewRoles", "personalVoiceRoles"].includes(k)
    )
      check(
        !i.values.some(
          (r) =>
            c.start?.includes(r) ||
            list(g.id, "roles").some((p) => p.message && p.ids.includes(r)),
        ),
        "Эта роль доступна участникам автоматически.",
      );
    if (
      ["main", "adminRoles", "reviewRoles", "personalVoiceRoles"].includes(k) ||
      String(k || "").startsWith("access_")
    )
      check(
        i.values.every(
          (r) => g.roles.cache.has(r) && !g.roles.cache.get(r).managed,
        ),
        "Выберите обычные роли участников.",
      );
    if (k === "start" && i.values.length)
      checkAssignable(g, c, i.member, i.values[0]);
    check(!i.values?.includes(g.id), "Нельзя выбрать @everyone.");
    if (k === "reviewUsers")
      check(!i.users?.some((user) => user.bot), "Выберите людей, без ботов.");
    if (channelModules[k]) {
      const value = op === "unset" ? undefined : i.values[0];
      if (value && (k === "inbox" || String(k || "").startsWith("log_")))
        check(
          k === "inbox"
            ? ![c.log_applications, c.log_all, c.log_tickets].includes(value)
            : value !== c.inbox,
          "Для подачи заявок и логов нужны разные каналы.",
        );
      if (value)
        check(
          usable(g.channels.cache.get(value), i.member, k),
          "Проверьте тип канала и разрешения бота.",
        );
      if (k === "log_all")
        for (const name of Object.keys(categories)) delete c["log_" + name];
      c[k] = value;
    } else c[k] = i.values;
  } else if (op === "toggle") {
    check(can(i.member, c, "mod"));
    c[k] = !c[k];
  } else if (op === "publish") {
    check(can(i.member, c, "tickets"));
    const ch = g.channels.cache.get(c.inbox);
    check(ch, "Выберите канал заявок.");
    if (c.post?.channel === ch.id)
      await ch.messages.edit(c.post.id, landing(c)).catch(async (err) => {
        if (err.code !== 10008) throw err;
        c.post = null;
      });
    if (c.post?.channel !== ch.id)
      c.post = { channel: ch.id, id: (await ch.send(landing(c))).id };
  } else {
    check(permitted(i.member, c, k === "questions" ? "tickets" : sections[k]));
    if (k === "roleName") return roles(ctx, k);
    if (k === "questions") {
      check(
        id === "join" && questions(v[0]).length <= 5,
        "Анкета должна содержать от 1 до 5 полей.",
      );
      c[id] = v[0];
    }
    if (k === "design") {
      check(
        /^[\da-f]{6}$/i.test(v[2]) && v[0] && v[1],
        "Проверьте текст и цвет.",
      );
      [c.title, c.intro, c.color] = v;
    }
    if (k === "welcome") c.welcome = v[0];
    if (k === "policy") {
      rules(v[1]);
      [c.words, c.steps, c.days, c.age] = v;
    }
    if (k === "limits") [c.window, c.spam, c.flood, c.mentions, c.cross] = v;
    if (k === "minutes") c.minutes = v[0];
    for (const n of [
      "window",
      "spam",
      "flood",
      "mentions",
      "cross",
      "days",
      "age",
      "minutes",
    ]) {
      c[n] = Number(c[n]);
      check(
        Number.isInteger(c[n]) &&
          c[n] >= 1 &&
          c[n] <= (n === "window" ? 3600 : 10000),
        "Проверьте числовые пороги.",
      );
    }
  }
  put(g.id, "config", "0", c);
  log(g, "settings", u, k || op, "Изменение • " + (id || k || op));
  if (k === "design" && c.post)
    await g.channels.cache
      .get(c.post.channel)
      ?.messages.edit(c.post.id, landing(c));
  if (
    ["main", "adminRoles", "start", "personalVoiceRoles"].includes(k) ||
    String(k || "").startsWith("access_")
  )
    return reply(
      keys[k] + " • " + (c[k].map((r) => "<@&" + r + ">").join(" ") || "—"),
    );
  if (k === "log_applications" && !c[k])
    return reply(
      c.log_all
        ? "Логи заявок возвращены в <#" + c.log_all + ">."
        : "Отдельный канал отключён. Общий журнал не выбран.",
    );
  if (channelModules[k])
    return reply(keys[k] + (c[k] ? " • <#" + c[k] + ">" : " • отключено"));
  if (["reviewUsers", "reviewRoles"].includes(k))
    return reply(
      "Сохранено. " +
        (c.reviewUsers?.length || c.reviewRoles?.length
          ? "В новые ветки будут приглашены выбранные проверяющие."
          : "Заявки снова получают сотрудники с доступом к тикетам."),
    );
  return reply(
    "Сохранено." +
      (op === "toggle" ? " " + k + " • " + (c[k] ? "вкл" : "выкл") : ""),
  );
}
export { safe };

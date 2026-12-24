import test from "node:test";
import assert from "node:assert/strict";
import { Collection } from "discord.js";
process.env.BOT_DB = ":memory:";
const { config, put, get, can, modules, stats, db } = await import("./core.js");
const { panel, safe, setup, roles } = await import("./panel.js");
const { detect, rules, message } = await import("./moderation.js");
const { questions, submit, showForm, ticket, landing, reviewer } =
  await import("./tickets.js");
const { parseDate, vote, display, tick } = await import("./events.js");
const { commands, route } = await import("./commands.js");
const g = {
  id: "guild",
  ownerId: "owner",
  channels: { cache: new Map() },
  members: { cache: new Collection() },
  roles: { cache: new Map([["leader", { id: "leader" }]]) },
  client: { user: { id: "bot" } },
  memberCount: 3,
};
const member = {
  id: "player",
  guild: g,
  roles: { cache: new Map() },
  permissions: { has: () => false },
};
const admin = { ...member, id: "owner" };
const c = config(g.id);
test("Независимые серверы и доступ", () => {
  put(g.id, "config", "0", { ...c, access_events: ["leader"] });
  assert.equal(config("other").access_events, undefined);
  member.roles.cache.set("leader", {});
  assert.ok(can(member, config(g.id), "events"));
  assert.ok(!can(member, config(g.id), "mod"));
  assert.throws(() => panel({ g, c, i: { member } }, "settings"));
});
test("Команды и размеры панелей", () => {
  assert.equal(new Set(commands.map((x) => x.name)).size, 15);
  for (const s of [...Object.keys(modules), "rights"]) {
    const p = panel({ g, c, i: { member: admin } }, s);
    assert.ok(p.components.length <= (s === "settings" ? 8 : 5));
    for (const r of p.components) assert.ok(r.components.length <= 5);
  }
});
test("Анкета в одном окне и приватная ветка", async () => {
  let modal, result, archived;
  const thread = {
    id: "thread",
    members: { add: async () => {} },
    send: async () => ({ id: "msg" }),
    messages: { edit: async () => {} },
    edit: async (opts) => {
      archived = opts.archived;
    },
  };
  g.channels.cache.set("parent", {
    type: 0,
    permissionsFor: () => ({ has: () => true }),
    threads: {
      create: async (opts) => {
        assert.equal(opts.type, 12);
        assert.equal(opts.invitable, false);
        return thread;
      },
    },
  });
  const i = {
    member,
    user: { id: member.id },
    id: "draft",
    showModal: (m) => {
      modal = m;
    },
    channel: thread,
  };
  const ctx = {
    g,
    c: { ...c, inbox: "parent" },
    i,
    u: member.id,
    reply: (x) => {
      result = x;
    },
    values: ["Арти", "броня", "3", "1", "18"],
  };
  showForm(i, c, "join");
  assert.equal(modal.components.length, 5);
  await submit(ctx, "join");
  assert.match(result, /Создано/);
  assert.equal(landing(c).components[0].components.length, 1);
  assert.throws(() => showForm(i, c, "report"));
  assert.ok(get(g.id, "ticket", "thread").answers.includes("Арти"));
  ctx.values = ["Арти", "", "", "", "", ""];
  await assert.rejects(submit(ctx, "join"), /открытое/);
  await assert.rejects(ticket(ctx, "accept"));
  await ticket(ctx, "close");
  assert.ok(archived);
  ctx.i.member = admin;
  ctx.u = admin.id;
  await ticket(ctx, "open");
  assert.equal(archived, false);
  await assert.rejects(ticket(ctx, "accept"), /Сначала выберите/);
  const role = {
    id: "clan",
    name: "Клан",
    editable: true,
    permissions: { any: () => false },
  };
  g.roles.cache.set(role.id, role);
  await setup(
    { ...ctx, i: { member: admin, values: [role.id] } },
    "set",
    "acceptedRole",
  );
  let grants = 0;
  g.members.fetch = async ({ user }) => {
    assert.equal(user, member.id);
    return {
      roles: {
        cache: new Map(),
        add: async (r) => {
          assert.equal(r, role);
          grants++;
        },
      },
    };
  };
  await ticket(ctx, "reject");
  assert.equal(grants, 0);
  await ticket(ctx, "open");
  const fetchMember = g.members.fetch;
  g.members.fetch = async () => ({
    roles: {
      cache: new Map(),
      add: async () => {
        throw Error("Discord");
      },
    },
  });
  await assert.rejects(ticket(ctx, "accept"), /Не удалось выдать роль/);
  assert.equal(get(g.id, "ticket", "thread").status, "Открыт");
  g.members.fetch = fetchMember;
  await ticket(ctx, "accept");
  assert.equal(grants, 1);
  assert.equal(get(g.id, "ticket", "thread").acceptedRole, role.id);
  delete g.members.fetch;
  assert.match(stats(g).embeds[0].description, /Одобрено • 1/);
  assert.throws(() => questions("x".repeat(46)));
});
test("Выбор проверяющих отдельно от настройки", async () => {
  const settings = { ...c };
  const ctx = {
    g,
    c: settings,
    i: { member: admin, values: ["player"] },
    u: admin.id,
    reply: () => {},
  };
  await setup(ctx, "set", "reviewUsers");
  assert.ok(reviewer(member, settings));
  assert.ok(!can(member, settings, "tickets"));
  assert.ok(!reviewer(admin, settings));
  ctx.i.values = ["leader"];
  await setup(ctx, "set", "reviewRoles");
  assert.ok(reviewer({ ...member, id: "other" }, settings));
  ctx.i.member = member;
  await assert.rejects(setup(ctx, "set", "reviewUsers"));
});
test("Голосование, смена ответа и завершение по таймеру", async () => {
  assert.throws(() => parseDate("2099-02-31 12:00"));
  const e = {
    id: "e",
    channel: "a",
    time: parseDate("2099-01-01 12:00"),
    yes: {},
    no: {},
    maybe: {},
    present: {},
    status: "Запись",
  };
  vote(e, "yes", "1");
  vote(e, "no", "1");
  assert.deepEqual(e.yes, {});
  assert.match(display(e).embeds[0].description, /Не буду • 1/);
  e.time = 0;
  put(g.id, "event", "e", e);
  g.channels.cache.set("a", { messages: { edit: async () => {} } });
  await tick(g);
  assert.equal(get(g.id, "event", "e").status, "Завершён");
  assert.throws(() => vote(e, "maybe", "2"));
});
test("AutoMod, фильтры, пороги и санкции", async () => {
  const m = {
    guild: g,
    member,
    author: { id: "player" },
    content: "текст",
    mentions: {},
    id: "1",
    channelId: "a",
  };
  assert.equal(
    detect(c, { ...m, content: "discord.gg/test" }),
    "Ссылка Discord",
  );
  assert.equal(
    detect({ ...c, words: "тест" }, { ...m, content: "ТЕСТ" }),
    "Запрещённое слово",
  );
  for (let n = 1; n < 4; n++) detect(c, { ...m, id: String(n) });
  assert.equal(detect(c, { ...m, id: "4" }), "Флуд");
  assert.equal(rules(c.steps)[1].mins, 10);
  assert.throws(() => rules("1 timeout 99999"));
  let deleted = 0,
    timeout;
  member.send = async () => {};
  member.timeout = async (n) => {
    timeout = n;
  };
  put(g.id, "config", "0", { ...c, auto: true });
  for (const id of ["5", "5", "6"])
    await message({
      ...m,
      id,
      content: "discord.gg/test",
      delete: async () => deleted++,
      channel: { send: async () => {} },
    });
  assert.equal(deleted, 2);
  assert.equal(timeout, 600000);
});
test("Панель ролей защищает служебные роли и поддерживает снятие", async () => {
  g.roles = {
    cache: new Map([
      [
        "r",
        {
          editable: true,
          id: "r",
          name: "КВ",
          permissions: { any: () => false },
        },
      ],
    ]),
  };
  assert.throws(() => safe(g, { access_mod: ["r"] }, "r"));
  put(g.id, "roles", "p", { ids: ["r"], message: "m" });
  g.members.fetch = async () => member;
  member.roles.add = async (r) => member.roles.cache.set(r.id, r);
  member.roles.remove = async (r) => member.roles.cache.delete(r.id);
  const ctx = {
    g,
    c,
    i: { message: { id: "m" } },
    u: "player",
    reply: () => {},
  };
  await roles(ctx, "pick", "p", "r");
  assert.ok(member.roles.cache.has("r"));
  await roles(ctx, "pick", "p", "r");
  assert.ok(!member.roles.cache.has("r"));
  await assert.rejects(
    setup({ ...ctx, i: { member: admin, values: ["r"] } }, "set", "access_mod"),
  );
});
test("Маршрутизация и защита от повторного события", async () => {
  let result;
  const i = {
    guild: g,
    member: admin,
    user: admin,
    id: "unique",
    commandName: "panel",
    inCachedGuild: () => true,
    isChatInputCommand: () => true,
    isModalSubmit: () => false,
    deferReply: async () => {},
    editReply: async (x) => {
      result = x;
    },
  };
  await route(i);
  assert.ok(result.components);
  await route(i);
  assert.match(result.content, /обработано/);
});
test("Общий журнал, обе страницы каналов и отключение", async () => {
  const { channelPage } = await import("./panel.js");
  const { log, categories } = await import("./core.js");
  const received = [];
  const guild = { ...g, id: "logs-test", channels: { cache: new Map() } };
  for (let n = 0; n < 45; n++) {
    const id = String(n + 1);
    guild.channels.cache.set(id, {
      id,
      name: "channel" + id,
      type: n < 27 ? 0 : 2,
      guild,
      permissionsFor: () => ({ has: () => true }),
      send: async (x) => received.push(x),
    });
  }
  const options = (k, n) =>
    channelPage(guild, admin, k, n).components[1].components[0].options;
  assert.equal(options("log_all", 0).length, 25);
  assert.equal(options("log_all", 1).length, 20);
  assert.equal(options("inbox", 1).length, 2);
  put(guild.id, "config", "0", { ...c, log_people: "1", log_roles: "1" });
  const cfg = config(guild.id);
  assert.equal(cfg.log_all, "1");
  const ctx = {
    g: guild,
    c: cfg,
    i: { member: admin, values: ["2"] },
    u: "owner",
    reply: () => {},
  };
  await setup(ctx, "set", "log_all");
  for (const k of Object.keys(categories)) log(guild, k, "owner", "id", "test");
  log(guild, "chat", "player", "thread", "private");
  assert.equal(received.length, Object.keys(categories).length + 1);
  assert.equal(config(guild.id).log_all, "2");
  delete ctx.i.values;
  await setup(ctx, "unset", "log_all");
  assert.equal(config(guild.id).log_all, undefined);
  assert.equal(config(guild.id).log_people, undefined);
});
test("Роли по страницам и высшая администрация", async () => {
  const { rolePage } = await import("./panel.js");
  const { moderate } = await import("./moderation.js");
  const roles = new Map(
    Array.from({ length: 31 }, (_, n) => [
      String(n),
      { id: String(n), name: "Роль " + n, position: n },
    ]),
  );
  const guild = { ...g, id: "senior-test", roles: { cache: roles } };
  const settings = {
    ...c,
    main: ["1"],
    reviewUsers: ["other"],
    access_mod: ["mod"],
  };
  const page = rolePage(guild, settings, "main", 0);
  assert.equal(page.components[0].components[0].options.length, 25);
  assert.equal(
    rolePage(guild, settings, "main", 1).components[0].components[0].options
      .length,
    6,
  );
  await setup(
    {
      g: guild,
      c: settings,
      i: { member: admin, message: page, values: ["30"] },
      u: "owner",
      reply: () => {},
    },
    "rolepage",
    "main",
    "0",
  );
  assert.deepEqual(settings.main, ["1", "30"]);
  const boss = {
    ...member,
    id: "boss",
    roles: { cache: new Map([["30", {}]]) },
    user: { bot: false },
  };
  assert.ok(reviewer(boss, settings));
  assert.ok(can(boss, settings, "mod"));
  const mod = {
    ...member,
    id: "mod",
    roles: { cache: new Map([["mod", {}]]) },
    user: { bot: false },
    send: async () => {},
  };
  const ctx = (actor, target) => ({
    i: {
      member: actor,
      options: {
        getString: () => null,
        getInteger: () => null,
        getUser: () => target,
      },
    },
    g: { ...guild, members: { fetch: async () => target } },
    u: actor.id,
    c: settings,
    reply: () => {},
  });
  await assert.rejects(moderate(ctx(mod, boss), "warn"), /защищена/);
  await moderate(ctx(boss, mod), "warn");
});
test("Фото в ветке и сбор в 20:00 текущего московского дня", async (t) => {
  const { todayAtEight, eventForm, eventAction } = await import("./events.js");
  assert.match(landing(c).embeds[0].description, /фото снаряжения/);
  assert.ok(!c.join.includes("Снаряжение"));
  assert.equal(
    todayAtEight(Date.parse("2026-12-31T21:00:00Z")),
    "2027-01-01 20:00",
  );
  assert.throws(
    () => todayAtEight(Date.parse("2026-12-23T17:00:00Z")),
    /уже наступило/,
  );
  t.mock.method(Date, "now", () => Date.parse("2026-12-23T16:59:00Z"));
  let form;
  eventForm({ showModal: (m) => (form = m) });
  assert.equal(form.components.length, 4);
  const guild = {
    ...g,
    id: "daily",
    channels: {
      cache: new Map([["channel", { send: async () => ({ id: "today" }) }]]),
    },
  };
  await eventAction(
    {
      i: { member: admin },
      g: guild,
      c: { ...c, announce: "channel" },
      u: admin.id,
      values: ["КВ", "КВ", "10", ""],
      reply: () => {},
    },
    "save",
  );
  assert.equal(
    get("daily", "event", "today").time,
    Date.parse("2026-12-23T17:00:00Z"),
  );
});
test("Логи заявок отдельно от подачи и общего журнала", async () => {
  const { log } = await import("./core.js");
  const guild = { ...g, id: "separate", channels: { cache: new Map() } };
  const received = [];
  for (const id of ["apply", "private", "general"]) {
    guild.channels.cache.set(id, {
      id,
      type: 0,
      guild,
      permissionsFor: () => ({ has: () => true }),
      send: async (msg) => received.push([id, msg.files.length]),
    });
  }
  const settings = config(guild.id);
  const ctx = {
    g: guild,
    c: settings,
    i: { member: admin, values: ["apply"] },
    u: admin.id,
    reply: () => {},
  };
  await setup(ctx, "set", "inbox");
  await assert.rejects(setup(ctx, "set", "log_applications"), /разные каналы/);
  ctx.i.values = ["private"];
  await setup(ctx, "set", "log_applications");
  await assert.rejects(setup(ctx, "set", "inbox"), /разные каналы/);
  ctx.i.values = ["general"];
  await setup(ctx, "set", "log_all");
  received.length = 0;
  log(guild, "tickets", "owner", "thread", "закрыт", [{}]);
  log(guild, "mod", "owner", "player", "warn");
  assert.deepEqual(received, [
    ["private", 1],
    ["general", 0],
  ]);
  await setup(ctx, "unset", "log_applications");
  log(guild, "tickets", "owner", "thread", "открыт");
  assert.deepEqual(received.at(-1), ["general", 0]);
});

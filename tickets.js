import {
  get,
  put,
  list,
  check,
  safe,
  can,
  root,
  senior,
  has,
  forms,
  row,
  btn,
  card,
  modal,
  mention,
  file,
  log,
  select,
  db,
} from "./core.js";
export const landing = (c) =>
  card(
    c.title,
    "👋 **Заявка в клан [Гнев Монолита]**\n\n" +
      "• Уведомление о приглашении отправляется в закрытый канал.\n" +
      "• Если анкета не открывается — сообщите администрации.\n" +
      "\n" +
      (c.recruitmentOpen
        ? "🟢 **Статус набора: Открыт**"
        : "🔴 **Статус набора: закрыт**") +
      "\n\n" +
      "📋 **Основные требования для вступления**\n" +
      "```Стабильный онлайн и готовность посещать клановые войны (КВ).\n" +
      "После создания тикета обязательно прикрепите фото снаряжения.```",
    [row(btn("apply:join", forms.join, 1))],
    parseInt(c.color, 16),
  );
export const vacationLanding = (c) =>
  card(
    "Гнев Монолита • Отпуск",
    "🌴 **Заявка на отпуск**\n\nУкажите период отсутствия и причину. Ответ будет рассмотрен администрацией.",
    [row(btn("apply:vacation", forms.vacation, 2))],
    parseInt(c.color, 16),
  );
export function questions(s) {
  const q = s
    .trim()
    .split("\n")
    .map((x) => x.trim());
  check(
    q.length <= 10 &&
      q.every((x) => x.replace(/^\*/, "").trim() && x.length <= 45),
    "Нужно 1–10 вопросов до 45 символов каждый.",
  );
  return q;
}
export function showForm(i, c, k, d) {
  check(
    ["join", "vacation"].includes(k) && !d,
    "Откройте новую заявку заново.",
  );
  const q = questions(c[k]);
  check(q.length <= 5, "Администратору нужно сократить анкету до пяти полей.");
  return modal(
    i,
    "submit:join",
    forms[k],
    q.map((x, j) => [x, "", j ? 300 : 50, x.startsWith("*"), j ? 2 : 1]),
  );
}
export function reviewer(m, c) {
  if (has(m, c, "main")) return true;
  if (!c.reviewUsers?.length && !c.reviewRoles?.length)
    return can(m, c, "tickets");
  return !!(
    c.reviewUsers?.includes(m.id) ||
    c.reviewRoles?.some((r) => m.roles.cache.has(r))
  );
}
export const mayReview = (m, c) => root(m) || reviewer(m, c);
const controls = (t) =>
  t.status !== "Открыт"
    ? [row(btn("ticket:open", "Открыть повторно", 1))]
    : [
        row(
          btn("ticket:close", "Закрыть", 4),
          btn("ticket:accept", "Одобрить", 3),
          btn("ticket:reject", "Отклонить", 4),
          btn("ticket:call", "Позвать администратора"),
        ),
        row(
          btn("ticket:give", "Передать"),
          btn("ticket:add", "Добавить"),
          btn("ticket:remove", "Удалить"),
          btn("ticket:botMessage", "Написать от имени бота"),
        ),
      ];
const display = (t) =>
  card(
    "#" + t.num + " • " + forms[t.kind] + " • " + t.status,
    mention(t.author) +
      (t.staff ? " → " + mention(t.staff) : "") +
      "\n" +
      t.answers +
      (t.kind === "join" && t.status === "Открыт"
        ? "\n\n📷 **Снаряжение**\nПрикрепите фото снаряжения сообщением в этой ветке.\n\n🎂 **Возраст**\nУточняется администрацией в тикете."
        : ""),
    controls(t),
  );
export async function submit({ i, g, c, u, values, reply }, kind, id) {
  check(["join", "vacation"].includes(kind) && !id, "Откройте заявку заново.");
  check(
    kind !== "join" || c.recruitmentOpen,
    "Набор сейчас закрыт администрацией.",
  );
  const q = questions(c[kind]);
  const all = list(g.id, "ticket");
  check(
    senior(i.member, c) ||
      !all.some(
        (t) =>
          t.author === u &&
          ((t.kind === kind && t.status === "Открыт") ||
            Date.now() - t.time < 60000),
      ),
    "Уже есть открытое обращение этого типа или прошло меньше минуты.",
  );
  const a = values;
  check(
    a.length === q.length && q.every((x, j) => !x.startsWith("*") || a[j]),
    "Заполните обязательные поля.",
  );
  const parent = g.channels.cache.get(c.inbox);
  check(
    parent?.type === 0 &&
      parent
        .permissionsFor(i.member)
        .has(["ViewChannel", "SendMessagesInThreads"]),
    "Проверьте доступ к каналу заявок.",
  );
  const num = all.length + 1;
  const thread = await parent.threads.create({
    type: 12,
    invitable: false,
    name:
      "#" +
      num +
      "-" +
      (kind === "join" ? a[0] : i.member.displayName).slice(0, 70),
  });
  const t = {
    id: thread.id,
    num,
    kind,
    author: u,
    status: "Открыт",
    time: Date.now(),
    answers: q.map((x, j) => "**" + x + "**\n" + (a[j] || "—")).join("\n"),
  };
  try {
    await thread.members.add(u);
    t.msg = (await thread.send(display(t))).id;
    put(g.id, "ticket", thread.id, t);
  } catch (e) {
    await thread.delete().catch(console.error);
    throw e;
  }
  log(g, "tickets", u, thread.id, "Создано #" + num + " • " + forms[kind]);
  await reply("Создано <#" + thread.id + ">");
  for (const id of c.reviewUsers || [])
    if (!g.members.cache.has(id))
      await g.members
        .fetch(id)
        .catch(() =>
          log(
            g,
            "tickets",
            null,
            thread.id,
            "Не удалось найти проверяющего " + id,
          ),
        );
  const staff = g.members.cache.filter(
    (m) => !m.user.bot && m.id !== u && reviewer(m, c),
  );
  for (const m of staff.values())
    await thread.members.add(m.id).catch(console.error);
  if (staff.size)
    await thread.send({
      content:
        staff
          .first(50)
          .map((m) => mention(m.id))
          .join(" ") + " • Новое обращение",
      allowedMentions: { users: staff.first(50).map((m) => m.id) },
    });
}
export async function ticket({ i, g, u, c, reply }, op) {
  const ch = i.channel,
    t = get(g.id, "ticket", ch.id);
  check(t, "Тикет не найден.");
  const staff =
    (t.kind === "join"
      ? mayReview(i.member, c)
      : can(i.member, c, "tickets")) &&
    (u !== t.author || senior(i.member, c));
  check(staff || (u === t.author && ["close", "call"].includes(op)));
  check((op === "open") === (t.status !== "Открыт"), "Статус уже изменился.");
  let note = op;
  if (["give", "add", "remove"].includes(op)) {
    if (!i.values)
      return reply({
        components: [select("ticket:" + op, "Выберите участника", null, 5)],
      });
    const m = await g.members.fetch(i.values[0]);
    check(!m.user.bot && m.id !== t.author);
    if (op === "give") {
      check(
        t.kind === "join" ? mayReview(m, c) : can(m, c, "tickets"),
        "Нужен сотрудник по заявкам.",
      );
      t.staff = m.id;
    }
    if (op === "remove") {
      check(
        !senior(m, c) && !ch.permissionsFor(m).has("ManageThreads"),
        "Участник имеет доступ ко всем веткам.",
      );
      await ch.members.remove(m.id);
      if (t.staff === m.id) t.staff = null;
    } else await ch.members.add(m.id);
    note =
      { give: "Передано", add: "Добавлен", remove: "Удалён" }[op] +
      " " +
      mention(m.id);
  } else if (op === "call") {
    check(
      senior(i.member, c) || !t.called || Date.now() - t.called > 300000,
      "Повторите через 5 минут.",
    );
    const admins = g.members.cache
      .filter(
        (m) =>
          !m.user.bot &&
          (root(m) ||
            [...(c.main || []), ...(c.adminRoles || [])].some((r) =>
              m.roles.cache.has(r),
            )),
      )
      .first(30);
    for (const m of admins) await ch.members.add(m.id).catch(console.error);
    await ch.send({
      content: "Нужна помощь " + admins.map((m) => mention(m.id)).join(" "),
      allowedMentions: { users: admins.map((m) => m.id) },
    });
    t.called = Date.now();
    note = "Вызов администрации";
  } else {
    if (op === "open") {
      check(
        senior(i.member, c) ||
          !list(g.id, "ticket").some(
            (x) =>
              x.author === t.author &&
              x.kind === t.kind &&
              x.status === "Открыт",
          ),
        "Уже есть открытая заявка.",
      );
      await ch.edit({ archived: false, locked: false });
    }
    note = t.status = {
      open: "Открыт",
      accept: "Принят",
      reject: "Отклонён",
      close: "Закрыт",
    }[op];
    if (op === "accept" && t.kind === "join") {
      const id = c.acceptedRole?.[0];
      check(id, "Сначала выберите роль в /panel → Тикеты → Роль после приёма.");
      const role = safe(g, c, id);
      const applicant = await g.members.fetch({ user: t.author, force: true });
      if (!applicant.roles.cache.has(id)) {
        try {
          await applicant.roles.add(
            role,
            "Приём по заявке #" + t.num + " • " + u,
          );
        } catch (err) {
          log(
            g,
            "tickets",
            u,
            ch.id,
            "Не удалось выдать роль " +
              id +
              " по заявке #" +
              t.num +
              " • " +
              (err.code || "Discord"),
          );
          check(
            false,
            "Не удалось выдать роль. Заявка открыта. Проверьте право управления ролями и положение роли бота.",
          );
        }
        log(
          g,
          "roles",
          u,
          t.author,
          "Выдана роль " + role.name + " по заявке #" + t.num,
        );
      }
      note += " • роль <@&" + id + ">";
      t.acceptedRole = id;
    }
  }
  await ch.messages.edit(t.msg, display(t));
  put(g.id, "ticket", ch.id, t);
  const history = db
    .prepare(
      "SELECT detail FROM journal WHERE g=? AND k='chat' AND target=? ORDER BY n",
    )
    .all(g.id, ch.id);
  log(
    g,
    "tickets",
    u,
    ch.id,
    "#" + t.num + " " + mention(t.author) + " • " + note,
    t.status === "Открыт"
      ? []
      : [
          file(
            "ticket-" + t.num + ".txt",
            t.answers + "\n" + history.map((x) => x.detail).join("\n"),
          ),
        ],
  );
  if (t.status !== "Открыт") await ch.edit({ locked: true, archived: true });
  await reply(note);
}

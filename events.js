import {
  get,
  put,
  list,
  can,
  check,
  card,
  btn,
  row,
  modal,
  mention,
  log,
  select,
  file,
  config,
} from "./core.js";
const votes = {
  yes: "✅ Буду",
  no: "❌ Не буду",
  maybe: "⏳ Возможно",
  present: "Присутствовали",
};
export function todayAtEight(now = Date.now()) {
  const date = new Date(now + 10800000).toISOString().slice(0, 10) + " 20:00";
  check(
    Date.parse(date.replace(" ", "T") + ":00+03:00") > now,
    "Сегодня 20:00 МСК уже наступило. Создать сбор на сегодня нельзя.",
  );
  return date;
}
export function eventForm(i, e = {}) {
  if (!e.id) todayAtEight();
  return modal(
    i,
    "saveEvent:" + (e.id || ""),
    e.id ? "Изменить сбор" : "Сбор • сегодня в 20:00 МСК",
    [
      ["Название", e.name],
      ["Тип", e.type, 60],
      ["Нужно игроков", e.size, 4],
      ["Подробности", e.info, 800, false, 2],
    ],
  );
}
export function parseDate(date) {
  const time = Date.parse(date.replace(" ", "T") + ":00+03:00");
  check(
    time > Date.now() &&
      new Date(time + 10800000).toISOString().slice(0, 16).replace("T", " ") ===
        date,
    "Введите будущую дату по Москве, например 2030-01-25 20:30.",
  );
  return time;
}
const roster = (e, full = false) =>
  Object.entries(votes)
    .map(([k, l]) => {
      const ids = Object.keys(e[k]);
      return (
        "**" +
        l +
        " • " +
        ids.length +
        "**\n" +
        (full
          ? ids.join("\n")
          : ids.slice(0, 25).map(mention).join(" ") +
            (ids.length > 25 ? " …" : ""))
      );
    })
    .join("\n");
export function display(e) {
  const open = e.status === "Запись",
    done = ["Отменён", "Завершён"].includes(e.status);
  return card(
    e.name + " • " + e.status,
    e.type +
      " • <t:" +
      Math.floor(e.time / 1000) +
      ":F> • нужно " +
      e.size +
      "\n" +
      e.info +
      "\n\n" +
      roster(e),
    [
      ...(open
        ? [
            row(
              ...Object.keys(votes)
                .slice(0, 3)
                .map((k, n) => btn("ev:" + k, votes[k], [3, 4, 2][n])),
            ),
          ]
        : []),
      row(
        btn("ev:list", "Список"),
        ...(done
          ? []
          : [
              btn("editEvent", "Изменить"),
              btn("ev:toggle", open ? "Закрыть запись" : "Открыть запись"),
              btn("ev:cancel", "Отменить", 4),
              btn("ev:end", "Завершить", 1),
            ]),
      ),
      ...(e.status === "Отменён" ? [] : [row(btn("ev:mark", "Отметить явку"))]),
    ],
  );
}
async function refresh(g, e, note) {
  put(g.id, "event", e.id, e);
  const ch = g.channels.cache.get(e.channel);
  await ch.messages.edit(e.id, display(e));
  if (note) {
    const ids = Object.keys({ ...e.yes, ...e.maybe, ...e.no });
    while (ids.length) {
      const group = ids.splice(0, 50);
      await ch.send({
        content:
          group.map(mention).join(" ") +
          "\n" +
          e.name +
          " • " +
          note +
          " <t:" +
          Math.floor(e.time / 1000) +
          ":F>",
        allowedMentions: { users: group },
      });
    }
  }
}
export function vote(e, k, u) {
  check(e.status === "Запись" && e.time > Date.now(), "Запись закрыта.");
  for (const key of ["yes", "maybe", "no"]) delete e[key][u];
  e[k][u] = true;
}
export async function eventAction({ i, g, c, u, values, reply }, op, id) {
  const e = get(g.id, "event", id || i.message?.id || "0") || {};
  if (op === "list")
    return reply({ files: [file("roster.txt", roster(e, true))] });
  if (["yes", "no", "maybe"].includes(op)) {
    vote(e, op, u);
    await refresh(g, e);
    return reply(votes[op]);
  }
  check(can(i.member, c, "events"));
  check(
    !["Отменён", "Завершён"].includes(e.status) ||
      (op === "mark" && e.status === "Завершён"),
    "Сбор завершён.",
  );
  let note;
  if (op === "save") {
    check(values.length === 4, "Откройте форму сбора заново.");
    const [name, type, size, info] = values;
    const date = id ? e.date : todayAtEight();
    check(
      name && type && /^[1-9]\d*$/.test(size),
      "Укажите название, тип и число игроков.",
    );
    check(!id || e.id, "Сбор не найден.");
    Object.assign(e, {
      name,
      date,
      type,
      size,
      info,
      time: parseDate(date),
      reminded: e.reminded ?? false,
    });
    if (!id) {
      const ch = g.channels.cache.get(c.announce);
      check(ch, "Выберите канал сборов.");
      Object.assign(e, {
        channel: ch.id,
        yes: {},
        no: {},
        maybe: {},
        present: {},
        status: "Запись",
      });
      e.id = (await ch.send(display(e))).id;
      put(g.id, "event", e.id, e);
      note = "Создан";
    } else note = "Изменён";
  } else if (op === "mark") {
    if (!i.values)
      return reply({
        components: [
          select(
            "ev:mark:" + e.id,
            "Добавить или снять отметки явки",
            null,
            5,
            25,
          ),
        ],
      });
    for (const v of i.values)
      if (e.present[v]) delete e.present[v];
      else e.present[v] = true;
    note = "Явка обновлена";
  } else
    note = e.status =
      op === "cancel"
        ? "Отменён"
        : op === "end"
          ? "Завершён"
          : e.status === "Запись"
            ? "Запись закрыта"
            : "Запись";
  log(g, "events", u, e.id, note + " • " + e.name);
  if (note !== "Создан") await refresh(g, e, op === "mark" ? null : note);
  return reply(note);
}
export async function tick(g) {
  const c = config(g.id);
  for (const e of list(g.id, "event")) {
    if (["Отменён", "Завершён"].includes(e.status)) continue;
    try {
      if (e.time <= Date.now()) {
        e.status = "Завершён";
        log(g, "events", g.client.user.id, e.id, "Завершён • " + e.name);
        await refresh(g, e);
      } else if (!e.reminded && e.time - Date.now() <= c.minutes * 60000) {
        e.reminded = true;
        await refresh(g, e, "Скоро начало");
      }
    } catch (err) {
      console.error(err);
    }
  }
}

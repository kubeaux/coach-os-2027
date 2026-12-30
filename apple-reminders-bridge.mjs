// Pont Apple Rappels (macOS) — une seule liste dédiée. Appelant : server.mjs (/api/reminders/…).
// Sécurité : execFile + JXA ; le script est constant, les données passent en un argument JSON (jamais concaténées).
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'

export const DEFAULT_LIST = 'Système 2027'
export const listNameOf = (db) => String(db.remindersSettings?.listName || '').trim() || DEFAULT_LIST
const MARK = 'coachos:'

// Ces scripts ne touchent qu'à la liste demandée (app.lists.whose({ name })).
export const SCRIPTS = {
  status: `
    const found = app.lists.whose({ name: p.list })
    return { exists: found.length > 0 }`,
  read: `
    if (app.lists.whose({ name: p.list }).length === 0) app.lists.push(app.List({ name: p.list }))
    const r = app.lists.whose({ name: p.list })[0].reminders
    const iso = (d) => (d ? d.toISOString() : null)
    const ids = r.id(), names = r.name(), bodies = r.body(), done = r.completed()
    const doneAt = r.completionDate(), mod = r.modificationDate(), due = r.dueDate(), allday = r.alldayDueDate()
    return { items: ids.map((id, i) => ({ id: id, name: names[i] || '', body: bodies[i] || '', completed: done[i] === true,
      completionDate: iso(doneAt[i]), modificationDate: iso(mod[i]), dueDate: iso(due[i]), alldayDueDate: iso(allday[i]) })) }`,
  apply: `
    const list = app.lists.whose({ name: p.list })[0]
    const out = { created: [], completed: [], errors: 0 }
    p.creates.forEach((c) => {
      try {
        const props = { name: c.name, body: c.body }
        if (c.date) {
          const d = c.date.split('-').map(Number)
          const t = c.time ? c.time.split(':').map(Number) : null
          if (t) props.dueDate = new Date(d[0], d[1] - 1, d[2], t[0], t[1])
          else props.alldayDueDate = new Date(d[0], d[1] - 1, d[2], 0, 0)
        }
        const rem = app.Reminder(props)
        list.reminders.push(rem)
        if (c.completed) rem.completed = true
        out.created.push({ taskId: c.taskId, id: rem.id(), completed: !!c.completed })
      } catch (e) { out.errors++ }
    })
    p.completes.forEach((c) => {
      try {
        list.reminders.byId(c.id).completed = c.completed
        out.completed.push(c)
      } catch (e) { out.errors++ }
    })
    return out`,
  // Une seule tâche, tout de suite. Recherche par identifiant exact parmi TOUS les rappels, terminés compris.
  toggle: `
    let found = app.lists.whose({ name: p.list })
    if (found.length === 0) {
      if (p.id) return { error: 'list' }
      app.lists.push(app.List({ name: p.list }))
      found = app.lists.whose({ name: p.list })
    }
    const list = found[0]
    let id = p.id
    if (!id) {
      // Jamais envoyée : on reprend un rappel portant déjà son marqueur, sinon on le crée.
      const i = list.reminders.body().indexOf(p.create.body)
      if (i >= 0) id = list.reminders.id()[i]
      else {
        const props = { name: p.create.name, body: p.create.body }
        if (p.create.date) {
          const d = p.create.date.split('-').map(Number)
          const t = p.create.time ? p.create.time.split(':').map(Number) : null
          if (t) props.dueDate = new Date(d[0], d[1] - 1, d[2], t[0], t[1])
          else props.alldayDueDate = new Date(d[0], d[1] - 1, d[2], 0, 0)
        }
        const rem = app.Reminder(props)
        list.reminders.push(rem)
        id = rem.id()
      }
    } else if (list.reminders.id().indexOf(id) < 0) return { error: 'missing' }
    list.reminders.byId(id).completed = p.done
    return { id: id, completed: list.reminders.byId(id).completed() }`,
}

export const wrap = (body) => `function run(argv) {
  const p = JSON.parse(argv[0])
  const app = Application('Reminders')
  return JSON.stringify((function () {${body}
  })())
}`

const fail = (message, status = 503) => Object.assign(new Error(message), { french: true, status })

export function runJxa(action, payload) {
  return new Promise((resolve, reject) => {
    execFile(
      'osascript',
      ['-l', 'JavaScript', '-e', wrap(SCRIPTS[action]), JSON.stringify(payload)],
      { timeout: 90000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const text = `${stderr} ${err.message}`
          if (/-1743|not authori[sz]ed|pas autoris/i.test(text)) {
            return reject(fail('macOS refuse l’accès à Rappels. Ouvre Réglages Système › Confidentialité et sécurité › Automatisation, autorise Terminal (ou l’app qui lance CoachOS) à contrôler « Rappels », puis réessaie.', 403))
          }
          if (err.killed) return reject(fail('Rappels n’a pas répondu à temps. Si macOS affiche une demande d’autorisation, accepte-la puis réessaie.'))
          return reject(fail('Impossible de dialoguer avec Rappels sur ce Mac.'))
        }
        try {
          resolve(JSON.parse(stdout))
        } catch {
          reject(fail('Réponse de Rappels illisible : rien n’a été modifié.'))
        }
      },
    )
  })
}

const pad = (n) => String(n).padStart(2, '0')
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const periodOf = (hour) => (hour < 12 ? 'matin' : hour < 18 ? 'aprem' : 'soir')
const TAGS = { sport: 'corps', corps: 'corps', nutrition: 'nutrition', acting: 'acting', theatre: 'acting', contenu: 'contenu', etudes: 'etudes', cours: 'etudes', finances: 'finances', vie: 'vie' }

function fromRemote(item) {
  const tag = /#(\p{L}+)/u.exec(item.name)?.[1]?.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  // macOS peut remplir les deux champs de date : l'heure compte dès qu'elle n'est pas minuit.
  const at = item.dueDate ? new Date(item.dueDate) : null
  const timed = at && (at.getHours() || at.getMinutes()) ? at : null
  const due = at ?? (item.alldayDueDate ? new Date(item.alldayDueDate) : null)
  return {
    title: item.name.replace(/\s*#\p{L}+/gu, '').trim() || 'Sans titre',
    pillar: TAGS[tag] ?? null,
    dueDate: due ? localDate(due) : undefined,
    dueTime: timed ? `${pad(timed.getHours())}:${pad(timed.getMinutes())}` : undefined,
  }
}

const newReminder = (t) => ({ taskId: t.id, name: t.title, body: MARK + t.id, date: t.dueDate ?? '', time: t.dueDate ? (t.dueTime ?? '') : '' })

/** Rappels a confirmé l'état `done` : la tâche n'est « propre » que si elle n'a pas rechangé entre-temps. */
function confirmed(t, done) {
  t.syncedDone = done
  if (t.dirtyForReminders && t.done === done) t.dirtyForReminders = false
}

/**
 * Fusion pure (aucune écriture). Comparaison à trois : `syncedDone` = dernier état commun.
 * Un seul côté a changé → il gagne ; aucun état commun → la modification la plus récente gagne.
 * Les envois vers le téléphone ne sont marqués « synchronisés » qu'après leur réussite (applyResults).
 */
export function mergeReminders(db, items, { listName, now = new Date() }) {
  const today = localDate(now)
  const ignored = new Set(db.remindersSettings?.ignoredIds ?? [])
  const tasks = db.tasks.map((t) => ({ ...t }))
  const creates = []
  const completes = []
  const report = { imported: 0, checkedFromPhone: 0, uncheckedFromPhone: 0, pushed: 0, unlinked: 0 }
  const seen = new Set()

  const setDone = (t, done, at) => {
    t.done = done
    if (done) t.doneAt = localDate(at ? new Date(at) : now)
    else delete t.doneAt
    t.updatedAt = now.toISOString()
    report[done ? 'checkedFromPhone' : 'uncheckedFromPhone']++
  }

  for (const item of items) {
    if (ignored.has(item.id)) continue
    const marked = item.body.startsWith(MARK) ? item.body.slice(MARK.length).split(/\s/)[0] : ''
    const t = tasks.find((x) => x.externalId === item.id) ?? tasks.find((x) => !x.externalId && x.id === marked)
    const remote = fromRemote(item)
    if (!t) {
      // Une tâche créée ici puis supprimée (marqueur) n'est pas recréée ; l'historique terminé avant aujourd'hui non plus.
      if (marked) continue
      if (item.completed && (!item.completionDate || localDate(new Date(item.completionDate)) !== today)) continue
      tasks.push({
        id: `rem-${crypto.createHash('sha1').update(item.id).digest('hex').slice(0, 12)}`,
        title: remote.title,
        period: remote.dueTime ? periodOf(Number(remote.dueTime.slice(0, 2))) : 'matin',
        ...(remote.dueDate ? { dueDate: remote.dueDate } : {}),
        ...(remote.dueTime ? { dueTime: remote.dueTime } : {}),
        done: item.completed,
        ...(item.completed ? { doneAt: today } : {}),
        xpReward: 10,
        pillar: remote.pillar ?? 'vie',
        externalId: item.id,
        externalSource: 'apple_reminders',
        externalList: listName,
        syncToPhone: true,
        syncedDone: item.completed,
        updatedAt: now.toISOString(),
      })
      seen.add(tasks[tasks.length - 1].id)
      report.imported++
      continue
    }
    seen.add(t.id)
    t.externalId = item.id
    t.externalList = listName
    // Titre et échéance suivent l'iPhone.
    t.title = remote.title
    if (remote.dueDate) t.dueDate = remote.dueDate
    if (remote.dueTime && remote.dueTime !== t.dueTime) {
      t.dueTime = remote.dueTime
      t.period = periodOf(Number(remote.dueTime.slice(0, 2)))
    } else if (remote.dueDate && !remote.dueTime) delete t.dueTime

    if (t.done === item.completed) {
      t.syncedDone = t.done
      if (t.dirtyForReminders) t.dirtyForReminders = false
      continue
    }
    // Cochée ou décochée ici et pas encore transmise : l'état local l'emporte toujours.
    if (t.dirtyForReminders) {
      completes.push({ id: item.id, completed: t.done })
      continue
    }
    const phoneWins = t.syncedDone === undefined ? (item.modificationDate ?? '') > (t.updatedAt ?? '') : item.completed !== t.syncedDone
    if (phoneWins) {
      setDone(t, item.completed, item.completionDate)
      t.syncedDone = item.completed
    } else completes.push({ id: item.id, completed: t.done })
  }

  for (const t of tasks) {
    if (t.externalId) {
      // Disparue de la liste (supprimée sur l'iPhone) : on garde la tâche, sans la recréer.
      if (t.externalList === listName && !seen.has(t.id)) {
        // Plus rien à pousser vers un rappel supprimé.
        if (t.dirtyForReminders) t.dirtyForReminders = false
        if (t.syncToPhone) {
          t.syncToPhone = false
          report.unlinked++
        }
      }
    } else if (t.syncToPhone && (!t.done || t.dirtyForReminders)) {
      creates.push({ ...newReminder(t), completed: t.done })
    }
  }

  const changed = JSON.stringify(tasks) !== JSON.stringify(db.tasks)
  return { db: { ...db, tasks }, changed, creates, completes, report }
}

/** Reporte dans la base (relue) ce que Rappels a confirmé. */
export function applyResults(db, result, listName) {
  const tasks = db.tasks.map((t) => ({ ...t }))
  const before = db.remindersSettings?.ignoredIds ?? []
  const ignoredIds = [...before]
  for (const c of result.created) {
    const t = tasks.find((x) => x.id === c.taskId)
    if (t) Object.assign(t, { externalId: c.id, externalList: listName, externalSource: t.externalSource ?? 'apple_reminders' })
    if (t) confirmed(t, !!c.completed)
    else ignoredIds.push(c.id) // supprimée pendant l'envoi
  }
  for (const c of result.completed) {
    const t = tasks.find((x) => x.externalId === c.id)
    if (t) confirmed(t, c.completed)
  }
  const changed = JSON.stringify(tasks) !== JSON.stringify(db.tasks) || ignoredIds.length !== before.length
  return { db: { ...db, tasks, remindersSettings: { ...db.remindersSettings, ignoredIds } }, changed }
}

/**
 * @param readDb / writeDb : synchrones. Aucune copie de la base n'est conservée pendant un appel à Rappels.
 */
export function createRemindersBridge({ readDb, writeDb, platform = process.platform, run = runJxa, disabled = false }) {
  let busy = null
  // Synchro complète et bascule immédiate passent l'une après l'autre : jamais deux créations du même rappel.
  let queue = Promise.resolve()
  const exclusive = (job) => {
    const next = queue.then(job)
    queue = next.catch(() => {})
    return next
  }
  let lastSyncAt = null
  let lastError = ''

  const unsupported = () => {
    if (platform !== 'darwin') return 'Le pont Rappels fonctionne uniquement sur macOS.'
    return disabled ? 'Pont Rappels désactivé sur cette instance de test.' : ''
  }

  async function status() {
    const reason = unsupported()
    const listName = listNameOf(readDb())
    const base = { supported: platform === 'darwin', listName, lastSyncAt, lastError }
    if (reason) return { ...base, access: false, message: reason }
    try {
      const { exists } = await run('status', { list: listName })
      const message = exists ? `Accès autorisé. Liste « ${listName} » trouvée.` : `Accès autorisé. La liste « ${listName} » sera créée à la première synchronisation.`
      return { ...base, access: true, listExists: exists, message }
    } catch (e) {
      return { ...base, access: false, message: e.message }
    }
  }

  async function doSync() {
    const listName = listNameOf(readDb())
    const { items } = await run('read', { list: listName })
    // Une lecture ratée ne doit jamais passer pour « tout a été supprimé ».
    if (!Array.isArray(items)) throw fail('Réponse de Rappels illisible : rien n’a été modifié.')
    const merged = mergeReminders(readDb(), items, { listName })
    if (merged.changed) writeDb(merged.db)
    if (merged.creates.length || merged.completes.length) {
      const result = await run('apply', { list: listName, creates: merged.creates, completes: merged.completes })
      const applied = applyResults(readDb(), result, listName)
      if (applied.changed) writeDb(applied.db)
      merged.report.pushed = result.created.length + result.completed.length
      if (result.errors) throw fail(`${result.errors} élément(s) n’ont pas pu être envoyés vers Rappels ; ils seront retentés.`)
    }
    return { ok: true, listName, ...merged.report }
  }

  /** Un seul échange à la fois : un appel pendant une synchro en cours reçoit son résultat. */
  function sync() {
    const reason = unsupported()
    if (reason) return Promise.reject(fail(reason, 400))
    busy ??= exclusive(doSync)
      .then((r) => {
        lastSyncAt = new Date().toISOString()
        lastError = ''
        return r
      })
      .catch((e) => {
        lastError = e.french ? e.message : 'Synchronisation impossible.'
        throw e
      })
      .finally(() => (busy = null))
    return busy
  }

  async function doToggle({ taskId, externalId, done }) {
    const db = readDb()
    const listName = listNameOf(db)
    const task = db.tasks.find((t) => (taskId ? t.id === taskId : t.externalId === externalId))
    if (taskId && !task) throw fail('Tâche introuvable dans CoachOS : recharge la page.', 404)
    const id = task?.externalId ?? externalId ?? ''
    if (!id && !task?.syncToPhone) throw fail('Cette tâche n’est pas reliée à Rappels.', 400)
    const out = await run('toggle', { list: listName, id, done, ...(id ? {} : { create: newReminder(task) }) })
    if (out.error === 'list') throw fail(`La liste « ${listName} » est introuvable dans Rappels.`, 404)
    if (out.error === 'missing') throw fail(`Rappel introuvable dans la liste « ${listName} » : supprimé ou déplacé sur l’iPhone.`, 404)
    if (out.completed !== done) throw fail('Rappels n’a pas pris en compte la modification.')

    const fresh = readDb()
    const tasks = fresh.tasks.map((t) => ({ ...t }))
    const t = tasks.find((x) => (task ? x.id === task.id : x.externalId === out.id))
    if (t) {
      Object.assign(t, { externalId: out.id, externalList: listName, externalSource: t.externalSource ?? 'apple_reminders' })
      confirmed(t, done)
      if (JSON.stringify(tasks) !== JSON.stringify(fresh.tasks)) writeDb({ ...fresh, tasks })
    } else if (task) {
      // Supprimée pendant l'envoi : la prochaine synchro ne doit pas la recréer.
      writeDb({ ...fresh, remindersSettings: { ...fresh.remindersSettings, ignoredIds: [...(fresh.remindersSettings?.ignoredIds ?? []), out.id] } })
    }
    return { ok: true, id: out.id, completed: done }
  }

  function toggle(input) {
    const reason = unsupported()
    if (reason) return Promise.reject(fail(reason, 400))
    return exclusive(() => doToggle(input))
      .then((r) => {
        lastError = ''
        return r
      })
      .catch((e) => {
        lastError = e.french ? e.message : 'Envoi vers Rappels impossible.'
        throw e
      })
  }

  return { status, sync, toggle }
}

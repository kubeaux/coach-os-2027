// Serveur MCP local de CoachOS (transport stdio) pour Claude Desktop. Lecture seule, sauf COACHOS_MCP_WRITE=1.
// stdout appartient au protocole : tout message va sur stderr.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { ROOT, loadCore, readDb, todayOf, writeDb } from './mcp/io.mjs'

console.log = console.info = console.debug = console.warn = (...args) => console.error(...args)

const core = await loadCore()
const server = new McpServer({ name: 'coachos', version: '3.7.0' })
const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] })
// Une ligne stderr par appel (outil, durée, taille) : jamais de contenu personnel.
const safely = (name, fn) => async (args) => {
  const start = Date.now()
  try {
    const out = text(await fn(args ?? {}))
    console.error(`${name} : ok, ${Date.now() - start} ms, ${out.content[0].text.length} caractères`)
    return out
  } catch (e) {
    console.error(`${name} : échec après ${Date.now() - start} ms : ${e.message}`)
    return { ...text(`Erreur CoachOS : ${e.message}`), isError: true }
  }
}

const read = (name, description, days, build) =>
  server.registerTool(
    name,
    {
      description,
      annotations: { readOnlyHint: true, openWorldHint: false },
      ...(days ? { inputSchema: { days: z.number().int().min(1).max(90).default(days).describe(`Nombre de jours (défaut ${days})`) } } : {}),
    },
    safely(name, ({ days: d }) => build(core.prepare(readDb()), todayOf(core), d)),
  )

read('coachos_get_briefing', 'Briefing complet CoachOS en Markdown (sans les finances).', 0, core.briefing)
read('coachos_get_status', 'Date, phase, poids 7 j, readiness et Apple Santé récents, rangs, transition végé, potentiel naturel.', 0, core.status)
read('coachos_get_nutrition', 'Calories et macros par jour, adhésion végé/végane 28 j, verrou protéines, sécurité nutritionnelle.', 14, core.nutrition)
read('coachos_get_training', 'Séances récentes (charges, répétitions, RIR) et progressions.', 28, core.training)
read('coachos_get_acting', 'Semaine interne et échéances, régularité, effort vocal, TMP et s/z, variations P4, alertes voix.', 28, core.actingReport)
read('coachos_get_look_skincare', 'Priorité #1, routines matin/soir avec leurs jours, adhérence, entretiens dus.', 14, core.look)
read('coachos_get_quests', 'Quêtes et tâches du jour, série en cours et historique récent.', 7, core.quests)
read('coachos_get_finances', 'Revue hebdo : cash-flow 3 mois, patrimoine net, fuites et leviers de revenus. Totaux seulement, sans compte ni libellé.', 0, core.finances)

if (process.env.COACHOS_MCP_WRITE === '1') {
  const refreshBriefing = () =>
    execFile(process.execPath, [path.join(ROOT, 'exports', 'update-live-briefing.mjs')], (e) => e && console.error(`Briefing live non mis à jour : ${e.message}`))
  const write = (name, description, inputSchema, apply) =>
    server.registerTool(
      name,
      { description: `${description} Une copie de la base est faite avant.`, inputSchema, annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } },
      safely(name, (args) => {
        const result = writeDb((db) => apply(db, todayOf(core), args))
        refreshBriefing()
        return { ok: true, ...result }
      }),
    )
  const int = (min, max) => z.number().int().min(min).max(max).optional()
  write('coachos_set_nutrition_targets', 'Modifie les cibles quotidiennes.', { kcal: int(1800, 4500), protein: int(100, 260), carbs: int(50, 700), fat: int(30, 200) }, (db, _now, a) => core.setTargets(db, a))
  write('coachos_log_main_meal', 'Note un déjeuner ou un dîner (omni, végé ou végan).', { date: z.string(), slot: z.enum(['lunch', 'dinner']), type: z.enum(['omni', 'vege', 'vegan']) }, core.logMainMeal)
  write('coachos_update_look_plan', 'Remplace les rubriques fournies du profil et des routines Look/Skincare (les journaux sont conservés).', { plan: z.record(z.string(), z.unknown()).describe('{ profile?, morningRoutine?, eveningRoutine? } ; chaque étape du soir précise days (0 = dimanche)') }, (db, now, a) => core.updateLookPlan(db, now, a.plan))
  write('coachos_add_quest', 'Ajoute une tâche ponctuelle (pas une habitude, jamais dans Finances).', { title: z.string().min(1).max(200), dueDate: z.string().optional(), period: z.enum(['matin', 'aprem', 'soir']).optional(), pillar: z.enum(['corps', 'nutrition', 'acting', 'contenu', 'etudes', 'vie']).optional(), xp: z.union([z.literal(10), z.literal(20), z.literal(30)]).optional() }, core.addQuest)
}

await server.connect(new StdioServerTransport())
console.error(`CoachOS MCP prêt (${process.env.COACHOS_MCP_WRITE === '1' ? 'lecture et écriture' : 'lecture seule'}).`)

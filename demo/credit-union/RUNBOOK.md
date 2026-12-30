# Member profiling demo — runbook

A fictional credit union, **Aldermoor Credit Union**, entirely on your laptop:
a DuckDB warehouse, the context registry and engine, and Claude Code connected
over MCP. Nothing in this kit names a real institution. All data is synthetic.

## Before the meeting (10 minutes, on the day)

Run setup on the day itself: the data is dated relative to today, so "last 90
days" lines up.

All commands below are run from the repository root:

```bash
cd ~/Documents/code/projects/context-registry
```

```bash
rm -rf ~/aldermoor-demo && demo/credit-union/setup.sh
```

```bash
demo/credit-union/numbers.sh
```

`numbers.sh` prints today's answer to every governed metric. Glance at it so you
know what Claude should land on. Then open three things:

| Window | Command | What it shows |
|---|---|---|
| Browser tab 1 | open `demo/credit-union/concept.html` | the concept diagram |
| Browser tab 2 | `demo/credit-union/ui.sh` → http://localhost:4000 | the registry UI |
| Browser tab 3 | `demo/credit-union/db.sh` → http://localhost:4213 | the warehouse tables (read-only) |
| Terminal | `cd ~/aldermoor-demo && claude` | Claude, connected to the engine |

The first time you start `claude` in `~/aldermoor-demo`, accept the folder trust
prompt and run `/mcp` to confirm `member-registry` is connected. Do this before
the meeting, not in it. If Claude says you are logged out, run `/login`.

To rehearse again: `demo/credit-union/reset.sh base`, then start a new `claude`.

## The story in one line

The warehouse says 4,106 members have status "A". The membership SOP says only
members who themselves transacted in the last 90 days are active: about 3,100.
A model that reads the schema gets the first number. A model grounded in the
registry gets the second, and can tell you why.

## Act 1 — the picture (2 min) · concept.html

Left to right: what the credit union already has (SOPs, warehouse metadata,
data), the governed layer in the middle (a knowledge graph of entities,
relationships, terms, rules, metrics, each with a binding and a source), and
Claude on the right, connected by MCP and guided by skills. Read the five steps
along the bottom; the rest of the demo is those five steps happening.

## Act 2 — working examples (8 min) · Claude

Ask these as written. After each, point at the definition and SOP Claude cites.

1. **How many active members do we have?**
   Expect about 3,099, not 4,106. Claude should say status A alone is "open
   membership", and that dividends, fees and automatic loan payments do not
   count as activity (SOP-MBR-001).
2. **What share of our active members treat us as their primary financial
   institution?**
   Expect about 43% (1,345 members). Two tests: direct deposit of $500+ in 35
   days and 5+ card or bill-pay transactions in 30 days (SOP-MBR-002).
3. **Which three branches have the most members whose direct deposit has
   lapsed?**
   Expect 229 members in total; Marsh Point, Union Square and Oak Hollow lead.
   This shows a governed term composed with a join the graph supplied (member →
   home branch).
4. **What is our average product depth for young families?**
   Expect about 2.07. "Young families" is not a column value. Claude resolves it to life stage
   `BL` (Building) through the value set, and counts product families, not
   accounts, excluding the membership share (SOP-MBR-003, SOP-MBR-004).

Spare questions if the conversation goes there: *How many households do we
serve?* (2,304) · *What is our digital adoption rate?* (about 73%) · *What are
our total member deposits?* (about $63M, on 30-day average balance).

## Act 2b — high-value questions (5 min) · Claude

These turn the definitions into lists someone can act on.

- **Which households are most likely to take a loan from us? Show the top 20.**
  Resolves to "lending-ready household" (SOP-LND-003): a primary relationship
  member in the household, no auto, personal, home equity or mortgage loan here,
  nobody restricted or charged off, and $5,000 or more in household deposits.
  Expect 409 households; the top one holds about $197,000. Claude should say
  this is a targeting rule, not a credit decision or a propensity score.
- **How many lending-ready households do we have in each tier, and by region?**
  Expect Priority 220, Standard 77, Nurture 112; Metro 174, Coastal 153, Valley 82.
- **How much in deposits sits with members whose direct deposit has lapsed?**
  Expect about $4.6M across 229 members. Nothing new was defined for this:
  Claude composes two governed terms.
- **How many primary relationship members hold only one product family?**
  Expect 204: income arrives here, but they use a single product.

## Act 3 — a question the registry cannot answer (2 min) · Claude

5. **How many indirect members do we have, and what share have we converted?**
   Claude should stop: "indirect member" is not governed. It lists the nearest
   governed concepts and does not produce a number. Say: this is the behaviour
   you want from a system people will trust with numbers. The column is right
   there in the warehouse; it declines because nobody has said what it means.

## Act 4 — build: teach it the missing SOP (5 min) · Claude + UI

Hand over the new SOP:

```bash
demo/credit-union/reset.sh sop
```

Show `sops/SOP-LND-007-indirect-lending-membership.md` for ten seconds (a
two-page lending standard). Then tell Claude:

6. **Our lending team just published sops/SOP-LND-007-indirect-lending-membership.md.
   Add it to the registry.**

Claude reads the SOP and the warehouse profile and drafts ten to sixteen objects (it varies run to run): a
Dealer entity, two relationships (member acquired through dealer, loan
originated by dealer), the acquisition-channel value set, three terms, two
rules and the conversion-rate metric. Each quotes the SOP. They are **drafts**
on a branch, waiting for a data steward.

While it works, switch to the UI: the object count climbs from 58, the Draft
count appears, and the Graph view gains the Dealer node and its two edges.

7. Ask question 5 again. Expect 594 indirect members (559 with status A), 53
   converted, conversion rate about 9.5%, and Claude flagging that the
   definitions are draft. Follow-up if wanted: *How many are indirect-only?*
   (441: they hold nothing but the dealer loan.)

If the live build misbehaves: `demo/credit-union/reset.sh full` loads the same
ten objects, prepared earlier. Start a new `claude` and ask question 5.

## Act 5 — under the hood (5 min) · UI at http://localhost:4000

- **Home**: 58 objects, six SOPs, every object approved and owned.
- **Open "Active Member"** (search `/`): definition and exclusions on Overview;
  the exact predicate under Sources; the SOP sentence under Provenance; what
  depends on it under Lineage. This page is what Claude received in Act 2.
- **Open "Life Stage"**: the value set that turned "young families" into `BL`.
- **Graph**: entities and relationships. Filter by layer. Click Member to see
  its edges. This is how Claude found the join to branch without guessing.
- **How grounding works**, in three sentences: Claude sends the user's phrase;
  the engine matches it by id, then by governed synonym, then by close wording,
  and returns that object with its rules and binding. If two objects match it
  returns both and Claude asks. If none match it returns nothing, and Claude
  says so.

## Optional — a report from the same numbers · Claude

- **Create a member profile report as a slide deck.** (or "as a Word document")

The `member-profile-report` skill gathers the governed figures, charts the
engagement funnel, segments and at-risk branches, and ends with a table of the
definition, owner and SOP behind each number. After Act 4 it adds an indirect
lending section, marked draft. In the Chat tab, upload
`demo/credit-union/claude/member-profile-report.zip` under Plugins → Add → skill.
It takes a few minutes, so start it and talk over it, or run it beforehand and
show the file.

## Showing it in the Claude desktop app

**Code tab (everything works, no setup).** In the desktop app open the Code tab,
choose the folder `~/aldermoor-demo`, and ask the same questions. It uses the
same connection, skills and instructions as the terminal, including the build
in Act 4.

**Chat tab (questions only).** Chat has no access to the registry folder, so it
can answer Acts 2, 3 and the re-ask in Act 4, but cannot ingest the SOP.

1. `demo/credit-union/desktop.sh add`, then quit and reopen Claude.
2. Create a Project and paste `demo/credit-union/claude/desktop-project-instructions.md`
   into its instructions.
3. Start a chat in that Project; `member-registry` appears under connectors.
   Choose "Always allow" on the first tool prompt, before the meeting.

Do the build from the terminal or the Code tab; the Chat tab sees the new
objects as soon as they are saved. `desktop.sh remove` undoes step 1.

## If something goes wrong

| Symptom | Fix |
|---|---|
| Claude does not use the registry | `/mcp` → `member-registry` should be connected. If absent, re-run the last step of `setup.sh` (`claude mcp add …`). |
| Numbers differ from `numbers.sh` | Data was seeded on another day. Re-run setup. |
| UI shows old state | It reads the folder live; refresh the page. |
| Port 4000 busy | `demo/credit-union/ui.sh 4010` |

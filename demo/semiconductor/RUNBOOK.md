# Semiconductor demo — runbook

The live demo that goes with the deck **"Executive AI agents for semiconductor
companies"**. A fictional fabless chip company, **Calder Ridge Semiconductor**,
entirely on your laptop: a DuckDB warehouse you can browse, the semantic registry and
engine, Claude connected over MCP, a chat app, and a daily email built from the same
definitions.

Nothing here names a real company and all data is synthetic. The figures are built to
match the slides exactly, so what the audience sees on a slide is what Claude answers.

| Slide | What you show live | Where |
|---|---|---|
| 4 and 5 The data underneath | The 14 warehouse tables, and three ways to count coverage: 55%, 102%, 90% | Database browser |
| 2 Supply chain: revenue plan coverage | Ask the question, get 90% and the Mobile gap | Chat app or Claude |
| 4 "Chat app" channel | The same question in a chat app, with each step it took | Chat app |
| 3 Daily email report | Build the email: 90%, the same figure as the chat | `email.sh` |
| 5 How a question is answered | The three lookups and the query Claude ran | Claude |
| 6 Semantic layer | Quarter Coverage, its owner, version and exclusions; the graph | Registry UI |
| 3 "A definition is updated in one place" | Change the definition once; chat and email both move to 88% | Claude + `email.sh` |
| 7 Extension to other functions | Finance and quality questions from the same layer | Claude |

## Before the meeting (10 minutes, on the day)

Run setup on the day itself. Dates are relative to today, so "this week" and "last
seven days" line up, and the story is written into the fiscal quarter that contains
today. Until 31 January 2027 that quarter is Q4, as on slide 5.

All commands are run from the repository root:

```bash
cd ~/Documents/code/projects/context-registry
```

```bash
rm -rf ~/calder-demo && demo/semiconductor/setup.sh
```

```bash
demo/semiconductor/numbers.sh
```

`numbers.sh` prints today's answer to every governed metric. Check it shows **Quarter
Coverage 89.6%**, the 90% total row and Mobile at 71%. Then open these:

| Window | Command | What it shows |
|---|---|---|
| Slides | the deck | the story |
| Browser tabs 1 to 3 | `demo/semiconductor/start.sh` | chat app http://localhost:4100, registry http://localhost:4000 (4010 if another demo's registry holds 4000), database http://localhost:4213 |
| Browser tab 4 | `demo/semiconductor/email.sh` | the daily email |
| Terminal | `cd ~/calder-demo && claude` | Claude, connected to the engine (needed for Part 5) |

`start.sh` starts the three browser screens together and Ctrl+C stops all three. Each
also has its own script if you want only one: `chat.sh`, `ui.sh`, `db.sh`. The database
browser needs an internet connection, because DuckDB loads its page from ui.duckdb.org.
In the chat app, ask question 1 once before the meeting so the first answer is not the
slowest one.

The first time you start `claude` in `~/calder-demo`, accept the folder trust prompt,
run `/mcp` to confirm `company-metrics` is connected, and ask question 1 once so the
tool permission prompts are answered ("always allow"). Do this before the meeting, not
in it. Then start a new `claude` for the audience.

To rehearse again: `demo/semiconductor/reset.sh base`, then start a new `claude`.

## The story in one line

The plan is $480M. Billed revenue alone says 55% covered. Every open order says 102%.
Finance's approved definition says 90%, and it says so in the chat, in the email and
tomorrow, because the definition lives in one governed place.

## Part 0 — the data, and why the question is hard (slides 4 and 5, 2 min) · database at http://localhost:4213

Optional, and good for a technical audience. It shows that the warehouse is real and
that the right answer is not obvious from the tables.

- In the left panel open **workspace → scm**: 14 tables (orders, invoices, the revenue
  plan, wafer starts, test lots, quality holds). Click a table to see its columns.
- Open **memory → demo**, click **answers_side_by_side**, then the preview icon next to
  its name in the lower left panel. Three rows:

  | method | counted, $M | plan, $M | coverage |
  |---|---|---|---|
  | Billed revenue only | 262 | 480 | 55% |
  | Billed plus every open order | 490 | 480 | 102% |
  | Governed definition v1.2.0 | 430 | 480 | 90% |

  Say: same warehouse, same day, three numbers. The first two are what a query written
  from the table names returns. The **Definition** tab on `answer_1_billed_only` and
  `answer_2_every_open_order` shows how reasonable each query looks.
- The notebook **Calder Ridge demo** (under Notebooks) has the side-by-side and the
  by-end-market queries ready to run with Cmd+Enter. `demo/semiconductor/db-queries.sql`
  has more to paste in, including the open order book split by what will happen to it
  ($168M ships this quarter, $60M does not).

The governed views are read from the registry when `db.sh` starts. After Part 5, stop
and start `db.sh` to see the third row move to 88%.

## The chat app (slide 4) · http://localhost:4100

Slide 4 lists three channels: Claude, the daily email and a chat app. This is the chat
app. It is Claude with one connection, the semantic registry, and nothing else: no
files, no shell, no web. You can run Parts 1, 2 and 6 here instead of in the terminal.

- Click a question on the left, or type one. Follow-up questions keep the conversation.
- While it works, the line above the answer shows the step in progress. Afterwards it
  reads **Used company metrics · 4 steps · 24 s**. Click it: each lookup with the
  definition's version, status and owner, then the query that ran and its rows. That
  is slide 5, live, so Part 2 needs no separate question here.
- Coverage answers come with a bar per end market (billed, backlog due, gap).
- The bottom left shows the registry state: 68 approved definitions, or how many are
  draft after Part 5. A draft definition is marked **draft** in the steps.
- It cannot change a definition. Part 5, step 4 is done in Claude (terminal or Code
  tab). Then press **New chat** and ask question 1 again here to see 88%.

It runs on your Claude Code login, so it uses the same plan and model as `claude` in the
terminal. Answers take 15 to 30 seconds.

## Part 1 — the question (slide 2, 3 min) · chat app or Claude

After slide 2, switch to the chat app or Claude and ask it as written on the slide:

1. **Are we covered for this quarter's revenue plan? Where is the gap?**

   Expect, in about 30 seconds: **90% covered**, $430M of the $480M plan, a **$50M gap**,
   a table by end market (Automotive 94%, Industrial 92%, Mobile 71%, IoT 97%) and
   **Mobile $26M short: $14M waiting on wafers, $8M lost to test yield, $4M not yet
   booked**. The last line names the definition, Finance operations, v1.2.0, approved.

2. **Why is it not 102%? We have more open orders than that.**

   Expect: the definition counts only backlog with a committed ship date inside the
   quarter and leaves out orders on credit hold. That is the accuracy point on slide 2.

Spare questions, all from the slide's sidebar: *Which product family in Mobile has the
gap?* (RF front-end modules, 64% covered) · *Which customers are waiting on wafers in
Mobile?* · *Show late customer orders.* ($21.5M late backlog) · *Wafer starts by foundry
over the last four weeks.*

## Part 2 — how it was answered (slide 5, 2 min) · Claude

3. **Show me how you got that: the definitions you looked up and the query you ran.**

   Expect the steps on slide 5: "covered" matched the metric Quarter Coverage, "this
   quarter" matched the fiscal quarter (November to January, not the calendar quarter),
   "plan" matched the approved plan (not the stretch target or the forecast), then the
   SQL. Say: the model chose the words. It did not choose what they mean.

   In the chat app, skip the question and click **Used company metrics** on the answer.

   For a sceptical audience, show what goes wrong without the layer: the database
   browser (Part 0), or `numbers.sh`, which prints billed only 55%, every open order
   102%, calendar quarter 98%.

## Part 3 — the daily email (slide 3, 2 min) · browser

```bash
demo/semiconductor/email.sh
```

It opens the summary for the Chief Operating Officer: **$262M billed, 90% covered,
50.6% gross margin, 93% final test yield**, three items that need attention, coverage by
end market. Point at 90% and at the last line, which lists each definition used with
its version and owner. It is the same figure as the chat because it is the same
definition, not because someone kept two reports in step.

`demo/semiconductor/email.sh cfo` builds the Chief Financial Officer's summary: the same
definitions, a different set of metrics. The `.eml` file next to the HTML opens in
Outlook or Mail if you would like to show it in an inbox.

## Part 4 — the semantic layer (slide 6, 3 min) · UI at http://localhost:4000

- **Home**: 68 objects, all approved and owned, across supply chain, finance and quality.
- **Open "Quarter Coverage"** (search `/`): the definition in plain words, what is
  excluded, owner Finance operations, version 1.2.0, the words people use for it
  ("covered", "plan coverage", "on track for the quarter"). Under Sources, the exact
  query. Under Provenance, the finance standard it came from.
- **Open "Current Fiscal Quarter"** and **"Approved Revenue Plan"**: the two lookups
  that turned "this quarter" and "plan" into something exact.
- **Graph**: a part number to its product family and end market, its customers' orders,
  its foundry, its test site, its test lots and quality holds. This is how Claude finds
  a join without guessing.

## Part 5 — change a definition once (slide 3 point 3, 5 min) · Claude + email

Finance has decided that backlog for a part on quality hold should not count as
covered. Hand over the change request:

```bash
demo/semiconductor/reset.sh cr
```

Show `~/calder-demo/sources/FIN-CR-031-backlog-on-quality-hold.md` for ten seconds (half
a page). Then tell Claude:

4. **Finance has approved the change request in
   sources/FIN-CR-031-backlog-on-quality-hold.md. Apply it to the registry.**

   Claude reads the request, finds what depends on Quarter Coverage, and drafts the
   change on a branch: Quarter Coverage becomes **v1.3.0, draft**, the gap gains the
   reason "on quality hold", and a new rule records the decision. It takes about two
   minutes, so talk over it, or switch to the UI and watch the Draft count appear. It
   ends with a before and after: 89.6% to 87.7%.

5. Ask question 1 again. Expect **88% covered**, a $59M gap, Mobile at 64% with $6M on
   quality hold, and Claude saying the definition is a **draft** awaiting Finance.

6. Build the email again:

   ```bash
   demo/semiconductor/email.sh
   ```

   It now says **88%**, with a banner that Quarter Coverage is using a draft definition.
   Nobody edited the email or the prompt. Say: one definition changed, in one place, and
   it is reviewed before it is approved.

If the live step misbehaves: `demo/semiconductor/reset.sh change` loads the same change,
prepared earlier. Start a new `claude` and continue from step 5.

When you are done: `demo/semiconductor/reset.sh base` puts everything back to 90%.

## Part 6 — other functions and a refusal (slide 7, 2 min) · Claude

7. **What is our gross margin this quarter, and are we over budget on operating
   expense?** Expect 50.6% at standard cost, and $2.0M over budget against the phased
   budget. Follow up with *Which category is over?* for mask sets and tape-out. Finance
   questions, same layer.
8. **Which test site has the lowest final test yield this week?** Expect the Penang
   assembly and test site at 86%, against 96% at the other two, 93% overall.
9. **What is our book-to-bill ratio this quarter?** Claude should stop: book-to-bill is
   not defined. It lists the nearest governed concepts and gives no number. Say: the
   order table is right there. It declines because nobody has said what the term means.
   That is the behaviour you want from something leaders will quote.

## Showing it in the Claude desktop app

Slide 2 shows the Claude app. To match it:

**Code tab (everything works, no setup).** Open the Code tab, choose the folder
`~/calder-demo`, and ask the same questions. It uses the same connection and
instructions as the terminal, including the change in Part 5.

**Chat tab (questions only).** Chat has no access to the registry folder, so it can
answer Parts 1, 2 and 6 and the re-ask in Part 5, but cannot apply the change request.

1. `demo/semiconductor/desktop.sh add`, then quit and reopen Claude.
2. Create a Project and paste `demo/semiconductor/claude/desktop-project-instructions.md`
   into its instructions.
3. Start a chat in that Project; `company-metrics` appears under connectors. Choose
   "Always allow" on the first tool prompt, before the meeting.

`demo/semiconductor/desktop.sh remove` undoes step 1.

## Where the deck and the demo differ

- **Slide 6 screenshot.** It shows sample content (Days of Supply, Forecast Accuracy,
  OTIF, Service Level). The live registry holds the semiconductor content, so the list
  around Quarter Coverage is different and the last exclusion reads "not the same as
  on-time delivery". Retake the screenshot from the live UI if you want them identical.
- **Slide 5 SQL.** The slide shows simplified SQL. The live query is longer because it
  also carries the gap reasons.
- **Engine.** The demo runs on a local DuckDB file, which stands in for the warehouse.
  Slide 4 shows Databricks over Snowflake and slide 8 shows Snowflake alone.
- **Model name.** Whatever model your Claude is set to appears in the app, not the
  "Sonnet 5.6" in the slide 2 mock-up.

## If something goes wrong

| Symptom | Fix |
|---|---|
| Claude does not use the registry | `/mcp` → `company-metrics` should be connected. If absent, re-run the last step of `setup.sh` (`claude mcp add …`). |
| Claude asks permission for each tool | Choose "always allow" once, before the meeting. |
| Numbers differ from the slides | Data was seeded on another day, or the registry is in the changed state. Run `reset.sh base`; if still off, re-run setup. |
| Coverage says 88% at the start | You are at `demo-change`. `demo/semiconductor/reset.sh base`. |
| UI shows old state | It reads the folder live; refresh the page. |
| Port 4000 busy | Nothing to do. `ui.sh` and `start.sh` move to the next free port (4010) and print the address. The chat app's "Open the registry" link follows it. |
| Chat app says port 4100 is in use | It is probably already running; open http://localhost:4100. Otherwise `demo/semiconductor/chat.sh 4101`. |
| Chat app shows an error instead of an answer | Run `claude` in a terminal once to check you are signed in, then ask again. |
| Chat app still shows 90% after the change | Press **New chat**. A running conversation remembers its earlier answer. |
| `db.sh` says another program is using port 4213 | Another demo's database browser is open. Stop it with the `kill` line `db.sh` prints, then run `db.sh` again. Only one DuckDB browser can run on a Mac at a time. |
| Database page says `Catalog "_duckdb_ui" does not exist` | Same cause: a second DuckDB browser is running somewhere. Stop the other one and restart `db.sh`. |
| Database page is blank | No internet. DuckDB loads its page from ui.duckdb.org. Use `numbers.sh` for the 55% / 102% / 90% comparison instead. |
| The quarter is not Q4 | After 31 January 2027 the current fiscal quarter is Q1. The figures are the same; only the quarter name on slide 5 differs. |

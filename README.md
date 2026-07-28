# DM Outreach Tracker

A local, single-user web app to run the med spa **Leak Call** Instagram DM campaign: track
leads through the 4-touch IG sequence (engage → DM1 → DM2 → Loom → DM4 → reply → Leak Call →
Audit), and stay inside a safe daily send cap.

- **Zero dependencies.** Pure Node.js (built-in `http` only) — no `npm install`, ever.
- **Never loses data.** Everything is saved to a local `data.json` file (atomic writes) in this folder.
- **Works on phone + desktop.** Mobile-first layout — built for 15–20 min of evening DMs.
- **No login.** It runs only on your Mac.

Same zero-dependency architecture as `brightwave-call-tracker` — this is its Instagram-DM sibling.

---

## Run it

```bash
cd /Users/randyschutt/projects/apps/dm-outreach-tracker
./start.sh
```

That starts the server and opens **http://localhost:3031** in your browser.

If `./start.sh` says permission denied: `chmod +x start.sh`.

### Use it from your phone (evening DMs)
While it's running on your Mac, find your Mac's local IP (`ipconfig getifaddr en0`) and on your
phone — same Wi-Fi — open `http://<your-mac-ip>:3031`. Add it to your Home Screen for one tap.

---

## Load your leads

Click **Import CSV / bulk add** and paste the contents of:
`BrightWave AI/funnel-system/leads/medspa-leads.csv` (the 40-lead master)
and/or `medspa-leads-batch2.csv` (the expansion batch) —
column headers are recognized automatically, no remapping needed.

---

## How to use it

**The daily cap card** at the top tracks DM1s sent today against a safe manual-account ceiling
(default 18/day — override with `DAILY_CAP=15 ./start.sh`). 2026 research: Instagram doesn't
publish an official number, but community consensus for a real (non-aged) business account
sending manually is 10-20/day, and **varying the count day to day matters** — hitting the same
ceiling every day itself reads as automation. Don't chase the cap; use it as a stop sign.

**Tabs**
- **Tonight's batch** — leads still at `New` or `Engaged`, ready for tonight's touches.
- **Engaged / DM1 sent** — mid-sequence, waiting on a reply.
- **Replied+** — anyone who's responded or moved past DM1.
- **All leads** — everything.

**Work a lead**
- **Log touch in one tap** — the buttons under each card (Engaged, DM1 sent, DM2 sent, DM3/Loom
  sent, DM4 sent, They replied, Voice note, Call booked) timestamp instantly and auto-advance
  status on the core sequence steps.
- **Status dropdown** on each card for manual overrides.
- **Details** expands full lead info: hook, research note, touch log, edit any field.

**Pipeline stages**
`New → Engaged → DM1 Sent → Replied → Value Offered (DM2) → Loom Sent (DM3) → Follow-up Sent (DM4) → Call Booked → Audit Sold → Retainer → Dead`

**Export**
- **Export CSV** downloads every lead (with touch counts) for backup or to feed back into GHL.

---

## What's where
| File | Purpose |
|---|---|
| `server.js` | The whole backend (Node `http` + JSON persistence). |
| `public/index.html` | The entire frontend (one file). |
| `data.json` | **Your data.** Created on first save. Gitignored. Back this up. |
| `start.sh` | Launch script (used by the terminal and the Forge Portal). |

### Back up / reset your data
- **Back up:** copy `data.json` somewhere safe.
- **Reset:** stop the server and delete `data.json`.

---

## Notes
- Default port is **3031** (registered in the Forge Portal). Change with the `PORT` env var.
- Guardrail carried over from the IG DM playbook: **this tracker logs what you send — it never
  sends anything itself.** No auto-DM, no bot. Abdar sends every message by hand.

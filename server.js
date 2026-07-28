#!/usr/bin/env node
/**
 * DM Outreach Tracker — zero-dependency local server.
 *
 * Uses only Node's built-in `http` + `fs`. No npm install required.
 * Data persists to ./data.json with atomic writes (write temp + rename),
 * so nothing is lost on restart. Same architecture as brightwave-call-tracker.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const PORT = process.env.PORT || 3031;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_FILE = path.join(ROOT, 'data.json');

const PIPELINE_STAGES = [
  'New', 'Engaged', 'DM1 Sent', 'Replied', 'Value Offered (DM2)',
  'Loom Sent (DM3)', 'Follow-up Sent (DM4)', 'Call Booked', 'Audit Sold',
  'Retainer', 'Dead',
];

const TOUCH_TYPES = [
  'Engaged (follow/like/comment)', 'DM1 sent', 'DM2 sent (value offer)',
  'DM3 sent (Loom link)', 'DM4 sent (soft close)', 'They replied',
  'Voice note sent', 'Call booked', 'Note',
];

const CHANNELS = ['IG_DM+Phone', 'Email+IG', 'IG_DM'];

// Safe daily cold-DM cap. Kept configurable (env) since Instagram doesn't
// publish an official number — 2026 research consensus is 10-20/day for a
// manual, non-aged business account, and to VARY the count day to day
// rather than hit the same ceiling every day (flat consistency itself
// reads as automation).
const DAILY_CAP = Number(process.env.DAILY_CAP || 18);

// ---------- persistence ----------

function loadData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.leads)) parsed.leads = [];
    return parsed;
  } catch (e) {
    return { leads: [] };
  }
}

let db = loadData();

function saveData() {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE); // atomic on same filesystem
}

// ---------- lead helpers ----------

function blankLead() {
  return {
    id: randomUUID(),
    businessName: '',
    ownerFirstName: '',
    city: '',
    website: '',
    phone: '',
    email: '',
    instagramHandle: '',
    contactUrl: '',
    googleRating: '',
    googleReviews: '',
    specificHook: '',
    researchNote: '',
    primaryChannel: 'IG_DM+Phone',
    status: 'New',
    touches: [],
    nextFollowUp: '',
    notes: '',
    dateAdded: new Date().toISOString(),
  };
}

const ALLOWED_FIELDS = [
  'businessName', 'ownerFirstName', 'city', 'website', 'phone', 'email',
  'instagramHandle', 'contactUrl', 'googleRating', 'googleReviews',
  'specificHook', 'researchNote', 'primaryChannel', 'status',
  'nextFollowUp', 'notes',
];

function applyFields(lead, body) {
  for (const f of ALLOWED_FIELDS) {
    if (body[f] !== undefined && body[f] !== null) lead[f] = body[f];
  }
  return lead;
}

function lastTouchDate(lead) {
  if (!lead.touches || !lead.touches.length) return '';
  return lead.touches.map(t => t.datetime).sort().slice(-1)[0];
}

function decorate(lead) {
  return { ...lead, lastTouchDate: lastTouchDate(lead) };
}

function normalizeChannel(v) {
  if (!v) return 'IG_DM+Phone';
  const m = CHANNELS.find(c => c.toLowerCase() === String(v).trim().toLowerCase());
  return m || v;
}

function normalizeStatus(v) {
  if (!v) return 'New';
  const m = PIPELINE_STAGES.find(s => s.toLowerCase() === String(v).trim().toLowerCase());
  if (m) return m;
  // map legacy CSV status vocabulary (NEW, IG-only leads etc.) onto the pipeline
  const legacy = {
    'new': 'New', 'researched': 'New', 'engaged': 'Engaged',
    'dm1_sent': 'DM1 Sent', 'dm2': 'Value Offered (DM2)',
    'loom_recorded': 'Loom Sent (DM3)', 'replied': 'Replied',
    'call_booked': 'Call Booked', 'audit': 'Audit Sold',
    'retainer': 'Retainer', 'dead': 'Dead',
  };
  return legacy[String(v).trim().toLowerCase()] || 'New';
}

// ---------- CSV ----------

function csvEscape(v) {
  if (v === null || v === undefined) v = '';
  v = String(v);
  if (/[",\n]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
  return v;
}

function exportCsv() {
  const cols = [
    'businessName', 'ownerFirstName', 'city', 'website', 'phone', 'email',
    'instagramHandle', 'specificHook', 'researchNote', 'primaryChannel',
    'status', 'lastTouchDate', 'nextFollowUp', 'notes', 'touchCount', 'dateAdded',
  ];
  const lines = [cols.join(',')];
  for (const raw of db.leads) {
    const lead = decorate(raw);
    const row = cols.map(c => {
      if (c === 'touchCount') return csvEscape((raw.touches || []).length);
      return csvEscape(lead[c]);
    });
    lines.push(row.join(','));
  }
  return lines.join('\n');
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

// Maps the medspa-leads.csv master-file header vocabulary (and its batch2
// sibling) onto our internal field names, so those files can be pasted in
// directly via Bulk Import with zero manual remapping.
const HEADER_MAP = {
  'business_name': 'businessName', 'businessname': 'businessName', 'name': 'businessName',
  'owner_first_name': 'ownerFirstName', 'owner': 'ownerFirstName',
  'city': 'city', 'state': 'state', 'website': 'website', 'phone': 'phone',
  'instagram_handle': 'instagramHandle', 'instagram': 'instagramHandle',
  'email': 'email', 'contact_url': 'contactUrl',
  'google_rating': 'googleRating', 'google_reviews': 'googleReviews',
  'specific_hook': 'specificHook', 'research_note': 'researchNote',
  'primary_channel': 'primaryChannel', 'status': 'status',
  'date_last_touch': 'lastTouchDateImported', 'notes': 'notes',
};

function parseBulk(text) {
  const rows = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!rows.length) return [];

  const first = parseCsvLine(rows[0]).map(c => c.trim().toLowerCase());
  const hasHeader = first.some(h => HEADER_MAP[h] === 'businessName');

  const leads = [];

  if (hasHeader) {
    const header = first;
    for (let i = 1; i < rows.length; i++) {
      const cells = parseCsvLine(rows[i]);
      const lead = blankLead();
      let hasName = false;
      header.forEach((h, idx) => {
        const field = HEADER_MAP[h];
        const val = (cells[idx] || '').trim();
        if (!field || !val) return;
        if (field === 'primaryChannel') lead.primaryChannel = normalizeChannel(val);
        else if (field === 'status') lead.status = normalizeStatus(val);
        else if (field === 'lastTouchDateImported') { /* informational only, not stored as a touch */ }
        else lead[field] = val;
        if (field === 'businessName') hasName = true;
      });
      if (hasName) leads.push(lead);
    }
  } else {
    for (const line of rows) {
      const cells = line.includes('\t') ? line.split('\t') : parseCsvLine(line);
      const name = (cells[0] || '').trim();
      if (!name) continue;
      const lead = blankLead();
      lead.businessName = name;
      if (cells[1]) lead.city = cells[1].trim();
      if (cells[2]) lead.instagramHandle = cells[2].trim();
      leads.push(lead);
    }
  }
  return leads;
}

// ---------- http helpers ----------

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => {
      data += c;
      if (data.length > 8e6) reject(new Error('payload too large'));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); }
      catch (e) { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, content) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

function todayCount() {
  const today = new Date().toISOString().slice(0, 10);
  let n = 0;
  for (const lead of db.leads) {
    for (const t of lead.touches || []) {
      if (t.type === 'DM1 sent' && (t.datetime || '').slice(0, 10) === today) n++;
    }
  }
  return n;
}

// ---------- routes ----------

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const method = req.method;

  try {
    if (url.startsWith('/api/')) {
      if (url === '/api/leads' && method === 'GET') {
        return sendJson(res, 200, { leads: db.leads.map(decorate) });
      }

      if (url === '/api/leads' && method === 'POST') {
        const body = await readBody(req);
        const lead = applyFields(blankLead(), body);
        if (!lead.businessName) return sendJson(res, 400, { error: 'businessName required' });
        lead.primaryChannel = normalizeChannel(lead.primaryChannel);
        lead.status = normalizeStatus(lead.status);
        db.leads.push(lead);
        saveData();
        return sendJson(res, 201, { lead: decorate(lead) });
      }

      if (url === '/api/leads/bulk' && method === 'POST') {
        const body = await readBody(req);
        const added = parseBulk(body.text || '');
        db.leads.push(...added);
        saveData();
        return sendJson(res, 201, { added: added.length, leads: added.map(decorate) });
      }

      const m = url.match(/^\/api\/leads\/([^/]+)(\/touches)?$/);
      if (m) {
        const id = m[1];
        const lead = db.leads.find(l => l.id === id);
        if (!lead) return sendJson(res, 404, { error: 'not found' });

        if (m[2] === '/touches' && method === 'POST') {
          const body = await readBody(req);
          const touch = {
            id: randomUUID(),
            type: body.type || 'Note',
            datetime: body.datetime || new Date().toISOString(),
            note: body.note || '',
          };
          lead.touches.push(touch);
          if (body.status) lead.status = normalizeStatus(body.status);
          if (body.nextFollowUp !== undefined) lead.nextFollowUp = body.nextFollowUp;
          saveData();
          return sendJson(res, 201, { lead: decorate(lead) });
        }

        if (!m[2] && method === 'PUT') {
          const body = await readBody(req);
          applyFields(lead, body);
          lead.primaryChannel = normalizeChannel(lead.primaryChannel);
          lead.status = normalizeStatus(lead.status);
          saveData();
          return sendJson(res, 200, { lead: decorate(lead) });
        }

        if (!m[2] && method === 'DELETE') {
          db.leads = db.leads.filter(l => l.id !== id);
          saveData();
          return sendJson(res, 200, { ok: true });
        }
      }

      const tm = url.match(/^\/api\/leads\/([^/]+)\/touches\/([^/]+)$/);
      if (tm && method === 'DELETE') {
        const lead = db.leads.find(l => l.id === tm[1]);
        if (!lead) return sendJson(res, 404, { error: 'not found' });
        lead.touches = lead.touches.filter(t => t.id !== tm[2]);
        saveData();
        return sendJson(res, 200, { lead: decorate(lead) });
      }

      if (url === '/api/export.csv' && method === 'GET') {
        const csv = exportCsv();
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="dm-outreach-leads.csv"',
        });
        return res.end(csv);
      }

      if (url === '/api/meta' && method === 'GET') {
        return sendJson(res, 200, {
          stages: PIPELINE_STAGES, touchTypes: TOUCH_TYPES, channels: CHANNELS,
          dailyCap: DAILY_CAP, dmsSentToday: todayCount(),
        });
      }

      return sendJson(res, 404, { error: 'unknown endpoint' });
    }

    return serveStatic(req, res);
  } catch (err) {
    return sendJson(res, 400, { error: err.message || 'bad request' });
  }
});

server.listen(PORT, () => {
  console.log(`\n  DM Outreach Tracker running:  http://localhost:${PORT}\n`);
  console.log(`  Data file: ${DATA_FILE}\n`);
});

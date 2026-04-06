// ============================================================
//  LostLink v2 — Core Engine
//  Author: Vinay A (24BCB0131)
// ============================================================

const KEYS = {
  ITEMS:   'll_items',
  CLAIMS:  'll_claims',
  NOTIFS:  'll_notifs',
  USER:    'll_user',
  SEEDED:  'll_seeded_v2',
};

// ─── User ────────────────────────────────────────────────────
function getUser()         { return JSON.parse(localStorage.getItem(KEYS.USER) || 'null'); }
function saveUser(u)       { localStorage.setItem(KEYS.USER, JSON.stringify(u)); }
function isLoggedIn()      { return !!getUser(); }

// ─── Items ───────────────────────────────────────────────────
function getItems()        { return JSON.parse(localStorage.getItem(KEYS.ITEMS) || '[]'); }
function saveItems(arr)    { localStorage.setItem(KEYS.ITEMS, JSON.stringify(arr)); }
function getItemById(id)   { return getItems().find(i => i.id === id) || null; }

function saveItem(item) {
  const items = getItems();
  items.push(item);
  saveItems(items);
}

function updateItem(id, patch) {
  saveItems(getItems().map(i => i.id === id ? { ...i, ...patch } : i));
}

function deleteItem(id) {
  saveItems(getItems().filter(i => i.id !== id));
}

// ─── Claims ──────────────────────────────────────────────────
function getClaims()             { return JSON.parse(localStorage.getItem(KEYS.CLAIMS) || '[]'); }
function saveClaims(arr)         { localStorage.setItem(KEYS.CLAIMS, JSON.stringify(arr)); }
function getClaimById(id)        { return getClaims().find(c => c.id === id) || null; }
function getClaimsForItem(itemId){ return getClaims().filter(c => c.itemId === itemId); }
function getClaimsByUser(uid)    { return getClaims().filter(c => c.claimantId === uid); }
function getClaimsOnMyItems(uid) {
  const myItemIds = getItems().filter(i => i.reporterId === uid).map(i => i.id);
  return getClaims().filter(c => myItemIds.includes(c.itemId));
}

function addClaim(claim) {
  const claims = getClaims();
  claims.push(claim);
  saveClaims(claims);
}

function updateClaim(id, patch) {
  saveClaims(getClaims().map(c => c.id === id ? { ...c, ...patch } : c));
}

// ─── Notifications ───────────────────────────────────────────
function getNotifications() { return JSON.parse(localStorage.getItem(KEYS.NOTIFS) || '[]'); }
function getUnreadCount()   { return getNotifications().filter(n => !n.read).length; }

function addNotification(notif) {
  const all = getNotifications();
  all.unshift({
    ...notif,
    id: generateId(),
    timestamp: Date.now(),
    read: false,
  });
  localStorage.setItem(KEYS.NOTIFS, JSON.stringify(all.slice(0, 60)));
  refreshNotifBadge();
}

function markNotifRead(id) {
  localStorage.setItem(KEYS.NOTIFS,
    JSON.stringify(getNotifications().map(n => n.id === id ? { ...n, read: true } : n))
  );
  refreshNotifBadge();
}

function markAllRead() {
  localStorage.setItem(KEYS.NOTIFS,
    JSON.stringify(getNotifications().map(n => ({ ...n, read: true })))
  );
  refreshNotifBadge();
}

function refreshNotifBadge() {
  const badge = document.getElementById('notifBadge');
  if (!badge) return;
  const c = getUnreadCount();
  badge.textContent = c > 9 ? '9+' : c;
  badge.style.display = c > 0 ? 'flex' : 'none';
}

// ─── Smart Matching Engine ───────────────────────────────────
function getMatchScore(a, b) {
  if (a.type === b.type)               return 0;
  if (a.status === 'resolved' || b.status === 'resolved') return 0;

  let score = 0;

  // Category (40 pts)
  if (a.category === b.category) score += 40;

  // Name keywords (up to 35 pts)
  const stopWords = new Set(['the','a','an','and','or','in','on','at','my','i','is','was','it']);
  const words = s => (s || '').toLowerCase().split(/\W+/).filter(w => w.length > 2 && !stopWords.has(w));
  const aW = words(a.name), bW = words(b.name);
  const sharedName = aW.filter(w => bW.includes(w));
  score += Math.min(35, sharedName.length > 0 ? 15 + (sharedName.length / Math.max(aW.length, bW.length, 1)) * 20 : 0);

  // Description overlap (up to 15 pts)
  const aD = words(a.desc), bD = words(b.desc);
  const sharedDesc = aD.filter(w => bD.includes(w) || bW.includes(w));
  score += Math.min(15, sharedDesc.length * 2);

  // Location (up to 10 pts)
  const aL = (a.location || '').toLowerCase();
  const bL = (b.location || '').toLowerCase();
  if (aL && bL) {
    if (aL === bL) score += 10;
    else if (words(aL).some(w => bL.includes(w))) score += 5;
  }

  // Recency bonus (within 7 days — up to 5 pts)
  const days = Math.abs(a.timestamp - b.timestamp) / 86400000;
  if (days < 1) score += 5;
  else if (days < 7) score += 2;

  return Math.min(99, Math.round(score));
}

function runMatchingEngine() {
  const items = getItems().filter(i => i.status !== 'resolved');
  const user  = getUser();

  items.forEach(item => {
    let bestScore = 0, bestId = null;
    items.forEach(other => {
      if (other.id === item.id) return;
      const s = getMatchScore(item, other);
      if (s > bestScore) { bestScore = s; bestId = other.id; }
    });

    const wasMatched = item.matched;
    const nowMatched = bestScore >= 35;

    if (nowMatched !== wasMatched || item.matchScore !== bestScore) {
      updateItem(item.id, { matched: nowMatched, matchScore: bestScore, matchId: bestId });
      if (user && item.reporterId === user.id && nowMatched && !wasMatched) {
        addNotification({
          type: 'match',
          title: 'Potential Match Found!',
          message: `Your ${item.type} item "${item.name}" has a ${bestScore}% confidence match.`,
          itemId: item.id,
          icon: '🔗',
        });
      }
    }
  });
}

// ─── Stats ───────────────────────────────────────────────────
function getStats() {
  const items = getItems();
  const claims = getClaims();
  return {
    total:    items.length,
    lost:     items.filter(i => i.type === 'lost').length,
    found:    items.filter(i => i.type === 'found').length,
    matched:  items.filter(i => i.matched).length,
    resolved: items.filter(i => i.status === 'resolved').length,
    active:   items.filter(i => i.status === 'active').length,
    claims:   claims.length,
    pendingClaims: claims.filter(c => c.status === 'pending').length,
  };
}

// ─── Utilities ───────────────────────────────────────────────
function timeAgo(ts) {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000), h = Math.floor(d / 3600000), dy = Math.floor(d / 86400000);
  if (m < 1)  return 'Just now';
  if (m < 60) return `${m}m ago`;
  if (h < 24) return `${h}h ago`;
  if (dy < 7) return `${dy}d ago`;
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function formatDate(ts) {
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getCategoryIcon(cat) {
  return ({ Electronics:'💻', 'ID/Cards':'🪪', Keys:'🔑', Clothing:'👕', Bags:'🎒', Books:'📚', Accessories:'⌚', Sports:'⚽', Other:'📦' })[cat] || '📦';
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function statusLabel(s) {
  return ({ active:'Active', claimed:'Claimed', resolved:'Resolved' })[s] || s;
}

function statusColor(s) {
  return ({ active:'var(--green)', claimed:'var(--purple)', resolved:'var(--cyan)' })[s] || 'var(--muted)';
}

// ─── Toast ───────────────────────────────────────────────────
function showToast(msg, type = 'info') {
  let box = document.getElementById('toastBox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toastBox';
    box.style.cssText = 'position:fixed;top:80px;right:20px;z-index:9999;display:flex;flex-direction:column;gap:10px;pointer-events:none';
    document.body.appendChild(box);
  }
  const icons = { success:'✓', error:'✕', info:'ℹ', warning:'⚠' };
  const colors = { success:'var(--green)', error:'var(--red)', info:'var(--cyan)', warning:'var(--amber)' };
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span style="color:${colors[type]};font-weight:700">${icons[type]}</span><span>${msg}</span>`;
  box.appendChild(t);
  requestAnimationFrame(() => t.classList.add('toast-show'));
  setTimeout(() => { t.classList.remove('toast-show'); setTimeout(() => t.remove(), 300); }, 3500);
}

// ─── Animated Counter ────────────────────────────────────────
function animCount(el, target, duration = 1200) {
  if (!el) return;
  let start = 0;
  const step = target / (duration / 16);
  const run = () => {
    start = Math.min(start + step, target);
    el.textContent = Math.round(start).toLocaleString();
    if (start < target) requestAnimationFrame(run);
  };
  requestAnimationFrame(run);
}

// ─── Navbar Init ─────────────────────────────────────────────
function initNavbar() {
  const user = getUser();

  // Profile pill
  const pill   = document.getElementById('navProfile');
  const login  = document.getElementById('navLogin');
  if (pill) {
    if (user) {
      document.getElementById('navInitials').textContent = user.name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();
      document.getElementById('navName').textContent     = user.name.split(' ')[0];
      pill.style.display  = 'flex';
      if (login) login.style.display = 'none';
    } else {
      pill.style.display  = 'none';
      if (login) login.style.display = 'flex';
    }
  }

  refreshNotifBadge();

  // Scroll effect
  const nav = document.querySelector('.navbar');
  if (nav) {
    window.addEventListener('scroll', () => nav.classList.toggle('scrolled', window.scrollY > 30));
  }

  // Hamburger
  const ham = document.getElementById('hamburger');
  if (ham) {
    ham.addEventListener('click', () => {
      document.querySelector('.nav-links').classList.toggle('open');
    });
  }

  // Close nav links on outside click
  document.addEventListener('click', e => {
    const links = document.querySelector('.nav-links');
    if (links && links.classList.contains('open') && !links.contains(e.target) && e.target !== ham) {
      links.classList.remove('open');
    }
  });
}

// ─── Profile Setup Modal ─────────────────────────────────────
function showProfileSetup(callback) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay active';
  overlay.innerHTML = `
    <div class="modal animate-fadeUp">
      <div class="modal-hdr">
        <span class="modal-title">👋 Welcome to LostLink</span>
      </div>
      <p style="color:var(--muted2);font-size:13.5px;margin-bottom:22px;line-height:1.7">
        Set up your quick profile so you can report and claim items. No password needed — stored locally on your device.
      </p>
      <div class="form-group">
        <label class="form-label">Full Name <span class="req">*</span></label>
        <input id="su_name" class="form-input" placeholder="Arjun Kumar" />
      </div>
      <div class="form-group">
        <label class="form-label">Registration Number <span class="req">*</span></label>
        <input id="su_reg" class="form-input" placeholder="24BCB0131" />
      </div>
      <div class="form-group">
        <label class="form-label">Email / Phone <span style="color:var(--muted);font-weight:400">(optional)</span></label>
        <input id="su_contact" class="form-input" placeholder="yourname@vit.ac.in" />
      </div>
      <button class="btn-primary btn-full" style="margin-top:8px" onclick="_saveProfile(${callback ? `'${callback}'` : 'null'})">
        Save &amp; Continue →
      </button>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', e => { if (e.target === overlay && !callback) overlay.remove(); });
  document.getElementById('su_name').focus();
}

window._saveProfile = function(cb) {
  const name    = document.getElementById('su_name').value.trim();
  const reg     = document.getElementById('su_reg').value.trim();
  const contact = document.getElementById('su_contact').value.trim();
  if (!name || !reg) { showToast('Name and reg number are required.', 'error'); return; }
  const user = { id: generateId(), name, reg, contact, joinedAt: Date.now() };
  saveUser(user);
  document.querySelector('.modal-overlay')?.remove();
  showToast(`Welcome, ${name.split(' ')[0]}! 🎉`, 'success');
  if (cb) window.location.href = cb;
  else initNavbar();
};

// ─── Seed Demo Data ──────────────────────────────────────────
function seedDemoData() {
  if (localStorage.getItem(KEYS.SEEDED)) return;

  const user = getUser();
  const reporterId = user ? user.id : 'demo_user';
  const now  = Date.now();

  const demos = [
    { name:'iPhone 14 Pro',          category:'Electronics', type:'lost',  location:'Main Canteen',       desc:'Space black iPhone 14 Pro with a clear MagSafe case. Screen has a hairline crack bottom-right. Lock screen shows a golden retriever.', urgent:true,  status:'active' },
    { name:'iPhone 14 Pro',          category:'Electronics', type:'found', location:'Near Main Canteen',  desc:'Found a black iPhone with clear case near the exit. Screen cracked at the bottom. Turned off when found.', urgent:false, status:'active' },
    { name:'Blue Wildcraft Backpack',category:'Bags',        type:'lost',  location:'Library 2nd Floor',  desc:'Navy blue Wildcraft backpack with red zipper. Had laptop charger, notebook and a water bottle inside.', urgent:false, status:'active' },
    { name:'Student ID Card',        category:'ID/Cards',    type:'found', location:'SJT Ground Floor',   desc:"Found a VIT student ID near the elevator. Name visible, starts with 'R'. Dropped near the notice board.", urgent:false, status:'active' },
    { name:'Student ID Card',        category:'ID/Cards',    type:'lost',  location:'SJT Building',       desc:'Lost my red VIT ID card somewhere in SJT. Has my photo and registration details on it.', urgent:true,  status:'active' },
    { name:'Keys Bundle',            category:'Keys',        type:'lost',  location:'Tech Tower',         desc:'4 keys on a metal ring with a small blue bear keychain. Car key + room key + 2 others.', urgent:true,  status:'active' },
    { name:'Keys Bundle',            category:'Keys',        type:'found', location:'TT Building',        desc:'Found a set of 4 keys near the staircase. Has a small blue animal charm on the ring.', urgent:false, status:'active' },
    { name:'Dell Laptop Charger',    category:'Electronics', type:'lost',  location:'FMB Seminar Hall',   desc:'65W Dell round-pin charger. Slightly frayed insulation near the power brick. Left after last session.', urgent:false, status:'active' },
    { name:'Water Bottle',           category:'Other',       type:'found', location:'GDN Cafeteria',      desc:'Dark green Milton steel bottle. Has a "BITS" sticker near the bottom. Found on chair.', urgent:false, status:'active' },
    { name:'Scientific Calculator',  category:'Electronics', type:'lost',  location:'Lab Block C',        desc:'Casio fx-991ES Plus. Registration number written in black marker on the back.', urgent:false, status:'active' },
    { name:'Black Hoodie',           category:'Clothing',    type:'found', location:'Gym Area',           desc:'Large size black hoodie left on a bench. No visible brand tag. Has a small pocket on the front.', urgent:false, status:'active' },
    { name:'MAD & Maths Notebooks',  category:'Books',       type:'found', location:'Library Reading Room', desc:'Set of 3 spiral notebooks with hand-written notes. Looks like MAD and Mathematics content.', urgent:false, status:'active' },
    { name:'Silver Watch',           category:'Accessories', type:'lost',  location:'Sports Complex',     desc:'Fastrack silver analog watch with a black dial. Lost during evening practice. Has a scratch on the strap.', urgent:true,  status:'active' },
    { name:'Airpods Pro Case',       category:'Electronics', type:'found', location:'GDN Auditorium',     desc:'White Airpods Pro charging case. No pods inside. Found between auditorium seats after the seminar.', urgent:false, status:'active' },
  ];

  demos.forEach((d, i) => {
    const ts = now - (i * 7200000 + Math.random() * 3600000);
    saveItem({
      ...d,
      id: generateId(),
      timestamp: ts,
      date: new Date(ts).toISOString().split('T')[0],
      matched: false,
      matchScore: 0,
      matchId: null,
      image: null,
      reporterId: i < 3 ? reporterId : `demo_${i}`,
      contact: i < 3 ? (user?.contact || 'you@vit.ac.in') : `student${i}@vit.ac.in`,
    });
  });

  localStorage.setItem(KEYS.SEEDED, '1');
  runMatchingEngine();
}

// Auto-boot
document.addEventListener('DOMContentLoaded', () => {
  seedDemoData();
  runMatchingEngine();
  initNavbar();
});

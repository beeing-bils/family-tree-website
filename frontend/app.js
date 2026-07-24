const API_BASE_URL = 'http://localhost:5001';
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

const CARD_WIDTH = 170;
const CARD_HEIGHT = 76;
const GEN_HEIGHT = 160;
const SIBLING_GAP = 50;
const UNION_SIZE = 16;
const AVATAR_SIZE = 50;
const AVATAR_RADIUS = AVATAR_SIZE / 2;
const AVATAR_CX = 8 + AVATAR_RADIUS;
const AVATAR_CY = CARD_HEIGHT / 2;
const SVG_NS = 'http://www.w3.org/2000/svg';

let authToken = null;
let currentTree = { persons: [], unions: [] };
let treeExists = false;
let selectedType = null; // 'person' | 'union'
let selectedId = null;
let hasCenteredView = false;
let selectedPhotoFile = null;

let view = { x: 0, y: 0, scale: 1 };
let isPanning = false;
let dragMoved = false;
let panStart = { x: 0, y: 0 };
let viewStart = { x: 0, y: 0 };

// ---- API functions ----

async function signup(email, password) {
  const res = await fetch(`${API_BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Signup failed');
  return data;
}

async function login(email, password) {
  const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Login failed');
  return data;
}

async function getTree() {
  const res = await fetch(`${API_BASE_URL}/api/family`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  if (res.status === 401) {
    handleUnauthorized();
    return null;
  }
  if (res.status === 404) {
    return null;
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load family tree');
  return data;
}

async function saveTree(data) {
  const method = treeExists ? 'PUT' : 'POST';
  const res = await fetch(`${API_BASE_URL}/api/family`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify(data),
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error('Session expired. Please log in again.');
  }
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || 'Failed to save family tree');
  treeExists = true;
  return result;
}

async function uploadPhoto(file) {
  const formData = new FormData();
  formData.append('photo', file);
  const res = await fetch(`${API_BASE_URL}/api/family/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
    body: formData,
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error('Session expired. Please log in again.');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to upload photo');
  return data.photoUrl;
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('email');
  authToken = null;
  currentTree = { persons: [], unions: [] };
  treeExists = false;
  closeDetailPanel();
  closeAddPersonModal();
  showAuthView();
}

function handleUnauthorized() {
  showError('tree-error', 'Session expired. Please log in again.');
  logout();
}

function autoSave() {
  const statusEl = document.getElementById('save-status');
  statusEl.textContent = 'Saving...';
  saveTree({ persons: currentTree.persons, unions: currentTree.unions })
    .then(() => {
      statusEl.textContent = 'Saved';
      setTimeout(() => {
        statusEl.textContent = '';
      }, 1500);
    })
    .catch((err) => {
      statusEl.textContent = '';
      showError('tree-error', err.message);
    });
}

// ---- View switching ----

function showAuthView() {
  document.getElementById('tree-view').classList.add('hidden');
  document.getElementById('auth-view').classList.remove('hidden');
}

async function showTreeView() {
  document.getElementById('auth-view').classList.add('hidden');
  document.getElementById('tree-view').classList.remove('hidden');
  document.getElementById('user-email').textContent = localStorage.getItem('email') || '';

  try {
    const tree = await getTree();
    if (tree) {
      currentTree = { persons: tree.persons || [], unions: tree.unions || [] };
      treeExists = true;
    } else {
      currentTree = { persons: [], unions: [] };
      treeExists = false;
    }
  } catch (err) {
    showError('tree-error', err.message);
  }

  hasCenteredView = false;
  closeDetailPanel();
  renderTreeSvg();
}

// ---- Error helpers ----

function showError(elementId, message) {
  const el = document.getElementById(elementId);
  el.textContent = message;
  el.classList.remove('hidden');
}

function clearError(elementId) {
  const el = document.getElementById(elementId);
  el.textContent = '';
  el.classList.add('hidden');
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function initials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function elbowPath(x1, y1, x2, y2) {
  const midY = (y1 + y2) / 2;
  return `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const key in attrs) {
    el.setAttribute(key, attrs[key]);
  }
  return el;
}

// ---- Layout ----

function computeLayout(persons, unions) {
  const personById = new Map(persons.map((p) => [p.id, p]));
  const unionById = new Map(unions.map((u) => [u.id, u]));

  const childToUnions = new Map();
  const parentToUnions = new Map();

  unions.forEach((u) => {
    (u.children || []).forEach((cid) => {
      if (!childToUnions.has(cid)) childToUnions.set(cid, []);
      childToUnions.get(cid).push(u.id);
    });
    (u.parents || []).forEach((pid) => {
      if (!parentToUnions.has(pid)) parentToUnions.set(pid, []);
      parentToUnions.get(pid).push(u.id);
    });
  });

  // Generation assignment
  const gen = new Map();
  persons.forEach((p) => {
    if (!childToUnions.has(p.id)) gen.set(p.id, 0);
  });

  let changed = true;
  let iterations = 0;
  while (changed && iterations < persons.length + 5) {
    changed = false;
    iterations++;
    unions.forEach((u) => {
      const parentGens = (u.parents || []).map((pid) => gen.get(pid)).filter((g) => g !== undefined);
      if (parentGens.length === 0) return;
      const childGen = Math.max(...parentGens) + 1;
      (u.children || []).forEach((cid) => {
        if (gen.get(cid) === undefined || gen.get(cid) < childGen) {
          gen.set(cid, childGen);
          changed = true;
        }
      });
    });
  }

  persons.forEach((p) => {
    if (gen.get(p.id) === undefined) {
      const pUnions = parentToUnions.get(p.id) || [];
      let assigned = false;
      for (const uid of pUnions) {
        const u = unionById.get(uid);
        for (const otherId of u.parents || []) {
          if (otherId !== p.id && gen.get(otherId) !== undefined) {
            gen.set(p.id, gen.get(otherId));
            assigned = true;
            break;
          }
        }
        if (assigned) break;
      }
      if (!assigned) gen.set(p.id, 0);
    }
  });

  // Group by generation
  const gensMap = new Map();
  persons.forEach((p) => {
    const g = gen.get(p.id);
    if (!gensMap.has(g)) gensMap.set(g, []);
    gensMap.get(g).push(p);
  });

  // Order within each generation, keeping spouses adjacent
  const orderedByGen = new Map();
  [...gensMap.keys()].sort((a, b) => a - b).forEach((g) => {
    const list = gensMap.get(g);
    const placed = new Set();
    const ordered = [];
    list.forEach((person) => {
      if (placed.has(person.id)) return;
      ordered.push(person);
      placed.add(person.id);
      (parentToUnions.get(person.id) || []).forEach((uid) => {
        const u = unionById.get(uid);
        (u.parents || []).forEach((otherId) => {
          if (otherId !== person.id && !placed.has(otherId)) {
            const other = personById.get(otherId);
            if (other && gen.get(otherId) === g) {
              ordered.push(other);
              placed.add(otherId);
            }
          }
        });
      });
    });
    orderedByGen.set(g, ordered);
  });

  // Position each generation as its own horizontal row, centered on a shared
  // vertical axis (x = 0) so generations stay visually aligned as a stack.
  const positions = new Map();
  let minX = 0;
  let maxX = 0;
  let maxY = 0;
  orderedByGen.forEach((list, g) => {
    const rowWidth = list.length * CARD_WIDTH + (list.length - 1) * SIBLING_GAP;
    const startX = -rowWidth / 2;
    const y = g * GEN_HEIGHT;
    list.forEach((person, index) => {
      const x = startX + index * (CARD_WIDTH + SIBLING_GAP);
      positions.set(person.id, { x, y });
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x + CARD_WIDTH);
      maxY = Math.max(maxY, y + CARD_HEIGHT);
    });
  });

  const unionPositions = new Map();
  unions.forEach((u) => {
    const pts = (u.parents || []).map((pid) => positions.get(pid)).filter(Boolean);
    if (pts.length === 0) return;
    const ux = pts.reduce((sum, p) => sum + p.x + CARD_WIDTH / 2, 0) / pts.length;
    const uy = pts.reduce((sum, p) => sum + p.y + CARD_HEIGHT, 0) / pts.length + 20;
    unionPositions.set(u.id, { x: ux, y: uy });
  });

  return { positions, unionPositions, gen, bbox: { minX, width: maxX - minX, height: maxY } };
}

// ---- Rendering ----

function renderTreeSvg() {
  const viewport = document.getElementById('tree-viewport');
  viewport.innerHTML = '';

  if (currentTree.persons.length === 0) {
    document.getElementById('tree-empty-state').classList.remove('hidden');
    return;
  }
  document.getElementById('tree-empty-state').classList.add('hidden');

  const layout = computeLayout(currentTree.persons, currentTree.unions);

  const defsGroup = svgEl('defs', {});
  const edgesGroup = svgEl('g', { class: 'edges' });
  const unionsGroup = svgEl('g', { class: 'unions' });
  const personsGroup = svgEl('g', { class: 'persons' });

  currentTree.unions.forEach((union) => {
    const u = layout.unionPositions.get(union.id);
    if (!u) return;

    (union.parents || []).forEach((pid) => {
      const p = layout.positions.get(pid);
      if (!p) return;
      const x1 = p.x + CARD_WIDTH / 2;
      const y1 = p.y + CARD_HEIGHT;
      const path = svgEl('path', {
        d: elbowPath(x1, y1, u.x, u.y),
        class: 'edge-path',
      });
      edgesGroup.appendChild(path);
    });

    (union.children || []).forEach((cid) => {
      const c = layout.positions.get(cid);
      if (!c) return;
      const x2 = c.x + CARD_WIDTH / 2;
      const y2 = c.y;
      const path = svgEl('path', {
        d: elbowPath(u.x, u.y, x2, y2),
        class: 'edge-path',
      });
      edgesGroup.appendChild(path);
    });
  });

  currentTree.unions.forEach((union) => {
    const u = layout.unionPositions.get(union.id);
    if (!u) return;
    const points = `${u.x},${u.y - UNION_SIZE} ${u.x + UNION_SIZE},${u.y} ${u.x},${u.y + UNION_SIZE} ${u.x - UNION_SIZE},${u.y}`;
    const diamond = svgEl('polygon', { points, class: 'union-node' });
    diamond.addEventListener('click', (e) => {
      e.stopPropagation();
      selectUnion(union.id);
    });
    unionsGroup.appendChild(diamond);
  });

  currentTree.persons.forEach((person) => {
    const pos = layout.positions.get(person.id);
    if (!pos) return;
    person.gen = layout.gen.get(person.id) ?? 0;

    const g = svgEl('g', { class: 'person-card', transform: `translate(${pos.x}, ${pos.y})` });

    const rect = svgEl('rect', { width: CARD_WIDTH, height: CARD_HEIGHT, rx: 10, class: 'card-rect' });
    g.appendChild(rect);

    if (person.photoUrl) {
      const clipId = `avatar-clip-${person.id}`;
      const clipPath = svgEl('clipPath', { id: clipId });
      clipPath.appendChild(svgEl('circle', { cx: AVATAR_CX, cy: AVATAR_CY, r: AVATAR_RADIUS }));
      defsGroup.appendChild(clipPath);

      const image = svgEl('image', {
        x: AVATAR_CX - AVATAR_RADIUS,
        y: AVATAR_CY - AVATAR_RADIUS,
        width: AVATAR_SIZE,
        height: AVATAR_SIZE,
        'clip-path': `url(#${clipId})`,
        class: 'avatar-photo',
      });
      image.setAttribute('href', person.photoUrl);
      const avatarBorder = svgEl('circle', { cx: AVATAR_CX, cy: AVATAR_CY, r: AVATAR_RADIUS, class: 'avatar-border' });
      g.append(image, avatarBorder);
    } else {
      const avatar = svgEl('circle', { cx: AVATAR_CX, cy: AVATAR_CY, r: AVATAR_RADIUS, class: 'avatar-circle' });
      const initialsText = svgEl('text', { x: AVATAR_CX, y: AVATAR_CY + 5, class: 'avatar-initials', 'text-anchor': 'middle' });
      initialsText.textContent = initials(person.name);
      g.append(avatar, initialsText);
    }

    const textX = AVATAR_CX + AVATAR_RADIUS + 12;
    const nameText = svgEl('text', { x: textX, y: 34, class: 'card-name' });
    nameText.textContent = person.name;
    const metaText = svgEl('text', { x: textX, y: 54, class: 'card-meta' });
    metaText.textContent = person.born ? `Born ${person.born}` : '';

    g.append(nameText, metaText);
    g.addEventListener('click', (e) => {
      e.stopPropagation();
      selectPerson(person.id);
    });
    personsGroup.appendChild(g);
  });

  viewport.append(defsGroup, edgesGroup, unionsGroup, personsGroup);

  if (!hasCenteredView) {
    centerView(layout.bbox);
    hasCenteredView = true;
  }

  if (selectedType) renderDetailPanel();
}

function centerView(bbox) {
  const container = document.getElementById('tree-canvas-container');
  const rect = container.getBoundingClientRect();
  view.scale = 1;
  view.x = Math.max(20, (rect.width - bbox.width) / 2) - bbox.minX;
  view.y = 40;
  applyViewTransform();
}

function applyViewTransform() {
  document.getElementById('tree-viewport').setAttribute(
    'transform',
    `translate(${view.x}, ${view.y}) scale(${view.scale})`
  );
}

// ---- Selects ----

function populateModalSelects() {
  const parent1 = document.getElementById('parent1-select');
  const parent2 = document.getElementById('parent2-select');
  const partner = document.getElementById('partner-select');

  parent1.innerHTML = '<option value="">Select parent</option>';
  parent2.innerHTML = '<option value="">None</option>';
  partner.innerHTML = '<option value="">Select person</option>';

  currentTree.persons.forEach((p) => {
    [parent1, parent2, partner].forEach((select) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      select.appendChild(opt);
    });
  });
}

// ---- Detail panel ----

function personLink(id) {
  const p = currentTree.persons.find((x) => x.id === id);
  const name = p ? escapeHtml(p.name) : 'Unknown';
  return `<a href="#" class="detail-link" data-person-id="${id}">${name}</a>`;
}

function selectPerson(id) {
  selectedType = 'person';
  selectedId = id;
  renderDetailPanel();
}

function selectUnion(id) {
  selectedType = 'union';
  selectedId = id;
  renderDetailPanel();
}

function closeDetailPanel() {
  selectedType = null;
  selectedId = null;
  document.getElementById('detail-panel').classList.add('hidden');
}

function renderDetailPanel() {
  const panel = document.getElementById('detail-panel');
  const content = document.getElementById('detail-panel-content');

  if (selectedType === 'person') {
    const person = currentTree.persons.find((p) => p.id === selectedId);
    if (!person) {
      closeDetailPanel();
      return;
    }

    const parentUnions = currentTree.unions.filter((u) => (u.children || []).includes(person.id));
    const parentIds = parentUnions.flatMap((u) => u.parents || []);

    const spouseUnions = currentTree.unions.filter((u) => (u.parents || []).includes(person.id));
    const spouseIds = spouseUnions.flatMap((u) => (u.parents || []).filter((id) => id !== person.id));
    const childIds = spouseUnions.flatMap((u) => u.children || []);

    content.innerHTML = `
      <h3>${escapeHtml(person.name)}</h3>
      <p class="detail-meta">${person.gender ? capitalize(person.gender) : ''}${person.born ? ' &middot; Born ' + escapeHtml(String(person.born)) : ''}</p>
      <div class="detail-section">
        <h4>Parents</h4>
        <p>${parentIds.length ? parentIds.map(personLink).join(', ') : '&mdash;'}</p>
      </div>
      <div class="detail-section">
        <h4>Partners</h4>
        <p>${spouseIds.length ? spouseIds.map(personLink).join(', ') : '&mdash;'}</p>
      </div>
      <div class="detail-section">
        <h4>Children</h4>
        <p>${childIds.length ? childIds.map(personLink).join(', ') : '&mdash;'}</p>
      </div>
      <div class="detail-actions">
        <button type="button" class="btn btn-ghost" id="detail-add-partner">+ Add Partner</button>
        <button type="button" class="btn btn-ghost" id="detail-add-child">+ Add Child</button>
        <button type="button" class="btn btn-danger" id="detail-delete-person">Delete Person</button>
      </div>
    `;

    document.getElementById('detail-add-partner').addEventListener('click', () =>
      openAddPersonModal({ mode: 'partner', personId: person.id })
    );
    document.getElementById('detail-add-child').addEventListener('click', () =>
      openAddPersonModal({ mode: 'child', parents: [person.id] })
    );
    document.getElementById('detail-delete-person').addEventListener('click', () => deletePerson(person.id));
  } else if (selectedType === 'union') {
    const union = currentTree.unions.find((u) => u.id === selectedId);
    if (!union) {
      closeDetailPanel();
      return;
    }

    content.innerHTML = `
      <h3>Union</h3>
      <div class="detail-section">
        <h4>Partners</h4>
        <p>${(union.parents || []).length ? union.parents.map(personLink).join(', ') : '&mdash;'}</p>
      </div>
      <div class="detail-section">
        <h4>Children</h4>
        <p>${(union.children || []).length ? union.children.map(personLink).join(', ') : '&mdash;'}</p>
      </div>
      <div class="detail-actions">
        <button type="button" class="btn btn-ghost" id="detail-add-child-union">+ Add Child</button>
        <button type="button" class="btn btn-danger" id="detail-delete-union">Delete Union</button>
      </div>
    `;

    document.getElementById('detail-add-child-union').addEventListener('click', () =>
      openAddPersonModal({ mode: 'child', parents: union.parents || [] })
    );
    document.getElementById('detail-delete-union').addEventListener('click', () => deleteUnion(union.id));
  }

  content.querySelectorAll('.detail-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      selectPerson(link.dataset.personId);
    });
  });

  panel.classList.remove('hidden');
}

// ---- Mutations ----

function findOrCreateUnion(parentIds) {
  const sorted = [...parentIds].sort();
  let union = currentTree.unions.find((u) => {
    const us = [...(u.parents || [])].sort();
    return us.length === sorted.length && us.every((v, i) => v === sorted[i]);
  });
  if (!union) {
    union = { id: crypto.randomUUID(), parents: parentIds, children: [] };
    currentTree.unions.push(union);
  }
  return union;
}

function deletePerson(id) {
  if (!confirm('Delete this person?')) return;
  currentTree.persons = currentTree.persons.filter((p) => p.id !== id);
  currentTree.unions.forEach((u) => {
    u.parents = (u.parents || []).filter((pid) => pid !== id);
    u.children = (u.children || []).filter((cid) => cid !== id);
  });
  currentTree.unions = currentTree.unions.filter((u) => (u.parents || []).length > 0);
  closeDetailPanel();
  renderTreeSvg();
  autoSave();
}

function deleteUnion(id) {
  if (!confirm('Delete this union? Children will remain but lose this parent link.')) return;
  currentTree.unions = currentTree.unions.filter((u) => u.id !== id);
  closeDetailPanel();
  renderTreeSvg();
  autoSave();
}

// ---- Add person modal ----

function clearPhotoPreview() {
  selectedPhotoFile = null;
  document.getElementById('person-photo').value = '';
  document.getElementById('photo-preview').src = '';
  document.getElementById('photo-preview-wrap').classList.add('hidden');
}

function openAddPersonModal(preset) {
  const form = document.getElementById('add-person-form');
  form.reset();
  clearError('add-person-error');
  clearPhotoPreview();
  populateModalSelects();

  const relSelect = document.getElementById('person-relationship');
  if (preset && preset.mode === 'partner') {
    relSelect.value = 'partner';
    document.getElementById('partner-select').value = preset.personId;
  } else if (preset && preset.mode === 'child') {
    relSelect.value = 'child';
    if (preset.parents && preset.parents[0]) document.getElementById('parent1-select').value = preset.parents[0];
    if (preset.parents && preset.parents[1]) document.getElementById('parent2-select').value = preset.parents[1];
  } else {
    relSelect.value = 'root';
  }

  updateRelationshipFields();
  document.getElementById('add-person-modal').classList.remove('hidden');
}

function closeAddPersonModal() {
  document.getElementById('add-person-modal').classList.add('hidden');
}

function updateRelationshipFields() {
  const val = document.getElementById('person-relationship').value;
  document.getElementById('child-of-fields').classList.toggle('hidden', val !== 'child');
  document.getElementById('partner-of-fields').classList.toggle('hidden', val !== 'partner');
}

// ---- Event wiring: auth ----

document.getElementById('show-signup-link').addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById('login-form').classList.add('hidden');
  document.getElementById('signup-form').classList.remove('hidden');
});

document.getElementById('show-login-link').addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById('signup-form').classList.add('hidden');
  document.getElementById('login-form').classList.remove('hidden');
});

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError('login-error');

  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;

  if (!email || !password) {
    showError('login-error', 'Email and password are required');
    return;
  }

  try {
    const data = await login(email, password);
    authToken = data.token;
    localStorage.setItem('token', authToken);
    localStorage.setItem('email', data.user.email);
    showTreeView();
  } catch (err) {
    showError('login-error', err.message);
  }
});

document.getElementById('signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError('signup-error');

  const email = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;

  if (!email || !password) {
    showError('signup-error', 'Email and password are required');
    return;
  }
  if (!PASSWORD_REGEX.test(password)) {
    showError('signup-error', 'Password must be at least 8 characters and include an uppercase letter, a lowercase letter, and a number');
    return;
  }

  try {
    const data = await signup(email, password);
    authToken = data.token;
    localStorage.setItem('token', authToken);
    localStorage.setItem('email', data.user.email);
    showTreeView();
  } catch (err) {
    showError('signup-error', err.message);
  }
});

document.getElementById('logout-btn').addEventListener('click', logout);

// ---- Event wiring: add person modal ----

document.getElementById('add-person-btn').addEventListener('click', () => openAddPersonModal(null));
document.getElementById('cancel-add-person').addEventListener('click', closeAddPersonModal);
document.getElementById('person-relationship').addEventListener('change', updateRelationshipFields);

document.getElementById('add-person-modal').addEventListener('click', (e) => {
  if (e.target.id === 'add-person-modal') closeAddPersonModal();
});

document.getElementById('person-photo').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) {
    clearPhotoPreview();
    return;
  }
  selectedPhotoFile = file;
  const reader = new FileReader();
  reader.onload = (ev) => {
    document.getElementById('photo-preview').src = ev.target.result;
    document.getElementById('photo-preview-wrap').classList.remove('hidden');
  };
  reader.readAsDataURL(file);
});

document.getElementById('photo-remove-btn').addEventListener('click', clearPhotoPreview);

document.getElementById('add-person-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError('add-person-error');

  const name = document.getElementById('person-name').value.trim();
  const gender = document.getElementById('person-gender').value;
  const bornVal = document.getElementById('person-born').value;
  const relationship = document.getElementById('person-relationship').value;

  if (!name) {
    showError('add-person-error', 'Name is required');
    return;
  }

  let parentIds = [];
  let partnerId = null;
  if (relationship === 'child') {
    const p1 = document.getElementById('parent1-select').value;
    const p2 = document.getElementById('parent2-select').value;
    parentIds = [p1, p2].filter(Boolean);
    if (parentIds.length === 0) {
      showError('add-person-error', 'Select at least one parent');
      return;
    }
  } else if (relationship === 'partner') {
    partnerId = document.getElementById('partner-select').value;
    if (!partnerId) {
      showError('add-person-error', 'Select a partner');
      return;
    }
  }

  const submitBtn = e.target.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  let photoUrl = null;
  try {
    if (selectedPhotoFile) {
      photoUrl = await uploadPhoto(selectedPhotoFile);
    }
  } catch (err) {
    showError('add-person-error', err.message);
    submitBtn.disabled = false;
    return;
  }

  const person = {
    id: crypto.randomUUID(),
    name,
    gender,
    born: bornVal ? Number(bornVal) : null,
    photoUrl,
  };

  currentTree.persons.push(person);
  if (relationship === 'child') {
    const union = findOrCreateUnion(parentIds);
    union.children.push(person.id);
  } else if (relationship === 'partner') {
    findOrCreateUnion([partnerId, person.id]);
  }

  submitBtn.disabled = false;
  closeAddPersonModal();
  renderTreeSvg();
  autoSave();
});

// ---- Event wiring: detail panel + canvas ----

document.getElementById('detail-close').addEventListener('click', closeDetailPanel);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeAddPersonModal();
    closeDetailPanel();
  }
});

// ---- Pan & zoom ----

const svg = document.getElementById('tree-svg');

svg.addEventListener('mousedown', (e) => {
  if (e.target.closest('.person-card') || e.target.closest('.union-node')) return;
  isPanning = true;
  dragMoved = false;
  panStart = { x: e.clientX, y: e.clientY };
  viewStart = { x: view.x, y: view.y };
  svg.classList.add('panning');
});

window.addEventListener('mousemove', (e) => {
  if (!isPanning) return;
  const dx = e.clientX - panStart.x;
  const dy = e.clientY - panStart.y;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
  view.x = viewStart.x + dx;
  view.y = viewStart.y + dy;
  applyViewTransform();
});

window.addEventListener('mouseup', () => {
  isPanning = false;
  svg.classList.remove('panning');
});

svg.addEventListener('click', (e) => {
  if (dragMoved) {
    dragMoved = false;
    return;
  }
  if (!e.target.closest('.person-card') && !e.target.closest('.union-node')) {
    closeDetailPanel();
  }
});

svg.addEventListener('wheel', (e) => {
  e.preventDefault();
  const rect = svg.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;
  const worldX = (mouseX - view.x) / view.scale;
  const worldY = (mouseY - view.y) / view.scale;
  const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
  view.scale = Math.min(2.5, Math.max(0.3, view.scale * zoomFactor));
  view.x = mouseX - worldX * view.scale;
  view.y = mouseY - worldY * view.scale;
  applyViewTransform();
}, { passive: false });

// ---- Init ----

const storedToken = localStorage.getItem('token');
if (storedToken) {
  authToken = storedToken;
  showTreeView();
} else {
  showAuthView();
}

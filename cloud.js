/* Облачная версия сайта.
 * Публичная страница читает public.json с GitHub Pages (работает всегда).
 * Полные данные админки лежат в ПРИВАТНОМ репозитории sportzal-data и доступны
 * только по ключу GitHub, который хранится в браузере администратора.
 */
(function () {
  'use strict';

  // Владелец определяется по адресу сайта: <owner>.github.io.
  // Это позволяет сменить имя аккаунта GitHub без правки кода.
  function detectOwner() {
    var match = /^([a-z0-9-]+)\.github\.io$/i.exec(String(location.hostname || ''));
    return match ? match[1] : 'stroykabashli';
  }

  var CONFIG = {
    owner: detectOwner(),
    publicRepo: 'sportzal',
    dataRepo: 'sportzal-data',
    branch: 'main',
    dataPath: 'data.json',
    publicPath: 'public.json',
    adminsPath: 'admins.json',
    imagesDir: 'images',
    maxAdmins: 100,
  };

  var TOKEN_KEY = 'sz_github_token_v1';
  var SESSION_KEY = 'sz_cloud_session_v1';
  var SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
  var PBKDF2_ITERATIONS = 150000;

  var DEFAULT_CATEGORIES = [
    'Материалы',
    'Строительные работы',
    'Техника и инструмент',
    'Транспорт',
    'Оборудование',
    'Прочее',
  ];

  var DEFAULT_STAGES = [
    'Подготовка участка и фундамент',
    'Возведение стен и перекрытий',
    'Кровля',
    'Инженерные сети (электрика, вода, вентиляция)',
    'Внутренняя отделка',
    'Спортивное оборудование',
    'Благоустройство территории',
  ];

  var state = { db: null, admins: [], loadedAt: 0, gateOpen: false };

  // -------------------------------------------------------------------------
  // Утилиты
  // -------------------------------------------------------------------------

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  function nowIso() { return new Date().toISOString(); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function round2(n) { return Math.round(n * 100) / 100; }

  function str(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max || 500);
  }

  function num(value) {
    var n = Number(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    return round2(n);
  }

  function dateStr(value) {
    var s = String(value || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : today();
  }

  function sortByDateDesc(a, b) {
    return String(b.date || '').localeCompare(String(a.date || ''));
  }

  function bytesToHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  function hexToBytes(hex) {
    var clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
    var out = new Uint8Array(Math.floor(clean.length / 2));
    for (var i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
    return out;
  }

  function randomHex(byteLength) {
    var arr = new Uint8Array(byteLength);
    window.crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }

  function b64Utf8(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function pagesUrl(path) {
    return new URL(path + '?v=' + Date.now(), location.href).href;
  }

  async function fetchPagesData() {
    var res = await fetch(pagesUrl(CONFIG.publicPath), { cache: 'no-store' });
    if (!res.ok) throw new Error('Не удалось загрузить данные сайта (HTTP ' + res.status + ')');
    try {
      return await res.json();
    } catch (err) {
      throw new Error('Файл данных повреждён');
    }
  }

  // -------------------------------------------------------------------------
  // Нормализация данных
  // -------------------------------------------------------------------------

  function normalizeDonation(input) {
    var src = input && typeof input === 'object' ? input : {};
    return {
      id: str(src.id, 80) || uid(),
      date: dateStr(src.date),
      name: str(src.name, 150),
      amount: num(src.amount),
      note: str(src.note, 600),
    };
  }

  function normalizeExpense(input) {
    var src = input && typeof input === 'object' ? input : {};
    return {
      id: str(src.id, 80) || uid(),
      date: dateStr(src.date),
      category: str(src.category, 100) || 'Прочее',
      title: str(src.title, 250),
      amount: num(src.amount),
      note: str(src.note, 600),
      receipt: str(src.receipt, 500),
    };
  }

  function normalizeStage(input, index) {
    var src = input && typeof input === 'object' ? input : {};
    var status = ['planned', 'active', 'done'].indexOf(src.status) !== -1 ? src.status : 'planned';
    var percent = Math.max(0, Math.min(100, Math.round(Number(src.percent) || 0)));
    if (status === 'done') percent = 100;
    if (status === 'planned' && !Number(src.percent)) percent = 0;
    return {
      id: str(src.id, 80) || uid(),
      title: str(src.title, 200) || 'Этап ' + ((index || 0) + 1),
      status: status,
      percent: percent,
      note: str(src.note, 600),
    };
  }

  function normalizeGallery(input) {
    var src = input && typeof input === 'object' ? input : {};
    return {
      id: str(src.id, 80) || uid(),
      src: str(src.src, 500),
      caption: str(src.caption, 250),
      date: dateStr(src.date),
    };
  }

  function normalizeAdmin(input, index) {
    var src = input && typeof input === 'object' ? input : {};
    if (!src.salt || !src.hash) return null;
    var username = String(src.username == null ? '' : src.username).trim().toLowerCase().slice(0, 40);
    return {
      id: str(src.id, 80) || uid(),
      username: username || 'admin' + (index || ''),
      name: str(src.name, 100) || 'Администратор',
      role: src.role === 'owner' ? 'owner' : 'admin',
      salt: str(src.salt, 200),
      hash: str(src.hash, 200),
      iterations: Number(src.iterations) || PBKDF2_ITERATIONS,
      algo: 'pbkdf2-sha256',
      isDefaultPassword: src.isDefaultPassword === true,
      createdAt: /^\d{4}-\d{2}-\d{2}T/.test(String(src.createdAt || '')) ? src.createdAt : nowIso(),
      lastLoginAt: /^\d{4}-\d{2}-\d{2}T/.test(String(src.lastLoginAt || '')) ? src.lastLoginAt : '',
    };
  }

  function normalizeList(value, normalizer) {
    if (!Array.isArray(value)) return [];
    return value.map(function (item, i) { return normalizer(item, i); });
  }

  function buildAdmins(src) {
    var admins = Array.isArray(src.admins) ? src.admins.map(normalizeAdmin).filter(Boolean) : [];
    if (!admins.length) return [];

    var seen = {};
    admins.forEach(function (admin, index) {
      var username = admin.username || 'admin' + (index || '');
      var suffix = index + 1;
      while (seen[username]) username = (admin.username || 'admin') + (suffix++);
      admin.username = username;
      seen[username] = true;
    });

    var ownerIndex = -1;
    admins.forEach(function (a, i) { if (ownerIndex === -1 && a.role === 'owner') ownerIndex = i; });
    if (ownerIndex === -1) ownerIndex = 0;
    admins.forEach(function (a, i) { a.role = i === ownerIndex ? 'owner' : 'admin'; });

    return admins.slice(0, CONFIG.maxAdmins);
  }

  function normalizeDb(input) {
    var src = input && typeof input === 'object' ? input : {};
    var p = src.project && typeof src.project === 'object' ? src.project : {};

    var categories = Array.isArray(src.categories)
      ? src.categories.map(function (c) { return str(c, 100); }).filter(Boolean)
      : [];
    categories = categories.filter(function (c, i) { return categories.indexOf(c) === i; }).slice(0, 30);

    return {
      project: {
        title: str(p.title, 150) || 'Stroybashly',
        subtitle: str(p.subtitle, 250),
        description: str(p.description, 4000),
        goal: num(p.goal),
        currency: str(p.currency, 20) || 'сом',
        address: str(p.address, 250),
        contact: str(p.contact, 250),
        showDonors: p.showDonors !== false,
        updatedAt: /^\d{4}-\d{2}-\d{2}T/.test(String(p.updatedAt || '')) ? p.updatedAt : nowIso(),
      },
      categories: categories.length ? categories : DEFAULT_CATEGORIES.slice(),
      donations: normalizeList(src.donations, normalizeDonation),
      expenses: normalizeList(src.expenses, normalizeExpense),
      stages: normalizeList(src.stages, normalizeStage),
      gallery: normalizeList(src.gallery, normalizeGallery).filter(function (g) { return g.src; }),
      admins: buildAdmins(src),
    };
  }

  function defaultDb() {
    return normalizeDb({
      project: { title: 'Stroybashly', currency: 'Рубль' },
      categories: DEFAULT_CATEGORIES,
      stages: DEFAULT_STAGES.map(function (title, i) {
        return normalizeStage({ title: title, status: 'planned', percent: 0 }, i);
      }),
      admins: state.admins,
    });
  }

  function publicAdmin(admin) {
    return {
      id: admin.id,
      username: admin.username,
      name: admin.name,
      role: admin.role,
      isDefaultPassword: !!admin.isDefaultPassword,
      createdAt: admin.createdAt,
      lastLoginAt: admin.lastLoginAt || '',
    };
  }

  function computeStats(db) {
    var collected = round2(db.donations.reduce(function (s, d) { return s + d.amount; }, 0));
    var spent = round2(db.expenses.reduce(function (s, e) { return s + e.amount; }, 0));
    var goal = db.project.goal;

    var map = {};
    db.expenses.forEach(function (e) {
      var key = e.category || 'Прочее';
      map[key] = round2((map[key] || 0) + e.amount);
    });
    var byCategory = Object.keys(map).map(function (name) {
      return { name: name, amount: map[name] };
    }).sort(function (a, b) { return b.amount - a.amount; });

    return {
      collected: collected,
      spent: spent,
      balance: round2(collected - spent),
      goal: goal,
      progress: goal > 0 ? Math.min(100, round2((collected / goal) * 100)) : 0,
      donationsCount: db.donations.length,
      expensesCount: db.expenses.length,
      stagesDone: db.stages.filter(function (s) { return s.status === 'done'; }).length,
      stagesTotal: db.stages.length,
      byCategory: byCategory,
      lastUpdated: db.project.updatedAt,
    };
  }

  function publicPayload(db) {
    var showDonors = db.project.showDonors;
    return {
      project: Object.assign({}, db.project),
      categories: db.categories.slice(),
      donations: db.donations.slice().sort(sortByDateDesc).map(function (d) {
        return {
          id: d.id,
          date: d.date,
          name: showDonors ? (d.name || 'Аноним') : 'Аноним',
          amount: d.amount,
          note: d.note,
        };
      }),
      expenses: db.expenses.slice().sort(sortByDateDesc),
      stages: db.stages.map(function (s) { return Object.assign({}, s); }),
      gallery: db.gallery.slice().sort(sortByDateDesc),
      stats: computeStats(db),
    };
  }

  function publicData(raw) {
    if (raw && raw.stats && Array.isArray(raw.expenses) && Array.isArray(raw.donations)) {
      return raw;
    }
    return publicPayload(normalizeDb(raw));
  }

  function adminPayload(db, admin) {
    return {
      project: Object.assign({}, db.project),
      categories: db.categories.slice(),
      donations: db.donations.slice().sort(sortByDateDesc),
      expenses: db.expenses.slice().sort(sortByDateDesc),
      stages: db.stages.map(function (s) { return Object.assign({}, s); }),
      gallery: db.gallery.slice().sort(sortByDateDesc),
      stats: computeStats(db),
      me: publicAdmin(admin),
      admins: admin.role === 'owner' ? state.admins.map(publicAdmin) : [publicAdmin(admin)],
      maxAdmins: CONFIG.maxAdmins,
      passwordIsDefault: !!admin.isDefaultPassword,
    };
  }

  // -------------------------------------------------------------------------
  // Пароли
  // -------------------------------------------------------------------------

  function subtle() {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Браузер не поддерживает безопасное шифрование. Откройте сайт по HTTPS в современном браузере.');
    }
    return window.crypto.subtle;
  }

  async function hashPassword(password, saltHex, iterations) {
    var key = await subtle().importKey(
      'raw',
      new TextEncoder().encode(String(password)),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    var bits = await subtle().deriveBits(
      {
        name: 'PBKDF2',
        salt: hexToBytes(saltHex),
        iterations: iterations || PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      key,
      256
    );
    return bytesToHex(new Uint8Array(bits));
  }

  async function checkPassword(password, admin) {
    if (!admin || !admin.salt || !admin.hash) return false;
    try {
      var actual = await hashPassword(password, admin.salt, admin.iterations);
      if (actual.length !== admin.hash.length) return false;
      var diff = 0;
      for (var i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ admin.hash.charCodeAt(i);
      return diff === 0;
    } catch (err) {
      return false;
    }
  }

  async function makeAdmin(username, name, password, role) {
    var salt = randomHex(16);
    var hash = await hashPassword(password, salt, PBKDF2_ITERATIONS);
    return {
      id: uid(),
      username: String(username || '').trim().toLowerCase().slice(0, 40),
      name: str(name, 100) || 'Администратор',
      role: role === 'owner' ? 'owner' : 'admin',
      salt: salt,
      hash: hash,
      iterations: PBKDF2_ITERATIONS,
      algo: 'pbkdf2-sha256',
      isDefaultPassword: String(password) === '5646',
      createdAt: nowIso(),
      lastLoginAt: '',
    };
  }

  function normalizeUsername(value) {
    return String(value == null ? '' : value).trim().toLowerCase().slice(0, 40);
  }

  function isValidUsername(username) {
    try {
      return /^[\p{L}\p{N}._-]{2,40}$/u.test(username);
    } catch (err) {
      return /^[a-zA-Z0-9._-]{2,40}$/.test(username);
    }
  }

  // -------------------------------------------------------------------------
  // Сессия
  // -------------------------------------------------------------------------

  function readSession() {
    try {
      var s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (s && s.adminId && s.expires > Date.now()) return s;
    } catch (err) { /* ignore */ }
    return null;
  }

  function writeSession(admin) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      adminId: admin.id,
      expires: Date.now() + SESSION_TTL,
    }));
  }

  function currentAdmin() {
    var session = readSession();
    if (!session) return null;
    return state.admins.filter(function (a) { return a.id === session.adminId; })[0] || null;
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  async function login(username, password) {
    await loadAdmins(true);
    var name = normalizeUsername(username || 'admin');
    var admin = state.admins.filter(function (a) { return a.username === name; })[0];
    if (!admin || !(await checkPassword(password || '', admin))) {
      var err = new Error('Неверный логин или пароль');
      err.status = 401;
      throw err;
    }
    admin.lastLoginAt = nowIso();
    writeSession(admin);
    return publicAdmin(admin);
  }

  function logout() {
    clearSession();
  }

  async function sessionInfo() {
    await loadAdmins(false);
    var admin = currentAdmin();
    if (!admin) return { authed: false };
    return { authed: true, admin: publicAdmin(admin) };
  }

  // -------------------------------------------------------------------------
  // GitHub
  // -------------------------------------------------------------------------

  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (err) { return ''; }
  }

  function setToken(token) {
    localStorage.setItem(TOKEN_KEY, String(token || '').trim());
    document.dispatchEvent(new CustomEvent('sz-token-change'));
  }

  function clearToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (err) { /* ignore */ }
    document.dispatchEvent(new CustomEvent('sz-token-change'));
  }

  function requireToken() {
    if (!getToken()) {
      var err = new Error('Подключите ключ GitHub — без него нельзя сохранять изменения и видеть полные данные.');
      err.status = 401;
      err.code = 'NO_TOKEN';
      throw err;
    }
  }

  function githubMessage(status, json) {
    if (status === 401) return 'Ключ GitHub неверный или истёк. Подключите новый ключ.';
    if (status === 403) return 'У ключа нет прав на запись. Нужно право Contents: Read and write для обоих репозиториев.';
    if (status === 404) return 'Репозиторий или файл не найден. Проверьте, что ключ выдан для ' + CONFIG.publicRepo + ' и ' + CONFIG.dataRepo + '.';
    if (status === 409) return 'Данные только что изменил другой администратор. Обновите страницу и повторите.';
    if (status === 422) return 'GitHub отклонил изменение. Обновите страницу и повторите.';
    if (json && json.message) return 'GitHub: ' + json.message;
    return 'Ошибка GitHub (HTTP ' + status + ')';
  }

  async function github(repo, path, options) {
    requireToken();
    options = options || {};
    var headers = {
      'Accept': options.accept || 'application/vnd.github+json',
      'Authorization': 'Bearer ' + getToken(),
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (options.body) headers['Content-Type'] = 'application/json';

    var res;
    try {
      res = await fetch('https://api.github.com/repos/' + CONFIG.owner + '/' + repo + '/contents/' + path, {
        method: options.method || 'GET',
        headers: headers,
        body: options.body,
        cache: 'no-store',
      });
    } catch (err) {
      var netErr = new Error('Нет связи с GitHub. Проверьте интернет и повторите.');
      netErr.status = 0;
      throw netErr;
    }

    if (options.accept === 'application/vnd.github.raw' && res.ok) {
      return res.text();
    }

    var json = null;
    try { json = await res.json(); } catch (err) { /* ignore */ }

    if (!res.ok) {
      var apiErr = new Error(githubMessage(res.status, json));
      apiErr.status = res.status;
      apiErr.github = json;
      if (res.status === 401) clearToken();
      throw apiErr;
    }
    return json;
  }

  async function readFile(repo, path) {
    var text = await github(repo, path + '?ref=' + CONFIG.branch, {
      accept: 'application/vnd.github.raw',
    });
    try { return JSON.parse(text); } catch (err) { throw new Error('Файл данных повреждён: ' + path); }
  }

  async function writeFile(repo, path, text, message) {
    var content = b64Utf8(text);
    var lastError = null;
    for (var attempt = 0; attempt < 2; attempt++) {
      var sha = null;
      try {
        var meta = await github(repo, path + '?ref=' + CONFIG.branch);
        sha = meta && meta.sha;
      } catch (err) {
        if (err.status !== 404) throw err;
      }
      var body = { message: message, content: content, branch: CONFIG.branch };
      if (sha) body.sha = sha;
      try {
        await github(repo, path, { method: 'PUT', body: JSON.stringify(body) });
        return;
      } catch (err) {
        lastError = err;
        if (err.status !== 409 && err.status !== 422) throw err;
      }
    }
    throw lastError || new Error('Не удалось сохранить файл');
  }

  async function validateToken(token) {
    var headers = {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + String(token || '').trim(),
      'X-GitHub-Api-Version': '2022-11-28',
    };
    var userRes = await fetch('https://api.github.com/user', { headers: headers, cache: 'no-store' });
    if (!userRes.ok) {
      throw new Error(userRes.status === 401 ? 'Ключ неверный или истёк' : 'GitHub вернул ошибку ' + userRes.status);
    }
    var user = await userRes.json();

    var repos = [CONFIG.publicRepo, CONFIG.dataRepo];
    for (var i = 0; i < repos.length; i++) {
      var repoRes = await fetch('https://api.github.com/repos/' + CONFIG.owner + '/' + repos[i], {
        headers: headers,
        cache: 'no-store',
      });
      if (!repoRes.ok) {
        throw new Error('Ключ не имеет доступа к репозиторию ' + repos[i] + '. Выберите оба репозитория: ' + repos.join(' и ') + '.');
      }
      var repo = await repoRes.json();
      if (repo.permissions && repo.permissions.push === false) {
        throw new Error('У ключа нет права записи в ' + repos[i] + '. Включите Contents: Read and write.');
      }
    }
    return user.login;
  }

  async function loadAdmins(force) {
    if (state.admins.length && !force) return state.admins;
    try {
      var res = await fetch(pagesUrl(CONFIG.adminsPath), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var raw = await res.json();
      state.admins = buildAdmins(Array.isArray(raw) ? { admins: raw } : raw);
    } catch (err) {
      if (state.db && state.db.admins.length) state.admins = state.db.admins;
    }
    return state.admins;
  }

  async function loadDb(forceFresh) {
    if (state.db && !forceFresh) return state.db;
    if (!getToken()) {
      var err = new Error('Подключите ключ GitHub — без него нельзя сохранять изменения и видеть полные данные.');
      err.status = 401;
      err.code = 'NO_TOKEN';
      throw err;
    }

    await loadAdmins(false);
    var raw;
    try {
      raw = await readFile(CONFIG.dataRepo, CONFIG.dataPath);
    } catch (err) {
      if (err.status === 404) raw = defaultDb();
      else throw err;
    }
    state.db = normalizeDb(raw);
    if (state.admins.length) state.db.admins = state.admins;
    else state.admins = state.db.admins;
    state.loadedAt = Date.now();
    return state.db;
  }

  async function saveAdmins() {
    requireToken();
    state.db && (state.db.admins = state.admins);
    await writeFile(
      CONFIG.publicRepo,
      CONFIG.adminsPath,
      JSON.stringify({ version: 1, updatedAt: nowIso(), admins: state.admins }, null, 2),
      'Администраторы — ' + new Date().toLocaleString('ru-RU')
    );
  }

  async function saveDb() {
    requireToken();
    if (!state.db) throw new Error('Данные ещё не загружены');
    state.db.project.updatedAt = nowIso();
    state.db.admins = state.admins;
    var message = 'Обновление сайта — ' + new Date().toLocaleString('ru-RU');

    // 1) Полные данные — в приватный репозиторий (источник истины).
    await writeFile(
      CONFIG.dataRepo,
      CONFIG.dataPath,
      JSON.stringify(state.db, null, 2),
      message
    );

    // 2) Публичный обезличенный отчёт — в публичный репозиторий.
    await writeFile(
      CONFIG.publicRepo,
      CONFIG.publicPath,
      JSON.stringify(publicPayload(state.db), null, 2),
      message
    );
  }

  async function uploadImage(dataUrl) {
    requireToken();
    var match = /^data:image\/(png|jpe?g|webp|gif);base64,([a-zA-Z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!match) throw new Error('Ожидается изображение PNG, JPG, WEBP или GIF');

    var ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    var base64 = match[2];
    var size = Math.floor((base64.length * 3) / 4);
    if (!size) throw new Error('Пустой файл');
    if (size > 8 * 1024 * 1024) throw new Error('Файл больше 8 МБ');

    var name = Date.now() + '-' + randomHex(6) + '.' + ext;
    var filePath = CONFIG.imagesDir + '/' + name;
    var body = { message: 'Фото: ' + name, content: base64, branch: CONFIG.branch };

    try {
      await github(CONFIG.publicRepo, filePath, { method: 'PUT', body: JSON.stringify(body) });
    } catch (err) {
      if (err.status !== 422) throw err;
      // Файл с таким именем уже существует — обновляем его по SHA.
      var meta = await github(CONFIG.publicRepo, filePath + '?ref=' + CONFIG.branch);
      if (!meta || !meta.sha) throw err;
      body.sha = meta.sha;
      await github(CONFIG.publicRepo, filePath, { method: 'PUT', body: JSON.stringify(body) });
    }

    return 'https://raw.githubusercontent.com/' + CONFIG.owner + '/' + CONFIG.publicRepo + '/' +
      CONFIG.branch + '/' + filePath;
  }

  // -------------------------------------------------------------------------
  // API
  // -------------------------------------------------------------------------

  function requireAuth() {
    var admin = currentAdmin();
    if (!admin) {
      var err = new Error('Сессия истекла — войдите снова');
      err.status = 401;
      throw err;
    }
    return admin;
  }

  function requireOwner(admin) {
    if (!admin || admin.role !== 'owner') {
      var err = new Error('Это действие доступно только главному администратору');
      err.status = 403;
      throw err;
    }
  }

  function findItem(collection, id) {
    var list = state.db[collection];
    var index = list.findIndex(function (item) { return item.id === id; });
    return { list: list, index: index, item: index === -1 ? null : list[index] };
  }

  function touch() {
    state.db.project.updatedAt = nowIso();
  }

  async function api(path, options) {
    options = options || {};
    var method = (options.method || 'GET').toUpperCase();
    var body = options.body || {};
    var match;

    if (method === 'GET' && path === '/api/admin/data' && !getToken()) {
      var readOnlyAdmin = requireAuth();
      var readOnlyRaw = await fetchPagesData();
      var readOnly = publicData(readOnlyRaw);
      return {
        project: Object.assign({}, readOnly.project),
        categories: (readOnly.categories || []).slice(),
        donations: (readOnly.donations || []).slice(),
        expenses: (readOnly.expenses || []).slice(),
        stages: (readOnly.stages || []).map(function (st) { return Object.assign({}, st); }),
        gallery: (readOnly.gallery || []).slice(),
        stats: readOnly.stats,
        me: publicAdmin(readOnlyAdmin),
        admins: [publicAdmin(readOnlyAdmin)],
        maxAdmins: CONFIG.maxAdmins,
        passwordIsDefault: !!readOnlyAdmin.isDefaultPassword,
        readOnly: true,
      };
    }

    await loadDb(false);

    if (method === 'GET' && path === '/api/admin/data') {
      var admin = requireAuth();
      return adminPayload(state.db, admin);
    }

    if (method === 'PUT' && path === '/api/admin/project') {
      requireAuth();
      var fields = ['title', 'subtitle', 'description', 'currency', 'address', 'contact'];
      fields.forEach(function (field) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
          state.db.project[field] = str(body[field], field === 'description' ? 4000 : 250);
        }
      });
      if (Object.prototype.hasOwnProperty.call(body, 'goal')) state.db.project.goal = num(body.goal);
      if (Object.prototype.hasOwnProperty.call(body, 'showDonors')) state.db.project.showDonors = !!body.showDonors;
      if (!state.db.project.title) state.db.project.title = 'Stroybashly';
      if (!state.db.project.currency) state.db.project.currency = 'сом';
      touch();
      await saveDb();
      return { ok: true, project: state.db.project };
    }

    if (method === 'PUT' && path === '/api/admin/categories') {
      requireAuth();
      var list = Array.isArray(body.categories) ? body.categories : [];
      var categories = [];
      list.forEach(function (c) {
        var v = str(c, 100);
        if (v && categories.indexOf(v) === -1) categories.push(v);
      });
      state.db.categories = categories.length ? categories.slice(0, 30) : DEFAULT_CATEGORIES.slice();
      touch();
      await saveDb();
      return { ok: true, categories: state.db.categories };
    }

    if (method === 'POST' && path === '/api/admin/upload') {
      requireAuth();
      var src = await uploadImage(body.data);
      return { ok: true, src: src };
    }

    if (method === 'POST' && path === '/api/admin/password') {
      var me = requireAuth();
      if (!(await checkPassword(body.current || '', me))) {
        var passErr = new Error('Текущий пароль неверный');
        passErr.status = 400;
        throw passErr;
      }
      var next = String(body.next || '');
      if (next.length < 4) {
        var lenErr = new Error('Новый пароль должен быть не короче 4 символов');
        lenErr.status = 400;
        throw lenErr;
      }
      me.salt = randomHex(16);
      me.hash = await hashPassword(next, me.salt, PBKDF2_ITERATIONS);
      me.iterations = PBKDF2_ITERATIONS;
      me.isDefaultPassword = next === '5646';
      await saveAdmins();
      writeSession(me);
      return { ok: true };
    }

    if (method === 'POST' && path === '/api/admin/import') {
      requireAuth();
      var source = body && body.data && typeof body.data === 'object' ? body.data : body;
      if (!source || typeof source !== 'object') {
        var importErr = new Error('Некорректный файл');
        importErr.status = 400;
        throw importErr;
      }
      var nextDb = normalizeDb({
        project: Object.assign({}, state.db.project, source.project || {}),
        categories: source.categories || state.db.categories,
        donations: source.donations,
        expenses: source.expenses,
        stages: source.stages,
        gallery: source.gallery,
        admins: state.admins,
      });
      nextDb.admins = state.admins;
      state.db.project = nextDb.project;
      state.db.categories = nextDb.categories;
      state.db.donations = nextDb.donations;
      state.db.expenses = nextDb.expenses;
      state.db.stages = nextDb.stages;
      state.db.gallery = nextDb.gallery;
      touch();
      await saveDb();
      return { ok: true };
    }

    if (method === 'POST' && path === '/api/admin/reset') {
      requireAuth();
      if (body.confirm !== 'УДАЛИТЬ') {
        var confirmErr = new Error('Подтвердите очистку');
        confirmErr.status = 400;
        throw confirmErr;
      }
      state.db.donations = [];
      state.db.expenses = [];
      state.db.gallery = [];
      state.db.stages = DEFAULT_STAGES.map(function (title, i) {
        return normalizeStage({ title: title, status: 'planned', percent: 0 }, i);
      });
      touch();
      await saveDb();
      return { ok: true };
    }

    if (path === '/api/admin/admins') {
      var owner = requireAuth();
      requireOwner(owner);
      if (method === 'POST') {
        if (state.admins.length >= CONFIG.maxAdmins) {
          throw new Error('Достигнут лимит: ' + CONFIG.maxAdmins + ' администраторов');
        }
        var username = normalizeUsername(body.username);
        if (!isValidUsername(username)) throw new Error('Логин: 2–40 символов — буквы, цифры, точка, дефис или подчёркивание');
        if (state.admins.some(function (a) { return a.username === username; })) throw new Error('Такой логин уже занят');
        var password = String(body.password || '');
        if (password.length < 4) throw new Error('Пароль должен быть не короче 4 символов');
        var created = await makeAdmin(username, body.name, password, 'admin');
        state.admins.push(created);
        await saveAdmins();
        return { ok: true, admin: publicAdmin(created) };
      }
    }

    match = /^\/api\/admin\/admins\/([^/]+)$/.exec(path);
    if (match) {
      var owner2 = requireAuth();
      requireOwner(owner2);
      var target = state.admins.filter(function (a) { return a.id === match[1]; })[0];
      if (!target) throw new Error('Администратор не найден');

      if (method === 'PUT') {
        if (Object.prototype.hasOwnProperty.call(body, 'name')) target.name = str(body.name, 100) || target.name;
        if (Object.prototype.hasOwnProperty.call(body, 'username')) {
          var uname = normalizeUsername(body.username);
          if (!isValidUsername(uname)) throw new Error('Логин: 2–40 символов — буквы, цифры, точка, дефис или подчёркивание');
          if (state.admins.some(function (a) { return a.id !== target.id && a.username === uname; })) throw new Error('Такой логин уже занят');
          target.username = uname;
        }
        if (body.password) {
          var newPassword = String(body.password);
          if (newPassword.length < 4) throw new Error('Пароль должен быть не короче 4 символов');
          target.salt = randomHex(16);
          target.hash = await hashPassword(newPassword, target.salt, PBKDF2_ITERATIONS);
          target.iterations = PBKDF2_ITERATIONS;
          target.isDefaultPassword = newPassword === '5646';
        }
        await saveAdmins();
        return { ok: true, admin: publicAdmin(target) };
      }

      if (method === 'DELETE') {
        if (target.role === 'owner') throw new Error('Нельзя удалить главного администратора');
        if (target.id === owner2.id) throw new Error('Нельзя удалить самого себя');
        state.admins = state.admins.filter(function (a) { return a.id !== target.id; });
        await saveAdmins();
        return { ok: true };
      }
    }

    if ((method === 'PUT' || method === 'POST') && path === '/api/admin/stages/reorder') {
      requireAuth();
      var ids = Array.isArray(body.ids) ? body.ids.map(function (v) { return str(v, 80); }) : [];
      if (!ids.length) throw new Error('Не передан порядок этапов');
      var map = {};
      state.db.stages.forEach(function (s) { map[s.id] = s; });
      var ordered = ids.map(function (id) { return map[id]; }).filter(Boolean);
      state.db.stages.forEach(function (s) { if (ids.indexOf(s.id) === -1) ordered.push(s); });
      state.db.stages = ordered;
      touch();
      await saveDb();
      return { ok: true, stages: state.db.stages };
    }

    match = /^\/api\/admin\/(donations|expenses|stages|gallery)(?:\/([^/]+))?$/.exec(path);
    if (match) {
      requireAuth();
      var collection = match[1];
      var id = match[2];
      var normalizers = {
        donations: normalizeDonation,
        expenses: normalizeExpense,
        stages: normalizeStage,
        gallery: normalizeGallery,
      };
      var normalize = normalizers[collection];
      var found = id ? findItem(collection, id) : null;

      if (method === 'POST' && !id) {
        var item = normalize(body, state.db[collection].length);
        if (collection === 'gallery' && !item.src) throw new Error('Нужно загрузить фотографию');
        if ((collection === 'donations' || collection === 'expenses') && item.amount <= 0) {
          throw new Error('Сумма должна быть больше нуля');
        }
        state.db[collection].push(item);
        touch();
        await saveDb();
        return { ok: true, item: item };
      }

      if (method === 'PUT' && id) {
        if (!found || found.index === -1) throw new Error('Запись не найдена');
        var merged = Object.assign({}, found.item, body, { id: found.item.id });
        var updated = normalize(merged, found.index);
        if (collection === 'gallery' && !updated.src) throw new Error('Нужно загрузить фотографию');
        if ((collection === 'donations' || collection === 'expenses') && updated.amount <= 0) {
          throw new Error('Сумма должна быть больше нуля');
        }
        state.db[collection][found.index] = updated;
        touch();
        await saveDb();
        return { ok: true, item: updated };
      }

      if (method === 'DELETE' && id) {
        if (!found || found.index === -1) throw new Error('Запись не найдена');
        state.db[collection] = state.db[collection].filter(function (x) { return x.id !== id; });
        touch();
        await saveDb();
        return { ok: true };
      }
    }

    var notFound = new Error('Неизвестный запрос: ' + method + ' ' + path);
    notFound.status = 404;
    throw notFound;
  }

  // -------------------------------------------------------------------------
  // Экспорт
  // -------------------------------------------------------------------------

  function exportData() {
    if (!state.db) throw new Error('Данные ещё не загружены');
    var data = {
      exportedAt: nowIso(),
      project: state.db.project,
      categories: state.db.categories,
      donations: state.db.donations,
      expenses: state.db.expenses,
      stages: state.db.stages,
      gallery: state.db.gallery,
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'sportzal-backup-' + today() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // -------------------------------------------------------------------------
  // Интерфейс: ключ и экран блокировки
  // -------------------------------------------------------------------------

  var uiReady = false;

  function toast(message, isError) {
    if (window.SZ && window.SZ.toast) return window.SZ.toast(message, isError);
    if (isError) window.alert(message);
  }

  function ensureUi() {
    if (uiReady) return;
    if (!document.body || !document.body.classList.contains('admin')) return;
    var app = document.getElementById('adminApp');
    if (!app) return;
    uiReady = true;

    var actions = document.querySelector('.admin-actions');
    if (actions && !document.getElementById('cloudKeyBtn')) {
      var keyBtn = document.createElement('button');
      keyBtn.type = 'button';
      keyBtn.id = 'cloudKeyBtn';
      keyBtn.className = 'btn btn-ghost btn-sm';
      keyBtn.textContent = 'Ключ GitHub';
      keyBtn.addEventListener('click', function () { openTokenDialog(); });
      var logout = document.getElementById('logoutBtn');
      actions.insertBefore(keyBtn, logout || null);
    }

    document.addEventListener('sz-token-change', updateTokenUi);
    var observer = new MutationObserver(updateTokenUi);
    observer.observe(app, { attributes: true, attributeFilter: ['hidden'] });
    updateTokenUi();
  }

  function updateTokenUi() {
    var keyBtn = document.getElementById('cloudKeyBtn');
    if (!keyBtn) return;
    keyBtn.textContent = getToken() ? 'Ключ GitHub ✓' : 'Ключ GitHub';
  }

  function showGate() {
    state.gateOpen = true;
    ensureUi();
    var boot = document.getElementById('boot');
    var login = document.getElementById('loginPage');
    var app = document.getElementById('adminApp');
    if (boot) boot.hidden = true;
    if (login) login.hidden = true;
    if (app) app.hidden = true;

    var old = document.getElementById('cloudGate');
    if (old) old.remove();
    var gate = document.createElement('div');
    gate.id = 'cloudGate';
    gate.className = 'cloud-gate';
    gate.innerHTML =
      '<div class="cloud-gate-card">' +
        '<div class="cloud-gate-icon">🔒</div>' +
        '<h1>Админка закрыта</h1>' +
        '<p>Полные данные (имена жертвователей, чеки, черновики) хранятся в приватном репозитории. ' +
        'Подключите бесплатный ключ GitHub — он откроет админку на этом устройстве.</p>' +
        '<button class="btn" type="button" id="cloudGateBtn">Подключить ключ GitHub</button>' +
        '<p class="cloud-gate-note">Ключ хранится только в этом браузере. Посетители сайта его не видят.</p>' +
        '<a class="cloud-gate-link" href="./">Открыть публичный сайт</a>' +
      '</div>';
    document.body.appendChild(gate);
    document.getElementById('cloudGateBtn').addEventListener('click', function () { openTokenDialog(); });
  }

  function hideGate() {
    state.gateOpen = false;
    var gate = document.getElementById('cloudGate');
    if (gate) gate.remove();
  }

  function openTokenDialog() {
    var existing = document.getElementById('cloudTokenOverlay');
    if (existing) existing.remove();

    var token = getToken();
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'cloudTokenOverlay';
    overlay.innerHTML =
      '<div class="modal">' +
        '<div class="modal-head">' +
          '<div>' +
            '<h3>Ключ для сохранения</h3>' +
            '<p>Бесплатный ключ GitHub открывает приватные данные админки и сохраняет изменения без вашего компьютера.</p>' +
          '</div>' +
          '<button class="modal-close" type="button" data-close>✕</button>' +
        '</div>' +
        '<div class="cloud-token-body">' +
          '<ol class="cloud-steps">' +
            '<li>Откройте <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">создание ключа GitHub</a>.</li>' +
            '<li>Название: <b>sportzal-site</b>, срок: <b>1 год</b>.</li>' +
            '<li>Repository access → <b>Only select repositories</b> → выберите <b>' + CONFIG.publicRepo + '</b> и <b>' + CONFIG.dataRepo + '</b>.</li>' +
            '<li>Permissions → Repository permissions → <b>Contents</b> → <b>Read and write</b>.</li>' +
            '<li>Нажмите <b>Generate token</b> и скопируйте ключ.</li>' +
          '</ol>' +
          '<div class="field">' +
            '<label for="cloudTokenInput">Ключ GitHub</label>' +
            '<input type="password" id="cloudTokenInput" placeholder="github_pat_..." autocomplete="off" spellcheck="false">' +
            '<span class="hint">Ключ хранится только в этом браузере. Посетители сайта его не видят.</span>' +
          '</div>' +
          '<p class="login-error" id="cloudTokenError">' + (token ? 'Ключ уже подключён. Можно заменить или удалить.' : '') + '</p>' +
          '<div class="form-actions" style="justify-content:space-between">' +
            '<button class="btn btn-ghost" type="button" data-close>Позже</button>' +
            '<span style="display:flex;gap:8px">' +
              (token ? '<button class="btn btn-danger-ghost" type="button" id="cloudTokenForget">Забыть ключ</button>' : '') +
              '<button class="btn" type="button" id="cloudTokenSave">Проверить и сохранить</button>' +
            '</span>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    overlay.querySelectorAll('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () { overlay.remove(); });
    });
    overlay.addEventListener('mousedown', function (event) {
      if (event.target === overlay) overlay.remove();
    });

    var input = document.getElementById('cloudTokenInput');
    var errorEl = document.getElementById('cloudTokenError');
    var saveBtn = document.getElementById('cloudTokenSave');
    if (token) input.placeholder = 'Вставьте новый ключ, чтобы заменить';

    var forget = document.getElementById('cloudTokenForget');
    if (forget) {
      forget.addEventListener('click', function () {
        clearToken();
        toast('Ключ удалён из этого браузера');
        overlay.remove();
        location.reload();
      });
    }

    saveBtn.addEventListener('click', async function () {
      var value = input.value.trim();
      if (!value) { errorEl.textContent = 'Вставьте ключ GitHub'; return; }
      errorEl.textContent = '';
      saveBtn.disabled = true;
      saveBtn.textContent = 'Проверяем…';
      try {
        var loginName = await validateToken(value);
        setToken(value);
        try {
          await loadDb(true);
        } catch (err) {
          clearToken();
          throw err;
        }
        toast('Ключ сохранён. Аккаунт: ' + loginName);
        overlay.remove();
        location.reload();
      } catch (err) {
        errorEl.textContent = err.message || 'Не удалось проверить ключ';
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Проверить и сохранить';
      }
    });

    setTimeout(function () { if (input) input.focus(); }, 50);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureUi);
  } else {
    ensureUi();
  }

  // -------------------------------------------------------------------------
  // Публичный интерфейс
  // -------------------------------------------------------------------------

  window.SZCloud = {
    config: CONFIG,
    api: api,
    login: login,
    logout: logout,
    session: sessionInfo,
    loadDb: loadDb,
    normalizeDb: normalizeDb,
    publicPayload: publicPayload,
    publicData: publicData,
    adminPayload: adminPayload,
    computeStats: computeStats,
    exportData: exportData,
    getToken: getToken,
    setToken: setToken,
    clearToken: clearToken,
    validateToken: validateToken,
    openTokenDialog: openTokenDialog,
    showGate: showGate,
    hideGate: hideGate,
    dataUrl: function () { return pagesUrl(CONFIG.publicPath); },
  };
})();

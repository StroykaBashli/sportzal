/* Панель администратора */
(function () {
  'use strict';

  var S = window.SZ;
  var state = { data: null, tab: 'overview' };
  var content = document.getElementById('tabContent');
  var modalRoot = document.getElementById('modalRoot');

  // -------------------------------------------------------------------------
  // Утилиты
  // -------------------------------------------------------------------------

  var e = S.esc;

  function todayLocal() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function publicUrl() {
    return new URL('.', location.href).href;
  }

  async function api(path, options) {
    try {
      return await window.SZCloud.api(path, options);
    } catch (err) {
      if (err.status === 401) showLogin();
      throw err;
    }
  }

  async function reload() {
    state.data = await api('/api/admin/data');
    render();
  }

  function showLogin() {
    document.getElementById('boot').hidden = true;
    document.getElementById('adminApp').hidden = true;
    document.getElementById('loginPage').hidden = false;
    var input = document.getElementById('loginPassword');
    if (input) setTimeout(function () { input.focus(); }, 50);
  }

  function showApp() {
    document.getElementById('boot').hidden = true;
    document.getElementById('loginPage').hidden = true;
    document.getElementById('adminApp').hidden = false;
  }

  // -------------------------------------------------------------------------
  // Модальное окно с формой
  // -------------------------------------------------------------------------

  var modalCleanup = null;

  function closeModal() {
    modalRoot.innerHTML = '';
    document.body.style.overflow = '';
    if (modalCleanup) modalCleanup();
    modalCleanup = null;
  }

  function fieldHtml(field) {
    var id = 'f_' + field.name;
    var required = field.required ? ' required' : '';
    var span = field.span ? ' span-2' : '';
    var placeholder = field.placeholder ? ' placeholder="' + e(field.placeholder) + '"' : '';
    var input = '';

    if (field.type === 'textarea') {
      input = '<textarea id="' + id + '" name="' + e(field.name) + '"' + required + placeholder + '>' + e(field.value || '') + '</textarea>';
    } else if (field.type === 'select') {
      input = '<select id="' + id + '" name="' + e(field.name) + '"' + required + '>';
      (field.options || []).forEach(function (opt) {
        var value = typeof opt === 'string' ? opt : opt.value;
        var label = typeof opt === 'string' ? opt : opt.label;
        input += '<option value="' + e(value) + '"' + (String(field.value) === String(value) ? ' selected' : '') + '>' + e(label) + '</option>';
      });
      input += '</select>';
    } else if (field.type === 'image') {
      var previewSrc = field.value ? e(field.value) : '';
      input =
        '<input type="file" accept="image/*" id="' + id + '_file">' +
        '<input type="hidden" name="' + e(field.name) + '" id="' + id + '" value="' + previewSrc + '">' +
        '<div class="file-preview' + (previewSrc ? ' show' : '') + '" id="' + id + '_preview">' +
          (previewSrc ? '<img src="' + previewSrc + '" alt="Предпросмотр">' : '') +
        '</div>';
    } else {
      var min = field.min != null ? ' min="' + field.min + '"' : '';
      var step = field.step ? ' step="' + field.step + '"' : '';
      input = '<input type="' + (field.type || 'text') + '" id="' + id + '" name="' + e(field.name) + '" value="' + e(field.value == null ? '' : field.value) + '"' + required + min + step + placeholder + '>';
    }

    return (
      '<div class="field' + span + '">' +
        '<label for="' + (field.type === 'image' ? id + '_file' : id) + '">' + e(field.label) + '</label>' +
        input +
        (field.hint ? '<span class="hint">' + e(field.hint) + '</span>' : '') +
      '</div>'
    );
  }

  function openModal(opts) {
    closeModal();

    var fields = opts.fields || [];
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML =
      '<div class="modal" role="dialog" aria-modal="true">' +
        '<div class="modal-head">' +
          '<div>' +
            '<h3>' + e(opts.title) + '</h3>' +
            (opts.subtitle ? '<p>' + e(opts.subtitle) + '</p>' : '') +
          '</div>' +
          '<button class="modal-close" type="button" data-close aria-label="Закрыть">✕</button>' +
        '</div>' +
        '<form id="modalForm" novalidate>' +
          '<div class="form-grid">' + fields.map(fieldHtml).join('') + '</div>' +
          '<div class="form-actions">' +
            '<button type="button" class="btn btn-ghost" data-close>Отмена</button>' +
            '<button type="submit" class="btn" id="modalSubmit">' + e(opts.submitText || 'Сохранить') + '</button>' +
          '</div>' +
        '</form>' +
      '</div>';

    modalRoot.appendChild(overlay);
    document.body.style.overflow = 'hidden';

    var form = overlay.querySelector('#modalForm');
    var submit = overlay.querySelector('#modalSubmit');
    var fileInput = overlay.querySelector('input[type="file"]');
    var selectedFile = null;

    if (fileInput) {
      var preview = overlay.querySelector('.file-preview');
      fileInput.addEventListener('change', function () {
        selectedFile = fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
        if (!selectedFile) {
          preview.classList.remove('show');
          preview.innerHTML = '';
          return;
        }
        if (selectedFile.size > 20 * 1024 * 1024) {
          S.toast('Файл слишком большой (максимум 20 МБ)', true);
          fileInput.value = '';
          selectedFile = null;
          return;
        }
        var url = URL.createObjectURL(selectedFile);
        preview.innerHTML = '<img src="' + url + '" alt="Предпросмотр">';
        preview.classList.add('show');
      });
    }

    overlay.addEventListener('mousedown', function (event) {
      if (event.target === overlay) closeModal();
    });
    overlay.querySelectorAll('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', closeModal);
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var oldText = submit.textContent;
      submit.disabled = true;
      submit.textContent = 'Сохраняем…';

      try {
        var values = {};
        fields.forEach(function (field) {
          var el = form.elements[field.name];
          if (!el) return;
          if (field.type === 'number') {
            values[field.name] = el.value === '' ? 0 : Number(el.value);
          } else {
            values[field.name] = el.value;
          }
        });

        var imageField = fields.filter(function (f) { return f.type === 'image'; })[0];
        if (imageField && selectedFile) {
          submit.textContent = 'Загружаем фото…';
          var raw = await readFileAsDataUrl(selectedFile);
          var compressed = await resizeImage(raw, 1600, 0.84);
          var uploaded = await api('/api/admin/upload', { method: 'POST', body: { data: compressed } });
          values[imageField.name] = uploaded.src;
        }

        await opts.onSubmit(values);
        closeModal();
      } catch (err) {
        S.toast(err.message || 'Не удалось сохранить', true);
        submit.disabled = false;
        submit.textContent = oldText;
      }
    });

    var first = form.querySelector('input:not([type="hidden"]), textarea, select');
    if (first) setTimeout(function () { first.focus(); }, 60);

    var onKey = function (event) {
      if (event.key === 'Escape' && modalRoot.children.length) closeModal();
    };
    document.addEventListener('keydown', onKey);
    modalCleanup = function () {
      document.removeEventListener('keydown', onKey);
    };
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error('Не удалось прочитать файл')); };
      reader.readAsDataURL(file);
    });
  }

  function resizeImage(dataUrl, maxSize, quality) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        var width = Math.max(1, Math.round(img.width * scale));
        var height = Math.max(1, Math.round(img.height * scale));
        var canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality || 0.84));
      };
      img.onerror = function () { reject(new Error('Не удалось обработать изображение')); };
      img.src = dataUrl;
    });
  }

  // -------------------------------------------------------------------------
  // Рендер вкладок
  // -------------------------------------------------------------------------

  function render() {
    if (!state.data) return;
    document.getElementById('adminProjectName').textContent = state.data.project.title;
    var who = document.getElementById('adminWho');
    if (who) who.textContent = state.data.me.name + ' · @' + state.data.me.username;
    document.querySelectorAll('#tabs .tab-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === state.tab);
    });

    if (state.tab === 'overview') renderOverview();
    else if (state.tab === 'donations') renderDonations();
    else if (state.tab === 'expenses') renderExpenses();
    else if (state.tab === 'stages') renderStages();
    else if (state.tab === 'gallery') renderGallery();
    else if (state.tab === 'settings') renderSettings();
  }

  function statCard(label, value, hint, negative) {
    return (
      '<div class="stat-card' + (negative ? ' negative' : '') + '">' +
        '<span>' + e(label) + '</span>' +
        '<strong>' + e(value) + '</strong>' +
        (hint ? '<div class="hint">' + e(hint) + '</div>' : '') +
      '</div>'
    );
  }

  function miniList(items, kind, currency) {
    if (!items.length) return '<div class="mini-empty">Пока нет записей</div>';
    return '<div class="mini-list">' + items.map(function (item) {
      var title = kind === 'expense' ? item.title : (item.name || 'Аноним');
      var sub = S.fmtDate(item.date) + (kind === 'expense' ? ' · ' + item.category : '');
      return (
        '<div class="mini-item">' +
          '<div class="who"><b>' + e(title) + '</b><small>' + e(sub) + '</small></div>' +
          '<span class="val">' + e(S.fmtMoney(item.amount, currency)) + '</span>' +
        '</div>'
      );
    }).join('') + '</div>';
  }

  function renderOverview() {
    var d = state.data;
    var s = d.stats;
    var cur = d.project.currency;
    var passwordWarning = d.passwordIsDefault
      ? '<div class="panel" style="margin-bottom:18px;padding:16px 20px;border-color:#fcd34d;background:#fffbeb;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">' +
          '<div><b>Пароль пока стандартный (5646).</b><div class="muted small">Смените его в настройках, чтобы посторонние не попали в админку.</div></div>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="go-tab" data-tab="settings">Сменить пароль</button>' +
        '</div>'
      : '';

    content.innerHTML =
      '<div class="admin-title-row">' +
        '<div>' +
          '<h2>Обзор</h2>' +
          '<div class="sub">Здесь всё, что видят люди на публичной странице</div>' +
        '</div>' +
        '<div class="actions">' +
          '<button class="btn btn-sm" type="button" data-action="add-donation">+ Поступление</button>' +
          '<button class="btn btn-sm" type="button" data-action="add-expense">+ Расход</button>' +
          '<button class="btn btn-sm btn-ghost" type="button" data-action="add-stage">+ Этап</button>' +
        '</div>' +
      '</div>' +
      passwordWarning +
      '<div class="stat-grid">' +
        statCard('Собрано', S.fmtMoney(s.collected, cur), s.donationsCount + ' поступлений') +
        statCard('Потрачено', S.fmtMoney(s.spent, cur), s.expensesCount + ' расходов') +
        statCard('Остаток', S.fmtMoney(s.balance, cur), 'свободные средства', s.balance < 0) +
        statCard('Цель сбора', d.project.goal > 0 ? S.fmtMoney(d.project.goal, cur) : 'не задана', d.project.goal > 0 ? Math.round(s.progress) + '% собрано' : 'укажите в настройках') +
      '</div>' +
      '<div class="admin-grid-2">' +
        '<div class="panel">' +
          '<h3>Последние расходы</h3>' +
          '<p class="panel-sub">Куда ушли деньги</p>' +
          miniList(d.expenses.slice(0, 5), 'expense', cur) +
          '<div style="margin-top:14px"><button class="btn btn-ghost btn-sm" type="button" data-action="go-tab" data-tab="expenses">Все расходы →</button></div>' +
        '</div>' +
        '<div class="panel">' +
          '<h3>Последние поступления</h3>' +
          '<p class="panel-sub">Кто сколько сдал</p>' +
          miniList(d.donations.slice(0, 5), 'donation', cur) +
          '<div style="margin-top:14px"><button class="btn btn-ghost btn-sm" type="button" data-action="go-tab" data-tab="donations">Все поступления →</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="panel" style="margin-top:18px;padding:22px">' +
        '<h3>Ссылка для людей</h3>' +
        '<p class="panel-sub">Отправьте её в чат — пароль не нужен, страница открыта всем.</p>' +
        '<div class="copy-row">' +
          '<input type="text" id="publicLink" readonly value="' + e(publicUrl()) + '">' +
          '<button class="btn btn-ghost" type="button" data-action="copy-link">Копировать</button>' +
        '</div>' +
      '</div>';
  }

  function renderDonations() {
    var d = state.data;
    var cur = d.project.currency;
    var rows = d.donations.map(function (item) {
      return (
        '<tr>' +
          '<td class="date" data-label="Дата">' + S.fmtDate(item.date) + '</td>' +
          '<td data-label="Имя"><b>' + e(item.name || 'Аноним') + '</b></td>' +
          '<td class="desc" data-label="Комментарий">' + (item.note ? e(item.note) : '<span class="muted">—</span>') + '</td>' +
          '<td class="amount" data-label="Сумма">' + e(S.fmtMoney(item.amount, cur)) + '</td>' +
          '<td data-label="Действия"><div class="row-actions">' +
            '<button class="btn-icon" type="button" title="Изменить" data-action="edit-donation" data-id="' + e(item.id) + '">✏️</button>' +
            '<button class="btn-icon danger" type="button" title="Удалить" data-action="delete-donation" data-id="' + e(item.id) + '">🗑</button>' +
          '</div></td>' +
        '</tr>'
      );
    }).join('');

    if (!rows) {
      rows = '<tr><td colspan="5" class="table-empty"><span class="big">🤝</span>Пока нет поступлений. Нажмите «Добавить поступление».</td></tr>';
    }

    content.innerHTML =
      '<div class="admin-title-row">' +
        '<div><h2>Поступления</h2><div class="sub">Всего собрано: ' + e(S.fmtMoney(d.stats.collected, cur)) + '</div></div>' +
        '<div class="actions"><button class="btn btn-sm" type="button" data-action="add-donation">+ Добавить поступление</button></div>' +
      '</div>' +
      '<div class="panel table-card">' +
        '<table class="data responsive">' +
          '<thead><tr><th>Дата</th><th>Имя</th><th>Комментарий</th><th style="text-align:right">Сумма</th><th></th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>';
  }

  function renderExpenses() {
    var d = state.data;
    var cur = d.project.currency;
    var rows = d.expenses.map(function (item) {
      var receipt = item.receipt
        ? '<a href="' + e(item.receipt) + '" target="_blank" rel="noopener"><img src="' + e(item.receipt) + '" alt="Чек" style="width:40px;height:40px;object-fit:cover;border-radius:8px;border:1px solid #e2e8f0"></a>'
        : '<span class="muted">—</span>';
      return (
        '<tr>' +
          '<td class="date" data-label="Дата">' + S.fmtDate(item.date) + '</td>' +
          '<td data-label="Категория"><span class="pill">' + e(item.category) + '</span></td>' +
          '<td class="desc" data-label="На что">' + e(item.title) + (item.note ? '<small>' + e(item.note) + '</small>' : '') + '</td>' +
          '<td class="amount" data-label="Сумма">' + e(S.fmtMoney(item.amount, cur)) + '</td>' +
          '<td data-label="Чек">' + receipt + '</td>' +
          '<td data-label="Действия"><div class="row-actions">' +
            '<button class="btn-icon" type="button" title="Изменить" data-action="edit-expense" data-id="' + e(item.id) + '">✏️</button>' +
            '<button class="btn-icon danger" type="button" title="Удалить" data-action="delete-expense" data-id="' + e(item.id) + '">🗑</button>' +
          '</div></td>' +
        '</tr>'
      );
    }).join('');

    if (!rows) {
      rows = '<tr><td colspan="6" class="table-empty"><span class="big">🧾</span>Пока нет расходов. Нажмите «Добавить расход».</td></tr>';
    }

    content.innerHTML =
      '<div class="admin-title-row">' +
        '<div><h2>Расходы</h2><div class="sub">Всего потрачено: ' + e(S.fmtMoney(d.stats.spent, cur)) + '</div></div>' +
        '<div class="actions"><button class="btn btn-sm" type="button" data-action="add-expense">+ Добавить расход</button></div>' +
      '</div>' +
      '<div class="panel table-card">' +
        '<table class="data responsive">' +
          '<thead><tr><th>Дата</th><th>Категория</th><th>На что</th><th style="text-align:right">Сумма</th><th>Чек</th><th></th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>';
  }

  function renderStages() {
    var d = state.data;
    var rows = d.stages.map(function (item, index) {
      var status = item.status || 'planned';
      return (
        '<tr>' +
          '<td data-label="Порядок"><div class="row-actions" style="justify-content:flex-start">' +
            '<button class="btn-icon" type="button" title="Выше" data-action="move-stage" data-id="' + e(item.id) + '" data-dir="-1"' + (index === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button class="btn-icon" type="button" title="Ниже" data-action="move-stage" data-id="' + e(item.id) + '" data-dir="1"' + (index === d.stages.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '</div></td>' +
          '<td class="desc" data-label="Этап"><b>' + e(item.title) + '</b>' + (item.note ? '<small>' + e(item.note) + '</small>' : '') + '</td>' +
          '<td data-label="Статус"><span class="status-badge ' + e(status) + '">' + S.statusLabel(status) + '</span></td>' +
          '<td data-label="Готовность"><b>' + (Number(item.percent) || 0) + '%</b></td>' +
          '<td data-label="Действия"><div class="row-actions">' +
            '<button class="btn-icon" type="button" title="Изменить" data-action="edit-stage" data-id="' + e(item.id) + '">✏️</button>' +
            '<button class="btn-icon danger" type="button" title="Удалить" data-action="delete-stage" data-id="' + e(item.id) + '">🗑</button>' +
          '</div></td>' +
        '</tr>'
      );
    }).join('');

    if (!rows) {
      rows = '<tr><td colspan="5" class="table-empty"><span class="big">🛠️</span>Этапы ещё не добавлены.</td></tr>';
    }

    content.innerHTML =
      '<div class="admin-title-row">' +
        '<div><h2>Ход работ</h2><div class="sub">Этапы и готовность объекта</div></div>' +
        '<div class="actions"><button class="btn btn-sm" type="button" data-action="add-stage">+ Добавить этап</button></div>' +
      '</div>' +
      '<div class="panel table-card">' +
        '<table class="data responsive">' +
          '<thead><tr><th>Порядок</th><th>Этап</th><th>Статус</th><th>Готовность</th><th></th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>';
  }

  function renderGallery() {
    var d = state.data;
    var rows = d.gallery.map(function (item) {
      return (
        '<tr>' +
          '<td data-label="Фото"><a href="' + e(item.src) + '" target="_blank" rel="noopener"><img src="' + e(item.src) + '" alt="Фото" style="width:64px;height:48px;object-fit:cover;border-radius:8px;border:1px solid #e2e8f0"></a></td>' +
          '<td class="desc" data-label="Подпись">' + (item.caption ? e(item.caption) : '<span class="muted">Без подписи</span>') + '</td>' +
          '<td class="date" data-label="Дата">' + S.fmtDate(item.date) + '</td>' +
          '<td data-label="Действия"><div class="row-actions">' +
            '<button class="btn-icon" type="button" title="Изменить" data-action="edit-photo" data-id="' + e(item.id) + '">✏️</button>' +
            '<button class="btn-icon danger" type="button" title="Удалить" data-action="delete-photo" data-id="' + e(item.id) + '">🗑</button>' +
          '</div></td>' +
        '</tr>'
      );
    }).join('');

    if (!rows) {
      rows = '<tr><td colspan="4" class="table-empty"><span class="big">📸</span>Фотографий пока нет. Добавьте первые кадры со стройки.</td></tr>';
    }

    content.innerHTML =
      '<div class="admin-title-row">' +
        '<div><h2>Фотографии</h2><div class="sub">Показываются на публичной странице в разделе «Фотографии»</div></div>' +
        '<div class="actions"><button class="btn btn-sm" type="button" data-action="add-photo">+ Добавить фото</button></div>' +
      '</div>' +
      '<div class="panel table-card">' +
        '<table class="data responsive">' +
          '<thead><tr><th>Фото</th><th>Подпись</th><th>Дата</th><th></th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>';
  }

  function renderAdminsPanel() {
    var d = state.data;
    var isOwner = d.me.role === 'owner';

    var rows = d.admins.map(function (a) {
      var isMe = a.id === d.me.id;
      var canDelete = isOwner && a.role !== 'owner' && !isMe;
      return (
        '<div class="admin-user-row' + (isMe ? ' is-me' : '') + '">' +
          '<div class="who">' +
            '<b>' + e(a.name || a.username) + (isMe ? ' <span class="tag">это вы</span>' : '') + '</b>' +
            '<small>@' + e(a.username) + ' · ' + (a.role === 'owner' ? 'главный администратор' : 'администратор') +
              ' · вход: ' + e(a.lastLoginAt ? S.fmtDateTime(a.lastLoginAt) : 'ещё не входил') + '</small>' +
          '</div>' +
          (isOwner
            ? '<div class="row-actions">' +
                '<button class="btn btn-ghost btn-sm" type="button" data-action="edit-admin" data-id="' + e(a.id) + '">Изменить</button>' +
                (canDelete ? '<button class="btn btn-danger-ghost btn-sm" type="button" data-action="delete-admin" data-id="' + e(a.id) + '">Удалить</button>' : '') +
              '</div>'
            : '') +
        '</div>'
      );
    }).join('');

    return (
      '<div class="panel settings-block">' +
        '<h3>Администраторы</h3>' +
        '<p class="panel-sub">' +
          (isOwner
            ? 'У каждого администратора свой логин и пароль. Все могут добавлять поступления, расходы, этапы и фото. Управлять списком администраторов можете только вы. Лимит: ' + d.maxAdmins + '.'
            : 'Управлять администраторами может только главный администратор. У вас свой логин и пароль.') +
        '</p>' +
        '<div class="admin-user-list">' + rows + '</div>' +
        (isOwner
          ? '<div class="form-actions" style="margin-top:16px"><button class="btn" type="button" data-action="add-admin">+ Добавить администратора</button></div>'
          : '') +
      '</div>'
    );
  }

  function renderSettings() {
    var d = state.data;
    var p = d.project;
    var link = publicUrl();

    content.innerHTML =
      '<div class="admin-title-row">' +
        '<div><h2>Настройки</h2><div class="sub">Название, цель сбора, пароль и резервные копии</div></div>' +
      '</div>' +

      '<form class="panel settings-block" id="projectForm">' +
        '<h3>Информация о проекте</h3>' +
        '<p class="panel-sub">Эти данные видят все посетители сайта.</p>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="pTitle">Название</label><input type="text" id="pTitle" name="title" value="' + e(p.title) + '" required></div>' +
          '<div class="field"><label for="pGoal">Цель сбора, ' + e(p.currency) + '</label><input type="number" id="pGoal" name="goal" min="0" step="1" value="' + e(p.goal) + '"></div>' +
          '<div class="field span-2"><label for="pSubtitle">Подзаголовок</label><input type="text" id="pSubtitle" name="subtitle" value="' + e(p.subtitle) + '" placeholder="Например: вместе строим место для спорта"></div>' +
          '<div class="field span-2"><label for="pDescription">Описание проекта</label><textarea id="pDescription" name="description" placeholder="Расскажите, для чего собираются деньги">' + e(p.description) + '</textarea></div>' +
          '<div class="field"><label for="pCurrency">Валюта</label><input type="text" id="pCurrency" name="currency" value="' + e(p.currency) + '" placeholder="сом, ₽, $"></div>' +
          '<div class="field"><label for="pAddress">Адрес объекта</label><input type="text" id="pAddress" name="address" value="' + e(p.address) + '" placeholder="Город, улица"></div>' +
          '<div class="field span-2"><label for="pContact">Контакты организаторов</label><input type="text" id="pContact" name="contact" value="' + e(p.contact) + '" placeholder="Телефон, Telegram, Instagram"></div>' +
          '<label class="check-row span-2"><input type="checkbox" name="showDonors"' + (p.showDonors ? ' checked' : '') + '><span><b>Показывать имена жертвователей</b><br><span class="muted small">Если выключить, в публичном списке все имена будут заменены на «Аноним».</span></span></label>' +
        '</div>' +
        '<div class="form-actions"><button class="btn" type="submit">Сохранить настройки</button></div>' +
      '</form>' +

      '<form class="panel settings-block" id="categoriesForm">' +
        '<h3>Категории расходов</h3>' +
        '<p class="panel-sub">По одной на строку. Используются в форме расхода и в диаграмме на сайте.</p>' +
        '<div class="field"><textarea id="categoriesList" name="categories">' + e(d.categories.join('\n')) + '</textarea></div>' +
        '<div class="form-actions"><button class="btn btn-ghost" type="submit">Сохранить категории</button></div>' +
      '</form>' +

      renderAdminsPanel() +

      '<form class="panel settings-block" id="passwordForm">' +
        '<h3>Мой пароль</h3>' +
        '<p class="panel-sub">Пароль для входа в админку под логином <b>@' + e(d.me.username) + '</b>. Публичная страница открыта всем.</p>' +
        '<div class="form-grid">' +
          '<div class="field span-2"><label for="currentPass">Текущий пароль</label><input type="password" id="currentPass" name="current" autocomplete="current-password" required></div>' +
          '<div class="field"><label for="newPass">Новый пароль</label><input type="password" id="newPass" name="next" autocomplete="new-password" minlength="4" required></div>' +
          '<div class="field"><label for="repeatPass">Повторите новый пароль</label><input type="password" id="repeatPass" name="repeat" autocomplete="new-password" minlength="4" required></div>' +
        '</div>' +
        '<div class="form-actions"><button class="btn btn-ghost" type="submit">Сменить пароль</button></div>' +
      '</form>' +

      '<div class="panel settings-block">' +
        '<h3>Резервная копия</h3>' +
        '<p class="panel-sub">Скачайте данные на компьютер, чтобы не потерять их. Импорт заменит все текущие записи данными из файла.</p>' +
        '<div class="form-actions" style="margin-top:0;justify-content:flex-start">' +
          '<button class="btn btn-ghost" type="button" data-action="cloud-export">Скачать JSON</button>' +
          '<label class="btn btn-ghost" style="cursor:pointer">Загрузить JSON<input type="file" id="importFile" accept="application/json,.json" style="display:none"></label>' +
        '</div>' +
        '<p class="hint" style="margin-top:10px">Импорт не меняет администраторов и их пароли.</p>' +
      '</div>' +

      '<div class="panel settings-block danger-zone">' +
        '<h3>Очистить все записи</h3>' +
        '<p class="panel-sub">Удалятся все поступления, расходы и фотографии. Название проекта и настройки сохранятся. Действие необратимо.</p>' +
        '<div class="form-actions" style="margin-top:0"><button class="btn btn-danger-ghost" type="button" data-action="reset-data">Очистить записи</button></div>' +
      '</div>' +

      '<div class="panel settings-block">' +
        '<h3>Публичная ссылка</h3>' +
        '<p class="panel-sub">Можно отправлять людям — доступ без пароля.</p>' +
        '<div class="copy-row"><input type="text" id="publicLink" readonly value="' + e(link) + '"><button class="btn btn-ghost" type="button" data-action="copy-link">Копировать</button></div>' +
      '</div>';

    document.getElementById('projectForm').addEventListener('submit', async function (event) {
      event.preventDefault();
      var form = event.currentTarget;
      try {
        await api('/api/admin/project', {
          method: 'PUT',
          body: {
            title: form.elements.title.value,
            subtitle: form.elements.subtitle.value,
            description: form.elements.description.value,
            goal: Number(form.elements.goal.value) || 0,
            currency: form.elements.currency.value,
            address: form.elements.address.value,
            contact: form.elements.contact.value,
            showDonors: form.elements.showDonors.checked,
          },
        });
        await reload();
        S.toast('Настройки сохранены');
      } catch (err) {
        S.toast(err.message, true);
      }
    });

    document.getElementById('categoriesForm').addEventListener('submit', async function (event) {
      event.preventDefault();
      var value = document.getElementById('categoriesList').value;
      var categories = value.split(/\n|,/).map(function (c) { return c.trim(); }).filter(Boolean);
      try {
        await api('/api/admin/categories', { method: 'PUT', body: { categories: categories } });
        await reload();
        S.toast('Категории сохранены');
      } catch (err) {
        S.toast(err.message, true);
      }
    });

    document.getElementById('passwordForm').addEventListener('submit', async function (event) {
      event.preventDefault();
      var form = event.currentTarget;
      var current = form.elements.current.value;
      var next = form.elements.next.value;
      var repeat = form.elements.repeat.value;
      if (next !== repeat) return S.toast('Новые пароли не совпадают', true);
      if (next.length < 4) return S.toast('Пароль должен быть не короче 4 символов', true);
      try {
        await api('/api/admin/password', { method: 'POST', body: { current: current, next: next } });
        form.reset();
        S.toast('Пароль изменён');
      } catch (err) {
        S.toast(err.message, true);
      }
    });

    document.getElementById('importFile').addEventListener('change', async function (event) {
      var input = event.currentTarget;
      var file = input.files && input.files[0];
      if (!file) return;
      try {
        var text = await file.text();
        var parsed = JSON.parse(text);
        if (!window.confirm('Заменить все текущие данные данными из файла? Это действие нельзя отменить.')) {
          input.value = '';
          return;
        }
        await api('/api/admin/import', { method: 'POST', body: parsed });
        await reload();
        S.toast('Данные загружены из файла');
      } catch (err) {
        S.toast(err.message || 'Не удалось прочитать файл', true);
      } finally {
        input.value = '';
      }
    });
  }

  // -------------------------------------------------------------------------
  // Формы записей
  // -------------------------------------------------------------------------

  function donationForm(item) {
    var cur = state.data.project.currency;
    openModal({
      title: item ? 'Изменить поступление' : 'Новое поступление',
      subtitle: 'Кто, когда и сколько сдал в общую кассу',
      fields: [
        { name: 'date', label: 'Дата', type: 'date', value: item ? item.date : todayLocal(), required: true },
        { name: 'amount', label: 'Сумма, ' + cur, type: 'number', min: '0.01', step: '0.01', value: item ? item.amount : '', required: true },
        { name: 'name', label: 'Имя', type: 'text', value: item ? item.name : '', placeholder: 'Например: Айбек' },
        { name: 'note', label: 'Комментарий', type: 'textarea', value: item ? item.note : '', span: true, placeholder: 'Необязательно' },
      ],
      onSubmit: async function (values) {
        if (item) await api('/api/admin/donations/' + item.id, { method: 'PUT', body: values });
        else await api('/api/admin/donations', { method: 'POST', body: values });
        await reload();
        S.toast(item ? 'Поступление обновлено' : 'Поступление добавлено');
      },
    });
  }

  function expenseForm(item) {
    var d = state.data;
    var cur = d.project.currency;
    var categories = d.categories.slice();
    if (item && item.category && categories.indexOf(item.category) === -1) categories.push(item.category);

    openModal({
      title: item ? 'Изменить расход' : 'Новый расход',
      subtitle: 'На что потратили деньги',
      fields: [
        { name: 'date', label: 'Дата', type: 'date', value: item ? item.date : todayLocal(), required: true },
        { name: 'amount', label: 'Сумма, ' + cur, type: 'number', min: '0.01', step: '0.01', value: item ? item.amount : '', required: true },
        { name: 'category', label: 'Категория', type: 'select', options: categories, value: item ? item.category : categories[0] },
        { name: 'title', label: 'На что потрачено', type: 'text', value: item ? item.title : '', placeholder: 'Например: цемент, 40 мешков', required: true },
        { name: 'note', label: 'Комментарий', type: 'textarea', value: item ? item.note : '', span: true, placeholder: 'Необязательно: поставщик, номер чека и т.п.' },
        { name: 'receipt', label: 'Фото чека', type: 'image', value: item ? item.receipt : '', span: true, hint: 'Необязательно. Фото автоматически сожмётся.' },
      ],
      onSubmit: async function (values) {
        if (item) await api('/api/admin/expenses/' + item.id, { method: 'PUT', body: values });
        else await api('/api/admin/expenses', { method: 'POST', body: values });
        await reload();
        S.toast(item ? 'Расход обновлён' : 'Расход добавлен');
      },
    });
  }

  function stageForm(item) {
    openModal({
      title: item ? 'Изменить этап' : 'Новый этап',
      subtitle: 'Что делается и на сколько готово',
      fields: [
        { name: 'title', label: 'Название этапа', type: 'text', value: item ? item.title : '', placeholder: 'Например: Заливка фундамента', required: true, span: true },
        {
          name: 'status',
          label: 'Статус',
          type: 'select',
          options: [
            { value: 'planned', label: 'Запланировано' },
            { value: 'active', label: 'В работе' },
            { value: 'done', label: 'Готово' },
          ],
          value: item ? item.status : 'planned',
        },
        { name: 'percent', label: 'Готовность, %', type: 'number', min: '0', max: '100', step: '1', value: item ? item.percent : 0 },
        { name: 'note', label: 'Комментарий', type: 'textarea', value: item ? item.note : '', span: true, placeholder: 'Необязательно: что именно сделано' },
      ],
      onSubmit: async function (values) {
        values.percent = Number(values.percent) || 0;
        if (values.status === 'done') values.percent = 100;
        if (item) await api('/api/admin/stages/' + item.id, { method: 'PUT', body: values });
        else await api('/api/admin/stages', { method: 'POST', body: values });
        await reload();
        S.toast(item ? 'Этап обновлён' : 'Этап добавлен');
      },
    });
  }

  function galleryForm(item) {
    openModal({
      title: item ? 'Изменить фотографию' : 'Новая фотография',
      subtitle: item ? 'Можно заменить фото и подпись' : 'Добавьте кадр со стройки',
      fields: [
        { name: 'src', label: 'Фотография', type: 'image', value: item ? item.src : '', span: true, hint: item ? 'Оставьте пустым, чтобы не менять фото.' : 'Выберите фото с телефона или компьютера.' },
        { name: 'caption', label: 'Подпись', type: 'text', value: item ? item.caption : '', span: true, placeholder: 'Например: залили фундамент' },
        { name: 'date', label: 'Дата', type: 'date', value: item ? item.date : todayLocal(), required: true },
      ],
      onSubmit: async function (values) {
        if (!values.src) throw new Error('Выберите фотографию');
        if (item) await api('/api/admin/gallery/' + item.id, { method: 'PUT', body: values });
        else await api('/api/admin/gallery', { method: 'POST', body: values });
        await reload();
        S.toast(item ? 'Фотография обновлена' : 'Фотография добавлена');
      },
    });
  }

  function deleteItem(collection, id, label) {
    if (!window.confirm('Удалить «' + label + '»? Это действие нельзя отменить.')) return;
    api('/api/admin/' + collection + '/' + id, { method: 'DELETE' })
      .then(function () { return reload(); })
      .then(function () { S.toast('Запись удалена'); })
      .catch(function (err) { S.toast(err.message, true); });
  }

  function findItem(collection, id) {
    var list = state.data[collection] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function moveStage(id, direction) {
    var stages = state.data.stages.slice();
    var index = stages.findIndex(function (s) { return s.id === id; });
    var target = index + direction;
    if (index === -1 || target < 0 || target >= stages.length) return;
    var tmp = stages[index];
    stages[index] = stages[target];
    stages[target] = tmp;
    api('/api/admin/stages/reorder', {
      method: 'POST',
      body: { ids: stages.map(function (s) { return s.id; }) },
    })
      .then(function () { return reload(); })
      .catch(function (err) { S.toast(err.message, true); });
  }

  function adminForm(item) {
    var d = state.data;
    var isNew = !item;
    var isSelf = item && item.id === d.me.id;

    openModal({
      title: isNew ? 'Новый администратор' : 'Изменить администратора',
      subtitle: isNew
        ? 'Человек сможет входить в админку со своим логином и паролем'
        : isSelf
          ? 'Вы меняете свою учётную запись'
          : 'Имя, логин и пароль администратора',
      submitText: isNew ? 'Добавить' : 'Сохранить',
      fields: [
        { name: 'name', label: 'Имя', type: 'text', value: item ? item.name : '', placeholder: 'Например: Айбек (прораб)', span: true },
        { name: 'username', label: 'Логин', type: 'text', value: item ? item.username : '', placeholder: 'например: aibek', required: true, hint: 'Буквы, цифры, точка, дефис или подчёркивание. Логин не зависит от регистра.' },
        { name: 'password', label: isNew ? 'Пароль' : 'Новый пароль', type: 'password', value: '', required: isNew, hint: isNew ? 'Минимум 4 символа. Скажите его администратору.' : 'Оставьте пустым, чтобы не менять пароль.' },
      ],
      onSubmit: async function (values) {
        var body = { name: values.name, username: values.username };
        if (values.password) body.password = values.password;
        if (isNew) {
          if (!values.password) throw new Error('Задайте пароль');
          await api('/api/admin/admins', { method: 'POST', body: body });
        } else {
          await api('/api/admin/admins/' + item.id, { method: 'PUT', body: body });
        }
        await reload();
        S.toast(isNew ? 'Администратор добавлен' : 'Администратор обновлён');
      },
    });
  }

  function deleteAdmin(item) {
    if (!window.confirm('Удалить администратора «' + (item.name || item.username) + '»? Он больше не сможет войти.')) return;
    api('/api/admin/admins/' + item.id, { method: 'DELETE' })
      .then(function () { return reload(); })
      .then(function () { S.toast('Администратор удалён'); })
      .catch(function (err) { S.toast(err.message, true); });
  }

  // -------------------------------------------------------------------------
  // Действия
  // -------------------------------------------------------------------------

  document.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    var id = btn.getAttribute('data-id');

    if (action === 'add-donation') return donationForm(null);
    if (action === 'add-expense') return expenseForm(null);
    if (action === 'add-stage') return stageForm(null);
    if (action === 'add-photo') return galleryForm(null);
    if (action === 'add-admin') return adminForm(null);

    if (action === 'edit-admin') {
      var a1 = (state.data.admins || []).filter(function (a) { return a.id === id; })[0];
      if (a1) adminForm(a1);
      return;
    }
    if (action === 'delete-admin') {
      var a2 = (state.data.admins || []).filter(function (a) { return a.id === id; })[0];
      if (a2) deleteAdmin(a2);
      return;
    }

    if (action === 'edit-donation') { var d1 = findItem('donations', id); if (d1) donationForm(d1); return; }
    if (action === 'edit-expense') { var d2 = findItem('expenses', id); if (d2) expenseForm(d2); return; }
    if (action === 'edit-stage') { var d3 = findItem('stages', id); if (d3) stageForm(d3); return; }
    if (action === 'edit-photo') { var d4 = findItem('gallery', id); if (d4) galleryForm(d4); return; }

    if (action === 'delete-donation') { var d5 = findItem('donations', id); if (d5) deleteItem('donations', id, d5.name || 'поступление'); return; }
    if (action === 'delete-expense') { var d6 = findItem('expenses', id); if (d6) deleteItem('expenses', id, d6.title); return; }
    if (action === 'delete-stage') { var d7 = findItem('stages', id); if (d7) deleteItem('stages', id, d7.title); return; }
    if (action === 'delete-photo') { var d8 = findItem('gallery', id); if (d8) deleteItem('gallery', id, d8.caption || 'фотографию'); return; }

    if (action === 'move-stage') return moveStage(id, Number(btn.getAttribute('data-dir')) || 0);

    if (action === 'go-tab') {
      state.tab = btn.getAttribute('data-tab');
      render();
      window.scrollTo({ top: 0 });
      return;
    }

    if (action === 'cloud-export') {
      try { window.SZCloud.exportData(); } catch (err) { S.toast(err.message, true); }
      return;
    }

    if (action === 'copy-link') {
      var input = document.getElementById('publicLink');
      if (!input) return;
      var text = input.value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          S.toast('Ссылка скопирована');
        }).catch(function () {
          input.select();
          document.execCommand('copy');
          S.toast('Ссылка скопирована');
        });
      } else {
        input.select();
        document.execCommand('copy');
        S.toast('Ссылка скопирована');
      }
      return;
    }

    if (action === 'reset-data') {
      openModal({
        title: 'Очистить все записи',
        subtitle: 'Будут удалены все поступления, расходы и фотографии. Это действие нельзя отменить.',
        submitText: 'Очистить',
        fields: [
          { name: 'confirm', label: 'Введите слово УДАЛИТЬ для подтверждения', type: 'text', value: '', required: true, span: true, placeholder: 'УДАЛИТЬ' },
        ],
        onSubmit: async function (values) {
          await api('/api/admin/reset', { method: 'POST', body: { confirm: values.confirm } });
          await reload();
          S.toast('Все записи очищены');
        },
      });
      return;
    }
  });

  // -------------------------------------------------------------------------
  // Вкладки, вход, запуск
  // -------------------------------------------------------------------------

  document.getElementById('tabs').addEventListener('click', function (event) {
    var btn = event.target.closest('.tab-btn');
    if (!btn) return;
    state.tab = btn.getAttribute('data-tab');
    render();
  });

  document.getElementById('loginForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    var username = document.getElementById('loginUsername').value.trim();
    var password = document.getElementById('loginPassword').value;
    var errorEl = document.getElementById('loginError');
    var button = document.getElementById('loginBtn');
    errorEl.textContent = '';
    button.disabled = true;
    button.textContent = 'Вход…';

    try {
      await window.SZCloud.login(username, password);
      document.getElementById('loginPassword').value = '';
      state.data = await api('/api/admin/data');
      showApp();
      render();
    } catch (err) {
      errorEl.textContent = err.message || 'Не удалось войти. Проверьте соединение.';
    } finally {
      button.disabled = false;
      button.textContent = 'Войти';
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async function () {
    try { window.SZCloud.logout(); } catch (err) { /* ignore */ }
    state.data = null;
    showLogin();
  });

  async function init() {
    if (!window.SZCloud.getToken()) {
      window.SZCloud.showGate();
      return;
    }
    try {
      var session = await window.SZCloud.session();
      if (!session.authed) {
        showLogin();
        return;
      }
      state.data = await api('/api/admin/data');
      showApp();
      render();
    } catch (err) {
      document.getElementById('boot').hidden = true;
      document.getElementById('loginPage').hidden = false;
      document.getElementById('loginError').textContent = err.message || 'Не удалось загрузить данные сайта. Обновите страницу.';
    }
  }

  init();
})();

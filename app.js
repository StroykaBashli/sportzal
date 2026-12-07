/* Публичная страница отчёта */
(function () {
  'use strict';

  var S = window.SZ;
  var data = null;
  var activeCategory = 'all';
  var refreshTimer = null;

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function setHtml(id, html) {
    var el = document.getElementById(id);
    if (el) el.innerHTML = html;
  }

  async function load() {
    try {
      var res = await fetch(window.SZCloud.dataUrl(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      data = window.SZCloud.publicData(await res.json());
      if (!data.stats) data = window.SZCloud.publicPayload(window.SZCloud.normalizeDb(data));
      render();
    } catch (err) {
      console.error('Не удалось загрузить данные:', err);
      setText('heroUpdated', 'нет связи с сервером');
      setHtml(
        'expenseRows',
        '<tr><td colspan="5" class="table-empty"><span class="big">⚠️</span>Не удалось загрузить данные. Обновите страницу позже.</td></tr>'
      );
      setHtml(
        'donationRows',
        '<tr><td colspan="4" class="table-empty"><span class="big">⚠️</span>Не удалось загрузить данные. Обновите страницу позже.</td></tr>'
      );
    }
  }

  function render() {
    if (!data) return;
    var p = data.project;
    var s = data.stats;
    var cur = p.currency || '';

    document.title = p.title + ' — отчёт о строительстве';
    setText('headerTitle', p.title);
    setText('footerTitle', p.title);
    setText('heroTitle', p.title);
    setText(
      'heroSubtitle',
      p.subtitle || 'Открытый отчёт: сколько собрано, куда потрачено и что уже сделано.'
    );
    setText('heroUpdated', 'обновлено ' + S.relTime(s.lastUpdated));

    setText('statCollected', S.fmtMoney(s.collected, cur));
    setText('statSpent', S.fmtMoney(s.spent, cur));
    setText('statBalance', S.fmtMoney(s.balance, cur));
    var balanceCard = document.getElementById('balanceCard');
    if (balanceCard) balanceCard.classList.toggle('negative', s.balance < 0);

    // Цель сбора
    var goalBlock = document.getElementById('goalBlock');
    if (p.goal > 0) {
      goalBlock.hidden = false;
      setText('goalValue', S.fmtMoney(p.goal, cur));
      setText('goalPercent', Math.round(s.progress) + '%');
      var bar = document.getElementById('goalBar');
      requestAnimationFrame(function () {
        bar.style.width = Math.min(100, s.progress) + '%';
      });
    } else {
      goalBlock.hidden = true;
    }

    // О проекте
    var about = document.getElementById('about');
    if (p.description) {
      about.hidden = false;
      setText('aboutText', p.description);
      var meta = [];
      if (p.address) meta.push('📍 ' + p.address);
      if (p.contact) meta.push('✉️ ' + p.contact);
      setText('aboutMeta', meta.join('   ·   '));
    } else {
      about.hidden = true;
    }

    renderProgress();
    renderExpenses();
    renderDonations();
    renderGallery();

    setText('footerContact', p.contact ? 'Связаться с организаторами: ' + p.contact : '');
    setText('footerUpdated', S.fmtDateTime(s.lastUpdated));
  }

  function renderProgress() {
    var stages = data.stages || [];
    var done = stages.filter(function (st) { return st.status === 'done'; }).length;
    var total = stages.length;
    var sum = stages.reduce(function (acc, st) { return acc + (Number(st.percent) || 0); }, 0);
    var avg = total ? Math.round(sum / total) : 0;

    setText('progressPercent', avg + '%');
    setText('progressTotal', total ? done + ' из ' + total + ' этапов' : 'Нет этапов');
    setText(
      'progressLabel',
      total && done === total ? 'Объект готов' : 'Готовность объекта'
    );
    setText(
      'progressHint',
      total
        ? done + ' из ' + total + ' этапов завершено. Средняя готовность — ' + avg + '%'
        : 'Этапы работ будут появляться по мере продвижения стройки.'
    );
    var bar = document.getElementById('progressBar');
    requestAnimationFrame(function () {
      bar.style.width = avg + '%';
    });

    var timeline = document.getElementById('timeline');
    if (!total) {
      timeline.innerHTML =
        '<div class="panel table-empty"><span class="big">🗓️</span>Этапы работ ещё не добавлены</div>';
      return;
    }

    timeline.innerHTML = stages
      .map(function (st) {
        var status = st.status || 'planned';
        return (
          '<div class="stage ' + S.esc(status) + '">' +
            '<div class="stage-icon">' + S.statusIcon(status) + '</div>' +
            '<div class="stage-body">' +
              '<div class="stage-title">' + S.esc(st.title) + '</div>' +
              (st.note ? '<div class="stage-note">' + S.esc(st.note) + '</div>' : '') +
              '<div class="stage-bar"><i style="width:' + (Number(st.percent) || 0) + '%"></i></div>' +
            '</div>' +
            '<div class="stage-right">' +
              '<span class="status-badge ' + S.esc(status) + '">' + S.statusLabel(status) + '</span>' +
              '<span class="stage-percent">' + (Number(st.percent) || 0) + '%</span>' +
            '</div>' +
          '</div>'
        );
      })
      .join('');
  }

  function renderExpenses() {
    var expenses = data.expenses || [];
    var cur = data.project.currency || '';
    var total = data.stats.spent;

    setText('expensesTotal', S.fmtMoney(total, cur));

    // Сводка и диаграмма
    var summary = document.getElementById('expenseSummary');
    if (!expenses.length) {
      summary.hidden = true;
      setHtml(
        'expenseRows',
        '<tr><td colspan="5" class="table-empty"><span class="big">🧾</span>Пока нет ни одной записи о расходах.<br>Как только появятся траты, они будут опубликованы здесь.</td></tr>'
      );
      setHtml('expenseFilters', '');
      return;
    }
    summary.hidden = false;

    var categories = data.stats.byCategory || [];
    var segments = [];
    var cursor = 0;
    categories.forEach(function (cat, i) {
      var pct = total > 0 ? (cat.amount / total) * 100 : 0;
      var from = cursor;
      var to = cursor + pct;
      cursor = to;
      segments.push(S.color(i) + ' ' + from.toFixed(2) + '% ' + to.toFixed(2) + '%');
    });
    var donut = document.getElementById('donut');
    donut.style.background = 'conic-gradient(' + segments.join(', ') + ')';
    setText('donutTotal', S.fmtCompact(total) + (cur ? ' ' + cur : ''));

    setHtml(
      'legend',
      categories
        .map(function (cat, i) {
          var pct = total > 0 ? Math.round((cat.amount / total) * 100) : 0;
          return (
            '<div class="legend-row">' +
              '<span class="legend-dot" style="background:' + S.color(i) + '"></span>' +
              '<span class="legend-name">' + S.esc(cat.name) + '</span>' +
              '<span class="legend-val">' + S.fmtMoney(cat.amount, cur) + '</span>' +
              '<span class="legend-pct">' + pct + '%</span>' +
            '</div>'
          );
        })
        .join('')
    );

    var max = categories.reduce(function (m, c) { return Math.max(m, c.amount); }, 0);
    setHtml(
      'categoryBars',
      categories
        .map(function (cat, i) {
          var width = max > 0 ? Math.max(2, (cat.amount / max) * 100) : 0;
          return (
            '<div class="category-bar-row">' +
              '<div class="top"><span>' + S.esc(cat.name) + '</span><b>' + S.fmtMoney(cat.amount, cur) + '</b></div>' +
              '<div class="bar"><i style="width:' + width + '%;background:' + S.color(i) + '"></i></div>' +
            '</div>'
          );
        })
        .join('')
    );

    // Фильтры
    var used = [];
    expenses.forEach(function (e) {
      if (used.indexOf(e.category) === -1) used.push(e.category);
    });
    var filters = ['<button class="chip' + (activeCategory === 'all' ? ' active' : '') + '" data-cat="all">Все</button>'];
    used.forEach(function (cat) {
      filters.push(
        '<button class="chip' + (activeCategory === cat ? ' active' : '') + '" data-cat="' + S.esc(cat) + '">' + S.esc(cat) + '</button>'
      );
    });
    setHtml('expenseFilters', filters.join(''));

    renderExpenseRows();
  }

  function renderExpenseRows() {
    var expenses = data.expenses || [];
    var cur = data.project.currency || '';
    var list =
      activeCategory === 'all'
        ? expenses
        : expenses.filter(function (e) { return e.category === activeCategory; });

    if (!list.length) {
      setHtml(
        'expenseRows',
        '<tr><td colspan="5" class="table-empty"><span class="big">🔍</span>В этой категории пока нет расходов</td></tr>'
      );
      return;
    }

    setHtml(
      'expenseRows',
      list
        .map(function (e) {
          var receipt = e.receipt
            ? '<button class="receipt-thumb" data-src="' + S.esc(e.receipt) + '" data-caption="' + S.esc(e.title) + '" title="Открыть чек"><img src="' + S.esc(e.receipt) + '" alt="Чек: ' + S.esc(e.title) + '" loading="lazy"></button>'
            : '<span class="receipt-none">—</span>';
          return (
            '<tr>' +
              '<td class="date" data-label="Дата">' + S.fmtDate(e.date) + '</td>' +
              '<td data-label="Категория"><span class="pill">' + S.esc(e.category) + '</span></td>' +
              '<td class="desc" data-label="На что">' + S.esc(e.title) +
                (e.note ? '<small>' + S.esc(e.note) + '</small>' : '') +
              '</td>' +
              '<td class="amount" data-label="Сумма">' + S.fmtMoney(e.amount, cur) + '</td>' +
              '<td data-label="Чек">' + receipt + '</td>' +
            '</tr>'
          );
        })
        .join('')
    );
  }

  function renderDonations() {
    var donations = data.donations || [];
    var cur = data.project.currency || '';

    setText('donationsTotal', S.fmtMoney(data.stats.collected, cur));
    setText(
      'donationsHint',
      data.project.showDonors
        ? 'Все поступления в общую кассу (' + donations.length + ')'
        : 'Имена жертвователей скрыты администратором (' + donations.length + ' поступлений)'
    );

    if (!donations.length) {
      setHtml(
        'donationRows',
        '<tr><td colspan="4" class="table-empty"><span class="big">🤝</span>Пока нет записей о поступлениях.</td></tr>'
      );
      return;
    }

    setHtml(
      'donationRows',
      donations
        .map(function (d) {
          return (
            '<tr>' +
              '<td class="date" data-label="Дата">' + S.fmtDate(d.date) + '</td>' +
              '<td data-label="Имя"><b>' + S.esc(d.name || 'Аноним') + '</b></td>' +
              '<td class="desc" data-label="Комментарий">' + (d.note ? S.esc(d.note) : '<span class="muted">—</span>') + '</td>' +
              '<td class="amount" data-label="Сумма">' + S.fmtMoney(d.amount, cur) + '</td>' +
            '</tr>'
          );
        })
        .join('')
    );
  }

  function renderGallery() {
    var gallery = data.gallery || [];
    var section = document.getElementById('gallery');
    if (!gallery.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    setText('galleryCount', gallery.length + ' фото');
    setHtml(
      'galleryGrid',
      gallery
        .map(function (g) {
          return (
            '<figure class="gallery-item" data-src="' + S.esc(g.src) + '" data-caption="' + S.esc(g.caption || '') + '">' +
              '<img src="' + S.esc(g.src) + '" alt="' + S.esc(g.caption || 'Фото со стройки') + '" loading="lazy">' +
              (g.caption ? '<figcaption>' + S.esc(g.caption) + '</figcaption>' : '') +
            '</figure>'
          );
        })
        .join('')
    );
  }

  // ------------------------------ светобокс -------------------------------

  function openLightbox(src, caption) {
    if (!src) return;
    var box = document.getElementById('lightbox');
    document.getElementById('lightboxImg').src = src;
    document.getElementById('lightboxCaption').textContent = caption || '';
    box.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    document.getElementById('lightbox').hidden = true;
    document.getElementById('lightboxImg').src = '';
    document.body.style.overflow = '';
  }

  document.addEventListener('click', function (event) {
    var target = event.target.closest('[data-src]');
    if (target) {
      openLightbox(target.getAttribute('data-src'), target.getAttribute('data-caption'));
      return;
    }
    if (event.target.id === 'lightbox' || event.target.id === 'lightboxClose') closeLightbox();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeLightbox();
  });

  document.getElementById('expenseFilters').addEventListener('click', function (event) {
    var chip = event.target.closest('.chip');
    if (!chip) return;
    activeCategory = chip.getAttribute('data-cat');
    document.querySelectorAll('#expenseFilters .chip').forEach(function (el) {
      el.classList.toggle('active', el === chip);
    });
    renderExpenseRows();
  });

  // ------------------------------- запуск ---------------------------------

  load();
  refreshTimer = setInterval(load, 60000);
  window.addEventListener('beforeunload', function () {
    if (refreshTimer) clearInterval(refreshTimer);
  });
})();

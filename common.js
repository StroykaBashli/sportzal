/* Общие функции для публичной страницы и админки */
(function () {
  'use strict';

  var MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  var PALETTE = ['#0f766e', '#f59e0b', '#2563eb', '#7c3aed', '#e11d48', '#65a30d', '#ea580c', '#0891b2', '#9333ea', '#475569'];

  function number(n) {
    var v = Number(n);
    return Number.isFinite(v) ? v : 0;
  }

  function fmtMoney(n, currency) {
    var v = Math.round(number(n));
    return new Intl.NumberFormat('ru-RU').format(v) + (currency ? ' ' + currency : '');
  }

  function fmtCompact(n) {
    var v = Number(n) || 0;
    if (Math.abs(v) >= 1000000) return (v / 1000000).toFixed(v % 1000000 === 0 ? 0 : 1).replace('.', ',') + ' млн';
    if (Math.abs(v) >= 10000) return (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1).replace('.', ',') + ' тыс.';
    return new Intl.NumberFormat('ru-RU').format(Math.round(v));
  }

  function fmtDate(value) {
    if (!value) return '—';
    var parts = String(value).slice(0, 10).split('-');
    if (parts.length !== 3) return String(value);
    var d = Number(parts[2]);
    var m = Number(parts[1]) - 1;
    var y = parts[0];
    if (!MONTHS[m] || !d) return String(value);
    return d + ' ' + MONTHS[m] + ' ' + y;
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    var hh = String(date.getHours()).padStart(2, '0');
    var mm = String(date.getMinutes()).padStart(2, '0');
    return fmtDate(iso) + ', ' + hh + ':' + mm;
  }

  function relTime(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    var diff = Date.now() - date.getTime();
    var day = 24 * 60 * 60 * 1000;
    if (diff < 60 * 1000) return 'только что';
    if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' мин назад';
    if (diff < day) return Math.floor(diff / 3600000) + ' ч назад';
    if (diff < 2 * day) return 'вчера';
    if (diff < 7 * day) return Math.floor(diff / day) + ' дн назад';
    return fmtDate(iso);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function color(index) {
    return PALETTE[index % PALETTE.length];
  }

  function $(id) {
    return document.getElementById(id);
  }

  function toast(message, isError) {
    var node = document.getElementById('toast');
    if (!node) {
      node = document.createElement('div');
      node.id = 'toast';
      node.className = 'toast';
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(node._timer);
    node._timer = setTimeout(function () {
      node.className = 'toast' + (isError ? ' error' : '');
    }, 3200);
  }

  function statusLabel(status) {
    if (status === 'done') return 'Готово';
    if (status === 'active') return 'В работе';
    return 'Запланировано';
  }

  function statusIcon(status) {
    if (status === 'done') return '✓';
    if (status === 'active') return '⚒';
    return '•';
  }

  window.SZ = {
    fmtMoney: fmtMoney,
    fmtCompact: fmtCompact,
    fmtDate: fmtDate,
    fmtDateTime: fmtDateTime,
    relTime: relTime,
    esc: esc,
    color: color,
    $: $,
    toast: toast,
    statusLabel: statusLabel,
    statusIcon: statusIcon,
    number: number,
  };
})();

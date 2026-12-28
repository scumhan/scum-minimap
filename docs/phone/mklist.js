// 手机上「标点列表」的分组与排序（纯函数，不碰 DOM）。
//
// 手机屏幕小，八百个点摊在地图上就是一片糊 —— 但人想找的往往是
// 「我上次打的那个家」「队友标的危险」，靠拖地图翻不出来。
// 所以给一份列表：按类型分组，组内按离自己远近排，点一条飞过去。
//
// 这里只算「怎么分组、怎么排、每条显示什么」。渲染在 phone.js。
// 标点类型表也只在这里一份 —— phone.js 打点时挑类型用的就是它，
// 跟电脑端 renderer/config.js 的类型对得上，认不出的归 custom。
(function (root) {
  'use strict';

  // 仍然只在底部放原来的八个快捷打点按钮。列表则识别电脑端的全部类型。
  var QUICK = [
    ['custom', '★ 收藏'],
    ['danger', '💀 危险'],
    ['loot', '📦 物资'],
    ['vehicle', '⚑ 载具'],
    ['base', '🏠 据点'],
    ['home', '⌂ 家'],
    ['med', '🏥 医疗'],
    ['target', '🎯 目标']
  ];

  var TYPES = QUICK.concat([
    ['fuel', '⛽ 加油站'],
    ['shop', '🛒 商店'],
    ['heli', '🚁 直升机'],
    ['boat', '⛵ 船'],
    ['weapon', '🔫 武器'],
    ['ammo', '💣 弹药'],
    ['food', '🍖 食物'],
    ['water', '💧 水源'],
    ['tool', '🔧 工具'],
    ['key', '🔑 钥匙'],
    ['bunker', '🚪 地堡'],
    ['camp', '🏕️ 营地'],
    ['hunt', '🐗 猎物'],
    ['trap', '⚠️ 陷阱'],
    ['crate', '🎁 空投']
  ]);

  var LABEL = Object.create(null);
  for (var i = 0; i < TYPES.length; i++) LABEL[TYPES[i][0]] = TYPES[i][1];

  // 类型名要跟着手机页语言走。没加载 pi18n 时原样返回，纯函数照旧能测
  function tr(s) { return (typeof root.T === 'function') ? root.T(s) : s; }

  function labelOf(t) {
    return tr(LABEL[t] || LABEL.custom);
  }

  // 桌面 phMapPt 发地图像素。旧桌面帧不含校准值，沿用默认地图的厘米/像素。
  function mapScale(frame) {
    var cm = Number(frame && frame.cmPerPx);
    return isFinite(cm) && cm > 0 ? cm : 149.8365;
  }

  function validPoint(p) {
    return !!p && validCoord(p.gx) && validCoord(p.gy);
  }

  function validCoord(n) {
    return (typeof n === 'number' || (typeof n === 'string' && n.trim() !== '')) && isFinite(n);
  }

  // 不传单位时仍支持直接用游戏厘米坐标。缺坐标不能显示为就在脚下。
  function distM(m, me, cmPerUnit) {
    if (!validPoint(m) || !validPoint(me)) return null;
    var dx = Number(m.gx) - Number(me.gx);
    var dy = Number(m.gy) - Number(me.gy);
    var d = Math.sqrt(dx * dx + dy * dy) * (cmPerUnit == null ? 1 : cmPerUnit) / 100;
    return isFinite(d) && d >= 0 ? d : null;
  }

  function fmtDist(d) {
    if (d === null || d === undefined || !isFinite(d)) return '';
    if (d < 1000) return Math.round(d) + ' m';
    return (d / 1000).toFixed(1) + ' km';
  }

  // 分组：按 TYPES 的顺序出，空组不出现；组内按距离从近到远，
  // 取不到距离的排最后（按名字），免得一屏全是空距离
  function group(mk, me, cmPerUnit) {
    var arr = Array.isArray(mk) ? mk : [];
    var buckets = {};
    for (var i = 0; i < TYPES.length; i++) buckets[TYPES[i][0]] = [];

    for (var j = 0; j < arr.length; j++) {
      var m = arr[j];
      if (!validPoint(m)) continue;
      var gx = Number(m.gx), gy = Number(m.gy);
      var t = LABEL[m.t] ? m.t : 'custom';
      var d = distM(m, me, cmPerUnit);
      buckets[t].push({
        i: m.i, n: String(m.n || '').trim(), gx: gx, gy: gy, t: t, d: d, ds: fmtDist(d)
      });
    }

    var out = [];
    for (var k = 0; k < TYPES.length; k++) {
      var key = TYPES[k][0];
      var list = buckets[key];
      if (!list.length) continue;
      list.sort(function (a, b) {
        if (a.d === null && b.d === null) {
          // 都不知道远近时，有名字的排前面 —— 找东西靠的是名字，空白条帮不上忙
          var an = a.n, bn = b.n;
          if (!an && bn) return 1;
          if (an && !bn) return -1;
          return an.localeCompare(bn);
        }
        if (a.d === null) return 1;
        if (b.d === null) return -1;
        return a.d - b.d;
      });
      var label = tr(TYPES[k][1]);
      // 搜索结果使用完整列表的组内序号，避免筛出「物资 7」后变成「物资 1」。
      for (var z = 0; z < list.length; z++) {
        list[z].title = titleOf(list[z], z);
        list[z].search = fold(list[z].title);
      }
      out.push({ t: key, label: label, items: list });
    }
    return out;
  }

  function fold(s) {
    return String(s || '').normalize('NFKC').trim().toLowerCase();
  }

  // 只过滤已排好序的分组。输入期间不重算距离，类型条件与文字条件同时生效。
  function filter(groups, text, type) {
    var q = fold(text);
    var out = [];
    (groups || []).forEach(function (g) {
      if (type && type !== g.t) return;
      var items = !q || fold(g.label).indexOf(q) >= 0 ? g.items : g.items.filter(function (it) {
        return it.search.indexOf(q) >= 0;
      });
      if (items.length) out.push({ t: g.t, label: g.label, items: items });
    });
    return out;
  }

  // top 为分组第一行相对滚动视口顶部的位置。上下多留三行给快速滑动。
  function visibleRows(count, top, height, step) {
    var start = Math.max(0, Math.floor(-top / step) - 3);
    var end = Math.min(count, Math.ceil((height - top) / step) + 3);
    return end > start ? [start, end] : [0, 0];
  }

  // 一条显示成什么：有名字用名字，没名字用「类型名 + 组内序号」
  function titleOf(item, idx) {
    var n = String((item && item.n) || '').trim();
    if (n) return n;
    return labelOf(item && item.t) + ' ' + ((Number(idx) || 0) + 1);
  }

  var ML = {
    TYPES: TYPES, QUICK: QUICK, labelOf: labelOf, distM: distM, fmtDist: fmtDist,
    group: group, titleOf: titleOf, filter: filter, mapScale: mapScale, visibleRows: visibleRows
  };
  if (typeof module === 'object' && module.exports) module.exports = ML;
  root.ML = ML;
})(typeof window !== 'undefined' ? window : globalThis);

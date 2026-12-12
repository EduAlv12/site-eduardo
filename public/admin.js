// Administração: decide a tela por /api/admin/status e gerencia
// perfil e cards. Renderização com textContent (sem innerHTML com
// conteúdo do banco).
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var cards = [];

  function show(view) {
    ["view-setup", "view-login", "view-panel"].forEach(function (id) {
      $(id).hidden = id !== view;
    });
    $("loading").hidden = true;
  }

  function setMsg(el, text, ok) {
    el.textContent = text || "";
    el.className = "msg" + (text ? (ok ? " ok" : " error") : "");
  }

  async function api(path, options) {
    var res = await fetch(path, Object.assign({
      headers: { "Content-Type": "application/json" },
    }, options || {}));
    var data = null;
    try { data = await res.json(); } catch (e) { /* sem corpo JSON */ }
    if (!res.ok) throw new Error((data && data.error) || ("Erro " + res.status));
    return data;
  }

  // Contador da bio: mostra o limite (2000) enquanto ele digita, para o
  // salvamento nunca ser recusado por tamanho sem ele perceber.
  var BIO_MAX = 2000;
  function updateBioCount() {
    var el = $("bio-count");
    if (!el) return;
    var n = $("profile-bio").value.length;
    el.textContent = n + "/" + BIO_MAX + " caracteres";
    el.classList.toggle("over", n > BIO_MAX);
  }

  function fillProfile(profile) {
    $("profile-name").value = profile.name || "";
    $("profile-bio").value = profile.bio || "";
    $("profile-city").value = profile.city || "";
    $("profile-instagram").value = profile.instagram || "";
    $("profile-whatsapp").value = profile.whatsapp || "";
    $("profile-photo").value = profile.photo_url || "";
    updateBioCount();
  }

  function renderCards() {
    var list = $("cards-list");
    list.replaceChildren();
    $("cards-empty").hidden = cards.length > 0;
    cards.forEach(function (card, index) {
      var li = document.createElement("li");

      var title = document.createElement("div");
      title.className = "row-title";
      title.textContent = (card.emoji ? card.emoji + " " : "") + card.title;
      if (!card.visible) {
        var badge = document.createElement("span");
        badge.className = "hidden-badge";
        badge.textContent = "oculto";
        title.appendChild(badge);
      }
      li.appendChild(title);

      var meta = document.createElement("div");
      meta.className = "row-meta";
      meta.textContent = card.type + (card.text ? " — " + card.text : "");
      li.appendChild(meta);

      var actions = document.createElement("div");
      actions.className = "row-actions";

      var btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "small ghost";
      btnEdit.textContent = "Editar";
      btnEdit.addEventListener("click", function () { startEdit(card); });
      actions.appendChild(btnEdit);

      var btnUp = document.createElement("button");
      btnUp.type = "button";
      btnUp.className = "small ghost";
      btnUp.textContent = "Subir";
      btnUp.disabled = index === 0;
      btnUp.addEventListener("click", function () { moveCard(index, -1); });
      actions.appendChild(btnUp);

      var btnDown = document.createElement("button");
      btnDown.type = "button";
      btnDown.className = "small ghost";
      btnDown.textContent = "Descer";
      btnDown.disabled = index === cards.length - 1;
      btnDown.addEventListener("click", function () { moveCard(index, 1); });
      actions.appendChild(btnDown);

      var btnVis = document.createElement("button");
      btnVis.type = "button";
      btnVis.className = "small ghost";
      btnVis.textContent = card.visible ? "Ocultar" : "Mostrar";
      btnVis.addEventListener("click", function () { toggleVisible(card); });
      actions.appendChild(btnVis);

      var btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "small danger";
      btnDel.textContent = "Apagar";
      btnDel.addEventListener("click", function () { deleteCard(card); });
      actions.appendChild(btnDel);

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  async function loadContent() {
    var data = await api("/api/admin/content");
    cards = Array.isArray(data.cards) ? data.cards : [];
    fillProfile(data.profile || {});
    renderCards();
    show("view-panel");
  }

  async function moveCard(index, delta) {
    var next = cards.slice();
    var target = index + delta;
    if (target < 0 || target >= next.length) return;
    var tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    try {
      await api("/api/admin/cards/reorder", {
        method: "POST",
        body: JSON.stringify({ ids: next.map(function (c) { return c.id; }) }),
      });
      cards = next;
      renderCards();
    } catch (e) {
      setMsg($("card-msg"), e.message, false);
    }
  }

  async function toggleVisible(card) {
    try {
      var data = await api("/api/admin/cards/" + card.id, {
        method: "PUT",
        body: JSON.stringify({ visible: !card.visible }),
      });
      var i = cards.findIndex(function (c) { return c.id === card.id; });
      if (i >= 0 && data.card) cards[i] = data.card;
      renderCards();
    } catch (e) {
      setMsg($("card-msg"), e.message, false);
    }
  }

  async function deleteCard(card) {
    if (!window.confirm('Apagar o card "' + card.title + '"?')) return;
    try {
      await api("/api/admin/cards/" + card.id, { method: "DELETE" });
      cards = cards.filter(function (c) { return c.id !== card.id; });
      renderCards();
      setMsg($("card-msg"), "Card apagado.", true);
    } catch (e) {
      setMsg($("card-msg"), e.message, false);
    }
  }

  function startEdit(card) {
    $("card-id").value = String(card.id);
    $("card-title").value = card.title || "";
    $("card-text").value = card.text || "";
    $("card-emoji").value = card.emoji || "";
    $("card-type").value = card.type || "servico";
    $("card-link-url").value = card.link_url || "";
    $("card-link-label").value = card.link_label || "";
    $("card-visible").checked = Boolean(card.visible);
    $("card-form-title").textContent = "Editar card";
    $("card-submit").textContent = "Salvar alterações";
    $("card-cancel").hidden = false;
    $("card-title").focus();
  }

  function resetCardForm() {
    $("form-card").reset();
    $("card-id").value = "";
    $("card-visible").checked = true;
    $("card-form-title").textContent = "Adicionar card";
    $("card-submit").textContent = "Adicionar card";
    $("card-cancel").hidden = true;
  }

  $("profile-bio").addEventListener("input", updateBioCount);

  $("form-setup").addEventListener("submit", async function (e) {
    e.preventDefault();
    var pw = $("setup-password").value;
    var cf = $("setup-confirm").value;
    if (pw.length < 8) return setMsg($("setup-msg"), "A senha deve ter no mínimo 8 caracteres.", false);
    if (pw !== cf) return setMsg($("setup-msg"), "As senhas não conferem.", false);
    try {
      await api("/api/admin/setup", {
        method: "POST",
        body: JSON.stringify({ password: pw, confirm: cf }),
      });
      await loadContent();
    } catch (err) {
      setMsg($("setup-msg"), err.message, false);
    }
  });

  $("form-login").addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ password: $("login-password").value }),
      });
      $("login-password").value = "";
      await loadContent();
    } catch (err) {
      setMsg($("login-msg"), err.message, false);
    }
  });

  $("form-profile").addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      await api("/api/admin/profile", {
        method: "PUT",
        body: JSON.stringify({
          name: $("profile-name").value,
          bio: $("profile-bio").value,
          city: $("profile-city").value,
          instagram: $("profile-instagram").value,
          whatsapp: $("profile-whatsapp").value,
          photo_url: $("profile-photo").value,
        }),
      });
      setMsg($("profile-msg"), "Perfil salvo.", true);
    } catch (err) {
      setMsg($("profile-msg"), err.message, false);
    }
  });

  $("form-card").addEventListener("submit", async function (e) {
    e.preventDefault();
    var id = $("card-id").value;
    var payload = {
      title: $("card-title").value,
      text: $("card-text").value,
      emoji: $("card-emoji").value,
      type: $("card-type").value,
      link_url: $("card-link-url").value,
      link_label: $("card-link-label").value,
      visible: $("card-visible").checked,
    };
    try {
      var data;
      if (id) {
        data = await api("/api/admin/cards/" + id, { method: "PUT", body: JSON.stringify(payload) });
        var i = cards.findIndex(function (c) { return c.id === Number(id); });
        if (i >= 0 && data.card) cards[i] = data.card;
        setMsg($("card-msg"), "Card atualizado.", true);
      } else {
        data = await api("/api/admin/cards", { method: "POST", body: JSON.stringify(payload) });
        if (data.card) cards.push(data.card);
        setMsg($("card-msg"), "Card adicionado.", true);
      }
      resetCardForm();
      renderCards();
    } catch (err) {
      setMsg($("card-msg"), err.message, false);
    }
  });

  $("card-cancel").addEventListener("click", function () {
    resetCardForm();
    setMsg($("card-msg"), "", true);
  });

  $("btn-logout").addEventListener("click", async function () {
    try { await api("/api/admin/logout", { method: "POST" }); } catch (e) { /* segue para o login */ }
    show("view-login");
  });

  api("/api/admin/status")
    .then(function (status) {
      if (status.authenticated) return loadContent();
      show(status.hasPassword ? "view-login" : "view-setup");
    })
    .catch(function () {
      $("loading").textContent = "Não foi possível carregar a administração. Verifique a conexão e recarregue a página.";
    });
})();

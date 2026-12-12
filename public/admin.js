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
    $("profile-hours").value = profile.hours || "";
    $("profile-instagram").value = profile.instagram || "";
    $("profile-whatsapp").value = profile.whatsapp || "";
    $("profile-photo").value = profile.photo_url || "";
    updateBioCount();
  }

  function fillSettings(settings) {
    if (!settings) return;
    $("settings-show-how").checked = settings.show_how_it_works !== false;
    $("settings-show-faq").checked = settings.show_faq !== false;
    $("settings-show-testimonials").checked = settings.show_testimonials !== false;
    $("settings-sound-default").checked = settings.sound_default !== false;
    $("settings-quote-template").value = settings.quote_template || "";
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
    fillSettings(data.settings || null);
    renderCards();
    stepsMgr.setItems(Array.isArray(data.steps) ? data.steps : []);
    faqsMgr.setItems(Array.isArray(data.faqs) ? data.faqs : []);
    testimonialsMgr.setItems(Array.isArray(data.testimonials) ? data.testimonials : []);
    show("view-panel");
  }

  // Gerenciador genérico das listas do admin (passos, FAQs, depoimentos),
  // com o mesmo comportamento dos cards: editar, subir/descer, mostrar/
  // ocultar e apagar, com mensagens de erro visíveis em caso de falha.
  function createManager(cfg) {
    var items = [];
    var msgEl = $(cfg.msgId);

    function render() {
      var list = $(cfg.listId);
      list.replaceChildren();
      $(cfg.emptyId).hidden = items.length > 0;
      items.forEach(function (item, index) {
        var li = document.createElement("li");

        var title = document.createElement("div");
        title.className = "row-title";
        title.textContent = cfg.titleOf(item);
        if (!item.visible) {
          var badge = document.createElement("span");
          badge.className = "hidden-badge";
          badge.textContent = "oculto";
          title.appendChild(badge);
        }
        li.appendChild(title);

        var meta = document.createElement("div");
        meta.className = "row-meta";
        meta.textContent = cfg.metaOf(item);
        li.appendChild(meta);

        var actions = document.createElement("div");
        actions.className = "row-actions";

        var btnEdit = document.createElement("button");
        btnEdit.type = "button";
        btnEdit.className = "small ghost";
        btnEdit.textContent = "Editar";
        btnEdit.addEventListener("click", function () { startEdit(item); });
        actions.appendChild(btnEdit);

        var btnUp = document.createElement("button");
        btnUp.type = "button";
        btnUp.className = "small ghost";
        btnUp.textContent = "Subir";
        btnUp.disabled = index === 0;
        btnUp.addEventListener("click", function () { move(index, -1); });
        actions.appendChild(btnUp);

        var btnDown = document.createElement("button");
        btnDown.type = "button";
        btnDown.className = "small ghost";
        btnDown.textContent = "Descer";
        btnDown.disabled = index === items.length - 1;
        btnDown.addEventListener("click", function () { move(index, 1); });
        actions.appendChild(btnDown);

        var btnVis = document.createElement("button");
        btnVis.type = "button";
        btnVis.className = "small ghost";
        btnVis.textContent = item.visible ? "Ocultar" : "Mostrar";
        btnVis.addEventListener("click", function () { toggleVisible(item); });
        actions.appendChild(btnVis);

        var btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "small danger";
        btnDel.textContent = "Apagar";
        btnDel.addEventListener("click", function () { deleteItem(item); });
        actions.appendChild(btnDel);

        li.appendChild(actions);
        list.appendChild(li);
      });
    }

    async function move(index, delta) {
      var next = items.slice();
      var target = index + delta;
      if (target < 0 || target >= next.length) return;
      var tmp = next[index];
      next[index] = next[target];
      next[target] = tmp;
      try {
        await api("/api/admin/" + cfg.endpoint + "/reorder", {
          method: "POST",
          body: JSON.stringify({ ids: next.map(function (it) { return it.id; }) }),
        });
        items = next;
        render();
      } catch (e) {
        setMsg(msgEl, e.message, false);
      }
    }

    async function toggleVisible(item) {
      try {
        var data = await api("/api/admin/" + cfg.endpoint + "/" + item.id, {
          method: "PUT",
          body: JSON.stringify({ visible: !item.visible }),
        });
        var i = items.findIndex(function (it) { return it.id === item.id; });
        if (i >= 0 && data[cfg.responseKey]) items[i] = data[cfg.responseKey];
        render();
      } catch (e) {
        setMsg(msgEl, e.message, false);
      }
    }

    async function deleteItem(item) {
      if (!window.confirm('Apagar "' + cfg.titleOf(item) + '"?')) return;
      try {
        await api("/api/admin/" + cfg.endpoint + "/" + item.id, { method: "DELETE" });
        items = items.filter(function (it) { return it.id !== item.id; });
        render();
        setMsg(msgEl, cfg.singularLabel + " apagado.", true);
      } catch (e) {
        setMsg(msgEl, e.message, false);
      }
    }

    function startEdit(item) {
      cfg.fillForm(item);
      $(cfg.formTitleId).textContent = "Editar " + cfg.singularLabel.toLowerCase();
      $(cfg.submitId).textContent = "Salvar alterações";
      $(cfg.cancelId).hidden = false;
      var first = document.getElementById(cfg.firstFieldId);
      if (first) first.focus();
    }

    function resetForm() {
      $(cfg.formId).reset();
      $(cfg.idFieldId).value = "";
      $(cfg.visibleFieldId).checked = true;
      $(cfg.formTitleId).textContent = "Adicionar " + cfg.singularLabel.toLowerCase();
      $(cfg.submitId).textContent = "Adicionar " + cfg.singularLabel.toLowerCase();
      $(cfg.cancelId).hidden = true;
    }

    $(cfg.formId).addEventListener("submit", async function (e) {
      e.preventDefault();
      var id = $(cfg.idFieldId).value;
      var payload = cfg.readForm();
      try {
        var data;
        if (id) {
          data = await api("/api/admin/" + cfg.endpoint + "/" + id, { method: "PUT", body: JSON.stringify(payload) });
          var i = items.findIndex(function (it) { return it.id === Number(id); });
          if (i >= 0 && data[cfg.responseKey]) items[i] = data[cfg.responseKey];
          setMsg(msgEl, cfg.singularLabel + " atualizado.", true);
        } else {
          data = await api("/api/admin/" + cfg.endpoint, { method: "POST", body: JSON.stringify(payload) });
          if (data[cfg.responseKey]) items.push(data[cfg.responseKey]);
          setMsg(msgEl, cfg.singularLabel + " adicionado.", true);
        }
        resetForm();
        render();
      } catch (err) {
        setMsg(msgEl, err.message, false);
      }
    });

    $(cfg.cancelId).addEventListener("click", function () {
      resetForm();
      setMsg(msgEl, "", true);
    });

    return {
      setItems: function (next) { items = next; render(); },
    };
  }

  var stepsMgr = createManager({
    endpoint: "steps",
    responseKey: "step",
    singularLabel: "Passo",
    listId: "steps-list",
    emptyId: "steps-empty",
    msgId: "step-msg",
    formId: "form-step",
    idFieldId: "step-id",
    visibleFieldId: "step-visible",
    formTitleId: "step-form-title",
    submitId: "step-submit",
    cancelId: "step-cancel",
    firstFieldId: "step-title",
    titleOf: function (it) { return it.title; },
    metaOf: function (it) { return it.text || ""; },
    fillForm: function (it) {
      $("step-id").value = String(it.id);
      $("step-title").value = it.title || "";
      $("step-text").value = it.text || "";
      $("step-visible").checked = Boolean(it.visible);
    },
    readForm: function () {
      return {
        title: $("step-title").value,
        text: $("step-text").value,
        visible: $("step-visible").checked,
      };
    },
  });

  var faqsMgr = createManager({
    endpoint: "faqs",
    responseKey: "faq",
    singularLabel: "Pergunta",
    listId: "faqs-list",
    emptyId: "faqs-empty",
    msgId: "faq-msg",
    formId: "form-faq",
    idFieldId: "faq-id",
    visibleFieldId: "faq-visible",
    formTitleId: "faq-form-title",
    submitId: "faq-submit",
    cancelId: "faq-cancel",
    firstFieldId: "faq-question",
    titleOf: function (it) { return it.question; },
    metaOf: function (it) { return it.answer || ""; },
    fillForm: function (it) {
      $("faq-id").value = String(it.id);
      $("faq-question").value = it.question || "";
      $("faq-answer").value = it.answer || "";
      $("faq-visible").checked = Boolean(it.visible);
    },
    readForm: function () {
      return {
        question: $("faq-question").value,
        answer: $("faq-answer").value,
        visible: $("faq-visible").checked,
      };
    },
  });

  var testimonialsMgr = createManager({
    endpoint: "testimonials",
    responseKey: "testimonial",
    singularLabel: "Depoimento",
    listId: "testimonials-list",
    emptyId: "testimonials-empty",
    msgId: "testimonial-msg",
    formId: "form-testimonial",
    idFieldId: "testimonial-id",
    visibleFieldId: "testimonial-visible",
    formTitleId: "testimonial-form-title",
    submitId: "testimonial-submit",
    cancelId: "testimonial-cancel",
    firstFieldId: "testimonial-name",
    titleOf: function (it) { return it.name ? it.name + " — " + it.text : it.text; },
    metaOf: function (it) { return it.name ? it.text : ""; },
    fillForm: function (it) {
      $("testimonial-id").value = String(it.id);
      $("testimonial-name").value = it.name || "";
      $("testimonial-text").value = it.text || "";
      $("testimonial-visible").checked = Boolean(it.visible);
    },
    readForm: function () {
      return {
        name: $("testimonial-name").value,
        text: $("testimonial-text").value,
        visible: $("testimonial-visible").checked,
      };
    },
  });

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
          hours: $("profile-hours").value,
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

  $("form-settings").addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      var data = await api("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          show_how_it_works: $("settings-show-how").checked,
          show_faq: $("settings-show-faq").checked,
          show_testimonials: $("settings-show-testimonials").checked,
          sound_default: $("settings-sound-default").checked,
          quote_template: $("settings-quote-template").value,
        }),
      });
      fillSettings(data.settings || null);
      setMsg($("settings-msg"), "Opções salvas.", true);
    } catch (err) {
      setMsg($("settings-msg"), err.message, false);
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

// Página pública: busca /api/site e renderiza com textContent
// (nunca innerHTML com conteúdo do banco) para não permitir XSS.
(function () {
  "use strict";

  function instagramUrl(value) {
    var v = value.trim();
    if (/^https?:\/\//i.test(v)) return v;
    var h = v.replace(/^@/, "").replace(/^instagram\.com\//i, "").replace(/\/+$/, "");
    return "https://instagram.com/" + encodeURIComponent(h);
  }

  function whatsappUrl(value) {
    var v = value.trim();
    if (/^https?:\/\//i.test(v)) return v;
    var digits = v.replace(/\D/g, "");
    return "https://wa.me/" + digits;
  }

  function socialButton(label, href) {
    var a = document.createElement("a");
    a.className = "btn";
    a.textContent = label;
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  function renderCard(card) {
    var article = document.createElement("article");
    article.className = "card";
    if (card.emoji) {
      var emoji = document.createElement("div");
      emoji.className = "card-emoji";
      emoji.textContent = card.emoji;
      article.appendChild(emoji);
    }
    var title = document.createElement("h3");
    title.textContent = card.title;
    article.appendChild(title);
    if (card.text) {
      var text = document.createElement("p");
      text.textContent = card.text;
      article.appendChild(text);
    }
    if (card.link_url) {
      var link = document.createElement("a");
      link.className = "card-link";
      link.textContent = card.link_label || "Saiba mais";
      link.href = card.link_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      article.appendChild(link);
    }
    return article;
  }

  async function load() {
    var res = await fetch("/api/site");
    if (!res.ok) throw new Error("Falha ao carregar o site.");
    var data = await res.json();
    var profile = data.profile || {};
    var cards = Array.isArray(data.cards) ? data.cards : [];

    var nameEl = document.getElementById("name");
    nameEl.textContent = profile.name || "Eduardo Alves";
    document.title = (profile.name || "Eduardo Alves") + " — Desbloqueio e Limpeza de Eletrônicos";
    document.getElementById("bio").textContent = profile.bio || "";
    document.getElementById("city").textContent = profile.city || "";
    document.getElementById("footer-name").textContent = profile.name || "Eduardo Alves";

    var photo = document.getElementById("photo");
    var avatar = document.getElementById("avatar");
    if (profile.photo_url) {
      photo.src = profile.photo_url;
      photo.hidden = false;
      avatar.hidden = true;
    } else {
      photo.hidden = true;
      avatar.hidden = false;
      var initials = (profile.name || "EA")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(function (w) { return w[0]; })
        .join("")
        .toUpperCase();
      avatar.textContent = initials || "EA";
    }

    var social = document.getElementById("social");
    social.replaceChildren();
    if (profile.instagram) {
      social.appendChild(socialButton("Instagram", instagramUrl(profile.instagram)));
    }
    if (profile.whatsapp) {
      social.appendChild(socialButton("WhatsApp", whatsappUrl(profile.whatsapp)));
    }

    var list = document.getElementById("cards");
    list.replaceChildren();
    cards.forEach(function (card) {
      list.appendChild(renderCard(card));
    });
    document.getElementById("cards-empty").hidden = cards.length > 0;
  }

  load().catch(function () {
    document.getElementById("cards-empty").hidden = false;
    document.getElementById("cards-empty").textContent =
      "Não foi possível carregar o conteúdo agora. Tente novamente mais tarde.";
  });
})();

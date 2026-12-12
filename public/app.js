// Página pública: busca /api/site e renderiza com textContent
// (nunca innerHTML com conteúdo do banco) para não permitir XSS.
(function () {
  "use strict";

  var SOUND_KEY = "site-eduardo-sound";
  var soundOn = true;
  var audioCtx = null;
  var soundInitDone = false;

  // Som suave de clique, sintetizado via WebAudio (sem arquivos).
  // AudioContext só é criado na primeira interação do usuário.
  function playClick() {
    if (!soundOn) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") {
        var resume = audioCtx.resume();
        if (resume && resume.catch) resume.catch(function () { /* sem som */ });
      }
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = 700;
      gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.08);
    } catch (e) {
      // Sem áudio disponível: a página segue normal, em silêncio.
    }
  }

  function updateSoundButton() {
    var btn = document.getElementById("sound-toggle");
    btn.textContent = soundOn ? "🔊" : "🔇";
    btn.setAttribute("aria-label", soundOn ? "Silenciar sons" : "Ativar sons");
    btn.title = soundOn ? "Silenciar sons" : "Ativar sons";
  }

  function setSound(on, save) {
    soundOn = on;
    if (save) {
      try { window.localStorage.setItem(SOUND_KEY, on ? "on" : "off"); } catch (e) { /* sem localStorage */ }
    }
    updateSoundButton();
  }

  function initSound(defaultOn) {
    var saved = null;
    try { saved = window.localStorage.getItem(SOUND_KEY); } catch (e) { /* sem localStorage */ }
    setSound(saved === "on" ? true : saved === "off" ? false : defaultOn, false);
    if (soundInitDone) return;
    soundInitDone = true;
    document.getElementById("sound-toggle").addEventListener("click", function () {
      setSound(!soundOn, true);
      playClick();
    });
    // Clique/toque em botões, links, cards e no abrir/fechar do FAQ.
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (t && t.closest && t.closest("button, a, .card, summary")) playClick();
    });
  }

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

  function quoteUrl(whatsapp, template, serviceTitle) {
    var msg = template || "Olá, Eduardo! Quero um orçamento de {servico}.";
    if (msg.indexOf("{servico}") !== -1) {
      msg = msg.split("{servico}").join(serviceTitle);
    } else {
      msg = msg + " " + serviceTitle;
    }
    var base = whatsappUrl(whatsapp);
    var sep = base.indexOf("?") !== -1 ? "&" : "?";
    return base + sep + "text=" + encodeURIComponent(msg);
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

  function renderCard(card, whatsapp, template, index) {
    var article = document.createElement("article");
    article.className = "card";
    article.style.animationDelay = (index * 0.06) + "s";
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
    if (card.type === "servico" && whatsapp) {
      var quote = document.createElement("a");
      quote.className = "btn quote-btn";
      quote.textContent = "Pedir orçamento";
      quote.href = quoteUrl(whatsapp, template, card.title);
      quote.target = "_blank";
      quote.rel = "noopener noreferrer";
      article.appendChild(quote);
    }
    return article;
  }

  function renderStep(step, index) {
    var li = document.createElement("li");
    li.className = "step-item";
    li.style.animationDelay = (index * 0.06) + "s";
    var num = document.createElement("span");
    num.className = "step-number";
    num.textContent = String(index + 1);
    li.appendChild(num);
    var title = document.createElement("h3");
    title.textContent = step.title;
    li.appendChild(title);
    if (step.text) {
      var text = document.createElement("p");
      text.textContent = step.text;
      li.appendChild(text);
    }
    return li;
  }

  function renderFaq(faq, index) {
    var details = document.createElement("details");
    details.className = "faq-item";
    details.style.animationDelay = (index * 0.05) + "s";
    var summary = document.createElement("summary");
    summary.textContent = faq.question;
    details.appendChild(summary);
    if (faq.answer) {
      var answer = document.createElement("p");
      answer.textContent = faq.answer;
      details.appendChild(answer);
    }
    return details;
  }

  function renderTestimonial(t, index) {
    var quote = document.createElement("blockquote");
    quote.className = "testimonial";
    quote.style.animationDelay = (index * 0.06) + "s";
    var text = document.createElement("p");
    text.textContent = "“" + t.text + "”";
    quote.appendChild(text);
    if (t.name) {
      var footer = document.createElement("footer");
      footer.textContent = t.name;
      quote.appendChild(footer);
    }
    return quote;
  }

  async function load() {
    var res = await fetch("/api/site");
    if (!res.ok) throw new Error("Falha ao carregar o site.");
    var data = await res.json();
    var profile = data.profile || {};
    var cards = Array.isArray(data.cards) ? data.cards : [];
    var steps = Array.isArray(data.steps) ? data.steps : [];
    var faqs = Array.isArray(data.faqs) ? data.faqs : [];
    var testimonials = Array.isArray(data.testimonials) ? data.testimonials : [];
    var settings = data.settings || {};
    var template = settings.quote_template || "Olá, Eduardo! Quero um orçamento de {servico}.";

    initSound(settings.sound_default !== false);

    var nameEl = document.getElementById("name");
    nameEl.textContent = profile.name || "Eduardo Alves";
    document.title = (profile.name || "Eduardo Alves") + " — Desbloqueio e Limpeza de Eletrônicos";
    document.getElementById("bio").textContent = profile.bio || "";
    document.getElementById("city").textContent = profile.city || "";
    document.getElementById("footer-name").textContent = profile.name || "Eduardo Alves";

    var hoursEl = document.getElementById("hours");
    if (profile.hours) {
      hoursEl.textContent = profile.hours;
      hoursEl.hidden = false;
    } else {
      hoursEl.hidden = true;
    }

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

    // Botão flutuante de WhatsApp, só quando há WhatsApp preenchido.
    var floatBtn = document.getElementById("whatsapp-float");
    if (profile.whatsapp) {
      floatBtn.href = whatsappUrl(profile.whatsapp);
      floatBtn.hidden = false;
    } else {
      floatBtn.hidden = true;
    }

    var list = document.getElementById("cards");
    list.replaceChildren();
    cards.forEach(function (card, i) {
      list.appendChild(renderCard(card, profile.whatsapp, template, i));
    });
    document.getElementById("cards-empty").hidden = cards.length > 0;

    var howSection = document.getElementById("section-how");
    var stepsList = document.getElementById("steps");
    stepsList.replaceChildren();
    if (settings.show_how_it_works !== false && steps.length > 0) {
      steps.forEach(function (s, i) { stepsList.appendChild(renderStep(s, i)); });
      howSection.hidden = false;
    } else {
      howSection.hidden = true;
    }

    var faqSection = document.getElementById("section-faq");
    var faqList = document.getElementById("faq-list");
    faqList.replaceChildren();
    if (settings.show_faq !== false && faqs.length > 0) {
      faqs.forEach(function (f, i) { faqList.appendChild(renderFaq(f, i)); });
      faqSection.hidden = false;
    } else {
      faqSection.hidden = true;
    }

    var testiSection = document.getElementById("section-testimonials");
    var testiList = document.getElementById("testimonials");
    testiList.replaceChildren();
    if (settings.show_testimonials !== false && testimonials.length > 0) {
      testimonials.forEach(function (t, i) { testiList.appendChild(renderTestimonial(t, i)); });
      testiSection.hidden = false;
    } else {
      testiSection.hidden = true;
    }
  }

  // Som padrão antes mesmo de /api/site responder: ligado, até a
  // preferência salva ou o padrão do servidor dizer o contrário.
  initSound(true);

  load().catch(function () {
    document.getElementById("cards-empty").hidden = false;
    document.getElementById("cards-empty").textContent =
      "Não foi possível carregar o conteúdo agora. Tente novamente mais tarde.";
  });
})();

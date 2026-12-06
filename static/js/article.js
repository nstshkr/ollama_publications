document.addEventListener("DOMContentLoaded", () => {
    // Получаем данные из скрытого блока
    const articleDataEl = document.getElementById('article-data');
    const currentArticleId = articleDataEl ? articleDataEl.dataset.id : "";
    
    let currentArticleKeywords = [];
    try {
      if (articleDataEl && articleDataEl.dataset.keywords) {
        currentArticleKeywords = JSON.parse(articleDataEl.dataset.keywords);
      }
    } catch(e) {
      console.error("Ошибка чтения ключевых слов", e);
    }
  
    // --- 1. ЛОГИКА РЕЙТИНГА (ЗВЕЗДОЧКИ) ---
    const ratingContainer = document.getElementById('rating-container');
    const ratingText = document.getElementById('rating-text');
    
    if (ratingContainer) {
      let ratings = JSON.parse(workspaceStorage.getItem('article_ratings')) || {};
      let currentRating = ratings[currentArticleId] || 0;
      let hoverRating = 0;
  
      function renderRating() {
        ratingContainer.innerHTML = '';
        const starsToFill = hoverRating > 0 ? hoverRating : currentRating;
  
        for (let i = 1; i <= 10; i++) {
          const star = document.createElement('i');
          star.className = `bi ${i <= starsToFill ? 'bi-star-fill' : 'bi-star'} fs-3 text-warning`;
          star.style.cursor = 'pointer';
          star.style.transition = 'transform 0.1s';
          
          star.onmouseover = () => { hoverRating = i; renderRating(); };
          star.onmouseout = () => { hoverRating = 0; renderRating(); };
          
          star.onclick = () => {
            currentRating = i;
            ratings[currentArticleId] = currentRating;
            workspaceStorage.setItem('article_ratings', JSON.stringify(ratings));
            hoverRating = 0;
            renderRating();
            ratingText.innerHTML = `Спасибо! Вы поставили <b>${currentRating} из 10</b> баллов.`;
          };
          
          ratingContainer.appendChild(star);
        }
        
        if (currentRating > 0 && hoverRating === 0) {
          ratingText.innerHTML = `Ваша оценка: <b>${currentRating} из 10</b> баллов.`;
        } else if (hoverRating === 0 && currentRating === 0) {
          ratingText.innerHTML = "Нажмите на звезду, чтобы поставить оценку от 1 до 10";
        }
      }
      renderRating();
    }
    
    // --- 2. ЛОГИКА РЕКОМЕНДАЦИЙ ---
    const recGrid = document.getElementById('recommendations-grid');
    const noRecs = document.getElementById('no-recommendations');
  
    function calculateSimilarity(kw1, kw2) {
      if (!kw1 || !kw2 || kw1.length === 0 || kw2.length === 0) return 0;
      const set1 = new Set(kw1.map(k => k.toLowerCase().trim()));
      const set2 = new Set(kw2.map(k => k.toLowerCase().trim()));
      let intersection = 0;
      for (let k of set1) if (set2.has(k)) intersection++;
      const minLength = Math.min(set1.size, set2.size);
      return intersection / minLength;
    }
  
    async function loadRecommendations() {
      if (!currentArticleKeywords || currentArticleKeywords.length === 0) {
        if(noRecs) noRecs.classList.remove('d-none');
        return;
      }
  
      try {
        const res = await fetch('/api/articles');
        const data = await res.json();
        const allArticles = data.items;
        const recommended = [];
  
        allArticles.forEach(article => {
          if (String(article.sheet_row) === String(currentArticleId)) return;
          const similarity = calculateSimilarity(currentArticleKeywords, article.keywords);
          if (similarity >= 0.65) recommended.push({ ...article, similarity });
        });
  
        recommended.sort((a, b) => b.similarity - a.similarity);
        const topRecommendations = recommended.slice(0, 3);
  
        if (topRecommendations.length === 0) {
          if(noRecs) noRecs.classList.remove('d-none');
          return;
        }
  
        recGrid.innerHTML = topRecommendations.map(article => {
          const matchPercent = Math.round(article.similarity * 100);
          const keywords = (article.keywords || []).slice(0, 3)
            .map(k => `<span class="badge keyword-badge">${escapeHtml(k)}</span>`).join(' ');
  
          return `
            <div class="col-md-4">
              <div class="card h-100 border-0 shadow-sm post-card">
                <div class="card-body d-flex flex-column p-3">
                  <div class="d-flex justify-content-between mb-2">
                    <span class="badge bg-success-subtle text-success border border-success-subtle" style="font-size: 0.7rem;">
                      ${matchPercent}% совпадение
                    </span>
                  </div>
                  <h3 class="h6 card-title fw-bold mb-2">${escapeHtml(article.topic || "Без названия")}</h3>
                  <div class="mb-3">${keywords}</div>
                  <a href="/article/${article.sheet_row}" class="btn btn-sm btn-outline-primary rounded-pill mt-auto stretched-link">
                    Читать <i class="bi bi-arrow-right ms-1"></i>
                  </a>
                </div>
              </div>
            </div>
          `;
        }).join('');
  
      } catch (err) {
        console.error("Ошибка рекомендаций:", err);
        if(noRecs) noRecs.classList.remove('d-none');
      }
    }
  
    function escapeHtml(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      }[c]));
    }
  
    if (recGrid) loadRecommendations();
  });
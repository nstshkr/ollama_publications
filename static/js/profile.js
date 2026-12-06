document.addEventListener("DOMContentLoaded", () => {
    const authArea = document.getElementById('auth-header-area');
    let currentUser = siteState.user;
  
    // 1. Отрисовка шапки (Кнопка "Войти" или Аватарка)
    function renderHeader() {
      if (!currentUser) {
        authArea.innerHTML = `
          <a href="/login" class="btn btn-sm btn-outline-secondary rounded-pill px-3 text-decoration-none">
            <i class="bi bi-person-circle me-1"></i> Войти
          </a>
        `;
      } else {
        // Если есть кастомная аватарка (base64), показываем её, иначе иконку
        const avatarContent = currentUser.isCustomAvatar 
          ? `<img src="${currentUser.avatar}" style="width:100%; height:100%; object-fit:cover;">`
          : `<i class="bi ${currentUser.avatar}"></i>`;
  
        authArea.innerHTML = `
          <div class="dropdown">
            <button class="btn btn-sm btn-light border rounded-pill d-flex align-items-center gap-2 px-2 pe-3" data-bs-toggle="dropdown">
              <div class="rounded-circle bg-primary text-white d-flex align-items-center justify-content-center overflow-hidden" style="width: 30px; height: 30px;">
                ${avatarContent}
              </div>
              <span class="fw-medium">${escapeHtml(currentUser.username)}</span>
            </button>
            <ul class="dropdown-menu dropdown-menu-end shadow-sm border-0 mt-2">
              <li><button class="dropdown-item" data-bs-toggle="modal" data-bs-target="#profileModal" onclick="openProfileModal()">Мой профиль</button></li>
              <li><hr class="dropdown-divider"></li>
              <li><button class="dropdown-item text-danger" onclick="logout()">Выйти</button></li>
            </ul>
          </div>
        `;
      }
    }
  
    // 2. Заполнение статистики и данных профиля
    window.openProfileModal = async function() {
      if (!currentUser) return;
      
      document.getElementById('profile-nickname').value = currentUser.username;
      updateAvatarPreview(currentUser.avatar, currentUser.isCustomAvatar);
  
      // Считаем статистику из localStorage
      const preview = document.getElementById('profile-avatar-preview'); preview.dataset.newIcon=currentUser.avatar; preview.dataset.isCustom=String(currentUser.isCustomAvatar);
      const posts = (await siteApi('/api/posts')).items;
      // Представим, что посты без флага published - это черновики
      const published = posts.filter(p => p.published).length; 
      const drafts = posts.length - published;
  
      document.getElementById('stat-total').textContent = posts.length;
      document.getElementById('stat-drafts').textContent = drafts;
      document.getElementById('stat-published').textContent = published;
    };
  
    // 3. Смена аватарки (иконки)
    window.setSmartIcon = function(iconClass) {
      updateAvatarPreview(iconClass, false);
      // Запоминаем выбор временно
      document.getElementById('profile-avatar-preview').dataset.newIcon = iconClass;
      document.getElementById('profile-avatar-preview').dataset.isCustom = "false";
    };
  
    // 4. Загрузка своей картинки
    window.handleAvatarUpload = function(event) {
      const file = event.target.files[0];
      if (!file) return;
  
      // Ограничение размера (например, до 500 КБ, чтобы не забить localStorage)
      if (!['image/png','image/jpeg','image/gif'].includes(file.type) || file.size > 500 * 1024) {
        alert("Файл слишком большой! Выберите картинку до 500 КБ.");
        return;
      }
  
      const reader = new FileReader();
      reader.onload = function(e) {
        const base64Image = e.target.result;
        updateAvatarPreview(base64Image, true);
        document.getElementById('profile-avatar-preview').dataset.newIcon = base64Image;
        document.getElementById('profile-avatar-preview').dataset.isCustom = "true";
      };
      reader.readAsDataURL(file);
    };
  
    function updateAvatarPreview(content, isImage) {
      const preview = document.getElementById('profile-avatar-preview');
      if (isImage) {
        preview.innerHTML = `<img src="${content}" style="width:100%; height:100%; object-fit:cover;">`;
      } else {
        preview.innerHTML = `<i class="bi ${content}"></i>`;
      }
    }
  
    // 5. Сохранение профиля
    window.saveProfile = async function() {
      const newName = document.getElementById('profile-nickname').value.trim();
      const preview = document.getElementById('profile-avatar-preview');
      const newAvatar = preview.dataset.newIcon || currentUser.avatar;
      const isCustom = preview.dataset.isCustom === "true";
  
      if (!newName) { alert('Никнейм не может быть пустым'); return; }
  
      try { currentUser=(await siteApi('/api/profile',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:newName,avatar:newAvatar})})).user; } catch(e){alert(e.message);return;}
      renderHeader();
      bootstrap.Modal.getInstance(document.getElementById('profileModal')).hide();
      
      // Уведомление
      const toastContainer = document.getElementById('toastContainer');
      toastContainer.innerHTML = `
        <div class="toast align-items-center text-white bg-success border-0 shadow show" role="alert">
          <div class="d-flex">
            <div class="toast-body fw-medium"><i class="bi bi-check-circle me-1"></i> Профиль обновлен!</div>
          </div>
        </div>
      `;
      setTimeout(() => toastContainer.innerHTML = '', 3000);
    };
  
    // 6. Выход
    window.logout = async function() { try { await workspaceQueue; await siteApi('/api/auth/logout',{method:'POST'}); location.href='/'; } catch(e){alert(e.message);} };

    function escapeHtml(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      }[c]));
    }
  
    // Запуск
    renderHeader();
  });
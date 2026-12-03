let posts = [];
let legacyPosts = [];
try { const saved = JSON.parse(localStorage.getItem('my_posts') || '[]'); if (Array.isArray(saved)) legacyPosts = saved; } catch (_) {}
const grid = document.getElementById('posts-grid');
const emptyState = document.getElementById('empty-posts');
const editor = document.getElementById('post-editor');
const modal = new bootstrap.Modal(editor);
const form = document.getElementById('edit-post-form');
let editing = null;
let removed = new Set();
let selectedFiles = [];

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Ошибка сервера (${response.status})`);
  return data;
}
function attachmentMarkup(f) {
  const url = escapeHtml(f.url);
  return `<div class="mb-2">${f.is_image ? `<img class="post-image rounded mb-1" loading="lazy" src="${url}" alt="${escapeHtml(f.filename)}">` : ''}<a class="d-block small text-break" href="${url}?download=1"><i class="bi bi-download me-1"></i>${escapeHtml(f.filename)}</a></div>`;
}
function renderPosts() {
  grid.innerHTML = '';
  if (posts.length === 0) {
    emptyState.classList.remove('d-none');
    return;
  }
  emptyState.classList.add('d-none');

  posts.forEach((post) => {
    const date = new Date(post.date).toLocaleDateString('ru-RU', { 
      day: '2-digit', month: 'long', year: 'numeric' 
    });

    // Генерируем заглушки для фото в зависимости от выбора
    let photosHtml = '';
    if (post.photosCount === 1) {
      photosHtml = `
        <div class="mt-3 bg-light border rounded-3 d-flex flex-column align-items-center justify-content-center" style="height: 200px;">
          <i class="bi bi-image text-muted fs-1 mb-2 opacity-50"></i>
          <span class="text-muted small">Место для вашей фотографии</span>
        </div>
      `;
    } else if (post.photosCount === 2) {
      photosHtml = `
        <div class="mt-3 d-flex gap-2">
          <div class="bg-light border rounded-3 flex-grow-1 d-flex flex-column align-items-center justify-content-center" style="height: 120px;">
            <i class="bi bi-image text-muted fs-3 mb-1 opacity-50"></i>
            <span class="text-muted small text-center px-2">Фото 1</span>
          </div>
          <div class="bg-light border rounded-3 flex-grow-1 d-flex flex-column align-items-center justify-content-center" style="height: 120px;">
            <i class="bi bi-image text-muted fs-3 mb-1 opacity-50"></i>
            <span class="text-muted small text-center px-2">Фото 2</span>
          </div>
        </div>
      `;
    }

    const card = `
      <div class="col-md-6 col-xl-4">
        <article class="card post-card h-100 border-0 shadow-sm">
          <div class="card-body d-flex flex-column p-4">
            <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
              <span class="badge text-bg-light border">
                <i class="bi bi-calendar3 me-1 text-muted"></i>${date}
              </span>
              <span class="author-chip bg-success-subtle text-success border-success-subtle" title="Автор">
                <i class="bi bi-person-circle me-1"></i>Мой пост
              </span>
            </div>
            <h3 class="h5 card-title mb-2 text-dark">${escapeHtml(post.title)}</h3>
            <p class="card-text flex-grow-1 text-muted">${escapeHtml(post.content.substring(0, 150))}${post.content.length > 150 ? '...' : ''}</p>
            
            ${photosHtml} <!-- Вставляем заглушки для фото -->
            
            <div class="d-flex justify-content-between align-items-center mt-auto pt-3 border-top mt-3">
              <a href="/publication/${post.id}" class="btn btn-sm btn-primary stretched-link px-3 rounded-pill">Читать</a>
              <button class="btn btn-sm btn-outline-danger position-relative" onclick="deletePost(${post.id})" style="z-index:2;">
                <i class="bi bi-trash"></i>
              </button>
            </div>
          </div>
        </article>
      </div>
    `;
    grid.insertAdjacentHTML('beforeend', card);
  });
}
async function loadPosts() {
  const data = await api('/api/posts');
  posts = [...data.items, ...legacyPosts.map((p,i) => ({...p, legacyIndex:i, published:false, attachments:[]}))];
  renderPosts();
}
async function promoteLegacy(post) {
  if (post.legacyIndex === undefined) return post;
  const data = await api('/api/posts', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({title:post.title, content:post.content})});
  legacyPosts.splice(post.legacyIndex,1);
  localStorage.setItem('my_posts', JSON.stringify(legacyPosts));
  return {...post, id:data.id, legacyIndex:undefined};
}
function showFiles() {
  document.getElementById('existing-files').innerHTML = (editing.attachments || []).map(f => `<div class="d-flex align-items-center gap-2 border rounded p-2 mb-2 ${removed.has(f.id) ? 'opacity-50' : ''}"><div class="flex-grow-1">${attachmentMarkup(f)}</div><button type="button" class="btn btn-sm btn-outline-secondary" data-remove="${f.id}">${removed.has(f.id) ? 'Вернуть' : 'Убрать'}</button></div>`).join('');
  document.getElementById('new-files').innerHTML = selectedFiles.map((f,i)=>`<div class="d-flex align-items-center justify-content-between gap-2 small border rounded p-2 mb-1"><span class="text-break">${escapeHtml(f.name)} (${Math.ceil(f.size/1024)} КБ)</span><button type="button" class="btn btn-sm btn-outline-secondary" data-new-remove="${i}">Убрать</button></div>`).join('');
}
function openEditor(post) {
  editing = post; removed = new Set(); selectedFiles = [];
  form.reset(); form.elements.title.value = post.title; form.elements.content.value = post.content;
  document.getElementById('edit-error').textContent = '';
  showFiles(); modal.show();
}
grid.addEventListener('click', async e => {
  const button = e.target.closest('button[data-action]'); if (!button) return;
  let post = posts[Number(button.dataset.index)]; if (!post) return;
  button.disabled = true;
  try {
    if (button.dataset.action === 'edit') {
      openEditor(post);
    } else if (button.dataset.action === 'publish') {
      if (!confirm(post.published ? 'Снять статью с главной? Пост сохранится.' : 'Опубликовать пост и все вложения на главной?')) return;
      post = await promoteLegacy(post);
      await api(`/api/posts/${post.id}/publish`, {method:post.published?'DELETE':'POST'});
      await loadPosts();
    } else if (button.dataset.action === 'delete') {
      if (!confirm('Удалить пост, его вложения и публикацию с главной?')) return;
      if (post.legacyIndex !== undefined) {
        legacyPosts.splice(post.legacyIndex,1); localStorage.setItem('my_posts', JSON.stringify(legacyPosts));
      } else await api(`/api/posts/${post.id}`, {method:'DELETE'});
      await loadPosts();
    }
  } catch (error) { alert(error.message); await loadPosts().catch(()=>{}); }
  finally { button.disabled = false; }
});
form.elements.files.addEventListener('change', e => { selectedFiles.push(...e.target.files); e.target.value = ''; showFiles(); });
form.addEventListener('click', e => {
  const old = e.target.closest('[data-remove]'); const fresh = e.target.closest('[data-new-remove]');
  if (old) { const id=Number(old.dataset.remove); removed.has(id)?removed.delete(id):removed.add(id); showFiles(); }
  if (fresh) { selectedFiles.splice(Number(fresh.dataset.newRemove),1); showFiles(); }
});
form.addEventListener('submit', async e => {
  e.preventDefault(); if (!editing) return;
  const save = document.getElementById('save-post'); const errorBox = document.getElementById('edit-error');
  const title=form.elements.title.value.trim(), content=form.elements.content.value.trim();
  if (!title || !content) { errorBox.textContent='Заполните заголовок и текст'; return; }
  if (selectedFiles.some(f=>!f.size || f.size>10*1024*1024)) { errorBox.textContent='Каждый файл должен быть непустым и не больше 10 МиБ'; return; }
  if (selectedFiles.reduce((s,f)=>s+f.size,0)+(editing.attachments||[]).filter(f=>!removed.has(f.id)).reduce((s,f)=>s+f.size,0)>30*1024*1024) { errorBox.textContent='Максимум 30 МиБ вложений на пост'; return; }
  save.disabled = true; errorBox.textContent='';
  try {
    editing = await promoteLegacy(editing);
    const data = new FormData(); data.append('title',title); data.append('content',content);
    removed.forEach(id=>data.append('remove_ids',id)); selectedFiles.forEach(f=>data.append('files',f));
    await api(`/api/posts/${editing.id}`,{method:'PATCH',body:data});
    modal.hide(); await loadPosts();
  } catch (error) { errorBox.textContent=error.message; }
  finally { save.disabled=false; }
});
loadPosts().catch(error=>{grid.textContent=error.message;});

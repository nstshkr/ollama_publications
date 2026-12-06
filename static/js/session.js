const siteState=JSON.parse(document.getElementById('site-state').textContent);
const nativeFetch=window.fetch.bind(window);
window.fetch=(url,options={})=>{const method=(options.method||'GET').toUpperCase();if(typeof url==='string'&&url.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(method)){const headers=new Headers(options.headers||{});headers.set('X-CSRF-Token',siteState.csrf);options={...options,headers};}return nativeFetch(url,options);};
async function siteApi(url,options){const r=await fetch(url,options);const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||`Ошибка ${r.status}`);return data;}
let workspaceQueue=Promise.resolve();
const workspaceStorage={getItem(key){return JSON.stringify(siteState.workspace[key]??(key==='article_ratings'?{}:[]));},setItem(key,value){const parsed=JSON.parse(value);siteState.workspace[key]=parsed;if(!siteState.user)return;workspaceQueue=workspaceQueue.catch(()=>{}).then(()=>siteApi('/api/workspace/'+key,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed),keepalive:value.length<50000})).catch(e=>{alert('Не удалось сохранить изменения: '+e.message);});}};

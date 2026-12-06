(() => {
 const form=document.querySelector('#auth-form'), token=new URLSearchParams(location.search).get('reset');
 let mode='login'; const $=id=>document.getElementById(id);
 function switchMode(m){mode=m; const reg=m==='register', reset=m==='reset/request', confirm=m==='reset/confirm';
  $('name-field').classList.toggle('d-none',!reg); $('username').required=reg;
  $('email-field').classList.toggle('d-none',confirm); $('email').required=!confirm; $('email').disabled=confirm;
  $('password-field').classList.toggle('d-none',reset); $('password').required=!reset; $('password').disabled=reset; $('password').autocomplete=reg||confirm?'new-password':'current-password';
  $('confirm-field').classList.toggle('d-none',!(reg||confirm)); $('confirm').required=reg||confirm; $('confirm').disabled=!(reg||confirm);
  $('auth-submit').textContent=reg?'Зарегистрироваться':reset?'Отправить ссылку':confirm?'Изменить пароль':'Войти';
  $('auth-message').textContent=''; document.querySelectorAll('#auth-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.mode===m));
 }
 document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>switchMode(b.dataset.mode)));
 switchMode(token?'reset/confirm':'login');
 form.addEventListener('submit',async e=>{e.preventDefault(); const msg=$('auth-message'), btn=$('auth-submit'); msg.className='text-danger mb-3'; msg.textContent='';
  if((mode==='register'||mode==='reset/confirm')&&$('password').value!==$('confirm').value){msg.textContent='Пароли не совпадают';return;}
  btn.disabled=true; try{await siteApi('/api/auth/'+mode,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:$('email').value,username:$('username').value,password:$('password').value,token})});
   if(mode==='reset/request'){msg.className='text-success mb-3';msg.textContent='Если аккаунт существует, на почту будет отправлена ссылка.';} else location.href=mode==='reset/confirm'?'/login':'/notes';
  }catch(e){msg.textContent=e.message;}finally{btn.disabled=false;}
 });
})();
